-- V322 – Compras: compra financiada. O vendedor continua na compra (e na entrada); a financiadora é a credora das
-- parcelas e das intermediárias no Contas a pagar.
-- Não apaga nem altera dados. Pode rodar mais de uma vez.

-- sem chave estrangeira, como cartao_pessoa_id: um 2º vínculo compras→pessoas confunde as consultas do app (V275)
alter table public.compras add column if not exists financiadora_pessoa_id uuid;
create index if not exists compras_financiadora_idx on public.compras (financiadora_pessoa_id) where financiadora_pessoa_id is not null;

-- a entrada é uma série própria (não conta como 1ª parcela)
create or replace function public.parc_serie(p_parcelas jsonb, p_k integer) returns integer
language sql immutable set search_path to 'public' as $f$
  select count(*)::int from jsonb_array_elements(coalesce(p_parcelas, '[]')) with ordinality e(x, o)
  where o <= p_k
    and coalesce((x->>'intermediaria')::boolean, false) = coalesce((p_parcelas->(p_k - 1)->>'intermediaria')::boolean, false)
    and coalesce((x->>'entrada')::boolean, false) = coalesce((p_parcelas->(p_k - 1)->>'entrada')::boolean, false)
$f$;
create or replace function public.parc_serie_total(p_parcelas jsonb, p_k integer) returns integer
language sql immutable set search_path to 'public' as $f$
  select count(*)::int from jsonb_array_elements(coalesce(p_parcelas, '[]')) e(x)
  where coalesce((x->>'intermediaria')::boolean, false) = coalesce((p_parcelas->(p_k - 1)->>'intermediaria')::boolean, false)
    and coalesce((x->>'entrada')::boolean, false) = coalesce((p_parcelas->(p_k - 1)->>'entrada')::boolean, false)
$f$;

do $$
declare d text := pg_get_functiondef('public.salvar_compra'::regproc); a text;
begin
  if position('-- V322' in d) = 0 then
    a := $x$  -- itens: frete e acessórios rateados pelo valor;$x$;
    if position(a in d) = 0 then raise exception 'V322: não achei o começo dos itens'; end if;
    d := replace(d, a, $x$  -- V322: compra financiada
  if nullif(p->>'financiadora_id','') is not null and not exists (select 1 from pessoas where id = (p->>'financiadora_id')::uuid) then
    raise exception 'Financiadora não encontrada. Escolha de novo.';
  end if;
  update compras set financiadora_pessoa_id = nullif(p->>'financiadora_id','')::uuid,
    cartao_pessoa_id = case when nullif(p->>'financiadora_id','') is null then cartao_pessoa_id end
  where id = v_id and (financiadora_pessoa_id is not null or nullif(p->>'financiadora_id','') is not null);

$x$ || a);
    a := $x$values (v_faz, 'pagar', nullif(p->>'pessoa_id','')::uuid, 'Compra nº ' || v_num,$x$;
    if position(a in d) = 0 then raise exception 'V322: não achei os títulos'; end if;
    d := replace(d, a, $x$values (v_faz, 'pagar',
      case when coalesce((pc->>'entrada')::boolean, false) then nullif(p->>'pessoa_id','')::uuid else coalesce(nullif(p->>'financiadora_id','')::uuid, nullif(p->>'pessoa_id','')::uuid) end,
      'Compra nº ' || v_num || case when coalesce((pc->>'entrada')::boolean, false) then ' – entrada' else '' end,$x$);
    execute d;
  end if;

  d := pg_get_functiondef('public.pessoa_cartao_em_uso'::regproc);
  if position('-- V322' in d) = 0 then
    a := $x$  return old;$x$;
    if position(a in d) = 0 then raise exception 'V322: não achei o fim de pessoa_cartao_em_uso'; end if;
    d := replace(d, a, $x$  -- V322
  if exists (select 1 from public.compras where financiadora_pessoa_id = old.id) then
    raise exception 'Esta financiadora tem compras lançadas: não pode ser excluída (pode ser inativada).';
  end if;
  return old;$x$);
    execute d;
  end if;
end $$;

select 'V322 ok | compra financiada: ' || (position('-- V322' in pg_get_functiondef('public.salvar_compra'::regproc)) > 0)::text as conferencia;
