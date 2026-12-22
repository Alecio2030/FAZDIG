-- Fazenda Digital V295 - Bem em formação (lavoura permanente, obra) é ATIVO: o gasto vai para 1.06.01.011 Imobilizado em Formação, nunca para o resultado.
-- Não apaga nem altera lançamentos já feitos. Pode rodar mais de uma vez.

create or replace function public.centro_em_formacao(p_centro uuid) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from centros_custo where id = p_centro and imobilizado_id is not null)
$$;
create or replace function public.conta_formacao() returns uuid
language sql stable security definer set search_path to 'public' as $$ select id from plano_contas where codigo = '1.06.01.011' $$;

-- O centro do bem em formação passa a ter código do Ativo (1.06.01.011-001...), sem abrir grupo no resultado
create or replace function public.formacao_centro(p_imob uuid) returns uuid
language plpgsql security definer set search_path to 'public' as $$
declare b imobilizados%rowtype; v_n int; v uuid; v_nome text;
begin
  select * into b from imobilizados where id = p_imob;
  if b.id is null then return null; end if;
  if public.unidade_particular(b.fazenda_id) then raise exception 'O Particular dos sócios não tem bem em formação.'; end if;
  v_nome := left(trim(coalesce(b.codigo_patrimonial || ' ', '') || b.nome), 120);
  if b.formacao_centro_id is not null and exists (select 1 from centros_custo where id = b.formacao_centro_id) then
    update centros_custo set nome = v_nome, imobilizado_id = b.id where id = b.formacao_centro_id and (nome, imobilizado_id) is distinct from (v_nome, b.id);
    return b.formacao_centro_id;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('formacao_centro', 0));
  select coalesce(max(split_part(codigo, '-', 2)::int), 0) + 1 into v_n from centros_custo where codigo ~ '^1\.06\.01\.011-[0-9]+$';
  insert into centros_custo (codigo, nome, fazenda_id, ativo, imobilizado_id)
    values ('1.06.01.011-' || lpad(v_n::text, 3, '0'), v_nome, b.fazenda_id, true, b.id) returning id into v;
  update imobilizados set formacao_centro_id = v where id = b.id;
  return v;
end $$;

do $m$
declare d text; n text;
begin
  -- título ou despesa apontado para o bem em formação: conta do Ativo
  d := pg_get_functiondef('public.conta_na_unidade(uuid,uuid,uuid)'::regprocedure);
  if position('centro_em_formacao' in d) = 0 then
    n := replace(d, 'select * into c from plano_contas where id = p_conta;',
      'select * into c from plano_contas where id = p_conta;' || chr(10) ||
      '  if p_centro is not null and (c.tipo = ''despesa'' or c.codigo like ''1.06.%'') and public.centro_em_formacao(p_centro) then return coalesce(public.conta_formacao(), p_conta); end if; -- V295');
    if n = d then raise exception 'conta_na_unidade: trecho nao encontrado'; end if;
    execute n;
  end if;
  -- insumo aplicado (atividade, abastecimento) no bem em formação
  d := pg_get_functiondef('public.conta_do_insumo(uuid,uuid)'::regprocedure);
  if position('centro_em_formacao' in d) = 0 then
    n := regexp_replace(d, E'\nbegin', E'\nbegin\n  if public.centro_em_formacao(p_centro) then return public.conta_formacao(); end if; -- V295');
    if n = d then raise exception 'conta_do_insumo: trecho nao encontrado'; end if;
    execute n;
  end if;
end $m$;

