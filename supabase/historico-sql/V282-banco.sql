-- V282: regras de acesso (RLS) rápidas. As regras chamavam acesso_fazenda()/ve_financeiro() em CADA linha lida;
-- com milhares de lançamentos, consultas grandes (balancete, razão, relatórios) passavam dos 8 s do Supabase.
-- Agora a lista de fazendas da pessoa é calculada UMA vez por consulta ((select ...) = InitPlan) e cada linha só
-- confere se a fazenda está na lista. A regra é a mesma: ninguém passa a ver nada a mais nem a menos
-- (conferido contando as linhas visíveis de cada usuário em todas as tabelas, antes e depois).
-- Não apaga nem altera dados; pode rodar mais de uma vez.

-- fazendas ativas da pessoa / as que ela vê no financeiro (mesma regra de acesso_fazenda e ve_financeiro)
create or replace function public.minhas_fazendas() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(uf.fazenda_id), '{}') from public.usuarios_fazenda uf where uf.user_id = auth.uid() and uf.ativo;
$$;
create or replace function public.minhas_fazendas_fin() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(uf.fazenda_id), '{}') from public.usuarios_fazenda uf
  where uf.user_id = auth.uid() and uf.ativo and (uf.financeiro or uf.perfil in ('dono', 'admin'));
$$;
grant execute on function public.minhas_fazendas(), public.minhas_fazendas_fin() to authenticated;

-- reescreve as regras: acesso_fazenda(x) / ve_financeiro(x) / funções sem argumento / auth.uid()
create or replace function public._rls_rapida(e text) returns text language plpgsql immutable as $$
declare r text := e;
begin
  if r is null then return null; end if;
  r := replace(r, 've_financeiro(NULL::uuid)', '§VFN§');
  r := regexp_replace(r, '(?:public\.)?acesso_fazenda\(([a-zA-Z_][a-zA-Z0-9_\.]*)\)',
         '(§ADM§ OR (\1 IS NULL AND §VFN§) OR COALESCE(\1 = ANY (§MF§), false))', 'g');
  r := regexp_replace(r, '(?:public\.)?ve_financeiro\(([a-zA-Z_][a-zA-Z0-9_\.]*)\)',
         '((\1 IS NULL AND §VFN§) OR COALESCE(\1 = ANY (§MFF§), false))', 'g');
  r := regexp_replace(r, '(?<!SELECT )(?<!SELECT public\.)(?:public\.)?e_admin_sistema\(\)', '§ADM§', 'g');
  r := regexp_replace(r, '(?<!SELECT )(?<!SELECT public\.)(?:public\.)?e_usuario\(\)', '(SELECT public.e_usuario())', 'g');
  r := regexp_replace(r, '(?<!SELECT )(?<!SELECT public\.)(?:public\.)?e_usuario_completo\(\)', '(SELECT public.e_usuario_completo())', 'g');
  r := regexp_replace(r, '(?<!SELECT )(?<!SELECT public\.)(?:public\.)?e_dono\(\)', '(SELECT public.e_dono())', 'g');
  r := regexp_replace(r, '(?<!SELECT )(?<!SELECT public\.)(?:public\.)?sistema_sem_usuarios\(\)', '(SELECT public.sistema_sem_usuarios())', 'g');
  r := regexp_replace(r, '(?<!SELECT )auth\.uid\(\)', '(SELECT auth.uid())', 'g');
  r := replace(r, '§VFN§', '(SELECT public.ve_financeiro(NULL::uuid))');
  r := replace(r, '§ADM§', '(SELECT public.e_admin_sistema())');
  r := replace(r, '§MFF§', '(SELECT public.minhas_fazendas_fin())::uuid[]');
  r := replace(r, '§MF§', '(SELECT public.minhas_fazendas())::uuid[]');
  return r;
end $$;

do $$
declare p record; q text; w text; n int := 0;
begin
  for p in select schemaname, tablename, policyname, cmd, qual, with_check from pg_policies
           where schemaname = 'public'
             and (coalesce(qual, '') || coalesce(with_check, '')) ~ '(acesso_fazenda\(|ve_financeiro\(|e_admin_sistema\(\)|e_usuario\(\)|e_usuario_completo\(\)|e_dono\(\)|sistema_sem_usuarios\(\)|auth\.uid\(\))'
             and (coalesce(qual, '') || coalesce(with_check, '')) !~ 'minhas_fazendas' loop
    q := public._rls_rapida(p.qual);
    w := public._rls_rapida(p.with_check);
    if q is distinct from p.qual and w is distinct from p.with_check then
      execute format('alter policy %I on %I.%I using (%s) with check (%s)', p.policyname, p.schemaname, p.tablename, q, w);
    elsif q is distinct from p.qual then
      execute format('alter policy %I on %I.%I using (%s)', p.policyname, p.schemaname, p.tablename, q);
    elsif w is distinct from p.with_check then
      execute format('alter policy %I on %I.%I with check (%s)', p.policyname, p.schemaname, p.tablename, w);
    end if;
    n := n + 1;
  end loop;
  raise notice 'V282: % regras reescritas', n;
end $$;

-- com as regras rápidas, o balancete volta a ter um caminho só (o atalho da V274 sai: ele exigia acesso a todas
-- as unidades, inclusive o Particular, e recusava quem não tinha)
create or replace function public.balancete_resultado(p_fazendas uuid[], p_de date, p_ate date, p_grau integer)
returns table(codigo text, nome text, grau integer, analitica boolean, valor numeric, qtde integer)
language sql stable as $$
  select * from public.balancete_resultado_rls(p_fazendas, p_de, p_ate, p_grau);
$$;
create or replace function public.balancete_patrimonial(p_ate date)
returns table(codigo text, nome text, grau integer, valor numeric)
language sql stable as $$
  select * from public.balancete_patrimonial_rls(p_ate);
$$;
drop function if exists public.balancete_resultado_rapido(uuid[], date, date, integer);
drop function if exists public.balancete_patrimonial_rapido(date);
drop function if exists public.ve_financeiro_de_todas(uuid[]);

select 'V282 ok | regras com a lista rápida: ' || (select count(*) from pg_policies where schemaname = 'public' and (coalesce(qual,'') || coalesce(with_check,'')) ~ 'minhas_fazendas|e_admin_sistema|e_usuario')
  || ' | ainda chamando por linha: ' || (select count(*) from pg_policies where schemaname = 'public' and (coalesce(qual,'') || coalesce(with_check,'')) ~ '(^|[^.])(acesso_fazenda|ve_financeiro)\((?!NULL)') as conferencia;
