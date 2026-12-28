-- V311 · Despesa sem estoque "Já paguei" com atraso: vencimento, data do pagamento, multa e juros.
-- O valor da despesa continua o original; multa e juros vão na baixa (Despesas Financeiras › Juros). Sem os campos novos, grava como antes.
-- Não apaga nem altera dados. Pode rodar mais de uma vez.
do $$
declare d text; a text;
begin
  d := pg_get_functiondef('public.salvar_despesa'::regproc);
  if position('-- V311' in d) = 0 then
    a := $x$  if v_pago then
    if v_banco is null then$x$;
    if position(a in d) = 0 then raise exception 'V311: não achei o começo do pagamento'; end if;
    d := replace(d, a, $x$  if v_pago then
    -- V311: pago com atraso (ou em data diferente da despesa)
    if v_dpag > current_date then raise exception 'A data do pagamento não pode ser futura.'; end if;
    if v_dpag < v_data then raise exception 'A data do pagamento (%) é antes da data da despesa (%).', to_char(v_dpag, 'DD/MM/YYYY'), to_char(v_data, 'DD/MM/YYYY'); end if;
    if v_multa < 0 or v_juros < 0 then raise exception 'Multa e juros não podem ser negativos.'; end if;
    if v_banco is null then$x$);
    a := $x$v_sit text; v_res json;$x$;
    if position(a in d) = 0 then raise exception 'V311: não achei as variáveis'; end if;
    d := replace(d, a, $x$v_sit text; v_res json;
  v_dpag date := coalesce(nullif(p->>'data_pagamento','')::date, nullif(p->>'data','')::date);
  v_venc date := coalesce(nullif(p->>'data_vencimento','')::date, nullif(p->>'data','')::date);
  v_multa numeric := round(coalesce(nullif(p->>'multa','')::numeric, 0), 2);
  v_juros numeric := round(coalesce(nullif(p->>'juros','')::numeric, 0), 2);$x$);
    a := $x$v_valor, v_data, v_data, 'aberto', 1, 1, v_id$x$;
    if position(a in d) = 0 then raise exception 'V311: não achei o título'; end if;
    d := replace(d, a, $x$v_valor, v_data, v_venc, 'aberto', 1, 1, v_id$x$);
    a := $x$'valor_principal', v_valor, 'data', v_data, 'conta_bancaria_id', v_banco,$x$;
    if position(a in d) = 0 then raise exception 'V311: não achei a baixa'; end if;
    d := replace(d, a, $x$'valor_principal', v_valor, 'data', v_dpag, 'multa', v_multa, 'juros', v_juros, 'conta_bancaria_id', v_banco,$x$);
    execute d;
  end if;
end $$;

select 'V311 ok | despesa paga com atraso: ' || (position('-- V311' in pg_get_functiondef('public.salvar_despesa'::regproc)) > 0)::text as conferencia;
