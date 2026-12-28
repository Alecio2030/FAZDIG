-- V316 – Contas a pagar: só o Produtor e o Administrador retiram um pagamento, mesmo o que ainda espera aprovação.
-- (no contas a receber, quem lançou continua podendo desfazer enquanto não foi aprovado)
-- Não apaga nem altera dados. Pode rodar mais de uma vez.
do $$
declare d text := pg_get_functiondef('public.estornar_baixa'::regproc); a text;
begin
  if position('-- V316' in d) = 0 then
    a := $x$if b.situacao = 'pendente' and b.created_by = auth.uid() then null;$x$;
    if position(a in d) = 0 then raise exception 'V316: não achei a regra do pendente'; end if;
    d := replace(d, a, $x$-- V316
  if b.situacao = 'pendente' and b.created_by = auth.uid() and l.tipo = 'receber' then null;$x$);
    a := $x$raise exception 'Só o Master estorna pagamento confirmado.'$x$;
    if position(a in d) = 0 then raise exception 'V316: não achei a mensagem'; end if;
    d := replace(d, a, $x$raise exception 'Só o Produtor e o Administrador podem retirar um pagamento. Peça a um deles.'$x$);
    execute d;
  end if;
end $$;

select 'V316 ok | retirar pagamento só Produtor e Administrador: ' || (position('-- V316' in pg_get_functiondef('public.estornar_baixa'::regproc)) > 0)::text as conferencia;
