-- V253 – Reprodução: DEPs do sêmen, estoque de embriões com DEPs e acasalamento pela matriz ou pelo touro.
-- Não apaga nem altera dados. Pode rodar mais de uma vez.

-- 1) Características em que o menor valor é o melhor (peso ao nascer, gestação, idade ao 1º parto, consumo residual)
alter table public.dep_caracteristicas add column if not exists menor_melhor boolean not null default false;
update public.dep_caracteristicas set menor_melhor = true
 where not menor_melhor and sigla in ('PN', 'PN-ED', 'PG', 'IPP', 'CAR');

-- 2) DEPs do sêmen (o produto Sêmen do cadastro de insumos)
alter table public.insumos add column if not exists dep_programa text;
create table if not exists public.insumo_deps (
  insumo_id uuid not null references public.insumos(id) on delete cascade,
  caracteristica_id uuid not null references public.dep_caracteristicas(id) on delete cascade,
  dep numeric, acuracia numeric, classe numeric,
  primary key (insumo_id, caracteristica_id)
);
alter table public.insumo_deps enable row level security;
drop policy if exists insumo_deps_select on public.insumo_deps;
create policy insumo_deps_select on public.insumo_deps for select using (e_usuario());
drop policy if exists insumo_deps_insert on public.insumo_deps;
create policy insumo_deps_insert on public.insumo_deps for insert with check (e_usuario());
drop policy if exists insumo_deps_update on public.insumo_deps;
create policy insumo_deps_update on public.insumo_deps for update using (e_usuario()) with check (e_usuario());
drop policy if exists insumo_deps_delete on public.insumo_deps;
create policy insumo_deps_delete on public.insumo_deps for delete using (e_usuario());

-- 3) Estoque de embriões (da coleta, comprados ou de outra origem), cada um com o seu número
create table if not exists public.embrioes (
  id uuid primary key default gen_random_uuid(),
  fazenda_id uuid not null references public.fazendas(id) on delete cascade,
  numero int,
  data date not null default current_date,
  origem text not null default 'coleta' check (origem in ('coleta', 'compra', 'outro')),
  coleta_id uuid references public.repro_eventos(id) on delete set null,
  tecnica text check (tecnica in ('te', 'fiv')),
  doadora_id uuid references public.animais(id) on delete set null,
  doadora_externa text,
  touro_id uuid references public.animais(id) on delete set null,
  semen_id uuid references public.insumos(id) on delete set null,
  touro_externo text,
  raca text,
  sexo char(1) check (sexo in ('F', 'M')),
  qualidade text,
  local text,
  fornecedor_id uuid references public.pessoas(id) on delete set null,
  valor numeric,
  dep_programa text,
  situacao text not null default 'estoque' check (situacao in ('estoque', 'transferido', 'descartado', 'vendido')),
  receptora_id uuid references public.animais(id) on delete set null,
  servico_id uuid references public.repro_eventos(id) on delete set null,
  data_saida date,
  observacoes text,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (fazenda_id, numero)
);
create index if not exists embrioes_fazenda_situacao on public.embrioes (fazenda_id, situacao);
alter table public.embrioes enable row level security;
drop policy if exists embrioes_select on public.embrioes;
create policy embrioes_select on public.embrioes for select using (acesso_fazenda(fazenda_id));
drop policy if exists embrioes_insert on public.embrioes;
create policy embrioes_insert on public.embrioes for insert with check (acesso_fazenda(fazenda_id));
drop policy if exists embrioes_update on public.embrioes;
create policy embrioes_update on public.embrioes for update using (acesso_fazenda(fazenda_id)) with check (acesso_fazenda(fazenda_id));
drop policy if exists embrioes_delete on public.embrioes;
create policy embrioes_delete on public.embrioes for delete using (acesso_completo(fazenda_id));

-- número seguinte por fazenda
create or replace function public.embrioes_numerar() returns trigger language plpgsql as $$
begin
  if new.numero is null then
    perform pg_advisory_xact_lock(hashtext('embrioes' || new.fazenda_id::text));
    select coalesce(max(numero), 0) + 1 into new.numero from public.embrioes where fazenda_id = new.fazenda_id;
  end if;
  return new;
end $$;
drop trigger if exists embrioes_numerar on public.embrioes;
create trigger embrioes_numerar before insert on public.embrioes for each row execute function public.embrioes_numerar();

-- DEPs do embrião informadas (catálogo de venda); sem elas, o app calcula pela média das DEPs do pai e da mãe
create table if not exists public.embriao_deps (
  embriao_id uuid not null references public.embrioes(id) on delete cascade,
  caracteristica_id uuid not null references public.dep_caracteristicas(id) on delete cascade,
  dep numeric, acuracia numeric, classe numeric,
  primary key (embriao_id, caracteristica_id)
);
alter table public.embriao_deps enable row level security;
drop policy if exists embriao_deps_all on public.embriao_deps;
create policy embriao_deps_all on public.embriao_deps for all
  using (exists (select 1 from public.embrioes e where e.id = embriao_id and acesso_fazenda(e.fazenda_id)))
  with check (exists (select 1 from public.embrioes e where e.id = embriao_id and acesso_fazenda(e.fazenda_id)));

-- 4) Acasalamentos planejados (matriz × touro ou sêmen), escolhidos pelas DEPs
create table if not exists public.acasalamentos (
  id uuid primary key default gen_random_uuid(),
  fazenda_id uuid not null references public.fazendas(id) on delete cascade,
  femea_id uuid not null references public.animais(id) on delete cascade,
  touro_id uuid references public.animais(id) on delete set null,
  semen_id uuid references public.insumos(id) on delete set null,
  programa text,
  criterio text,
  deps_cria jsonb,
  parentesco numeric,
  data date not null default current_date,
  situacao text not null default 'planejado' check (situacao in ('planejado', 'feito', 'cancelado')),
  servico_id uuid references public.repro_eventos(id) on delete set null,
  observacoes text,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  check (touro_id is not null or semen_id is not null)
);
create index if not exists acasalamentos_femea on public.acasalamentos (femea_id, situacao);
alter table public.acasalamentos enable row level security;
drop policy if exists acasalamentos_select on public.acasalamentos;
create policy acasalamentos_select on public.acasalamentos for select using (acesso_fazenda(fazenda_id));
drop policy if exists acasalamentos_insert on public.acasalamentos;
create policy acasalamentos_insert on public.acasalamentos for insert with check (acesso_fazenda(fazenda_id));
drop policy if exists acasalamentos_update on public.acasalamentos;
create policy acasalamentos_update on public.acasalamentos for update using (acesso_fazenda(fazenda_id)) with check (acesso_fazenda(fazenda_id));
drop policy if exists acasalamentos_delete on public.acasalamentos;
create policy acasalamentos_delete on public.acasalamentos for delete using (acesso_fazenda(fazenda_id));

-- 5) Serviço (IA/IATF/TE) ligado ao sêmen e ao embrião usados
alter table public.repro_eventos add column if not exists semen_id uuid references public.insumos(id) on delete set null;
alter table public.repro_eventos add column if not exists embriao_id uuid references public.embrioes(id) on delete set null;

select 'V253 ok | embriões: ' || (select count(*) from public.embrioes) ||
       ' | acasalamentos: ' || (select count(*) from public.acasalamentos) ||
       ' | características menor é melhor: ' || (select count(*) from public.dep_caracteristicas where menor_melhor) as conferencia;
