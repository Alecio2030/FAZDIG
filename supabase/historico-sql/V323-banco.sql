-- V323 – Compra financiada: os juros são sempre despesa (Despesas Financeiras), no mês de competência, e nunca custo do bem
-- ou dos produtos. A parte de juros de cada parcela fica em lancamentos.juros_financ.
-- Não apaga nem altera dados lançados. Pode rodar mais de uma vez.
alter table public.lancamentos add column if not exists juros_financ numeric;
comment on column public.lancamentos.juros_financ is 'V323: juros embutidos na parcela de compra financiada (nulo = não é parcela de financiadora)';

-- Juros de cada parcela, na ordem em que vieram: taxa única que zera o valor financiado, contada pelos dias.
create or replace function public.juros_parcelas(p_parcelas jsonb, p_data date, p_financiado numeric) returns numeric[]
language plpgsql immutable set search_path to 'public' as $f$
declare v numeric[]; v_juros numeric; lo float8 := 0; hi float8 := 10; m float8; s float8; k int; x record; v_saldo numeric; v_pend numeric := 0; v_ant date := p_data; v_ac numeric; v_j numeric; v_soma numeric := 0; v_n int; v_c int := 0;
begin
  select array_agg(case when coalesce((e->>'entrada')::boolean, false) then null else 0::numeric end order by o),
         sum((e->>'valor')::numeric) filter (where not coalesce((e->>'entrada')::boolean, false)) - p_financiado,
         count(*) filter (where not coalesce((e->>'entrada')::boolean, false))
    into v, v_juros, v_n from jsonb_array_elements(p_parcelas) with ordinality t(e, o);
  if coalesce(v_juros, 0) <= 0.009 then return v; end if;
  if p_financiado <= 0 then raise exception 'O valor financiado precisa ser maior que zero.'; end if;
  for k in 1..80 loop
    m := (lo + hi) / 2;
    select sum((e->>'valor')::float8 / power(1 + m, greatest((e->>'vencimento')::date - p_data, 0) / 30.0)) into s
      from jsonb_array_elements(p_parcelas) e where not coalesce((e->>'entrada')::boolean, false);
    if s > p_financiado then lo := m; else hi := m; end if;
  end loop;
  if m > 9.99 then raise exception 'Os juros não fecham com as datas: confira os vencimentos e os valores das parcelas do financiamento.'; end if;
  v_saldo := p_financiado;
  for x in select o::int as o, (e->>'vencimento')::date as venc, (e->>'valor')::numeric as valor from jsonb_array_elements(p_parcelas) with ordinality t(e, o)
            where not coalesce((e->>'entrada')::boolean, false) order by 2, 1 loop
    v_c := v_c + 1;
    v_ac := round((v_saldo::float8 * (power(1 + m, greatest(x.venc - v_ant, 0) / 30.0) - 1))::numeric, 2);
    v_pend := v_pend + v_ac;
    v_j := case when v_c = v_n then v_juros - v_soma else least(x.valor, v_pend) end;
    v[x.o] := v_j; v_soma := v_soma + v_j; v_pend := v_pend - v_j;
    v_saldo := v_saldo + v_ac - x.valor;
    v_ant := greatest(x.venc, v_ant);
  end loop;
  return v;
end $f$;

create or replace function pg_temp.troca(d text, a text, b text) returns text language plpgsql as $f$
declare n int := (length(d) - length(replace(d, a, ''))) / length(a);
begin
  if n <> 1 then raise exception 'V323: esperava 1 vez, achei %: %', n, a; end if;
  return replace(d, a, b);
end $f$;

