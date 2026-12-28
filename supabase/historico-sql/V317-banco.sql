-- V317 – Financiamentos e Empréstimos: empréstimo particular na mesma base do financiamento, com numeração e contas próprias.
-- Não apaga nem altera dados lançados. Pode rodar mais de uma vez.
alter table public.financiamentos add column if not exists tipo text not null default 'financiamento';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'financiamentos_tipo_check') then
    alter table public.financiamentos add constraint financiamentos_tipo_check check (tipo in ('financiamento', 'emprestimo'));
  end if;
end $$;

-- numeração separada: Financiamento nº 1, 2...; Empréstimo nº 1, 2...
create unique index if not exists financiamentos_numero_tipo_uq on public.financiamentos (tipo, numero);
drop index if exists public.financiamentos_numero_grupo_uq;
create or replace function public.numerar_financiamento() returns trigger
language plpgsql security definer set search_path to 'public' as $f$
begin
  if new.numero is null then
    perform pg_advisory_xact_lock(hashtext('financiamentos-grupo'));
    select coalesce(max(numero), 0) + 1 into new.numero from financiamentos where tipo = new.tipo;
  end if;
  return new;
end $f$;
create or replace trigger trg_num_financiamentos before insert on public.financiamentos for each row execute function public.numerar_financiamento();

-- contas: 2.01.04.050 Empréstimos Particulares (já existe) e a de longo prazo
insert into public.plano_contas (codigo, nome, tipo, natureza, analitica, ativa, conta_pai_id)
select '2.01.04.050', 'Empréstimos Particulares', 'passivo', 'credora', true, true, p.id from public.plano_contas p
 where p.codigo = '2.01.04' and not exists (select 1 from public.plano_contas where codigo = '2.01.04.050');
insert into public.plano_contas (codigo, nome, tipo, natureza, analitica, ativa, conta_pai_id)
select '2.02.01.050', 'Empréstimos Particulares de Longo Prazo', 'passivo', 'credora', true, true, p.id from public.plano_contas p
 where p.codigo = '2.02.01' and not exists (select 1 from public.plano_contas where codigo = '2.02.01.050');
insert into public.tipos_lancamento (chave, nome, uso, ativo, ordem, padrao, conta_id)
select 'emprestimo_particular', 'Parcela de empréstimo particular', 'pagar', true, 330, true, c.id from public.plano_contas c
 where c.codigo = '2.01.04.050' and not exists (select 1 from public.tipos_lancamento where chave = 'emprestimo_particular');

-- troca um trecho da função, conferindo quantas vezes ele aparece
create or replace function pg_temp.troca(d text, a text, b text, vezes int default 1) returns text language plpgsql as $f$
declare n int := (length(d) - length(replace(d, a, ''))) / length(a);
begin
  if n <> vezes then raise exception 'V317: esperava % vez(es), achei %: %', vezes, n, a; end if;
  return replace(d, a, b);
end $f$;

