-- V225: NF-e — Produtos da produção (NCM), NCM no cadastro de insumos e Operações fiscais
-- (CST/CFOP/observação por operação, produto, destino/UF e condição do cliente).
-- Não apaga nem altera dados; pode rodar mais de uma vez.

-- 1) NCM no cadastro de insumos (para vender insumo com nota)
alter table public.insumos add column if not exists ncm text;

-- 2) Produtos da produção (gado, café...): descrição, NCM e unidade da nota
create table if not exists public.produtos_producao (
  id uuid primary key default gen_random_uuid(),
  descricao text not null,
  grupo text not null check (grupo in ('bovinos', 'bubalinos', 'cafe', 'outros')),
  ncm text not null check (ncm ~ '^[0-9]{8}$'),
  unidade text not null default 'UN',
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists produtos_producao_descricao on public.produtos_producao (lower(descricao));
alter table public.produtos_producao enable row level security;
drop policy if exists produtos_producao_ler on public.produtos_producao;
create policy produtos_producao_ler on public.produtos_producao for select to authenticated using (true);
drop policy if exists produtos_producao_gravar on public.produtos_producao;
create policy produtos_producao_gravar on public.produtos_producao for all to authenticated
  using (public.nfe_pode_configurar()) with check (public.nfe_pode_configurar());
grant select, insert, update, delete on public.produtos_producao to authenticated;

insert into public.produtos_producao (descricao, grupo, ncm, unidade) values
  ('Bovinos', 'bovinos', '01022990', 'CAB'),
  ('Bubalinos', 'bubalinos', '01023990', 'CAB'),
  ('Café cru em grão', 'cafe', '09011110', 'SC')
on conflict do nothing;

-- 3) Operações fiscais: a regra que a nota usa, escolhida pela operação, produto, destino (UF) e condição do cliente
create table if not exists public.nfe_operacoes (
  id uuid primary key default gen_random_uuid(),
  operacao text not null check (operacao in ('venda_producao', 'venda_mercadoria', 'remessa_apascentamento', 'retorno_apascentamento', 'transferencia', 'remessa_leilao', 'devolucao')),
  grupo text not null check (grupo in ('bovinos', 'bubalinos', 'cafe', 'insumos', 'outros', 'todos')),
  destino text not null check (destino in ('interna', 'interestadual')),
  uf_destino text,               -- só para uma UF (vazio = qualquer UF do destino)
  cliente text not null check (cliente in ('contribuinte', 'produtor', 'nao_contribuinte', 'todos')),
  natureza text not null,
  cfop text not null check (cfop ~ '^[1-7][0-9]{3}$'),
  cst_icms text not null,
  aliquota_icms numeric not null default 0,
  reducao_bc numeric not null default 0,
  cst_pis text not null default '08',
  cst_cofins text not null default '08',
  perc_tributos numeric not null default 0,   -- valor aproximado dos tributos (Lei 12.741), % sobre o valor dos produtos
  observacao text,                             -- vai nas informações complementares; aceita {VALOR_TRIBUTOS} e {PERC_TRIBUTOS}
  ativo boolean not null default true,
  updated_at timestamptz not null default now()
);
create unique index if not exists nfe_operacoes_chave on public.nfe_operacoes (operacao, grupo, destino, coalesce(uf_destino, ''), cliente);
alter table public.nfe_operacoes enable row level security;
drop policy if exists nfe_operacoes_ler on public.nfe_operacoes;
create policy nfe_operacoes_ler on public.nfe_operacoes for select to authenticated using (true);
drop policy if exists nfe_operacoes_gravar on public.nfe_operacoes;
create policy nfe_operacoes_gravar on public.nfe_operacoes for all to authenticated
  using (public.nfe_pode_configurar()) with check (public.nfe_pode_configurar());
grant select, insert, update, delete on public.nfe_operacoes to authenticated;

-- Traz a tributação padrão antiga (V157) como regras "qualquer cliente"
insert into public.nfe_operacoes (operacao, grupo, destino, cliente, natureza, cfop, cst_icms, aliquota_icms, reducao_bc, cst_pis, cst_cofins, observacao)
select case when r.produto = 'outros' then 'venda_mercadoria' else 'venda_producao' end,
       case when r.produto = 'outros' then 'insumos' else r.produto end,
       r.destino, 'todos', r.natureza, r.cfop, r.cst_icms, r.aliquota_icms, r.reducao_bc, r.cst_pis, r.cst_cofins, r.texto_legal
from public.nfe_regras r
on conflict do nothing;

-- Regra copiada da NF-e autorizada do Sítio Dois Amigos (nº 58, 02/12/2026): gado para frigorífico (contribuinte) dentro do ES
insert into public.nfe_operacoes (operacao, grupo, destino, cliente, natureza, cfop, cst_icms, aliquota_icms, cst_pis, cst_cofins, perc_tributos, observacao)
values ('venda_producao', 'bovinos', 'interna', 'contribuinte', 'Venda de produção do estabelecimento', '5101', '51', 0, '08', '08', 30.45,
        'Valor aprox. dos tributos R$ {VALOR_TRIBUTOS} ({PERC_TRIBUTOS}%) - Fonte IBPT. ICMS DIFERIDO CONF. ART. 328 DO RICMS-ES.')
on conflict do nothing;

-- conferência
select 'V225 ok' as resultado,
  (select count(*) from public.produtos_producao) as produtos_producao,
  (select count(*) from public.nfe_operacoes) as operacoes_fiscais,
  (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'insumos' and column_name = 'ncm') as ncm_insumos;
