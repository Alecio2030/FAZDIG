-- Fazenda Digital V287 - Confinamento: lotes "Em formação"
-- O lote proposto pode ficar guardado Em formação (com curral e animais) até ser efetivado. Enquanto isso os animais
-- continuam no lote em que estão (trato e custo não mudam), mas ficam separados: não entram em outra formação nem mudam de lote.
-- Venda, morte, saída da parceria e ida para o Hospital tiram o animal da formação sozinhos.
-- Não apaga nem altera dados. Pode rodar mais de uma vez.

create table if not exists public.lote_formacoes (
  id uuid primary key default gen_random_uuid(),
  fazenda_id uuid not null references public.fazendas(id) on delete cascade,
  numero int not null,
  situacao text not null default 'formacao' check (situacao in ('formacao', 'efetivada', 'desfeita')),
  data date not null default current_date,
  destino_lote_id uuid references public.lotes(id) on delete set null,
  fase text not null check (fase in ('adaptacao', 'fechado')),
  dias smallint check (dias between 1 and 90),
  manga_id uuid references public.areas(id) on delete set null,
  criterios jsonb,
  lote_id uuid references public.lotes(id) on delete set null,
  encerrada_em timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (fazenda_id, numero)
);
create table if not exists public.lote_formacao_animais (
  formacao_id uuid not null references public.lote_formacoes(id) on delete cascade,
  animal_id uuid not null references public.animais(id) on delete cascade,
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (formacao_id, animal_id)
);
-- um animal só pode estar separado para um lote
create unique index if not exists lote_formacao_animal_unico on public.lote_formacao_animais (animal_id) where ativo;
create index if not exists lote_formacoes_abertas on public.lote_formacoes (fazenda_id) where situacao = 'formacao';

alter table public.lote_formacoes enable row level security;
alter table public.lote_formacao_animais enable row level security;
revoke all on public.lote_formacoes, public.lote_formacao_animais from public, anon, authenticated;
grant select on public.lote_formacoes, public.lote_formacao_animais to authenticated;
drop policy if exists lote_formacoes_select on public.lote_formacoes;
create policy lote_formacoes_select on public.lote_formacoes for select to authenticated
  using ((select public.e_admin_sistema()) or fazenda_id = any ((select public.minhas_fazendas())::uuid[]));
drop policy if exists lote_formacao_animais_select on public.lote_formacao_animais;
create policy lote_formacao_animais_select on public.lote_formacao_animais for select to authenticated
  using (exists (select 1 from public.lote_formacoes f where f.id = formacao_id));

-- ---------- O animal separado ----------
create or replace function public.trg_animal_em_formacao() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare v_num int;
begin
  if new.lote_id is not distinct from old.lote_id and new.situacao is not distinct from old.situacao and new.fazenda_id is not distinct from old.fazenda_id then return new; end if;
  select f.numero into v_num from lote_formacao_animais i join lote_formacoes f on f.id = i.formacao_id where i.animal_id = old.id and i.ativo;
  if not found then return new; end if;
  if new.situacao = 'ativo' and new.fazenda_id = old.fazenda_id
     and not exists (select 1 from lotes where id = new.lote_id and conf_fase = 'hospital') then
    raise exception 'O animal % está separado no lote em formação nº %. Efetive o lote ou tire o animal de lá antes.', coalesce(old.brinco, 'nº ' || old.numero_interno), v_num;
  end if;
  update lote_formacao_animais set ativo = false where animal_id = old.id and ativo;
  return new;
end $$;
drop trigger if exists trg_animal_em_formacao on public.animais;
create trigger trg_animal_em_formacao before update of lote_id, situacao, fazenda_id on public.animais
  for each row execute function public.trg_animal_em_formacao();

-- ---------- Guardar em formação (ou completar uma que já existe) ----------
create or replace function public.confinamento_formacao_salvar(p json) returns json
language plpgsql security definer set search_path to 'public' as $$
declare
  v_faz uuid := (p->>'fazenda')::uuid; v_data date := coalesce(nullif(p->>'data', '')::date, current_date);
  g json; v_ids uuid[]; v_id uuid; v_num int; v_manga uuid; v_dest uuid; v_res jsonb := '[]'; v_txt text;