do $$
declare d text; v_nome text; v_conta text;
begin
  -- gravar
  d := pg_get_functiondef('public.salvar_financiamento'::regproc);
  if position('V317' in d) = 0 then
    d := pg_temp.troca(d, $x$  v_contrato text := nullif(trim(p->>'contrato'),'');$x$, $x$  v_contrato text := nullif(trim(p->>'contrato'),'');
  v_tipo text := coalesce((select f.tipo from financiamentos f where f.id = nullif(p->>'id','')::uuid), nullif(p->>'tipo',''), 'financiamento'); -- V317$x$);
    d := pg_temp.troca(d, $x$  v_conta := public.conta_do_tipo(case when$x$, $x$  if v_tipo = 'emprestimo' and v_credor is null then raise exception 'Informe o credor (quem emprestou).'; end if;
  v_conta := public.conta_do_tipo(case when v_tipo = 'emprestimo' then 'emprestimo_particular' when$x$);
    d := pg_temp.troca(d, $x$insert into financiamentos (fazenda_id, contrato,$x$, $x$insert into financiamentos (tipo, fazenda_id, contrato,$x$);
    d := pg_temp.troca(d, $x$values (v_faz, v_contrato, v_credor, nullif(trim(p->>'agencia'),''), v_final,$x$, $x$values (v_tipo, v_faz, v_contrato, v_credor, nullif(trim(p->>'agencia'),''), v_final,$x$);
    d := pg_temp.troca(d, $x$v_nome := 'Financiamento nº ' ||$x$, $x$v_nome := case when v_tipo = 'emprestimo' then 'Empréstimo nº ' else 'Financiamento nº ' end ||$x$);
    d := pg_temp.troca(d, $x$'Este financiamento já tem parcela paga: não$x$, $x$'Este contrato já tem parcela paga: não$x$);
    execute d;
  end if;

  d := pg_get_functiondef('public.excluir_financiamento'::regproc);
  if position('Este financiamento já tem' in d) > 0 then execute replace(d, 'Este financiamento já tem', 'Este contrato já tem'); end if;
  d := pg_get_functiondef('public.dup_financiamento'::regproc);
  if position('Financiamento em dobro' in d) > 0 then
    d := pg_temp.troca(d, 'Financiamento em dobro', 'Contrato em dobro');
    execute pg_temp.troca(d, 'já é o financiamento nº %', 'já está lançado com o nº %');
  end if;

  -- balanço patrimonial
  d := pg_get_functiondef('public.eventos_patrimonial'::regproc);
  if position('ftipo' in d) = 0 then
    d := pg_temp.troca(d, $x$'Financiamento nº ' || (select numero from financiamentos where id = l.financiamento_id)$x$, $x$(select case when tipo = 'emprestimo' then 'Empréstimo nº ' else 'Financiamento nº ' end || numero from financiamentos where id = l.financiamento_id)$x$);
    d := pg_temp.troca(d, 'f.finalidade, f.numero as fnum,', 'f.finalidade, f.tipo as ftipo, f.numero as fnum,');
    d := pg_temp.troca(d, $x$(case when p.finalidade = 'custeio' then$x$, $x$(case when p.ftipo = 'emprestimo' then '2.01.04.050' when p.finalidade = 'custeio' then$x$);
    d := pg_temp.troca(d, $x$('2.02.01.001', case when s.curto$x$, $x$(case when p.ftipo = 'emprestimo' then '2.02.01.050' else '2.02.01.001' end, case when s.curto$x$);
    d := pg_temp.troca(d, $x$'Financiamento nº ' || p.fnum$x$, $x$case when p.ftipo = 'emprestimo' then 'Empréstimo nº ' else 'Financiamento nº ' end || p.fnum$x$);
    execute d;
  end if;

  -- resultado
  d := pg_get_functiondef('public.movimentos_resultado'::regproc);
  if position('Empréstimo nº' in d) = 0 then
    execute pg_temp.troca(d, $x$'Financiamento nº ' || (select numero from financiamentos where id = t.financiamento_id)$x$, $x$(select case when tipo = 'emprestimo' then 'Empréstimo nº ' else 'Financiamento nº ' end || numero from financiamentos where id = t.financiamento_id)$x$);
  end if;

  -- agenda
  d := pg_get_functiondef('public.agenda_financeira'::regproc);
  if position('fin_tipo' in d) = 0 then
    d := pg_temp.troca(d, 'fi.numero fin_numero', 'fi.numero fin_numero, fi.tipo fin_tipo');
    execute pg_temp.troca(d, $x$' · Financiamento nº ' || a.fin_numero$x$, $x$case when a.fin_tipo = 'emprestimo' then ' · Empréstimo nº ' else ' · Financiamento nº ' end || a.fin_numero$x$);
  end if;

  -- exportação para a contabilidade
  d := pg_get_functiondef('public.exportar_contabilidade'::regproc);
  if position('Empréstimo nº' in d) = 0 then
    v_nome := $x$case when fi.tipo = 'emprestimo' then 'Empréstimo nº ' else 'Financiamento nº ' end$x$;
    d := pg_temp.troca(d, $x$'Financiamento nº ' || (select numero from financiamentos where id = l.financiamento_id)$x$, $x$(select case when tipo = 'emprestimo' then 'Empréstimo nº ' else 'Financiamento nº ' end || numero from financiamentos where id = l.financiamento_id)$x$);
    d := pg_temp.troca(d, $x$'Saldo de abertura do Financiamento nº ' || fi.numero$x$, $x$'Saldo de abertura do ' || $x$ || v_nome || ' || fi.numero');
    d := pg_temp.troca(d, $x$'Financiamento nº ' || fi.numero as origem$x$, v_nome || ' || fi.numero as origem');
    d := pg_temp.troca(d, $x$conta_do_tipo(case when fi.finalidade$x$, $x$conta_do_tipo(case when fi.tipo = 'emprestimo' then 'emprestimo_particular' when fi.finalidade$x$, 2);
    execute d;
  end if;

  -- auditoria
  d := pg_get_functiondef('public.registro_rotulo'::regproc);
  if position('Empréstimo' in d) = 0 then
    execute pg_temp.troca(d, $x$when 'financiamentos' then 'Financiamento'$x$, $x$when 'financiamentos' then case when j->>'tipo' = 'emprestimo' then 'Empréstimo' else 'Financiamento' end$x$);
  end if;
end $$;

do $$
declare d text := pg_get_functiondef('public.eventos_patrimonial'::regproc); a text := $x$coalesce('/' || p.parcelas_qtd, '')$x$;
begin
  -- com pagamentos só de juros antes, a última parcela aparecia como "2/1"
  if position('greatest(p.parcelas_qtd' in d) = 0 then
    if position(a in d) = 0 then raise exception 'V317: não achei o nº da parcela'; end if;
    execute replace(d, a, $x$coalesce('/' || greatest(p.parcelas_qtd, (select max(x.numero) from financiamento_parcelas x where x.financiamento_id = p.fid)), '')$x$);
  end if;
end $$;
notify pgrst, 'reload schema';

select 'V317 ok | conta do empréstimo: ' || coalesce((select c.codigo from tipos_lancamento t join plano_contas c on c.id = t.conta_id where t.chave = 'emprestimo_particular'), 'FALTA') || ' | longo prazo: ' || (select count(*) from plano_contas where codigo = '2.02.01.050') as conferencia;
