-- V249: trava da série da NF-e por CPF/CNPJ do emitente.
-- A chave de acesso da NF-e de produtor pessoa física leva o CPF, e não a Inscrição Estadual.
-- Por isso duas fazendas (IEs) do mesmo CPF/CNPJ não podem usar a mesma série: a nota nº 1 de uma
-- bateria com a nº 1 da outra (rejeição por duplicidade). Cada IE fica com a sua série.
-- Não apaga nem altera dados; pode rodar mais de uma vez.

create or replace function public.nfe_config_trava_serie()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare
  v_doc text;
  v_outra text;
begin
  -- só confere quando a série muda, numa configuração nova ou ao passar a fazenda para Produção
  if tg_op = 'UPDATE' and new.serie is not distinct from old.serie
     and not (new.ambiente = 1 and old.ambiente is distinct from 1) then
    return new;
  end if;
  select regexp_replace(coalesce(f.cpf_cnpj, ''), '\D', '', 'g') into v_doc from fazendas f where f.id = new.fazenda_id;
  if coalesce(v_doc, '') = '' or new.serie is null then
    return new;
  end if;
  select f.nome into v_outra
    from nfe_config c join fazendas f on f.id = c.fazenda_id
   where c.fazenda_id <> new.fazenda_id
     and c.serie = new.serie
     and regexp_replace(coalesce(f.cpf_cnpj, ''), '\D', '', 'g') = v_doc
   limit 1;
  if v_outra is not null then
    raise exception 'A série % já é usada pela fazenda % do mesmo CPF/CNPJ. Cada Inscrição Estadual do mesmo titular precisa de uma série própria (ex.: 921, 922...), senão as notas se repetem na Sefaz.', new.serie, v_outra;
  end if;
  return new;
end $$;

drop trigger if exists nfe_config_trava_serie on public.nfe_config;
create trigger nfe_config_trava_serie
  before insert or update on public.nfe_config
  for each row execute function public.nfe_config_trava_serie();

-- conferência: trava criada e fazendas do mesmo titular que ainda dividem a série (acertar antes de ir para Produção)
select 'V249 ok' as resultado,
  (select count(*) from pg_trigger where tgname = 'nfe_config_trava_serie') as trava,
  (select count(*) from (
     select regexp_replace(coalesce(f.cpf_cnpj, ''), '\D', '', 'g') d, c.serie
       from nfe_config c join fazendas f on f.id = c.fazenda_id
      where coalesce(f.cpf_cnpj, '') <> ''
      group by 1, 2 having count(*) > 1) x) as series_repetidas_no_mesmo_titular;
