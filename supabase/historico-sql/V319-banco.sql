-- V319 – Juros de financiamentos e empréstimos pelo mês de competência.
-- Não apaga nem altera dados lançados (só cria a conta e muda o cálculo dos relatórios). Pode rodar mais de uma vez.
insert into public.plano_contas (codigo, nome, tipo, natureza, analitica, ativa, conta_pai_id)
select '2.01.04.060', 'Juros a Pagar de Financiamentos e Empréstimos', 'passivo', 'credora', true, true, p.id from public.plano_contas p
 where p.codigo = '2.01.04' and not exists (select 1 from public.plano_contas where codigo = '2.01.04.060');

/*
  Juros (e variação monetária) de cada parcela, repartidos pelos dias do período dela e lançados no fim de cada mês
  (no mês do vencimento, no próprio vencimento). O mês em que o sistema começa é cortado na véspera do início.
  Período: do vencimento anterior até o dela. Na primeira: desde a contratação ou, com carência ou contrato já em andamento,
  desde um período antes. Os juros da carência que vêm diluídos nas parcelas contam no tempo da carência.
*/
create or replace function public.juros_competencia(p_de date, p_ate date)
returns table(data date, lancamento_id uuid, financiamento_id uuid, valor numeric)
language sql stable set search_path to 'public' as $f$
  with ini as materialized (select inicio_sistema() as d),
  p as (
    select fp.id, fp.lancamento_id, fp.financiamento_id, fp.vencimento, fp.principal, fp.juros + coalesce(fp.vm, 0) as j,
      f.data_liberacao as lib, f.juros_carencia as jc, f.parcelas_qtd as n, f.taxa_anual, f.juros_tipo, f.valor_liberado, f.carencia_cota,
      (coalesce(f.pago_principal, 0) > 0 or coalesce(f.pago_juros, 0) > 0) as antigo, f.sistema,
      lag(fp.vencimento) over w as anterior, first_value(fp.vencimento) over w as v1,
      case f.periodicidade when 'mensal' then interval '1 month' when 'bimestral' then interval '2 months' when 'trimestral' then interval '3 months'
        when 'semestral' then interval '6 months' when 'anual' then interval '1 year' else make_interval(days => f.periodicidade_dias) end as per
    from financiamento_parcelas fp join financiamentos f on f.id = fp.financiamento_id
    window w as (partition by fp.financiamento_id order by fp.vencimento, fp.numero)
  ),
  q as (
    select p.*,
      case when p.antigo or p.jc in ('pagos', 'fixos') and p.sistema <> 'unico' or p.jc = 'capitalizados' and p.sistema <> 'unico' and p.n > 1
           then greatest(p.lib, (p.v1 - p.per)::date) else p.lib end as i1
    from p
  ),
  c as (
    select q.*, coalesce(q.anterior, q.i1) as i,
      -- parte da carência diluída nesta parcela
      case when q.principal <= 0 or q.antigo or q.i1 - q.lib <= 5 then 0
           when q.jc = 'fixos' then least(q.j, coalesce(q.carencia_cota, 0))
           when q.jc = 'capitalizados' and q.sistema <> 'unico' and q.n > 1 then least(q.j, round(q.valor_liberado / q.n *
             case when q.juros_tipo = 'composto' then power(1 + q.taxa_anual / 100, (q.i1 - q.lib) / 360.0) - 1 else q.taxa_anual / 100 * (q.i1 - q.lib) / 360.0 end, 2))
           else 0 end as car
    from q where q.j <> 0
  ),
  partes as (
    select c.id, 1 as k, c.lancamento_id, c.financiamento_id, least(c.i, c.vencimento - 1) as de, c.vencimento as ate, c.j - c.car as v from c where c.j - c.car <> 0
    union all
    select c.id, 2, c.lancamento_id, c.financiamento_id, c.lib, c.i1, c.car from c where c.car <> 0
  ),
  cortes as (
    select x.*, d.dt, round(x.v * (d.dt - x.de) / (x.ate - x.de), 2) as acum
    from partes x cross join lateral (
      select x.ate as dt
      union select (g + interval '1 month' - interval '1 day')::date
              from generate_series(date_trunc('month', x.de), date_trunc('month', x.ate), interval '1 month') g
             where (g + interval '1 month' - interval '1 day')::date > x.de and (g + interval '1 month' - interval '1 day')::date < x.ate
      union select ini.d - 1 from ini where ini.d - 1 > x.de and ini.d - 1 < x.ate
    ) d
  ),
  meses as (
    select k.dt, k.lancamento_id, k.financiamento_id, k.acum - coalesce(lag(k.acum) over (partition by k.id, k.k order by k.dt), 0) as v from cortes k
  )
  select m.dt, m.lancamento_id, m.financiamento_id, sum(m.v)
  from meses m join lancamentos l on l.id = m.lancamento_id and l.situacao <> 'cancelado'
  where m.dt between p_de and p_ate
  group by 1, 2, 3 having sum(m.v) <> 0
