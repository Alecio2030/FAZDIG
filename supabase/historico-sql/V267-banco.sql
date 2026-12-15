-- V267 · Raça escrita no feminino ou com letra dobrada ("cruzada", "cruzadda") é a já cadastrada ("Cruzado"). Pode rodar mais de uma vez; não altera dados.
create or replace function public.raca_chave(p text) returns text language sql immutable set search_path to 'public' as $$
  select regexp_replace(regexp_replace(public.texto_chave(p), '([b-df-hj-np-tv-z])\1+', '\1', 'g'), '[oa]s?$', '')
$$;
create or replace function public.raca_pelo_nome(p_nome text) returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v uuid;
begin
  if public.texto_chave(p_nome) = '' then return null; end if;
  select id into v from racas where public.raca_chave(nome) = public.raca_chave(p_nome) order by (public.texto_chave(nome) = public.texto_chave(p_nome)) desc, created_at limit 1;
  if v is null then insert into racas (nome) values (left(btrim(p_nome), 60)) returning id into v; end if;
  return v;
end $$;
revoke execute on function public.raca_chave(text), public.raca_pelo_nome(text) from public, anon, authenticated;
select 'V267 ok | ' || public.raca_chave('CRUZADDA') || ' = ' || public.raca_chave('Cruzado') as conferencia;
