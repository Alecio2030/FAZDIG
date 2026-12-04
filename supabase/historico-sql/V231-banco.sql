-- V231: Frota › Uso — particular NÃO ressarcido (empréstimo do carro a um amigo ou funcionário para ir ali e voltar)
-- fica só o registro do uso: não gera despesa para os sócios nem crédito nas despesas da fazenda.
-- (Ressarcimento nunca vai para receita: é crédito nas próprias contas de despesa, V230.)
-- Não apaga nem altera dados; pode rodar mais de uma vez.
do $$
declare v_def text; v_novo text;
begin
  v_def := pg_get_functiondef('public.salvar_uso_frota(jsonb)'::regprocedure);
  v_novo := replace(v_def,
    $a$  if v_tipo = 'proprio' or (v_tipo = 'cedido' and v_cob = 'sem') then v_valor := 0; end if;$a$,
    $a$  if v_tipo = 'proprio' or (v_tipo = 'cedido' and v_cob = 'sem') or (v_tipo = 'particular' and not v_ress) then v_valor := 0; end if;$a$);
  if v_novo <> v_def then execute v_novo; end if;
end $$;

select 'V231 ok' as conferencia,
  position('(v_tipo = ''particular'' and not v_ress) then v_valor := 0' in pg_get_functiondef('public.salvar_uso_frota(jsonb)'::regprocedure)) > 0 as particular_so_registro;
