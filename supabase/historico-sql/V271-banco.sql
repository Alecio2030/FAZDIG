-- Fazenda Digital V271: venda registrada com NF emitida em outro sistema faz a numeração da NF-e daqui pular para o nº seguinte.
-- Só fazendas em Produção, mesma série e mesmo CPF/CNPJ. Salto de mais de 100 números (provável erro de digitação) não mexe.
-- Não apaga nem altera dados já gravados. Pode rodar mais de uma vez.
create or replace function public.venda_avanca_nfe()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_num int; v_serie int; v_doc text;
begin
  if coalesce(trim(new.numero_documento), '') !~ '^[0-9]{1,9}$' then return new; end if;
  if tg_op = 'UPDATE' and new.numero_documento is not distinct from old.numero_documento and new.documento_serie is not distinct from old.documento_serie then return new; end if;
  v_num := trim(new.numero_documento)::int;
  select case when coalesce(trim(new.documento_serie), '') ~ '^[0-9]{1,3}$' then trim(new.documento_serie)::int else c.serie end,
         regexp_replace(coalesce(f.cpf_cnpj, ''), '\D', '', 'g')
    into v_serie, v_doc
    from fazendas f left join nfe_config c on c.fazenda_id = f.id where f.id = new.fazenda_id;
  update nfe_config c set proximo_numero = v_num + 1, updated_at = now()
    from fazendas f
   where f.id = c.fazenda_id and c.ambiente = 1 and c.serie = v_serie
     and (c.fazenda_id = new.fazenda_id or (v_doc <> '' and regexp_replace(coalesce(f.cpf_cnpj, ''), '\D', '', 'g') = v_doc))
     and v_num >= c.proximo_numero and v_num - c.proximo_numero <= 100;
  return new;
end $$;
revoke execute on function public.venda_avanca_nfe() from public, anon, authenticated;
drop trigger if exists venda_avanca_nfe on public.vendas;
create trigger venda_avanca_nfe after insert or update of numero_documento, documento_serie on public.vendas for each row execute function public.venda_avanca_nfe();
select 'V271 ok | ' || count(*) as conferencia from pg_trigger where tgname = 'venda_avanca_nfe';
