-- Fazenda Digital V290 - Sanidade: propriedade dos animais tratados. Próprio = custo da fazenda; de parceiro = a receber dele.
-- Corrige também: a baixa do remédio saía sem valor (o custo não chegava às despesas) e, sem centro de custo, caía em "a classificar".
-- Não apaga nem altera lançamentos já feitos. Pode rodar mais de uma vez.

create table if not exists public.sanidade_donos (
  id uuid primary key default gen_random_uuid(),
  fazenda_id uuid not null references public.fazendas(id) on delete cascade,
  sanidade_id uuid not null references public.sanidade(id) on delete cascade,
  pessoa_id uuid references public.pessoas(id),            -- nulo = gado próprio
  parceria_id uuid references public.parcerias(id) on delete set null,
  cabecas int not null check (cabecas > 0),
  modo text not null check (modo in ('custo', 'cobrar', 'acerto')),
  perc numeric not null default 100 check (perc > 0 and perc <= 100),  -- quanto do custo é cobrado do parceiro
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  check (pessoa_id is not null or modo = 'custo')           -- de parceiro com 'custo' = a fazenda paga, não cobra
);
create index if not exists sanidade_donos_sanidade on public.sanidade_donos (sanidade_id);
alter table public.sanidade_donos enable row level security;
revoke all on public.sanidade_donos from public, anon, authenticated;
grant select on public.sanidade_donos to authenticated;
drop policy if exists sanidade_donos_select on public.sanidade_donos;
create policy sanidade_donos_select on public.sanidade_donos for select to authenticated
  using ((select public.e_admin_sistema()) or fazenda_id = any ((select public.minhas_fazendas())::uuid[]));
drop trigger if exists zz_senha_master on public.sanidade_donos;
create trigger zz_senha_master before delete or update on public.sanidade_donos for each row execute function public.senha_master_trava('');

alter table public.sanidade add column if not exists cobranca_vencimento date;
alter table public.lancamentos add column if not exists sanidade_id uuid references public.sanidade(id);
alter table public.lancamentos add column if not exists sanidade_reforco_id uuid references public.sanidade_reforcos(id);
alter table public.lancamentos add column if not exists sanidade_dono_id uuid references public.sanidade_donos(id);
create index if not exists lancamentos_sanidade on public.lancamentos (sanidade_id) where sanidade_id is not null;

-- ---------- Custo do remédio: médio da fazenda; se ela não comprou, o das outras fazendas do Grupo ----------
create or replace function public.custo_sanidade(p_insumo uuid, p_fazenda uuid, p_data date) returns numeric
language sql stable security definer set search_path to 'public' as $$
  select coalesce(public.custo_medio_insumo(p_insumo, p_fazenda, p_data), public.custo_medio_insumo(p_insumo, p_fazenda, current_date),
    (select case when sum(quantidade) > 0 then round(sum(quantidade * valor_unitario) / sum(quantidade), 6) end
       from estoque_movimentos where insumo_id = p_insumo and tipo = 'entrada' and coalesce(valor_unitario, 0) > 0))
$$;
create or replace function public.trg_custo_sanidade() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if new.valor_unitario is null then new.valor_unitario := public.custo_sanidade(new.insumo_id, new.fazenda_id, new.data); end if;
  return new;
end $$;
drop trigger if exists trg_custo_sanidade on public.estoque_movimentos;
create trigger trg_custo_sanidade before insert on public.estoque_movimentos for each row when (new.sanidade_id is not null) execute function public.trg_custo_sanidade();

-- ---------- Conta da despesa: Pecuária da fazenda (Medicamentos e Vacinas, Ração, Sal...) ----------
create or replace function public.conta_sanidade(p_insumo uuid, p_centro uuid, p_faz uuid) returns uuid
language sql stable security definer set search_path to 'public' as $$
  select coalesce(public.conta_do_insumo(p_insumo, p_centro),
    (select x.id from plano_contas g join plano_contas x on x.codigo = g.codigo || '.02.' || (
        select case when lower(coalesce(i.categoria, '')) = 'racao' then '004' when lower(coalesce(i.categoria, '')) in ('silagem', 'volumoso') then '005'
                    when lower(coalesce(i.categoria, '')) in ('sal_mineral', 'nucleo_mineral', 'sal', 'proteinado', 'suplemento') then '003' else '008' end from insumos i where i.id = p_insumo)
      where g.codigo ~ '^4\.[0-9]{2}$' and g.fazenda_id = p_faz and x.ativa order by g.codigo limit 1),
    public.conta_a_classificar(p_faz))