do $$
declare d text;
begin
  -- gravação
  d := pg_get_functiondef('public.salvar_compra'::regproc);
  if position('juros_financ' in d) = 0 then
    d := pg_temp.troca(d, $x$v_transp uuid[]; v_f uuid;$x$, $x$v_jf numeric[]; v_transp uuid[]; v_f uuid;$x$);
    d := pg_temp.troca(d, $x$> 0 and abs(v_parc - v_total) > 0.009 then$x$, $x$> 0 and abs(v_parc - v_total - case when nullif(p->>'financiadora_id','') is null then 0 else greatest(coalesce((p->>'juros_financiamento')::numeric, 0), 0) end) > 0.009 then$x$);
    d := pg_temp.troca(d, $x$  v_tot_parc := jsonb_array_length(coalesce(p->'parcelas','[]'));$x$, $x$  v_tot_parc := jsonb_array_length(coalesce(p->'parcelas','[]'));
  if nullif(p->>'financiadora_id','') is not null and v_tot_parc > 0 then -- V323: juros de cada parcela (despesa financeira, por mês)
    v_jf := public.juros_parcelas(p->'parcelas', v_data, v_total - coalesce((select sum((e->>'valor')::numeric) from jsonb_array_elements(p->'parcelas') e where coalesce((e->>'entrada')::boolean, false)), 0));
  end if;$x$);
    d := pg_temp.troca(d, $x$intermediaria, compra_id, created_by)$x$, $x$intermediaria, compra_id, created_by, juros_financ)$x$);
    d := pg_temp.troca(d, $x$parc_interm(p->'parcelas', v_n), v_id, auth.uid());$x$, $x$parc_interm(p->'parcelas', v_n), v_id, auth.uid(), v_jf[v_n]);$x$);
    execute d;
  end if;

  -- juros por mês: do vencimento anterior (ou da data da compra) até o da parcela
  d := pg_get_functiondef('public.juros_competencia'::regproc);
  if position('juros_financ' in d) = 0 then
    d := pg_temp.troca(d, $x$c.lib, c.i1, c.car from c where c.car <> 0$x$, $x$c.lib, c.i1, c.car from c where c.car <> 0
    union all -- V323: parcelas de compra financiada
    select z.id, 3, z.id, null::uuid, least(coalesce(z.ant, z.data_emissao), z.venc - 1), z.venc, z.juros_financ
    from (select l.id, l.data_emissao, l.juros_financ, coalesce(l.vencimento_original, l.data_vencimento) as venc,
            lag(coalesce(l.vencimento_original, l.data_vencimento)) over (partition by l.compra_id order by coalesce(l.vencimento_original, l.data_vencimento), l.numero) as ant
          from lancamentos l where l.juros_financ is not null and l.compra_id is not null and l.situacao <> 'cancelado') z
    where z.juros_financ <> 0$x$);
    execute d;
  end if;

  d := pg_get_functiondef('public.movimentos_resultado'::regproc);
  if position('juros_financ' in d) = 0 then
    d := pg_temp.troca(d, $x$else 0 end as fj$x$, $x$when coalesce(l.juros_financ, 0) > 0 and l.valor > 0 then l.juros_financ / l.valor else 0 end as fj$x$);
    execute d;
  end if;

  d := pg_get_functiondef('public.exportar_contabilidade'::regproc);
  if position('juros_financ' in d) = 0 then
    d := pg_temp.troca(d, $x$else 0 end as fracao_juros$x$, $x$when coalesce(l.juros_financ, 0) > 0 and l.valor > 0 then l.juros_financ / l.valor else 0 end as fracao_juros$x$);
    execute d;
  end if;

  d := pg_get_functiondef('public.resultado_caixa'::regproc);
  if position('juros_financ' in d) = 0 then
    d := pg_temp.troca(d, $x$else 0 end as juros_parcela$x$, $x$when coalesce(l.juros_financ, 0) > 0 and l.valor > 0 then round(bx.valor_principal * l.juros_financ / l.valor, 2) else 0 end as juros_parcela$x$);
    execute d;
  end if;

  d := pg_get_functiondef('public.custo_formacao'::regproc);
  if position('juros_financ' in d) = 0 then
    d := pg_temp.troca(d, $x$round(l.valor * p.perc / 100, 2)$x$, $x$round((l.valor - coalesce(l.juros_financ, 0)) * p.perc / 100, 2)$x$);
    execute d;
  end if;

  d := pg_get_functiondef('public.balancete_patrimonial_rls'::regproc);
  if position('juros_financ' in d) = 0 then
    d := pg_temp.troca(d, $x$else '2.01.01.003' end, -t.aberto$x$, $x$else '2.01.01.003' end, -round(t.aberto * (1 - coalesce(t.juros_financ / nullif(t.valor, 0), 0)), 2)$x$);
    d := pg_temp.troca(d, $x$    select t.conta_cod, t.valor from tit t$x$, $x$    select t.conta_cod, t.valor - coalesce(t.juros_financ, 0) from tit t$x$);
    d := pg_temp.troca(d, $x$    union all
    select '2.03.90.001', -coalesce((select sum(ap.resultado)$x$, $x$    union all -- V323
    select '2.01.04.060', coalesce(sum(round(b.valor_principal * t.juros_financ / t.valor, 2)), 0)
    from baixas b join tit t on t.id = b.lancamento_id
    where b.situacao = 'confirmada' and b.data <= p_ate and t.juros_financ > 0 and t.valor > 0
    union all
    select '2.03.90.001', -coalesce((select sum(ap.resultado)$x$);
    execute d;
  end if;

  d := pg_get_functiondef('public.eventos_patrimonial'::regproc);
  if position('juros_financ' in d) = 0 then
    d := pg_temp.troca(d, $x$else '2.01.01.003' end end,
       case when s.emit then -greatest(t.valor - s.p, 0) else 0 end)$x$, $x$else '2.01.01.003' end end,
       case when s.emit then -round(greatest(t.valor - s.p, 0) * (1 - coalesce(t.juros_financ / nullif(t.valor, 0), 0)), 2) else 0 end)$x$);
    d := pg_temp.troca(d, $x$select t.data_emissao, t.conta_cod, t.valor, 'titulo'$x$, $x$select t.data_emissao, t.conta_cod, t.valor - coalesce(t.juros_financ, 0), 'titulo'$x$);
    d := pg_temp.troca(d, $x$-j.valor, 'financiamento', j.financiamento_id, j.financiamento_id, t.doc,$x$,
      $x$-j.valor, case when j.financiamento_id is null then 'titulo' else 'financiamento' end, coalesce(j.financiamento_id, t.id), coalesce(j.financiamento_id, t.grp), t.doc,$x$);
    d := pg_temp.troca(d, $x$    select cf.data, '1.06.01.011', cf.valor,$x$, $x$    select b.data, '2.01.04.060', round(b.valor_principal * t.juros_financ / t.valor, 2), 'titulo', t.id, t.grp, t.doc, 'Pagamento dos juros da parcela', t.pes -- V323
    from bx b join tit t on t.id = b.lancamento_id where t.juros_financ > 0 and t.valor > 0
    union all
    select cf.data, '1.06.01.011', cf.valor,$x$);
    execute d;
  end if;
end $$;

select 'V323 ok | juros da compra financiada na despesa: ' || (position('juros_financ' in pg_get_functiondef('public.eventos_patrimonial'::regproc)) > 0)::text as conferencia;
