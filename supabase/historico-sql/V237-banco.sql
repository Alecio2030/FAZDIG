-- V237: NF-e sem venda (transferência, apascentamento, leilão, devolução e outras saídas).
-- Não apaga nem altera dados; pode rodar mais de uma vez.

-- 1) nova operação "Outras saídas" nas Operações fiscais
alter table public.nfe_operacoes drop constraint if exists nfe_operacoes_operacao_check;
alter table public.nfe_operacoes add constraint nfe_operacoes_operacao_check
  check (operacao in ('venda_producao', 'venda_mercadoria', 'remessa_apascentamento', 'retorno_apascentamento', 'transferencia', 'remessa_leilao', 'devolucao', 'outras_saidas'));

-- 2) regras sugeridas para as notas sem venda (qualquer destinatário). Só entram se ainda não houver regra igual;
--    o Produtor/Administrador confere e ajusta em Mais › Nota fiscal (NF-e) › Operações fiscais.
insert into public.nfe_operacoes (operacao, grupo, destino, cliente, natureza, cfop, cst_icms, cst_pis, cst_cofins, observacao) values
  ('transferencia',          'todos',   'interna',       'todos', 'Transferência de produção do estabelecimento', '5151', '41', '49', '49', null),
  ('transferencia',          'todos',   'interestadual', 'todos', 'Transferência de produção do estabelecimento', '6151', '41', '49', '49', null),
  ('transferencia',          'insumos', 'interna',       'todos', 'Transferência de mercadoria adquirida',        '5152', '41', '49', '49', null),
  ('transferencia',          'insumos', 'interestadual', 'todos', 'Transferência de mercadoria adquirida',        '6152', '41', '49', '49', null),
  ('remessa_apascentamento', 'todos',   'interna',       'todos', 'Remessa de gado para apascentamento',          '5949', '50', '49', '49', null),
  ('remessa_apascentamento', 'todos',   'interestadual', 'todos', 'Remessa de gado para apascentamento',          '6949', '50', '49', '49', null),
  ('retorno_apascentamento', 'todos',   'interna',       'todos', 'Retorno de gado recebido para apascentamento', '5949', '50', '49', '49', null),
  ('retorno_apascentamento', 'todos',   'interestadual', 'todos', 'Retorno de gado recebido para apascentamento', '6949', '50', '49', '49', null),
  ('remessa_leilao',         'todos',   'interna',       'todos', 'Remessa para leilão/exposição',                '5914', '50', '49', '49', null),
  ('remessa_leilao',         'todos',   'interestadual', 'todos', 'Remessa para leilão/exposição',                '6914', '50', '49', '49', null),
  ('devolucao',              'todos',   'interna',       'todos', 'Devolução de compra',                          '5201', '90', '49', '49', null),
  ('devolucao',              'todos',   'interestadual', 'todos', 'Devolução de compra',                          '6201', '90', '49', '49', null),
  ('outras_saidas',          'todos',   'interna',       'todos', 'Outra saída não especificada',                 '5949', '90', '49', '49', null),
  ('outras_saidas',          'todos',   'interestadual', 'todos', 'Outra saída não especificada',                 '6949', '90', '49', '49', null)
on conflict do nothing;

-- conferência
select 'V237 ok' as resultado,
  (select count(*) from public.nfe_operacoes where operacao not in ('venda_producao', 'venda_mercadoria')) as regras_sem_venda,
  (select position('outras_saidas' in pg_get_constraintdef(oid)) > 0 from pg_constraint where conname = 'nfe_operacoes_operacao_check') as outras_saidas_ok;