$$;
do $m$
declare d text := pg_get_functiondef('public.movimentos_resultado(text[], date, date, text)'::regprocedure); n text; a text;
begin
  if position('conta_sanidade' in d) = 0 then
    a := E'coalesce(public.conta_do_insumo(em.insumo_id, cl.id), public.conta_a_classificar(em.fazenda_id)),\n      -round(em.quantidade * em.valor_unitario * case when';
    n := replace(d, a, E'public.conta_sanidade(em.insumo_id, cl.id, em.fazenda_id),\n      -round(em.quantidade * em.valor_unitario * case when');
    if n = d then raise exception 'movimentos_resultado: trecho nao encontrado'; end if;
    execute n;
  end if;
end $m$;

-- ---------- De quem são os animais ----------
create or replace function public.sanidade_donos_de(p_fazenda uuid, p_lote uuid, p_animal uuid) returns json
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not public.acesso_fazenda(p_fazenda) then raise exception 'Você não tem acesso a esta fazenda.'; end if;
  return coalesce((
    select json_agg(json_build_object('pessoa', t.dono, 'nome', pe.nome, 'cabecas', t.n, 'parceria', pr.id, 'parceria_numero', pr.numero, 'perc', pr.perc_dieta_parceiro) order by t.dono is not null, t.n desc)
      from (select x.dono, x.parc, count(*)::int as n from (
              select public.animal_dono(a.id) as dono, public.animal_parceria(a.id) as parc from animais a
               where a.fazenda_id = p_fazenda and case when p_animal is not null then a.id = p_animal else a.lote_id = p_lote and a.situacao = 'ativo' end) x
             group by x.dono, x.parc) t
      left join pessoas pe on pe.id = t.dono left join parcerias pr on pr.id = t.parc and t.dono is not null), '[]'::json);
end $$;

-- ---------- Lança o que falta cobrar (aplicação e cada reforço aplicado). Pode chamar de novo: não duplica ----------
create or replace function public.sanidade_cobrar(p_id uuid) returns json
language plpgsql security definer set search_path to 'public' as $$
declare s sanidade%rowtype; e record; d record; v_val numeric; v_n int := 0; v_tot numeric := 0; v_sem boolean := false; v_ac boolean := false; v_quem text; v_centro uuid;
begin
  select * into s from sanidade where id = p_id for update;
  if not found or not public.acesso_fazenda(s.fazenda_id) then raise exception 'Aplicação não encontrada.'; end if;
  -- remédio que não tinha preço quando foi aplicado e agora tem
  update estoque_movimentos em set valor_unitario = public.custo_sanidade(em.insumo_id, em.fazenda_id, em.data)
   where em.sanidade_id = p_id and coalesce(em.valor_unitario, 0) = 0 and public.custo_sanidade(em.insumo_id, em.fazenda_id, em.data) > 0;
  select coalesce('animal ' || coalesce((select coalesce(brinco, 'nº ' || numero_interno) from animais where id = s.animal_id), null),
                  'lote ' || (select coalesce(prefixo || ' ', '') || lpad(numero::text, 3, '0') from lotes where id = s.lote_id)) into v_quem;
  select id into v_centro from centros_custo where lote_id = s.lote_id limit 1;
  for e in select em.sanidade_reforco_id as ref, min(em.data) as data, sum(em.quantidade * coalesce(em.valor_unitario, 0)) as custo, bool_or(coalesce(em.valor_unitario, 0) = 0) as sem,
                  string_agg(i.nome, ', ' order by em.quantidade * coalesce(em.valor_unitario, 0) desc) as nomes,
                  (array_agg(em.insumo_id order by em.quantidade * coalesce(em.valor_unitario, 0) desc))[1] as insumo
             from estoque_movimentos em join insumos i on i.id = em.insumo_id where em.sanidade_id = p_id and em.tipo = 'saida' group by em.sanidade_reforco_id loop
    if e.sem then v_sem := true; continue; end if;
    for d in select * from sanidade_donos where sanidade_id = p_id and modo = 'cobrar' loop
      -- cancelado conta como feito: quem cancelou não quer cobrar
      continue when exists (select 1 from lancamentos where sanidade_dono_id = d.id and sanidade_reforco_id is not distinct from e.ref);
      if d.parceria_id is not null and exists (select 1 from parceria_acertos_finais f where f.parceria_id = d.parceria_id and f.data >= e.data and f.created_at > s.created_at) then
        v_ac := true; continue; -- este custo já entrou no acerto final
      end if;
      v_val := round(e.custo * d.cabecas / s.quantidade_animais * d.perc / 100, 2);
      continue when v_val <= 0;
      insert into lancamentos (fazenda_id, tipo, pessoa_id, descricao, conta_contabil_id, centro_custo_id, valor, data_emissao, data_vencimento, vencimento_original, situacao, parcela, total_parcelas,
                               sanidade_id, sanidade_reforco_id, sanidade_dono_id, created_by)
      select s.fazenda_id, 'receber', d.pessoa_id,
             left('Sanidade de ' || to_char(e.data, 'DD/MM/YY') || case when e.ref is not null then ' (reforço)' else '' end || ' – ' || e.nomes || ' – ' || d.cabecas || ' cab. (' || v_quem || ')'
                  || case when d.perc < 100 then ' – ' || replace(trim(trailing '.' from trim(trailing '0' from d.perc::numeric(6,2)::text)), '.', ',') || '% do custo' else '' end, 400),
             public.conta_sanidade(e.insumo, v_centro, s.fazenda_id), v_centro, v_val, e.data, v.venc, v.venc, 'aberto', 1, 1, p_id, e.ref, d.id, auth.uid()
        from (select greatest(e.data, e.data + (coalesce(s.cobranca_vencimento, s.data + 30) - s.data)) as venc) v;
      v_n := v_n + 1; v_tot := v_tot + v_val;
    end loop;
  end loop;
  return json_build_object('titulos', v_n, 'total', v_tot, 'sem_custo', v_sem, 'no_acerto', v_ac);
