-- V286 (parte 3): o gado comprado entra no Ativo (1.01.03.008) e sai pelo custo médio por cabeça da fazenda que vendeu.
-- Títulos lançados direto em gado, rebanho reprodutor e consórcio também aparecem no Ativo.

-- valor por cabeça do rebanho que já existia (informado pelo Produtor); sem ele, o rebanho inicial entra com custo zero
create table if not exists public.gado_custo_inicial (
  fazenda_id uuid primary key references public.fazendas(id) on delete cascade,
  valor_cabeca numeric(14,2) not null check (valor_cabeca >= 0),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
alter table public.gado_custo_inicial enable row level security;
drop policy if exists gado_custo_inicial_select on public.gado_custo_inicial;
create policy gado_custo_inicial_select on public.gado_custo_inicial for select to authenticated using (public.acesso_fazenda(fazenda_id));

create or replace function public.custo_gado(p_ate date)
returns table(data date, fazenda_id uuid, tipo text, origem text, origem_id uuid, documento text, historico text, pessoa text, cabecas numeric, valor numeric)
language plpgsql stable set search_path to 'public' as $f$
#variable_conflict use_column
declare r record; v_faz uuid; v_cab numeric := 0; v_pool numeric := 0; v_custo numeric;
begin
  for r in
    with razao as (
      select e.fazenda_id as faz, e.data as d, e.tipo as t, m.venda_id as ven, e.created_at as em,
        coalesce((select sum(nullif(q.v, '')::numeric) from jsonb_each_text(e.quantidades) q(k, v)), 0) as q
      from estoque_fiscal_lanc e left join movimentacoes m on m.id = e.movimentacao_id
      where e.dono = 'proprio' and e.tipo not in ('evolucao', 'comunicacao') and e.data <= p_ate
    ),
    ini as (select faz, min(d) as d, sum(q) as q from razao where t = 'inicial' group by faz)
    select c.fazenda_id as faz, c.data as d, 1 as ord, c.created_at as em, 'compra'::text as t, 0::numeric as q, c.valor_total as v, c.id as oid,
        'Compra nº ' || c.numero as doc, 'Gado comprado: ' || coalesce(c.cabecas::text, '?') || ' cab.' as hist,
        (select p.nome from pessoas p where p.id = c.pessoa_id) as pes, c.cabecas::numeric as cab
      from compras c
      where c.tipo = 'animais' and c.situacao <> 'cancelada' and c.data <= p_ate
        and not exists (select 1 from ini i join gado_custo_inicial g on g.fazenda_id = i.faz where i.faz = c.fazenda_id and c.data < i.d)
    union all
    select i.faz, i.d, 1, null, 'inicial', 0, round(i.q * g.valor_cabeca, 2), i.faz, 'Estoque inicial', 'Rebanho inicial: ' || i.q || ' cab.', null, i.q
      from ini i join gado_custo_inicial g on g.fazenda_id = i.faz where i.q > 0 and g.valor_cabeca > 0
    union all
    select z.faz, z.d, case when z.t = 'inicial' then 0 when z.q >= 0 then 2 else 3 end, z.em, z.t, z.q, 0, z.ven,
        'Venda nº ' || coalesce((select ve.numero::text from vendas ve where ve.id = z.ven), ''), null,
        (select p.nome from vendas ve join pessoas p on p.id = ve.pessoa_id where ve.id = z.ven), abs(z.q)
      from razao z where z.q <> 0
    order by 1, 2, 3, 4
  loop
    if r.faz is distinct from v_faz then v_faz := r.faz; v_cab := 0; v_pool := 0; end if;
    if r.v <> 0 then
      v_pool := v_pool + r.v;
      return query select r.d, r.faz, r.t, case when r.t = 'compra' then 'compra' else 'estoque' end, r.oid, r.doc, r.hist, r.pes, r.cab, r.v;
    elsif r.q > 0 then
      v_cab := v_cab + r.q;
    elsif r.oid is not null or r.t = 'morte' then
      v_custo := case when v_cab <= 0 or -r.q >= v_cab then v_pool else round(v_pool / v_cab * -r.q, 2) end;
      v_cab := greatest(v_cab + r.q, 0);
      v_pool := v_pool - v_custo;
      if v_custo <> 0 then
        return query select r.d, r.faz, case when r.oid is not null then 'venda' else 'morte' end, case when r.oid is not null then 'venda' else 'estoque' end,
          coalesce(r.oid, r.faz), case when r.oid is not null then r.doc else 'Morte' end,
          'Custo médio do gado: ' || r.cab || ' cab.', r.pes, r.cab, -v_custo;
      end if;
    else
      v_cab := greatest(v_cab + r.q, 0);
    end if;
  end loop;
end $f$;

do $m$
declare d text; n text; a text;
begin
  -- resultado: custo do gado vendido (4.NN.02.001) e perdas por morte (4.NN.50.002)
  d := pg_get_functiondef('public.movimentos_resultado(text[],date,date,text)'::regprocedure);
  if d not like '%custo_gado%' then
    a := '    union all' || chr(10) || '    select d.data, d.conta_id, -d.valor, ''depreciacao''';
    n := replace(d, a, $r$    union all
    select g.data, public.conta_na_unidade((select p.id from plano_contas p where p.codigo = case when g.tipo = 'morte' then '4.01.50.002' else '4.01.02.001' end), g.fazenda_id),
      g.valor, g.origem, g.origem_id, g.documento, g.historico, g.pessoa, 'Pecuária'
    from public.custo_gado(p_ate) g
    where g.valor < 0 and g.data between p_de and p_ate
$r$ || a);
    if n = d then raise exception 'movimentos_resultado: trecho nao encontrado'; end if;
    execute n;
  end if;

  d := pg_get_functiondef('public.eventos_patrimonial(date)'::regprocedure);
  if d not like '%custo_gado%' then
    a := '    union all' || chr(10) || '    select em.data,' || chr(10) || '      case when lower(i.categoria) = ''defensivo''';
    n := replace(d, a, $r$    union all
    select g.data, '1.01.03.008', g.valor, g.origem, g.origem_id, g.origem_id, g.documento, g.historico, g.pessoa
    from public.custo_gado(p_ate) g
    union all
    select t.data_emissao, t.conta_cod, t.valor, 'titulo', t.id, t.grp, t.doc, 'Lançamento' || coalesce(': ' || nullif(t.descricao, ''), ''), t.pes
    from tit t
    where t.tipo = 'pagar' and t.conta_cod in ('1.01.03.008', '1.06.01.010', '1.01.02.053')
      and not exists (select 1 from compras c where c.id = t.compra_id and c.tipo = 'animais')
      and not exists (select 1 from imobilizados im where im.compra_id = t.compra_id)
$r$ || a);
    if n = d then raise exception 'eventos_patrimonial: trecho nao encontrado'; end if;
    execute n;
  end if;

  d := pg_get_functiondef('public.balancete_patrimonial_rls(date)'::regprocedure);
  if d not like '%custo_gado%' then
    a := '    union all' || chr(10) || '    select ''2.01.01.003'', -t.aberto';
    n := replace(d, a, $r$    union all
    select '1.01.03.008', g.valor from public.custo_gado(p_ate) g
    union all
    select t.conta_cod, t.valor from tit t
    where t.tipo = 'pagar' and t.conta_cod in ('1.01.03.008', '1.06.01.010', '1.01.02.053')
      and not exists (select 1 from compras c where c.id = t.compra_id and c.tipo = 'animais')
      and not exists (select 1 from imobilizados im where im.compra_id = t.compra_id)
$r$ || a);
    if n = d then raise exception 'balancete_patrimonial_rls: trecho nao encontrado'; end if;
    execute n;
  end if;
end $m$;

select 'V286-3 ok | gado no Ativo: ' || coalesce(sum(valor), 0) as conferencia from public.custo_gado(current_date);