begin
  if v_faz is null or not public.acesso_fazenda(v_faz) then raise exception 'Você não tem acesso a esta fazenda.'; end if;
  if json_typeof(p->'grupos') is distinct from 'array' or json_array_length(p->'grupos') = 0 then raise exception 'Nenhum lote para formar.'; end if;
  perform pg_advisory_xact_lock(hashtext('lote_formacoes'), hashtext(v_faz::text));
  for g in select * from json_array_elements(p->'grupos') loop
    v_ids := array(select distinct x::uuid from json_array_elements_text(g->'animais') x);
    if coalesce(array_length(v_ids, 1), 0) = 0 then raise exception 'Há um lote sem animais.'; end if;
    if exists (select 1 from unnest(v_ids) q(id) left join (animais a join lotes l on l.id = a.lote_id and l.finalidade = 'confinamento' and l.conf_fase is distinct from 'hospital')
                 on a.id = q.id and a.fazenda_id = v_faz and a.situacao = 'ativo' where a.id is null) then
      raise exception 'Algum animal saiu do confinamento ou foi para o Hospital. Atualize a lista.';
    end if;
    select string_agg(coalesce(a.brinco, 'nº ' || a.numero_interno) || ' (nº ' || f.numero || ')', ', ') into v_txt
      from lote_formacao_animais i join lote_formacoes f on f.id = i.formacao_id join animais a on a.id = i.animal_id where i.ativo and i.animal_id = any (v_ids);
    if v_txt is not null then raise exception 'Já separados em outro lote em formação: %.', left(v_txt, 300); end if;
    v_id := nullif(g->>'formacao', '')::uuid; v_manga := nullif(g->>'manga', '')::uuid; v_dest := nullif(g->>'destino', '')::uuid;
    if v_dest is not null and not exists (select 1 from lotes where id = v_dest and fazenda_id = v_faz and finalidade = 'confinamento' and conf_fase in ('adaptacao', 'fechado')) then
      raise exception 'O lote de destino precisa ser de Confinamento (Adaptação ou Fechado).';
    end if;
    if v_manga is null then v_manga := coalesce((select manga_id from lote_formacoes where id = v_id), (select manga_id from lotes where id = v_dest)); end if;
    if v_manga is null then raise exception 'Informe o curral de cada lote.'; end if;
    if not exists (select 1 from areas where id = v_manga and fazenda_id = v_faz and tipo = 'manga') then raise exception 'Manga/curral não encontrado nesta fazenda.'; end if;
    if v_id is not null then
      update lote_formacoes set manga_id = v_manga where id = v_id and fazenda_id = v_faz and situacao = 'formacao' returning numero into v_num;
      if not found then raise exception 'Este lote em formação já foi efetivado ou desfeito. Atualize a tela.'; end if;
    else
      select coalesce(max(numero), 0) + 1 into v_num from lote_formacoes where fazenda_id = v_faz;
      insert into lote_formacoes (fazenda_id, numero, data, destino_lote_id, fase, dias, manga_id, criterios)
        values (v_faz, v_num, v_data, v_dest, g->>'fase', nullif(g->>'dias', '')::smallint, v_manga, (g->'criterios')::jsonb) returning id into v_id;
    end if;
    insert into lote_formacao_animais (formacao_id, animal_id) select v_id, x from unnest(v_ids) x
      on conflict (formacao_id, animal_id) do update set ativo = true;
    v_res := v_res || jsonb_build_object('id', v_id, 'numero', v_num, 'entraram', array_length(v_ids, 1),
      'cabecas', (select count(*) from lote_formacao_animais where formacao_id = v_id and ativo));
  end loop;
  return json_build_object('formacoes', v_res);
end $$;

