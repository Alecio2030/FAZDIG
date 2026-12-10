-- V252 – App de Campo (foto, remédio pela doença, dose) e Movimentações (Entre fazendas, Venda).
-- Não apaga nem altera dados. Pode rodar mais de uma vez.

-- 1) Transferência entre fazendas: só do mesmo CPF/CNPJ e com Inscrição Estadual diferente.
--    CPF/CNPJ da fazenda; sem ele, o do Produtor (Grupo).
create or replace function public.transferencia_confere_fazendas(p_de uuid, p_para uuid)
returns void language plpgsql stable security definer set search_path to 'public' as $$
declare a record; b record;
begin
  select f.nome, regexp_replace(coalesce(nullif(trim(f.cpf_cnpj), ''), (select pr.cpf_cnpj from produtor pr limit 1), ''), '\D', '', 'g') as doc,
         regexp_replace(coalesce(f.inscricao_estadual, ''), '\D', '', 'g') as ie
    into a from fazendas f where f.id = p_de;
  select f.nome, regexp_replace(coalesce(nullif(trim(f.cpf_cnpj), ''), (select pr.cpf_cnpj from produtor pr limit 1), ''), '\D', '', 'g') as doc,
         regexp_replace(coalesce(f.inscricao_estadual, ''), '\D', '', 'g') as ie
    into b from fazendas f where f.id = p_para;
  if a.doc = '' then raise exception 'Informe o CPF/CNPJ no cadastro da %.', a.nome; end if;
  if b.doc = '' then raise exception 'Informe o CPF/CNPJ no cadastro da %.', b.nome; end if;
  if a.doc <> b.doc then
    raise exception 'A % e a % são de CPF/CNPJ diferentes: entre elas é venda (Mais › Vendas), não transferência.', a.nome, b.nome;
  end if;
  if a.ie = '' then raise exception 'Informe a Inscrição Estadual no cadastro da %.', a.nome; end if;
  if b.ie = '' then raise exception 'Informe a Inscrição Estadual no cadastro da %.', b.nome; end if;
  if a.ie = b.ie then raise exception 'A % e a % têm a mesma Inscrição Estadual: a transferência é entre inscrições diferentes.', a.nome, b.nome; end if;
end $$;

-- põe a conferência dentro de transferir_gado e transferir_estoque (só uma vez)
do $$
declare d text;
begin
  d := pg_get_functiondef('public.transferir_gado'::regproc);
  if position('transferencia_confere_fazendas' in d) = 0 then
    d := replace(d, $x$if v_de = v_para then raise exception 'A origem e o destino são a mesma fazenda.'; end if;$x$,
                    $x$if v_de = v_para then raise exception 'A origem e o destino são a mesma fazenda.'; end if;
  perform transferencia_confere_fazendas(v_de, v_para); -- V252$x$);
    if position('transferencia_confere_fazendas' in d) = 0 then raise exception 'V252: não achei onde pôr a conferência em transferir_gado'; end if;
    execute d;
  end if;

  d := pg_get_functiondef('public.transferir_estoque'::regproc);
  if position('transferencia_confere_fazendas' in d) = 0 then
    d := replace(d, $x$if v_destino not in ('estoque', 'centro') then raise exception 'Destino inválido.'; end if;$x$,
                    $x$if v_destino not in ('estoque', 'centro') then raise exception 'Destino inválido.'; end if;
  if v_destino = 'estoque' and v_para is not null and not unidade_particular(v_para) then perform transferencia_confere_fazendas(v_de, v_para); end if; -- V252$x$);
    if position('transferencia_confere_fazendas' in d) = 0 then raise exception 'V252: não achei onde pôr a conferência em transferir_estoque'; end if;
    execute d;
  end if;

  -- 2) App de Campo: o pacote leva o princípio ativo do remédio (busca pela doença, sem sinal)
  d := pg_get_functiondef('public.campo_pacote'::regproc);
  if position($x$'ativo', i.principio_ativo$x$ in d) = 0 then
    d := replace(d, $x$'via', i.via_aplicacao, 'serve', i.indicacoes,$x$, $x$'via', i.via_aplicacao, 'serve', i.indicacoes, 'ativo', i.principio_ativo,$x$);
    if position($x$'ativo', i.principio_ativo$x$ in d) = 0 then raise exception 'V252: não achei onde pôr o princípio ativo em campo_pacote'; end if;
    execute d;
  end if;
end $$;

select 'V252 ok | transferência só mesmo CPF/IE diferente: ' ||
       (position('transferencia_confere_fazendas' in pg_get_functiondef('public.transferir_gado'::regproc)) > 0)::text ||
       ' | pacote com princípio ativo: ' || (position('principio_ativo' in pg_get_functiondef('public.campo_pacote'::regproc)) > 0)::text as conferencia;