end $$;

-- ---------- Tira a cobrança (excluir a aplicação, desfazer o reforço, trocar a propriedade) ----------
create or replace function public.sanidade_tirar_titulos(p_id uuid, p_reforco uuid) returns void
language plpgsql security definer set search_path to 'public' as $$
declare v_num int;
begin
  if not exists (select 1 from sanidade where id = p_id and public.acesso_completo(fazenda_id)) then raise exception 'Aplicação não encontrada, ou o seu acesso é só para lançar.'; end if;
  select l.numero into v_num from lancamentos l where l.sanidade_id = p_id and (p_reforco is null or l.sanidade_reforco_id = p_reforco)
     and (coalesce(l.valor_pago, 0) > 0 or exists (select 1 from baixas b where b.lancamento_id = l.id and b.situacao in ('pendente', 'confirmada'))) limit 1;
  if v_num is not null then raise exception 'O título nº % desta aplicação já tem recebimento. Estorne o recebimento antes.', v_num; end if;
  delete from lancamentos where sanidade_id = p_id and (p_reforco is null or sanidade_reforco_id = p_reforco);
end $$;

-- ---------- Informar a propriedade ----------
create or replace function public.sanidade_definir_donos(p json) returns json
language plpgsql security definer set search_path to 'public' as $$
declare s sanidade%rowtype; v_donos json := p->'donos'; x json; v_soma int := 0; v_venc date := nullif(p->>'vencimento', '')::date; v_pes uuid; v_par uuid; v_modo text; v_perc numeric; r json;
begin
  select * into s from sanidade where id = (p->>'id')::uuid for update;
  if not found or not public.acesso_fazenda(s.fazenda_id) then raise exception 'Aplicação não encontrada.'; end if;
  if json_typeof(v_donos) is distinct from 'array' then
    -- lançado sem informar (App de Campo): vale o cadastro dos animais; se o lote é misto e nem todos foram tratados, fica para informar
    v_donos := public.sanidade_donos_de(s.fazenda_id, s.lote_id, s.animal_id);
    if json_array_length(v_donos) = 1 then
      v_donos := json_build_array((v_donos->0)::jsonb || jsonb_build_object('cabecas', s.quantidade_animais));
    elsif (select coalesce(sum((y->>'cabecas')::int), 0) from json_array_elements(v_donos) y) <> s.quantidade_animais then
      return json_build_object('indefinido', true);
    end if;
  end if;
  if json_array_length(v_donos) = 0 then return json_build_object('indefinido', true); end if;
  if v_venc is not null and v_venc < s.data then raise exception 'O vencimento da cobrança não pode ser antes da aplicação.'; end if;
  select coalesce(sum((y->>'cabecas')::int), 0) into v_soma from json_array_elements(v_donos) y;
  if v_soma <> s.quantidade_animais then raise exception 'Propriedade: a soma dá % cabeças e foram tratadas %.', v_soma, s.quantidade_animais; end if;
  if exists (select 1 from sanidade_donos where sanidade_id = s.id) then
    perform public.sanidade_tirar_titulos(s.id, null);
    delete from sanidade_donos where sanidade_id = s.id;
  end if;
  for x in select * from json_array_elements(v_donos) loop
    v_pes := nullif(x->>'pessoa', '')::uuid; v_par := null; v_modo := 'custo'; v_perc := 100;
    if v_pes is not null then
      if not exists (select 1 from pessoas where id = v_pes) then raise exception 'Parceiro não encontrado.'; end if;
      select pr.id into v_par from parcerias pr where pr.pessoa_id = v_pes and pr.fazenda_id = s.fazenda_id and (pr.id = nullif(x->>'parceria', '')::uuid
         or (nullif(x->>'parceria', '') is null and exists (select 1 from animais a where public.animal_parceria(a.id) = pr.id and (a.id = s.animal_id or (s.animal_id is null and a.lote_id = s.lote_id))))) limit 1;
      v_modo := coalesce(nullif(x->>'modo', ''), case when (select perc_dieta_parceiro from parcerias where id = v_par) = 0 then 'custo' else 'cobrar' end);
      if v_modo not in ('cobrar', 'acerto', 'custo') then raise exception 'Informe como cobrar do parceiro.'; end if;
      if v_modo = 'acerto' and v_par is null then raise exception 'Só dá para deixar para o acerto final quando os animais estão numa parceria aberta.'; end if;
      if v_modo = 'cobrar' then v_perc := coalesce(nullif(x->>'perc_cobrar', '')::numeric, (select perc_dieta_parceiro from parcerias where id = v_par and perc_dieta_parceiro > 0), 100); end if;
    end if;
    insert into sanidade_donos (fazenda_id, sanidade_id, pessoa_id, parceria_id, cabecas, modo, perc) values (s.fazenda_id, s.id, v_pes, v_par, (x->>'cabecas')::int, v_modo, v_perc);
  end loop;
  update sanidade set cobranca_vencimento = v_venc where id = s.id and cobranca_vencimento is distinct from v_venc;
  return public.sanidade_cobrar(s.id);
