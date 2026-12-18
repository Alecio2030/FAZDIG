-- V278: categorias próprias do Imobilizado (além das fixas do sistema), cadastradas na aba Cadastrar do Imobilizado.
-- Cada categoria nova tem método (depreciação/exaustão), vida útil e residual usuais, se trabalha por hora
-- e a conta do Ativo Imobilizado onde os bens dela aparecem no balancete. As categorias fixas continuam nas contas de antes.
-- Não apaga nem altera dados; pode rodar mais de uma vez.

create table if not exists public.imobilizado_categorias (
  id uuid primary key default gen_random_uuid(),
  valor text not null unique,
  rotulo text not null,
  metodo text not null default 'depreciacao' check (metodo in ('depreciacao', 'exaustao')),
  vida numeric check (vida is null or vida > 0),
  residual_perc numeric check (residual_perc is null or (residual_perc >= 0 and residual_perc < 100)),
  usa_hora boolean not null default false,
  conta_plano_id uuid references public.plano_contas (id),
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
alter table public.imobilizado_categorias enable row level security;
drop policy if exists imob_cat_select on public.imobilizado_categorias;
create policy imob_cat_select on public.imobilizado_categorias for select using (public.e_usuario());
drop policy if exists imob_cat_insert on public.imobilizado_categorias;
create policy imob_cat_insert on public.imobilizado_categorias for insert with check (public.e_usuario());
drop policy if exists imob_cat_update on public.imobilizado_categorias;
create policy imob_cat_update on public.imobilizado_categorias for update using (public.e_usuario_completo()) with check (public.e_usuario_completo());
grant select, insert, update on public.imobilizado_categorias to authenticated;

-- Conta do Ativo Imobilizado de uma categoria: as fixas como antes; as novas pela conta escolhida; sem conta, Outros bens.
create or replace function public.conta_imob_codigo(p_categoria text) returns text
language sql stable security definer set search_path = public as $$
  select case
    when p_categoria = 'tratores' then '1.6.01.001'
    when p_categoria = 'maquinas' then '1.6.01.002'
    when p_categoria = 'veiculos' then '1.6.01.004'
    when p_categoria in ('benfeitorias', 'cercas', 'barragens', 'estradas') then '1.6.01.007'
    when p_categoria in ('cafe', 'perene', 'pastagem') then '1.6.01.009'
    else coalesce((select pc.codigo from public.imobilizado_categorias ic join public.plano_contas pc on pc.id = ic.conta_plano_id
                   where ic.valor = p_categoria), '1.6.01.006')
  end;
$$;
grant execute on function public.conta_imob_codigo(text) to authenticated;

-- eventos_patrimonial e balancete_patrimonial_rls: a conta do bem passa a vir de conta_imob_codigo()
-- (troca só o trecho das categorias; não mexe no resto da função; não faz nada se já trocado)
do $$
declare f text; d text; n text;
begin
  foreach f in array array['public.eventos_patrimonial', 'public.balancete_patrimonial_rls'] loop
    d := pg_get_functiondef(f::regproc);
    continue when position('conta_imob_codigo' in d) > 0;
    n := regexp_replace(d, 'when im\.categoria = ''tratores''.*?else ''1\.6\.01\.006'' end,', 'else public.conta_imob_codigo(im.categoria) end,', 'g');
    if position('conta_imob_codigo' in n) = 0 then raise exception '%: trecho das categorias não encontrado', f; end if;
    execute n;
  end loop;
end $$;

select 'V278 ok | categorias próprias: ' || (select count(*) from public.imobilizado_categorias)
  || ' | eventos_patrimonial usa a conta da categoria: ' || (select prosrc like '%conta_imob_codigo%' from pg_proc where proname = 'eventos_patrimonial') as conferencia;