$f$;
grant execute on function public.juros_competencia(date, date) to authenticated;
revoke execute on function public.juros_competencia(date, date) from anon, public;

create or replace function pg_temp.troca(d text, a text, b text) returns text language plpgsql as $f$
declare n int := (length(d) - length(replace(d, a, ''))) / length(a);
begin
  if n <> 1 then raise exception 'V319: esperava 1 vez, achei %: %', n, a; end if;
  return replace(d, a, b);
end $f$;

do $$
declare d text;
begin
  -- resultado: os juros saem da data do contrato e entram no fim de cada mês (o de antes do início do sistema fica no Patrimônio Líquido)
  d := pg_get_functiondef('public.movimentos_resultado'::regproc);
  if position('juros_competencia' in d) = 0 then
    d := pg_temp.troca(d, $x$(r.conta_contabil_id, round(r.valor * (1 - r.fj), 2), ''::text),
      (public.conta_do_tipo('juros', r.fazenda_id), r.valor - round(r.valor * (1 - r.fj), 2), ' (juros e variação monetária)')$x$,
      $x$(r.conta_contabil_id, round(r.valor * (1 - r.fj), 2), ''::text)$x$);
    d := pg_temp.troca(d, $x$and r.data_emissao between p_de and p_ate and x.v <> 0
    union all$x$, $x$and r.data_emissao between p_de and p_ate and x.v <> 0
    union all
    select j.data, public.conta_do_tipo('juros', r.fazenda_id), -j.valor, 'titulo', r.id, r.doc, -- V319
      coalesce(r.descricao, '') || ' (juros de ' || to_char(j.data, 'MM/YYYY') || ')', r.pes, r.cen
    from public.juros_competencia(p_de, p_ate) j join rotulo r on r.id = j.lancamento_id
    where j.data >= coalesce(public.inicio_sistema(), '1900-01-01'::date)
    union all$x$);
    execute d;
  end if;

  -- razão patrimonial: Juros a Pagar sobe com a competência e baixa com o pagamento da parcela
  d := pg_get_functiondef('public.eventos_patrimonial'::regproc);
  if position('juros_competencia' in d) = 0 then
    d := pg_temp.troca(d, $x$    select cf.data, '1.06.01.011', cf.valor,$x$, $x$    select j.data, '2.01.04.060', -j.valor, 'financiamento', j.financiamento_id, j.financiamento_id, t.doc, -- V319
      'Juros de ' || to_char(j.data, 'MM/YYYY') || case when j.data < inicio_sistema() then ' (antes do início do sistema)' else '' end, t.pes
    from public.juros_competencia('1900-01-01', p_ate) j join tit t on t.id = j.lancamento_id
    union all
    select b.data, '2.01.04.060', round(b.valor_principal * (fp.juros + coalesce(fp.vm, 0)) / (fp.principal + fp.juros + coalesce(fp.vm, 0)), 2),
      'financiamento', fp.financiamento_id, fp.financiamento_id, t.doc, 'Pagamento dos juros da parcela', t.pes
    from bx b join financiamento_parcelas fp on fp.lancamento_id = b.lancamento_id join tit t on t.id = b.lancamento_id
    where fp.juros + coalesce(fp.vm, 0) <> 0 and fp.principal + fp.juros + coalesce(fp.vm, 0) > 0
    union all
    select cf.data, '1.06.01.011', cf.valor,$x$);
    execute d;
  end if;

  -- balancete patrimonial
  d := pg_get_functiondef('public.balancete_patrimonial_rls'::regproc);
  if position('juros_competencia' in d) = 0 then
    d := pg_temp.troca(d, $x$    union all
    select '2.03.90.001', -coalesce((select sum(ap.resultado)$x$, $x$    union all
    select '2.01.04.060', -coalesce(sum(j.valor), 0) from public.juros_competencia('1900-01-01', p_ate) j -- V319
    union all
    select '2.01.04.060', coalesce(sum(round(b.valor_principal * (fp.juros + coalesce(fp.vm, 0)) / (fp.principal + fp.juros + coalesce(fp.vm, 0)), 2)), 0)
    from baixas b join tit t on t.id = b.lancamento_id join financiamento_parcelas fp on fp.lancamento_id = t.id
    where b.situacao = 'confirmada' and b.data <= p_ate and fp.principal + fp.juros + coalesce(fp.vm, 0) > 0
    union all
    select '2.03.90.001', -coalesce((select sum(ap.resultado)$x$);
    execute d;
  end if;

  -- exportação para a contabilidade
  d := replace(pg_get_functiondef('public.exportar_contabilidade'::regproc), E'\r', '');
  if position('juros_competencia' in d) = 0 then
    d := pg_temp.troca(d, $x$(t.conta_contabil_id, round(t.valor * (1 - t.fracao_juros), 2), ''::text),
      (public.conta_do_tipo('juros', t.fazenda_id), t.valor - round(t.valor * (1 - t.fracao_juros), 2), ' (juros e variação monetária)')$x$,
      $x$(t.conta_contabil_id, round(t.valor * (1 - t.fracao_juros), 2), ''::text)$x$);
    d := pg_temp.troca(d, $x$    where t.data_emissao between p_de and p_ate and x.valor > 0
$x$, $x$    where t.data_emissao between p_de and p_ate and x.valor > 0
    union all -- V319: juros de financiamentos e empréstimos no mês de competência
    select t.id, t.fazenda_id, t.tipo, t.numero, t.parcela, t.total_parcelas, t.descricao, t.documento, t.valor, t.data_emissao, t.data_vencimento, t.conta_contabil_id,
      t.pessoa, t.cpf_cnpj, t.fazenda, t.origem, t.centro, t.fracao_juros,
      case when j.data < (select inicio from pl) then 'Saldo de abertura' else 'Lançado' end::text, j.data, null::text, public.conta_do_tipo('juros', t.fazenda_id), j.valor,
      ' (juros de ' || to_char(j.data, 'MM/YYYY') || ')'
    from public.juros_competencia(p_de, p_ate) j join t on t.id = j.lancamento_id
$x$);
    execute d;
  end if;
end $$;

-- confere: tudo tem de bater, senão nada é aplicado
do $$
declare v_ate date; a numeric; p numeric; dif int; r numeric; j numeric;
begin
  foreach v_ate in array array['2026-10-06', '2026-11-30', '2026-12-31', '2027-12-31']::date[] loop
    select max(valor) filter (where codigo = '1'), max(valor) filter (where codigo = '2') into a, p from balancete_patrimonial_rls(v_ate);
    if abs(a - p) > 0.01 then raise exception 'V319: ativo % e passivo % em %', a, p, v_ate; end if;
    select count(*) into dif from (
      select codigo, sum(case when codigo like '1.%' then valor else -valor end) v from eventos_patrimonial(v_ate) where codigo not like '2.03%' group by 1) e
      full join (select codigo, valor from balancete_patrimonial_rls(v_ate) where grau = 4 and codigo not like '2.03%') b using (codigo)
      where abs(coalesce(e.v, 0) - coalesce(b.valor, 0)) > 0.05;
    if dif > 0 then raise exception 'V319: razão e balancete diferem em % contas em %', dif, v_ate; end if;
  end loop;
  select sum(valor) into r from movimentos_resultado(array['4'], '1900-01-01', '2026-12-31') where historico like '%(juros de %';
  select sum(valor) into j from juros_competencia('2026-10-07', '2026-12-31');
  if r is distinct from j then raise exception 'V319: resultado % e juros %', r, j; end if;
end $$;

select 'V319 ok | juros de out a dez/2026: ' || coalesce(sum(valor), 0) || ' | conta: ' || (select count(*) from plano_contas where codigo = '2.01.04.060') as conferencia from public.juros_competencia('2026-10-07', '2026-12-31');