-- ---------- Alterar enquanto está em formação ----------
create or replace function public.confinamento_formacao_alterar(p json) returns json
language plpgsql security definer set search_path to 'public' as $$
declare f lote_formacoes%rowtype; v_manga uuid := nullif(p->>'manga', '')::uuid;
begin
  select * into f from lote_formacoes where id = (p->>'id')::uuid for update;
  if not found or not public.acesso_fazenda(f.fazenda_id) then raise exception 'Lote em formação não encontrado.'; end if;
  if f.situacao <> 'formacao' then raise exception 'Este lote em formação já foi efetivado ou desfeito. Atualize a tela.'; end if;
  if v_manga is not null and not exists (select 1 from areas where id = v_manga and fazenda_id = f.fazenda_id and tipo = 'manga') then raise exception 'Manga/curral não encontrado nesta fazenda.'; end if;
  update lote_formacoes set manga_id = coalesce(v_manga, manga_id), fase = coalesce(nullif(p->>'fase', ''), fase), dias = coalesce(nullif(p->>'dias', '')::smallint, dias) where id = f.id;
  if json_typeof(p->'tirar') = 'array' then
    update lote_formacao_animais set ativo = false where formacao_id = f.id and animal_id in (select x::uuid from json_array_elements_text(p->'tirar') x);
  end if;
  return json_build_object('cabecas', (select count(*) from lote_formacao_animais where formacao_id = f.id and ativo));
end $$;

-- ---------- Efetivar: só agora os animais mudam de lote ----------
create or replace function public.confinamento_formacao_efetivar(p_id uuid, p_data date) returns json
language plpgsql security definer set search_path to 'public' as $$
declare f lote_formacoes%rowtype; v_ids uuid[]; r json;
begin
  select * into f from lote_formacoes where id = p_id for update;
  if not found or not public.acesso_fazenda(f.fazenda_id) then raise exception 'Lote em formação não encontrado.'; end if;
  if f.situacao <> 'formacao' then raise exception 'Este lote em formação já foi efetivado ou desfeito. Atualize a tela.'; end if;
  v_ids := array(select animal_id from lote_formacao_animais where formacao_id = f.id and ativo);
  if coalesce(array_length(v_ids, 1), 0) = 0 then raise exception 'Este lote em formação está sem animais.'; end if;
  if f.manga_id is null then raise exception 'Informe o curral antes de efetivar.'; end if;
  update lote_formacao_animais set ativo = false where formacao_id = f.id and ativo;
  r := public.confinamento_apartar(json_build_object('fazenda', f.fazenda_id, 'data', p_data, 'grupos', json_build_array(json_build_object(
         'destino', f.destino_lote_id, 'fase', f.fase, 'dias', case when f.fase = 'adaptacao' then f.dias end, 'manga', f.manga_id, 'animais', to_json(v_ids)))));
  update lote_formacoes set situacao = 'efetivada', encerrada_em = now(), lote_id = (r->'lotes'->0->>'id')::uuid where id = f.id;
  return r;
end $$;

-- ---------- Desfazer: os animais ficam livres, onde já estão ----------
create or replace function public.confinamento_formacao_desfazer(p_id uuid) returns void
language plpgsql security definer set search_path to 'public' as $$
declare f lote_formacoes%rowtype;
begin
  select * into f from lote_formacoes where id = p_id for update;
  if not found or not public.acesso_fazenda(f.fazenda_id) then raise exception 'Lote em formação não encontrado.'; end if;
  if f.situacao <> 'formacao' then raise exception 'Este lote em formação já foi efetivado ou desfeito. Atualize a tela.'; end if;
  update lote_formacao_animais set ativo = false where formacao_id = f.id and ativo;
  update lote_formacoes set situacao = 'desfeita', encerrada_em = now() where id = f.id;
end $$;

revoke all on function public.trg_animal_em_formacao() from public, anon, authenticated;
revoke all on function public.confinamento_formacao_salvar(json), public.confinamento_formacao_alterar(json), public.confinamento_formacao_efetivar(uuid, date), public.confinamento_formacao_desfazer(uuid) from public, anon;
grant execute on function public.confinamento_formacao_salvar(json), public.confinamento_formacao_alterar(json), public.confinamento_formacao_efetivar(uuid, date), public.confinamento_formacao_desfazer(uuid) to authenticated;

select 'V287 ok | lotes em formação: ' || count(*) as conferencia from public.lote_formacoes where situacao = 'formacao';
