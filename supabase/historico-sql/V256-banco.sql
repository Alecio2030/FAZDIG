-- V256: várias GTAs na mesma venda de gado (um carro = uma GTA), cada uma com as quantidades por sexo e faixa de idade.
-- Regra: na mesma NF só vão GTAs para o mesmo comprador (CPF/CNPJ) e a mesma fazenda dele (Inscrição);
-- a venda já é de um cliente e de uma fazenda dele, e a NF só junta vendas do mesmo cliente e da mesma fazenda.
-- Não apaga nem altera dados; pode rodar mais de uma vez.

create table if not exists public.venda_gtas (
  id uuid primary key default gen_random_uuid(),
  venda_id uuid not null references public.vendas(id) on delete cascade,
  fazenda_id uuid not null references public.fazendas(id) on delete cascade,
  ordem integer not null default 1,
  numero text not null,
  serie text,
  uf text,
  quantidades jsonb not null default '{}'::jsonb,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
-- foto da GTA (só em venda com NF) e foto da NF emitida fora do sistema
alter table public.venda_gtas add column if not exists arquivo text;
alter table public.vendas add column if not exists foto_nf text;
create index if not exists venda_gtas_venda_idx on public.venda_gtas (venda_id, ordem);
alter table public.venda_gtas enable row level security;
drop policy if exists venda_gtas_ler on public.venda_gtas;
create policy venda_gtas_ler on public.venda_gtas for select using (public.acesso_fazenda(fazenda_id));
-- gravação só pelas funções abaixo (security definer)

-- as GTAs que as vendas já tinham (uma por venda) entram na lista com todo o gado da venda
insert into public.venda_gtas (venda_id, fazenda_id, ordem, numero, serie, uf, quantidades, created_by)
select v.id, v.fazenda_id, 1, v.gta_numero, v.gta_serie, v.gta_uf, public.venda_chaves_gado(v.id), v.created_by
  from public.vendas v
 where v.tipo = 'animais' and nullif(trim(v.gta_numero), '') is not null
   and not exists (select 1 from public.venda_gtas g where g.venda_id = v.id);

/** Rótulo curto de uma faixa (M13 → "machos 13 a 24 meses"). */
create or replace function public.rotulo_chave_gado(p_chave text)
returns text language sql stable set search_path = public as $$
  select case when left(p_chave, 1) = 'M' then 'machos ' else 'fêmeas ' end || coalesce(
    (select rotulo from faixas_idade where trim(sexo) || de::text = p_chave limit 1), substr(p_chave, 2));
$$;

/** Diferença entre o gado das GTAs e o gado das vendas, por faixa (null = confere). */
create or replace function public.gtas_conferencia(p_vendas uuid[])
returns text language plpgsql stable security definer set search_path = public as $$
declare v_venda jsonb := '{}'; v_gta jsonb := '{}'; x record; v_dif text[] := '{}'; v_id uuid;
begin
  foreach v_id in array p_vendas loop
    select coalesce(jsonb_object_agg(key, t), '{}') into v_venda from (
      select key, sum((value #>> '{}')::int) t from (select * from jsonb_each(v_venda) union all select * from jsonb_each(public.venda_chaves_gado(v_id))) z group by key) y;
  end loop;
  select coalesce(jsonb_object_agg(key, t), '{}') into v_gta from (
    select k.key, sum((k.value #>> '{}')::int) t from venda_gtas g cross join lateral jsonb_each(g.quantidades) k
     where g.venda_id = any (p_vendas) group by k.key) y;
  if v_venda = '{}'::jsonb then return null; end if;
  for x in select key, coalesce((v_venda ->> key)::int, 0) as venda, coalesce((v_gta ->> key)::int, 0) as gta
             from (select jsonb_object_keys(v_venda) key union select jsonb_object_keys(v_gta)) k order by 1 loop
    if x.venda <> x.gta then
      v_dif := v_dif || format('%s: venda %s, GTAs %s', public.rotulo_chave_gado(x.key), x.venda, x.gta);
    end if;
  end loop;
  return case when cardinality(v_dif) = 0 then null else array_to_string(v_dif, '; ') end;
end $$;

/** A venda tem NF: nº da NF emitida fora do sistema ou NF-e autorizada por aqui. */
create or replace function public.venda_tem_nf(p_venda uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from vendas where id = p_venda and nullif(trim(numero_documento), '') is not null)
      or exists (select 1 from nfe_notas n where n.situacao = 'autorizada'
                   and (n.venda_id = p_venda or n.id in (select nota_id from nfe_nota_vendas where venda_id = p_venda)));
$$;

/** Foto da NF emitida fora do sistema (só com o nº da NF na venda). */
create or replace function public.venda_foto_nf(p_venda uuid, p_arquivo text)
returns void language plpgsql security definer set search_path = public as $$
declare v record;
begin
  select id, fazenda_id, numero_documento into v from vendas where id = p_venda;
  if not found or not public.acesso_fazenda(v.fazenda_id) then raise exception 'Venda não encontrada.'; end if;
  if nullif(trim(v.numero_documento), '') is null and nullif(trim(p_arquivo), '') is not null then
    raise exception 'Informe primeiro o nº da NF da venda.';
  end if;
  update vendas set foto_nf = nullif(trim(p_arquivo), '') where id = p_venda;
end $$;

/** Grava a lista de GTAs da venda (substitui a anterior). p_gtas: [{numero, serie, uf, quantidades:{M13: 10, ...}}]. */
create or replace function public.salvar_gtas_venda(p_venda uuid, p_gtas jsonb)
returns json language plpgsql security definer set search_path = public as $$
declare v record; g jsonb; i int := 0; v_num text; v_chaves jsonb; v_q jsonb; v_tot int; v_vistos text[] := '{}'; v_k text;
begin
  select id, fazenda_id, tipo, numero into v from vendas where id = p_venda;
  if not found or not public.acesso_fazenda(v.fazenda_id) then raise exception 'Venda não encontrada.'; end if;
  if v.tipo <> 'animais' then raise exception 'A GTA é só da venda de gado.'; end if;
  if exists (select 1 from nfe_notas n where n.situacao = 'autorizada' and n.ambiente = 1
               and (n.venda_id = p_venda or n.id in (select nota_id from nfe_nota_vendas where venda_id = p_venda))) then
    raise exception 'A venda nº % já tem NF-e autorizada: as GTAs dela não mudam mais.', v.numero;
  end if;
  v_chaves := public.venda_chaves_gado(p_venda);
  delete from venda_gtas where venda_id = p_venda;
  for g in select * from jsonb_array_elements(coalesce(p_gtas, '[]'::jsonb)) loop
    i := i + 1;
    v_num := nullif(upper(regexp_replace(coalesce(g->>'numero', ''), '[^0-9A-Za-z-]', '', 'g')), '');
    if v_num is null then raise exception 'GTA %: informe o número.', i; end if;
    v_k := v_num || '|' || upper(coalesce(trim(g->>'serie'), '')) || '|' || upper(coalesce(trim(g->>'uf'), ''));
    if v_k = any (v_vistos) then raise exception 'A GTA nº % está repetida na venda.', v_num; end if;
    v_vistos := v_vistos || v_k;
    select coalesce(jsonb_object_agg(key, (value #>> '{}')::int), '{}') into v_q
      from jsonb_each(coalesce(g->'quantidades', '{}'::jsonb)) where coalesce((value #>> '{}')::numeric, 0) > 0;
    -- uma GTA só, sem quantidades: leva todo o gado da venda
    if v_q = '{}'::jsonb and jsonb_array_length(p_gtas) = 1 then v_q := coalesce(v_chaves, '{}'); end if;
    select coalesce(sum((value #>> '{}')::int), 0) into v_tot from jsonb_each(v_q);
    if v_tot <= 0 then raise exception 'GTA nº %: informe quantos animais vão nela, por sexo e idade.', v_num; end if;
    -- a foto da GTA só vale em venda com NF
    if nullif(trim(g->>'arquivo'), '') is not null and not public.venda_tem_nf(p_venda) then
      raise exception 'GTA nº %: a foto da GTA só entra em venda com NF. Informe a NF da venda primeiro.', v_num;
    end if;
    insert into venda_gtas (venda_id, fazenda_id, ordem, numero, serie, uf, quantidades, arquivo)
    values (p_venda, v.fazenda_id, i, v_num, nullif(upper(trim(g->>'serie')), ''), nullif(upper(trim(g->>'uf')), ''), v_q, nullif(trim(g->>'arquivo'), ''));
  end loop;
  -- a 1ª GTA continua nos campos da venda (estoque de gado, consultas e telas antigas)
  update vendas s set gta_numero = g1.numero, gta_serie = g1.serie, gta_uf = coalesce(g1.uf, s.gta_uf)
    from (select numero, serie, uf from venda_gtas where venda_id = p_venda order by ordem limit 1) g1 where s.id = p_venda;
  if i = 0 then update vendas set gta_numero = null, gta_serie = null where id = p_venda; end if;
  return json_build_object('gtas', i, 'diferenca', case when i > 0 then public.gtas_conferencia(array[p_venda]) end);
end $$;

-- informar uma GTA só (telas antigas e NF-e de venda com uma GTA)
create or replace function public.informar_gta_venda(p_venda uuid, p_numero text, p_serie text default null, p_uf text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v record; v_n int;
begin
  select id, fazenda_id, tipo into v from vendas where id = p_venda;
  if not found or not public.acesso_fazenda(v.fazenda_id) then raise exception 'Venda não encontrada.'; end if;
  if v.tipo <> 'animais' then raise exception 'A GTA é só da venda de gado.'; end if;
  if nullif(trim(p_numero), '') is null then raise exception 'Informe o número da GTA.'; end if;
  select count(*) into v_n from venda_gtas where venda_id = p_venda;
  if v_n > 1 then
    if exists (select 1 from venda_gtas where venda_id = p_venda and numero = upper(trim(p_numero))) then return; end if;
    raise exception 'A venda tem % GTAs: corrija na consulta da venda.', v_n;
  end if;
  perform public.salvar_gtas_venda(p_venda, jsonb_build_array(jsonb_build_object('numero', p_numero, 'serie', p_serie, 'uf', p_uf,
    'quantidades', coalesce((select quantidades from venda_gtas where venda_id = p_venda limit 1), '{}'::jsonb),
    'arquivo', (select arquivo from venda_gtas where venda_id = p_venda limit 1))));
end $$;

-- GTA emitida (Mais › GTA) ligada a uma venda: tem de ser para o comprador da venda e a fazenda dele, e entra na lista
create or replace function public.gta_na_venda()
returns trigger language plpgsql security definer set search_path = public as $$
declare m text[]; v record; v_num text; v_serie text; v_uf text; v_doc text; v_cod text;
begin
  if new.venda_id is not null and new.situacao = 'emitida' and new.numero is not null then
    select s.id, s.fazenda_id, s.numero, regexp_replace(coalesce(p.cpf_cnpj, ''), '\D', '', 'g') doc,
           regexp_replace(coalesce(f.inscricao_sanitaria, ''), '\D', '', 'g') cod
      into v from vendas s left join pessoas p on p.id = s.pessoa_id left join pessoas_faturamento f on f.id = s.pessoa_faturamento_id
     where s.id = new.venda_id;
    v_doc := regexp_replace(coalesce(new.destino->>'doc', ''), '\D', '', 'g');
    v_cod := regexp_replace(coalesce(new.destino->>'codigo', ''), '\D', '', 'g');
    if v_doc <> '' and v.doc <> '' and v_doc <> v.doc then
      raise exception 'A GTA % é para outro CPF/CNPJ: na venda nº % (e na NF dela) só entram GTAs para o comprador da venda.', new.numero, v.numero;
    end if;
    if v_cod <> '' and v.cod <> '' and v_cod <> v.cod then
      raise exception 'A GTA % é para outra fazenda (Código do Estabelecimento diferente): na venda nº % só entram GTAs para a fazenda do comprador da venda.', new.numero, v.numero;
    end if;
    m := regexp_match(upper(trim(new.numero)), '^([A-Z]{2})\s*([0-9]+)\s*([A-Z0-9]*)$');
    if m is not null then v_uf := m[1]; v_num := m[2]; v_serie := nullif(m[3], '');
    else v_num := upper(regexp_replace(new.numero, '[^0-9A-Za-z-]', '', 'g')); end if;
    if not exists (select 1 from venda_gtas where venda_id = new.venda_id and numero = v_num) then
      insert into venda_gtas (venda_id, fazenda_id, ordem, numero, serie, uf, quantidades, arquivo)
      values (new.venda_id, v.fazenda_id, coalesce((select max(ordem) from venda_gtas where venda_id = new.venda_id), 0) + 1,
              v_num, v_serie, v_uf, coalesce(new.quantidades, '{}'::jsonb), case when public.venda_tem_nf(new.venda_id) then new.arquivo end);
    end if;
    update vendas set gta_numero = v_num, gta_serie = v_serie, gta_uf = coalesce(v_uf, gta_uf)
     where id = new.venda_id and nullif(trim(gta_numero), '') is null;
  end if;
  new.updated_at := now();
  return new;
end $$;

grant execute on function public.salvar_gtas_venda(uuid, jsonb) to authenticated;
grant execute on function public.venda_tem_nf(uuid) to authenticated;
grant execute on function public.venda_foto_nf(uuid, text) to authenticated;
grant execute on function public.gtas_conferencia(uuid[]) to authenticated;
grant execute on function public.venda_chaves_gado(uuid) to authenticated;

select 'V256 ok | venda_gtas: ' || (select count(*) from public.venda_gtas) || ' GTAs em ' || (select count(distinct venda_id) from public.venda_gtas) || ' vendas' as conferencia;
