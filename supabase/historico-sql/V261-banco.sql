-- V261: Dados Financeiros (visão rápida da página de rosto, só para os Produtores)
-- Linhas: Disponibilidades, Aplicações, Contas a receber, Contas a pagar, Financiamentos de curto prazo (até 12 meses),
-- Outros créditos (contas do Particular a receber e adiantamentos a fornecedores), Outros débitos (contas do Particular a pagar
-- e adiantamentos de clientes) e o Saldo financeiro.
-- Colunas: Vencidos | até 7 dias | até 30 dias (inclui os 7) | Total. Os vencidos ficam à parte (entram só no Total).
-- Não apaga dados; pode rodar mais de uma vez.

create or replace function public.dados_financeiros()
returns table (ordem int, linha text, sinal int, vencidos numeric, ate7 numeric, ate30 numeric, total numeric)
language plpgsql stable security definer set search_path to 'public' as $$
declare
  h date := current_date;
  v_disp numeric; v_aplic numeric;
begin
  if public.meu_papel_acesso() not in ('sistema', 'master', 'produtor') then
    raise exception 'Os Dados Financeiros abrem só para o Produtor.';
  end if;

  select coalesce(sum(s.saldo) filter (where s.tipo in ('caixa', 'banco')), 0), coalesce(sum(s.saldo) filter (where s.tipo = 'aplicacao'), 0)
    into v_disp, v_aplic from public.saldos_painel() s;

  return query
  with pago as (
    select b.lancamento_id, sum(b.valor_principal) v from baixas b where b.situacao = 'confirmada' group by b.lancamento_id
  ),
  tit as (
    select l.tipo, l.data_vencimento as venc, l.financiamento_id is not null as fin,
           public.unidade_particular(l.fazenda_id) as part,
           greatest(l.valor - coalesce(p.v, 0), 0) as aberto
      from lancamentos l left join pago p on p.lancamento_id = l.id
     where l.situacao in ('aberto', 'parcial')
  ),
  classe as (
    select case
             when t.part and t.tipo = 'receber' then 6
             when t.part then 7
             when t.tipo = 'receber' then 3
             when t.fin then 5
             else 4 end as ordem,
           t.venc, t.aberto
      from tit t
     where t.aberto > 0 and not (t.fin and t.venc > h + 365)
  ),
  adiant as (
    -- adiantamentos já feitos: a fornecedores (crédito) e de clientes (débito), sem vencimento
    select case when pc.codigo in ('1.1.02.051', '1.1.02.052') then 6 else 7 end as ordem, coalesce(p.v, 0) as v
      from lancamentos l join plano_contas pc on pc.id = l.conta_contabil_id left join pago p on p.lancamento_id = l.id
     where l.situacao <> 'cancelado' and coalesce(p.v, 0) > 0
       and ((l.tipo = 'pagar' and pc.codigo in ('1.1.02.051', '1.1.02.052')) or (l.tipo = 'receber' and pc.codigo = '2.1.03.001'))
  ),
  somas as (
    select c.ordem,
           coalesce(sum(c.aberto) filter (where c.venc < h), 0) as vencidos,
           coalesce(sum(c.aberto) filter (where c.venc between h and h + 7), 0) as ate7,
           coalesce(sum(c.aberto) filter (where c.venc between h and h + 30), 0) as ate30,
           coalesce(sum(c.aberto), 0) as total
      from classe c group by c.ordem
    union all
    select a.ordem, 0, 0, 0, sum(a.v) from adiant a group by a.ordem
  ),
  linhas as (
    select 1 as ordem, 'Disponibilidades (caixa e bancos)'::text as linha, 1 as sinal, 0::numeric as vencidos, v_disp as ate7, v_disp as ate30, v_disp as total
    union all select 2, 'Aplicações financeiras', 1, 0, v_aplic, v_aplic, v_aplic
    union all
    select n.ordem, n.linha, n.sinal,
           coalesce(sum(s.vencidos), 0), coalesce(sum(s.ate7), 0), coalesce(sum(s.ate30), 0), coalesce(sum(s.total), 0)
      from (values (3, 'Contas a receber', 1), (4, 'Contas a pagar', -1), (5, 'Financiamentos a pagar (curto prazo)', -1),
                   (6, 'Outros créditos', 1), (7, 'Outros débitos', -1)) as n(ordem, linha, sinal)
      left join somas s on s.ordem = n.ordem
     group by n.ordem, n.linha, n.sinal
  )
  select l.ordem, l.linha, l.sinal, round(l.vencidos, 2), round(l.ate7, 2), round(l.ate30, 2), round(l.total, 2) from linhas l
  union all
  select 9, 'Saldo financeiro', 0,
         round(sum(l.sinal * l.vencidos), 2), round(sum(l.sinal * l.ate7), 2), round(sum(l.sinal * l.ate30), 2), round(sum(l.sinal * l.total), 2)
    from linhas l
  order by 1;
end $$;
revoke execute on function public.dados_financeiros() from public, anon;
grant execute on function public.dados_financeiros() to authenticated;

-- Resultado do período em aberto por atividade (grau 3 do plano: .01 Agrícola, .02 Pecuária, o resto Outras)
create or replace function public.resultado_periodo_aberto()
returns table (inicio date, ate date, atividade text, ordem int, receitas numeric, custos numeric, resultado numeric)
language plpgsql stable security definer set search_path to 'public' as $$
declare
  v_fim date := public.apuracao_fim_de(current_date);
  v_ini date := coalesce((select max(p.fim) + 1 from apuracao_periodos p where p.encerrado_em is not null),
                         case when v_fim is not null then (v_fim - interval '1 year')::date + 1 end,
                         public.inicio_sistema(), '1900-01-01');
begin
  if public.meu_papel_acesso() not in ('sistema', 'master', 'produtor') then
    raise exception 'Os Dados Econômicos abrem só para o Produtor.';
  end if;
  if public.inicio_sistema() is not null and v_ini < public.inicio_sistema() then v_ini := public.inicio_sistema(); end if;
  return query
  with m as (
    select case split_part(x.conta_codigo, '.', 3) when '01' then 'Agrícola' when '02' then 'Pecuária' else 'Outras' end as atv,
           x.conta_codigo like '3.%' as receita, x.valor
      from public.movimentos_resultado(array['3', '4'], v_ini, current_date) x
  ),
  a as (
    select n.atividade, n.ordem,
           coalesce(sum(m.valor) filter (where m.receita), 0) as rec, coalesce(sum(m.valor) filter (where not m.receita), 0) as cus
      from (values ('Pecuária', 1), ('Agrícola', 2), ('Outras', 3)) as n(atividade, ordem)
      left join m on m.atv = n.atividade
     group by n.atividade, n.ordem
  )
  select case when v_ini = '1900-01-01' then null else v_ini end, current_date, a.atividade, a.ordem, round(a.rec, 2), round(a.cus, 2), round(a.rec - a.cus, 2) from a
  union all
  select case when v_ini = '1900-01-01' then null else v_ini end, current_date, 'Total', 4, round(sum(a.rec), 2), round(sum(a.cus), 2), round(sum(a.rec - a.cus), 2) from a
  order by 4;
end $$;
revoke execute on function public.resultado_periodo_aberto() from public, anon;
grant execute on function public.resultado_periodo_aberto() to authenticated;

select 'V261 ok | linhas: ' || (select count(*) from pg_proc where proname in ('dados_financeiros', 'resultado_periodo_aberto')) || ' funções' as conferencia;
