-- V273: compra paga com cartão de crédito.
-- O cartão é um FORNECEDOR (Pessoas, marcado "É cartão de crédito"). A compra continua sendo de quem vendeu
-- (compras.pessoa_id = posto, loja...), mas o título do Contas a pagar fica no nome do cartão, a prazo,
-- com o vencimento da fatura. Vale para todas as compras (Compras, Despesa sem estoque, Abastecimento, Manutenção).
-- Não apaga nem altera dados; pode rodar mais de uma vez.

alter table public.pessoas add column if not exists cartao_credito boolean not null default false;
alter table public.pessoas add column if not exists cartao_final text;
alter table public.pessoas add column if not exists cartao_dia_fechamento smallint;
alter table public.pessoas add column if not exists cartao_dia_vencimento smallint;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'pessoas_cartao_dias') then
    alter table public.pessoas add constraint pessoas_cartao_dias check (
      (cartao_dia_fechamento is null or cartao_dia_fechamento between 1 and 31) and
      (cartao_dia_vencimento is null or cartao_dia_vencimento between 1 and 31));
  end if;
end $$;

-- sem chave estrangeira: um 2º vínculo compras→pessoas confunde as consultas do app ("more than one relationship"); ver V275
alter table public.compras add column if not exists cartao_pessoa_id uuid;
create index if not exists compras_cartao_pessoa_idx on public.compras (cartao_pessoa_id) where cartao_pessoa_id is not null;

-- Título nascido de uma compra no cartão: o credor é o cartão (as funções de gravar a compra recriam os títulos).
create or replace function public.titulo_compra_no_cartao() returns trigger
language plpgsql as $$
declare v_cartao uuid;
begin
  if new.compra_id is null or new.tipo <> 'pagar' then return new; end if;
  select cartao_pessoa_id into v_cartao from public.compras where id = new.compra_id;
  if v_cartao is not null then new.pessoa_id := v_cartao; end if;
  return new;
end $$;
drop trigger if exists trg_titulo_compra_no_cartao on public.lancamentos;
create trigger trg_titulo_compra_no_cartao before insert on public.lancamentos
  for each row execute function public.titulo_compra_no_cartao();

-- Chamada pelo app logo depois de gravar a compra: marca (ou tira) o cartão e acerta o credor dos títulos.
create or replace function public.compra_no_cartao(p_compra uuid, p_cartao uuid)
returns json language plpgsql as $$
declare v_c record; v_n int;
begin
  select id, pessoa_id, cartao_pessoa_id into v_c from public.compras where id = p_compra;
  if v_c.id is null then raise exception 'Compra não encontrada.'; end if;
  if p_cartao is not null and not exists (select 1 from public.pessoas where id = p_cartao and cartao_credito) then
    raise exception 'Escolha um cartão cadastrado em Pessoas (fornecedor marcado "É cartão de crédito").';
  end if;
  if p_cartao is not null then
    update public.compras set cartao_pessoa_id = p_cartao, pago_na_hora = false, forma_pagamento = 'prazo', conta_bancaria_id = null where id = p_compra;
    update public.lancamentos set pessoa_id = p_cartao, conta_bancaria_id = null
      where compra_id = p_compra and tipo = 'pagar' and situacao <> 'cancelado' and pessoa_id is distinct from p_cartao;
  else
    update public.compras set cartao_pessoa_id = null where id = p_compra and cartao_pessoa_id is not null;
    if v_c.cartao_pessoa_id is not null then
      update public.lancamentos set pessoa_id = v_c.pessoa_id
        where compra_id = p_compra and tipo = 'pagar' and pessoa_id = v_c.cartao_pessoa_id;
    end if;
  end if;
  get diagnostics v_n = row_count;
  return json_build_object('ok', true, 'titulos', v_n);
end $$;
grant execute on function public.compra_no_cartao(uuid, uuid) to authenticated;

-- O cartão Porto Seguro – Valdete (cadastrado em 18/12/2026) e as compras que já estão no nome dele.
update public.pessoas set cartao_credito = true
  where nome = 'CARTÃO DE CRÉDITO PORTO SEGURO - VALDETE' and not cartao_credito;
update public.compras c set cartao_pessoa_id = l.pessoa_id
  from public.lancamentos l join public.pessoas p on p.id = l.pessoa_id and p.cartao_credito
  where l.compra_id = c.id and l.tipo = 'pagar' and c.cartao_pessoa_id is null and c.pessoa_id is distinct from l.pessoa_id;

select 'V273 ok | cartões: ' || (select count(*) from public.pessoas where cartao_credito)
  || ' | compras no cartão: ' || (select count(*) from public.compras where cartao_pessoa_id is not null) as conferencia;
