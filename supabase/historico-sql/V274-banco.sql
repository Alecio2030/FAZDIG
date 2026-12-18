-- V274: balancete (sintético e analítico) passava dos 8 s do Supabase e não abria ("statement timeout").
-- Causa: as regras de acesso (RLS) chamam acesso_fazenda() e ve_financeiro() em cada linha lida.
-- Correção: a permissão é conferida UMA vez no começo; quem vê o financeiro de todas as unidades pedidas
-- soma direto (sem a conferência linha a linha); os demais continuam pelo caminho de antes (com RLS).
-- O resultado é o mesmo; não apaga nem altera dados; pode rodar mais de uma vez.

-- 1) as funções de antes ficam com o sufixo _rls (só na primeira vez)
do $$ begin
  if not exists (select 1 from pg_proc where proname = 'balancete_resultado_rls' and pronamespace = 'public'::regnamespace) then
    alter function public.balancete_resultado(uuid[], date, date, integer) rename to balancete_resultado_rls;
  end if;
  if not exists (select 1 from pg_proc where proname = 'balancete_patrimonial_rls' and pronamespace = 'public'::regnamespace) then
    alter function public.balancete_patrimonial(date) rename to balancete_patrimonial_rls;
  end if;
end $$;

-- 2) quem vê tudo o que pediu: financeiro de cada unidade (o Administrativo = zero-uuid ou nulo)
create or replace function public.ve_financeiro_de_todas(p_fazendas uuid[])
returns boolean language sql stable security definer set search_path = public as $$
  select public.e_admin_sistema()
      or (auth.uid() is not null and coalesce(array_length(p_fazendas, 1), 0) > 0
          and not exists (
            select 1 from unnest(p_fazendas) f
            where not (case when f is null or f = '00000000-0000-0000-0000-000000000000'::uuid
                            then public.ve_financeiro(null)
                            else public.acesso_fazenda(f) and public.ve_financeiro(f) end)));
$$;

-- 3) caminho rápido: confere de novo e soma sem RLS (definer)
create or replace function public.balancete_resultado_rapido(p_fazendas uuid[], p_de date, p_ate date, p_grau integer)
returns table(codigo text, nome text, grau integer, analitica boolean, valor numeric, qtde integer)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.ve_financeiro_de_todas(p_fazendas) then raise exception 'Sem acesso ao financeiro de todas as unidades pedidas.'; end if;
  return query select * from public.balancete_resultado_rls(p_fazendas, p_de, p_ate, p_grau);
end $$;

create or replace function public.balancete_patrimonial_rapido(p_ate date)
returns table(codigo text, nome text, grau integer, valor numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.ve_financeiro_de_todas(array(select id from public.fazendas) || '00000000-0000-0000-0000-000000000000'::uuid) then
    raise exception 'Sem acesso ao financeiro de todas as unidades.';
  end if;
  return query select * from public.balancete_patrimonial_rls(p_ate);
end $$;

-- 4) os nomes que o app chama: escolhem o caminho
create or replace function public.balancete_resultado(p_fazendas uuid[], p_de date, p_ate date, p_grau integer)
returns table(codigo text, nome text, grau integer, analitica boolean, valor numeric, qtde integer)
language plpgsql stable as $$
begin
  if public.ve_financeiro_de_todas(p_fazendas) then
    return query select * from public.balancete_resultado_rapido(p_fazendas, p_de, p_ate, p_grau);
  else
    return query select * from public.balancete_resultado_rls(p_fazendas, p_de, p_ate, p_grau);
  end if;
end $$;

create or replace function public.balancete_patrimonial(p_ate date)
returns table(codigo text, nome text, grau integer, valor numeric)
language plpgsql stable as $$
begin
  if public.ve_financeiro_de_todas(array(select id from public.fazendas) || '00000000-0000-0000-0000-000000000000'::uuid) then
    return query select * from public.balancete_patrimonial_rapido(p_ate);
  else
    return query select * from public.balancete_patrimonial_rls(p_ate);
  end if;
end $$;

revoke execute on function public.balancete_resultado_rapido(uuid[], date, date, integer) from public, anon;
revoke execute on function public.balancete_patrimonial_rapido(date) from public, anon;
grant execute on function public.balancete_resultado(uuid[], date, date, integer), public.balancete_patrimonial(date),
  public.balancete_resultado_rapido(uuid[], date, date, integer), public.balancete_patrimonial_rapido(date),
  public.ve_financeiro_de_todas(uuid[]) to authenticated;

select 'V274 ok | balancete: ' || (select count(*) from pg_proc where proname like 'balancete_%' and pronamespace = 'public'::regnamespace) || ' funções' as conferencia;