end $$;

-- ---------- Encaixa nas funções que já existem ----------
do $m$
declare d text; n text;
begin
  d := pg_get_functiondef('public.lancar_sanidade(json)'::regprocedure);
  if position('sanidade_definir_donos' in d) = 0 then
    n := replace(d, '''baixas'', v_baixas);', '''baixas'', v_baixas,' || chr(10) || '    ''cobranca'', public.sanidade_definir_donos(json_build_object(''id'', v_id, ''donos'', p->''donos'', ''vencimento'', p->>''vencimento'')));');
    if n = d then raise exception 'lancar_sanidade: trecho nao encontrado'; end if;
    execute n;
  end if;
  d := pg_get_functiondef('public.aplicar_reforco(uuid, date, boolean, numeric)'::regprocedure);
  if position('sanidade_cobrar' in d) = 0 then
    n := replace(d, 'return json_build_object(''baixa'', v_qtd,', 'return json_build_object(''cobranca'', case when p_baixar then public.sanidade_cobrar(s.id) end, ''baixa'', v_qtd,');
    if n = d then raise exception 'aplicar_reforco: trecho nao encontrado'; end if;
    execute n;
  end if;
  d := pg_get_functiondef('public.desfazer_reforco(uuid)'::regprocedure);
  if position('sanidade_tirar_titulos' in d) = 0 then
    n := replace(d, 'delete from estoque_movimentos where sanidade_reforco_id = p_id;', 'perform public.sanidade_tirar_titulos((select i.sanidade_id from sanidade_reforcos r join sanidade_itens i on i.id = r.item_id where r.id = p_id), p_id);' || chr(10) || '  delete from estoque_movimentos where sanidade_reforco_id = p_id;');
    if n = d then raise exception 'desfazer_reforco: trecho nao encontrado'; end if;
    execute n;
  end if;
  d := pg_get_functiondef('public.excluir_sanidade(uuid)'::regprocedure);
  if position('sanidade_tirar_titulos' in d) = 0 then
    n := replace(d, 'delete from estoque_movimentos where sanidade_id = p_id;', 'perform public.sanidade_tirar_titulos(p_id, null);' || chr(10) || '  delete from estoque_movimentos where sanidade_id = p_id;');
    if n = d then raise exception 'excluir_sanidade: trecho nao encontrado'; end if;
    execute n;
  end if;
  d := pg_get_functiondef('public.senha_master_rotas()'::regprocedure);
  if position('sanidade_definir_donos' in d) = 0 then
    n := replace(d, '"animal_peso":', '"sanidade_definir_donos": {"m":"tudo","t":["lancamentos","sanidade_donos"]},' || chr(10) || '    "animal_peso":');
    if n = d then raise exception 'senha_master_rotas: trecho nao encontrado'; end if;
    execute n;
  end if;

  -- Acerto final da parceria: o remédio já cobrado na Sanidade não entra de novo
  d := pg_get_functiondef('public.custo_por_animal(uuid[], date, date)'::regprocedure);
  if position('custo_por_animal_parceria' in d) = 0 then
    n := replace(d, 'public.custo_por_animal(p_animais uuid[], p_de date, p_ate date)', 'public.custo_por_animal_parceria(p_animais uuid[], p_de date, p_ate date, p_parceria uuid)');
    n := replace(n, 'join estoque_movimentos em on em.sanidade_id = s.id', 'join estoque_movimentos em on em.sanidade_id = s.id and not public.sanidade_ja_cobrada(s.id, em.sanidade_reforco_id, p_parceria)');
    if (length(n) - length(replace(n, 'sanidade_ja_cobrada', ''))) / length('sanidade_ja_cobrada') <> 2 or position('p_parceria uuid)' in n) = 0 then raise exception 'custo_por_animal: trecho nao encontrado'; end if;
    execute $f$create or replace function public.sanidade_ja_cobrada(p_sanidade uuid, p_reforco uuid, p_parceria uuid) returns boolean
      language sql stable security definer set search_path to 'public' as $b$
      select p_parceria is not null and (exists (select 1 from lancamentos l join sanidade_donos o on o.id = l.sanidade_dono_id
        where l.sanidade_id = p_sanidade and l.sanidade_reforco_id is not distinct from p_reforco and l.situacao <> 'cancelado' and o.parceria_id = p_parceria)
        or exists (select 1 from sanidade_donos o where o.sanidade_id = p_sanidade and o.parceria_id = p_parceria and o.modo = 'custo')) $b$ $f$;
    execute n;
    execute $f$create or replace function public.custo_por_animal(p_animais uuid[], p_de date, p_ate date)
      returns table(animal_id uuid, dieta_custo numeric, dieta_cobrada numeric, medicamentos numeric, dias_trato integer)
      language sql stable security definer set search_path to 'public' as $b$ select * from public.custo_por_animal_parceria(p_animais, p_de, p_ate, null) $b$ $f$;
  end if;
  d := pg_get_functiondef('public.custo_parceria_animais(uuid, date, date, uuid[])'::regprocedure);
  if position('custo_por_animal_parceria' in d) = 0 then
    n := replace(d, 'public.custo_por_animal(v_an, p_de, p_ate)', 'public.custo_por_animal_parceria(v_an, p_de, p_ate, p_parceria)');
    n := replace(n, 'join sanidade s on s.id = em.sanidade_id where', 'join sanidade s on s.id = em.sanidade_id and not public.sanidade_ja_cobrada(s.id, em.sanidade_reforco_id, p_parceria) where');
    if position('custo_por_animal_parceria' in n) = 0 or position('sanidade_ja_cobrada' in n) = 0 then raise exception 'custo_parceria_animais: trecho nao encontrado'; end if;
    execute n;
  end if;
end $m$;

revoke all on function public.trg_custo_sanidade(), public.sanidade_ja_cobrada(uuid, uuid, uuid), public.custo_por_animal_parceria(uuid[], date, date, uuid), public.custo_por_animal(uuid[], date, date) from public, anon, authenticated;
revoke all on function public.custo_sanidade(uuid, uuid, date), public.conta_sanidade(uuid, uuid, uuid), public.sanidade_donos_de(uuid, uuid, uuid), public.sanidade_cobrar(uuid), public.sanidade_tirar_titulos(uuid, uuid), public.sanidade_definir_donos(json) from public, anon;
grant execute on function public.custo_sanidade(uuid, uuid, date), public.conta_sanidade(uuid, uuid, uuid), public.sanidade_donos_de(uuid, uuid, uuid), public.sanidade_cobrar(uuid), public.sanidade_tirar_titulos(uuid, uuid), public.sanidade_definir_donos(json) to authenticated;

select 'V290 ok | aplicações: ' || (select count(*) from public.sanidade) || ' | sem propriedade informada: ' || (select count(*) from public.sanidade s where not exists (select 1 from public.sanidade_donos d where d.sanidade_id = s.id)) as conferencia;
