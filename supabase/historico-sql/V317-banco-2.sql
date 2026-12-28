-- V317 (parte 2) – Empréstimos Particulares no balancete: a parcela do empréstimo e o título lançado direto na conta 2.01.04.050
-- aparecem nela, e não em Fornecedores Diversos nem nas contas de banco. Não apaga nem altera dados. Pode rodar mais de uma vez.
create or replace function pg_temp.troca(d text, a text, b text) returns text language plpgsql as $f$
declare n int := (length(d) - length(replace(d, a, ''))) / length(a);
begin
  if n <> 1 then raise exception 'V317-2: esperava 1 vez, achei %: %', n, a; end if;
  return replace(d, a, b);
end $f$;
do $$
declare d text;
begin
  d := pg_get_functiondef('public.balancete_patrimonial_rls'::regproc);
  if position('2.01.04.050' in d) = 0 then
    d := pg_temp.troca(d, $x$select '2.01.01.003', -t.aberto$x$, $x$select case when t.conta_cod = '2.01.04.050' then '2.01.04.050' else '2.01.01.003' end, -t.aberto$x$);
    d := pg_temp.troca(d, $x$then case when f.finalidade = 'custeio' then$x$, $x$then case when f.tipo = 'emprestimo' then '2.01.04.050' when f.finalidade = 'custeio' then$x$);
    d := pg_temp.troca(d, $x$else '2.02.01.001' end,$x$, $x$when f.tipo = 'emprestimo' then '2.02.01.050' else '2.02.01.001' end,$x$);
    execute d;
  end if;
  d := pg_get_functiondef('public.eventos_patrimonial'::regproc);
  if position($x$t.conta_cod = '2.01.04.050'$x$ in d) = 0 then
    d := pg_temp.troca(d, $x$            then '2.01.01.003' end,$x$, $x$            then case when t.conta_cod = '2.01.04.050' then '2.01.04.050' else '2.01.01.003' end end,$x$);
    execute d;
  end if;
end $$;

select 'V317-2 ok | balancete: ' || (position('2.01.04.050' in pg_get_functiondef('public.balancete_patrimonial_rls'::regproc)) > 0)::text || ' | razão: ' || (position($x$t.conta_cod = '2.01.04.050'$x$ in pg_get_functiondef('public.eventos_patrimonial'::regproc)) > 0)::text as conferencia;