-- Compra dividida entre dois ou mais bens em formação: o título não tem centro único, mas é Ativo do mesmo jeito
create or replace function public.ajustar_conta_unidade() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if new.conta_contabil_id is not null then
    new.conta_contabil_id := public.conta_na_unidade(new.conta_contabil_id, new.fazenda_id, nullif(to_jsonb(new)->>'centro_custo_id','')::uuid);
    if tg_table_name = 'lancamentos' and to_jsonb(new)->>'compra_id' is not null and to_jsonb(new)->>'centro_custo_id' is null and to_jsonb(new)->>'tipo' = 'pagar'
       and (select bool_and(public.centro_em_formacao(r.centro_custo_id)) from compra_rateios r where r.compra_id = (to_jsonb(new)->>'compra_id')::uuid)
       and exists (select 1 from plano_contas where id = new.conta_contabil_id and (tipo = 'despesa' or codigo like '1.06.%')) then
      new.conta_contabil_id := coalesce(public.conta_formacao(), new.conta_contabil_id);
    end if;
  end if;
  return new;
end $$;

-- Ativo e despesa não se misturam num lançamento só
create or replace function public.trg_rateio_formacao() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare v_form int; v_tot int;
begin
  if tg_table_name = 'lancamento_rateios' then
    select count(*) filter (where public.centro_em_formacao(centro_custo_id)), count(*) into v_form, v_tot from lancamento_rateios where lancamento_id = new.lancamento_id;
  else
    select count(*) filter (where public.centro_em_formacao(centro_custo_id)), count(*) into v_form, v_tot from compra_rateios where compra_id = new.compra_id;
  end if;
  if v_form = 0 then return null; end if;
  if v_form < v_tot then raise exception 'Bem em formação (Ativo) e centro de custo do resultado não podem ficar no mesmo lançamento: faça um lançamento para cada um.'; end if;
  if tg_table_name = 'lancamento_rateios' then
    update lancamentos l set conta_contabil_id = public.conta_formacao()
     where l.id = new.lancamento_id and l.tipo = 'pagar' and l.conta_contabil_id is distinct from public.conta_formacao()
       and exists (select 1 from plano_contas p where p.id = l.conta_contabil_id and (p.tipo = 'despesa' or p.codigo like '1.06.%'));
  end if;
  return null;
end $$;
drop trigger if exists trg_rateio_formacao on public.lancamento_rateios;
create trigger trg_rateio_formacao after insert on public.lancamento_rateios for each row execute function public.trg_rateio_formacao();
drop trigger if exists trg_rateio_formacao on public.compra_rateios;
create trigger trg_rateio_formacao after insert on public.compra_rateios for each row execute function public.trg_rateio_formacao();

