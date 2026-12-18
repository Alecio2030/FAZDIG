-- V279: compra de gado (e entrada por parceria) sem nº de lote era recusada pela regra da tabela
-- "mov_tem_lote" (a V238 liberou só a função). A regra passa a aceitar compra e entrada por parceria sem lote;
-- o lote pode ser informado depois. Não apaga nem altera dados; pode rodar mais de uma vez.
alter table public.movimentacoes drop constraint if exists mov_tem_lote;
alter table public.movimentacoes add constraint mov_tem_lote check (
  lote_origem_id is not null or lote_destino_id is not null
  or tipo in ('venda', 'morte', 'saida_parceria', 'compra', 'entrada_parceria'));

select 'V279 ok | ' || pg_get_constraintdef(oid) as conferencia from pg_constraint where conname = 'mov_tem_lote';
