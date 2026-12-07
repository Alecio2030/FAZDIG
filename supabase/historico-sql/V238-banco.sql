-- V238: compra de gado sem nº de lote (o lote pode ser informado depois). Não apaga nem altera dados; pode rodar mais de uma vez.
do $$
declare atual text; novo text;
begin
  atual := pg_get_functiondef('public.lancar_movimentacao(json)'::regprocedure);
  novo := replace(atual,
    'if v_dest is null and v_tipo <> ''entrada_parceria'' then raise exception',
    'if v_dest is null and v_tipo not in (''entrada_parceria'', ''compra'') then raise exception');
  if novo <> atual then execute novo; end if;
end $$;

-- conferência
select 'V238 ok' as resultado,
  (position('''entrada_parceria'', ''compra'')' in pg_get_functiondef('public.lancar_movimentacao(json)'::regprocedure)) > 0) as compra_sem_lote;