-- Custo acumulado na conta 1.06.01.011: entra a cada gasto e sai na conclusão, quando o bem entra na conta dele com o valor ativado
create or replace function public.custo_formacao(p_ate date)
returns table(data date, valor numeric, origem text, origem_id uuid, grupo uuid, documento text, historico text, pessoa text)
language sql stable set search_path to 'public' as $$
  with bens as (
    select i.id, i.nome, i.codigo_patrimonial, i.numero, i.operacao_inicio, i.situacao, i.formacao_centro_id as centro, coalesce(i.compra_id, i.id) as grp
    from imobilizados i where i.formacao_centro_id is not null
  ),
  partes as (
    select l.id as lanc, l.centro_custo_id as centro, 100::numeric as perc from lancamentos l where l.centro_custo_id is not null
    union all
    select l.id, r.centro_custo_id, r.percentual from lancamentos l join lancamento_rateios r on r.lancamento_id = l.id where l.centro_custo_id is null
    union all
    select l.id, r.centro_custo_id, r.percentual from lancamentos l join compra_rateios r on r.compra_id = l.compra_id
      where l.centro_custo_id is null and not exists (select 1 from lancamento_rateios x where x.lancamento_id = l.id)
  ),
  gastos as (
    select b.id as bem, l.data_emissao as data, round(l.valor * p.perc / 100, 2) as valor, 'titulo'::text as origem, l.id as origem_id, coalesce(l.compra_id, l.id) as grupo,
      case when l.compra_id is not null then 'Compra nº ' || (select numero from compras where id = l.compra_id) else 'Título nº ' || coalesce(l.numero::text, '') end as documento,
      'Formação de ' || b.nome || coalesce(': ' || nullif(l.descricao, ''), '') as historico, (select nome from pessoas where id = l.pessoa_id) as pessoa
    from partes p join bens b on b.centro = p.centro join lancamentos l on l.id = p.lanc
    where l.tipo = 'pagar' and l.situacao <> 'cancelado' and l.conta_contabil_id = public.conta_formacao() and not coalesce(l.abertura, false)
    union all
    select b.id, v.data, v.valor, v.origem, v.origem_id, v.origem_id, case v.origem when 'atividade' then 'Atividade' else 'Abastecimento' end,
      'Formação de ' || b.nome || ': ' || coalesce((select nome from insumos where id = v.insumo_id), ''), null
    from v_consumos_classificados v join bens b on b.centro = v.centro_custo_id
    union all
    select b.id, t.data, t.valor, 'estoque', t.id, t.id, 'Transferência', 'Formação de ' || b.nome || ': produto de outra fazenda', null
    from transferencias t join bens b on b.centro = t.centro_custo_id where t.tipo = 'estoque'
  )
  select g.data, g.valor, g.origem, g.origem_id, g.grupo, g.documento, g.historico, g.pessoa from gastos g where g.data <= p_ate and coalesce(g.valor, 0) <> 0
  union all
  select greatest(g.data, b.operacao_inicio), -sum(g.valor), 'imobilizado', b.id, b.grp, coalesce(b.codigo_patrimonial, 'Bem nº ' || b.numero), 'Conclusão da formação: ' || b.nome, null
  from gastos g join bens b on b.id = g.bem
  where b.situacao <> 'formacao' and b.operacao_inicio is not null and greatest(g.data, b.operacao_inicio) <= p_ate
  group by greatest(g.data, b.operacao_inicio), b.id, b.grp, b.codigo_patrimonial, b.numero, b.nome
  having sum(g.valor) <> 0
$$;

do $m$
declare d text; n text;
begin
  d := pg_get_functiondef('public.eventos_patrimonial(date)'::regprocedure);
  if position('custo_formacao' in d) = 0 then
    n := replace(d, 'select m.data, ''2.03.90.001'',',
      'select cf.data, ''1.06.01.011'', cf.valor, cf.origem, cf.origem_id, cf.grupo, cf.documento, cf.historico, cf.pessoa from public.custo_formacao(p_ate) cf -- V295' || chr(10) ||
      '    union all' || chr(10) || '    select m.data, ''2.03.90.001'',');
    if n = d then raise exception 'eventos_patrimonial: trecho nao encontrado'; end if;
    execute n;
  end if;
  d := pg_get_functiondef('public.balancete_patrimonial_rls(date)'::regprocedure);
  if position('custo_formacao' in d) = 0 then
    n := replace(d, 'select ''1.01.03.008'', g.valor from public.custo_gado(p_ate) g',
      'select ''1.01.03.008'', g.valor from public.custo_gado(p_ate) g' || chr(10) || '    union all' || chr(10) ||
      '    select ''1.06.01.011'', cf.valor from public.custo_formacao(p_ate) cf -- V295');
    if n = d then raise exception 'balancete_patrimonial_rls: trecho nao encontrado'; end if;
    execute n;
  end if;
end $m$;

revoke all on function public.trg_rateio_formacao(), public.centro_em_formacao(uuid), public.conta_formacao(), public.custo_formacao(date) from public, anon;
grant execute on function public.centro_em_formacao(uuid), public.conta_formacao(), public.custo_formacao(date) to authenticated;

select 'V295 ok | bens em formacao: ' || (select count(*) from public.imobilizados where situacao = 'formacao') || ' | custo acumulado: ' || coalesce((select sum(valor) from public.custo_formacao(current_date)), 0) as conferencia;
