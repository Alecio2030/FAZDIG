-- V286 (parte 2): o grupo 4.50 (Administrativo) deixa de receber custos e despesas.
-- Custo ou despesa sem fazenda vai para a fazenda padrão (Fazenda das Garças); sem conta definida, em Outras Despesas (4.02.10.099).

create or replace function public.fazenda_padrao() returns uuid
language sql stable security definer set search_path to 'public'
as $f$ select id from fazendas where id = 'f47d0948-5ddc-407e-a15d-5205f9c41c83' and ativa $f$;

-- conta do grupo 4 sem fazenda = conta da fazenda padrão
do $m$
declare d text; n text;
begin
  d := pg_get_functiondef('public.conta_na_unidade(uuid,uuid,uuid)'::regprocedure);
  n := replace(d, 'v_lado := split_part(c.codigo, ''.'', 1);', $r$v_lado := split_part(c.codigo, '.', 1);
  -- V286: custo ou despesa sem fazenda é da fazenda padrão, nunca do Administrativo; "a classificar" vira Outras Despesas
  if p_faz is null and v_lado = '4' and public.fazenda_padrao() is not null then
    v_id := public.conta_na_unidade(p_conta, public.fazenda_padrao(), p_centro);
    select o.id into v_id from plano_contas x join plano_contas o
      on o.codigo = case when x.codigo like '%.999' then split_part(x.codigo, '.', 1) || '.' || split_part(x.codigo, '.', 2) || '.10.099' else x.codigo end
     where x.id = v_id;
    return v_id;
  end if;$r$);
  if n = d or d like '%fazenda_padrao%' then n := null; end if;
  if n is null and d not like '%fazenda_padrao%' then raise exception 'conta_na_unidade: trecho nao encontrado'; end if;
  if n is not null then execute n; end if;

  d := pg_get_functiondef('public.conta_depreciacao(uuid,uuid,boolean)'::regprocedure);
  n := replace(d, 'begin' || chr(10) || '  select coalesce(pc.codigo, pp.codigo) into v_cod', 'begin' || chr(10) || '  p_faz := coalesce(p_faz, public.fazenda_padrao());' || chr(10) || '  select coalesce(pc.codigo, pp.codigo) into v_cod');
  if n = d or d like '%fazenda_padrao%' then n := null; end if;
  if n is null and d not like '%fazenda_padrao%' then raise exception 'conta_depreciacao: trecho nao encontrado'; end if;
  if n is not null then execute n; end if;
end $m$;

create or replace function public.despesa_fazenda_padrao() returns trigger
language plpgsql security definer set search_path to 'public'
as $f$
declare v_desp boolean;
begin
  if new.fazenda_id is not null then return new; end if;
  v_desp := exists (select 1 from plano_contas where id = new.conta_contabil_id and codigo like '4.%');
  if tg_table_name = 'compras' then v_desp := v_desp or (to_jsonb(new)->>'tipo' = 'despesa' and new.conta_contabil_id is null); end if;
  if not v_desp then return new; end if;
  new.fazenda_id := coalesce((select fazenda_id from centros_custo where id = new.centro_custo_id), public.fazenda_padrao());
  new.conta_contabil_id := public.conta_na_unidade(new.conta_contabil_id, null::uuid, new.centro_custo_id);
  return new;
end $f$;

-- a ordem é a do nome: depois de classificar_lancamento e antes de ajustar_conta_unidade
drop trigger if exists trg_classificar_lancamento_padrao on public.lancamentos;
create trigger trg_classificar_lancamento_padrao before insert or update of conta_contabil_id, fazenda_id on public.lancamentos
  for each row execute function public.despesa_fazenda_padrao();
drop trigger if exists trg_a_fazenda_padrao on public.compras;
create trigger trg_a_fazenda_padrao before insert or update of conta_contabil_id, fazenda_id on public.compras
  for each row execute function public.despesa_fazenda_padrao();

-- o item segue a fazenda da compra
create or replace function public.item_segue_compra() returns trigger
language plpgsql security definer set search_path to 'public'
as $f$ begin
  if new.fazenda_id is null then new.fazenda_id := (select fazenda_id from compras where id = new.compra_id); end if;
  return new;
end $f$;
drop trigger if exists trg_item_segue_compra on public.compra_itens;
create trigger trg_item_segue_compra before insert on public.compra_itens for each row execute function public.item_segue_compra();

revoke execute on function public.despesa_fazenda_padrao(), public.item_segue_compra() from public, anon, authenticated;


select 'V286-2 ok | conta sem fazenda: ' || (select p.codigo from plano_contas p where p.id = public.conta_na_unidade((select id from plano_contas where codigo = '4.50.10.999'), null::uuid, null::uuid)) as conferencia;
