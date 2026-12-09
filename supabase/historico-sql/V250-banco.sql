-- V250: acessos por operação (Não abre / Consulta / Abre) e nome do perfil livre (Gerente, Capataz, Vaqueiro, Veterinário...).
-- usuarios_fazenda e convites_acesso ganham "cargo" (nome do perfil) e "acessos" (jsonb: {"pecuario.animais": "abre", "mais.estoque": "consulta", ...}).
-- O "perfil" continua como tipo interno (dono, admin, escritorio, gerente, vaqueiro), escolhido pelo app a partir do que foi marcado.
-- Não apaga nem altera dados; pode rodar mais de uma vez.

alter table public.usuarios_fazenda add column if not exists cargo text;
alter table public.usuarios_fazenda add column if not exists acessos jsonb;
alter table public.convites_acesso add column if not exists cargo text;
alter table public.convites_acesso add column if not exists acessos jsonb;

-- salvar_acesso: mesmos passos de antes, mais o nome do perfil e as operações
drop function if exists public.salvar_acesso(text, text, text, text, uuid[], boolean, jsonb, boolean, text[]);
create or replace function public.salvar_acesso(
  p_email text, p_nome text, p_perfil text, p_nivel text, p_fazendas uuid[], p_ativo boolean default true,
  p_agendas jsonb default null, p_financeiro boolean default null, p_modulos text[] default null,
  p_cargo text default null, p_acessos jsonb default null)
returns json language plpgsql security definer set search_path to 'public' as $$
declare
  v_email text := lower(trim(p_email)); v_user uuid; f uuid; d jsonb;
  v_adm boolean := public.e_admin_sistema();
  v_dono boolean := p_perfil = 'dono';
  v_faz uuid[] := p_fazendas;
  v_nivel text := case when p_perfil in ('admin', 'dono') then 'completo' when p_perfil = 'vaqueiro' then 'lancamento' else p_nivel end;
  v_fin boolean := case when p_perfil in ('admin', 'dono') then true when p_perfil = 'vaqueiro' then false else coalesce(p_financeiro, p_perfil = 'escritorio') end;
  v_mod text[] := case when p_perfil = 'vaqueiro' then array['pecuario'] when p_perfil in ('admin', 'dono') or p_modulos is null then null
                       else array(select distinct m from unnest(p_modulos) m where m in ('pecuario', 'agricola', 'frota', 'mais')) end;
  v_cargo text := case when p_perfil in ('admin', 'dono') then null else nullif(trim(p_cargo), '') end;
  v_acessos jsonb := case when p_perfil in ('admin', 'dono') or jsonb_typeof(p_acessos) is distinct from 'object' then null else p_acessos end;
begin
  if not public.e_dono() then raise exception 'Só o dono ou o administrador pode liberar ou alterar acessos.'; end if;
  if v_email is null or v_email !~ '^\S+@\S+\.\S+$' then raise exception 'E-mail inválido.'; end if;
  if p_perfil not in ('gerente', 'funcionario', 'escritorio', 'admin', 'dono', 'vaqueiro') then raise exception 'Perfil inválido.'; end if;
  if v_dono and not v_adm then raise exception 'Só o administrador do sistema cadastra o Produtor (dono).'; end if;
  if v_nivel not in ('completo', 'lancamento') then raise exception 'Nível de acesso inválido.'; end if;
  if exists (select 1 from admins_sistema where email = v_email) then raise exception 'Este e-mail é do administrador do sistema e não é alterado por aqui.'; end if;
  if v_dono and p_ativo then select array_agg(id) into v_faz from fazendas where ativa; end if;
  -- V137: Particular dos sócios
  if p_ativo and not v_dono then
    if p_perfil in ('admin', 'escritorio') then
      select array_agg(distinct x) into v_faz from (select unnest(coalesce(v_faz, '{}'::uuid[])) x union select id from fazendas where ativa and tipo = 'particular') s;
    else
      select array_agg(x) into v_faz from unnest(coalesce(v_faz, '{}'::uuid[])) x where not exists (select 1 from fazendas fz where fz.id = x and fz.tipo = 'particular');
    end if;
  end if;
  if p_ativo and coalesce(array_length(v_faz, 1), 0) = 0 then raise exception 'Marque pelo menos uma fazenda.'; end if;

  select id into v_user from auth.users where lower(email) = v_email;
  if v_user = auth.uid() then raise exception 'Você não pode alterar o seu próprio acesso.'; end if;
  if not v_adm and v_user is not null and exists (select 1 from usuarios_fazenda where user_id = v_user and perfil = 'dono') then
    raise exception 'Esta pessoa é dona do sistema; o acesso dela não pode ser alterado aqui.';
  end if;

  delete from convites_acesso where email = v_email;

  delete from agenda_participantes where email = v_email;
  if p_ativo and not v_dono then
    if p_agendas is null then
      if p_perfil in ('gerente', 'escritorio') then
        insert into agenda_participantes (email, agenda, fazenda_id) select v_email, 'fazenda', x from unnest(v_faz) x where exists (select 1 from fazendas fz where fz.id = x and fz.tipo = 'fazenda');
      end if;
      if p_perfil = 'escritorio' then
        insert into agenda_participantes (email, agenda, fazenda_id) values (v_email, 'escritorio', null);
      end if;
    else
      for d in select * from jsonb_array_elements(p_agendas) loop
        if d->>'agenda' in ('escritorio', 'produtor', 'admin', 'todas_fazendas') then
          if not exists (select 1 from agenda_participantes where email = v_email and agenda = d->>'agenda') then
            insert into agenda_participantes (email, agenda, fazenda_id) values (v_email, d->>'agenda', null);
          end if;
        elsif d->>'agenda' = 'fazenda' and exists (select 1 from fazendas where id = nullif(d->>'fazenda_id', '')::uuid) then
          if not exists (select 1 from agenda_participantes where email = v_email and agenda = 'fazenda' and fazenda_id = (d->>'fazenda_id')::uuid) then
            insert into agenda_participantes (email, agenda, fazenda_id) values (v_email, 'fazenda', (d->>'fazenda_id')::uuid);
          end if;
        end if;
      end loop;
    end if;
  end if;

  if v_dono and p_ativo then
    update produtor set email = v_email where id = (select id from produtor order by created_at limit 1) and coalesce(email, '') = '';
  end if;

  if v_user is null then
    if p_ativo then
      foreach f in array v_faz loop
        insert into convites_acesso (email, fazenda_id, nome, perfil, nivel, financeiro, modulos, cargo, acessos)
          values (v_email, f, nullif(trim(p_nome), ''), p_perfil, v_nivel, v_fin, v_mod, v_cargo, v_acessos);
      end loop;
    end if;
    return json_build_object('situacao', case when p_ativo then 'convite' else 'removido' end);
  end if;

  update usuarios_fazenda set ativo = false
    where user_id = v_user and (not p_ativo or not (fazenda_id = any (coalesce(v_faz, '{}'))));
  if p_ativo then
    foreach f in array v_faz loop
      insert into usuarios_fazenda (user_id, fazenda_id, nome, perfil, nivel, ativo, email, financeiro, modulos, cargo, acessos)
        values (v_user, f, nullif(trim(p_nome), ''), p_perfil, v_nivel, true, v_email, v_fin, v_mod, v_cargo, v_acessos)
      on conflict (user_id, fazenda_id) do update
        set nome = excluded.nome, perfil = excluded.perfil, nivel = excluded.nivel, ativo = true, email = excluded.email,
            financeiro = excluded.financeiro, modulos = excluded.modulos, cargo = excluded.cargo, acessos = excluded.acessos;
    end loop;
  end if;
  return json_build_object('situacao', case when p_ativo then 'liberado' else 'bloqueado' end);
end $$;
revoke execute on function public.salvar_acesso(text, text, text, text, uuid[], boolean, jsonb, boolean, text[], text, jsonb) from public, anon;
grant execute on function public.salvar_acesso(text, text, text, text, uuid[], boolean, jsonb, boolean, text[], text, jsonb) to authenticated;

-- listar_acessos: devolve também o nome do perfil e as operações
drop function if exists public.listar_acessos();
create or replace function public.listar_acessos()
returns table (email text, nome text, perfil text, nivel text, ativo boolean, fazenda_id uuid, fazenda text, situacao text, sou_eu boolean,
               financeiro boolean, modulos text[], cargo text, acessos jsonb)
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not public.e_dono() then raise exception 'Só o dono ou o administrador pode ver os acessos.'; end if;
  return query
    select coalesce(uf.email, lower(u.email))::text, uf.nome, uf.perfil, uf.nivel, uf.ativo, uf.fazenda_id, fz.nome, 'conta'::text, uf.user_id = auth.uid(),
           (uf.financeiro or uf.perfil in ('dono', 'admin')), uf.modulos, uf.cargo, uf.acessos
      from usuarios_fazenda uf join fazendas fz on fz.id = uf.fazenda_id left join auth.users u on u.id = uf.user_id
     where public.e_admin_sistema()
        or not exists (select 1 from admins_sistema a where a.email = lower(coalesce(uf.email, u.email)))
    union all
    select c.email, c.nome, c.perfil, c.nivel, true, c.fazenda_id, fz.nome, 'convite'::text, false,
           (c.financeiro or c.perfil = 'admin'), c.modulos, c.cargo, c.acessos
      from convites_acesso c join fazendas fz on fz.id = c.fazenda_id;
end $$;
revoke execute on function public.listar_acessos() from public, anon;
grant execute on function public.listar_acessos() to authenticated;

-- aceitar_convites: leva o nome do perfil e as operações
create or replace function public.aceitar_convites()
returns integer language plpgsql security definer set search_path to 'public' as $$
declare v_email text; n int;
begin
  if auth.uid() is null then return 0; end if;
  select lower(email) into v_email from auth.users where id = auth.uid();
  insert into usuarios_fazenda (user_id, fazenda_id, nome, perfil, nivel, ativo, email, financeiro, modulos, cargo, acessos)
    select auth.uid(), c.fazenda_id, c.nome, c.perfil, c.nivel, true, v_email, c.financeiro, c.modulos, c.cargo, c.acessos
    from convites_acesso c where c.email = v_email
  on conflict (user_id, fazenda_id) do update
    set nome = excluded.nome, perfil = excluded.perfil, nivel = excluded.nivel, ativo = true, email = excluded.email,
        financeiro = excluded.financeiro, modulos = excluded.modulos, cargo = excluded.cargo, acessos = excluded.acessos;
  get diagnostics n = row_count;
  delete from convites_acesso where email = v_email;
  update usuarios_fazenda set email = v_email where user_id = auth.uid() and email is distinct from v_email;
  return n;
end $$;

-- fazenda nova do tipo Particular: o Escritório entra levando o nome do perfil e as operações
create or replace function public.fazenda_vincula_criador()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if auth.uid() is not null then
    insert into public.usuarios_fazenda (user_id, fazenda_id, perfil, nivel, financeiro)
    values (auth.uid(), new.id, case when public.e_admin_sistema() then 'admin' else 'dono' end, 'completo', true)
    on conflict (user_id, fazenda_id) do nothing;
  end if;
  insert into public.usuarios_fazenda (user_id, fazenda_id, nome, perfil, nivel, financeiro, email)
    select u.id, new.id, 'Administrador do sistema', 'admin', 'completo', true, lower(u.email)
      from auth.users u join public.admins_sistema a on lower(u.email) = a.email
  on conflict (user_id, fazenda_id) do nothing;
  insert into public.usuarios_fazenda (user_id, fazenda_id, nome, perfil, nivel, financeiro, email)
    select distinct on (uf.user_id) uf.user_id, new.id, uf.nome, 'dono', 'completo', true, uf.email
      from public.usuarios_fazenda uf where uf.perfil = 'dono' and uf.ativo and uf.fazenda_id <> new.id
  on conflict (user_id, fazenda_id) do nothing;
  insert into public.convites_acesso (email, fazenda_id, nome, perfil, nivel, financeiro)
    select distinct on (c.email) c.email, new.id, c.nome, 'dono', 'completo', true
      from public.convites_acesso c where c.perfil = 'dono' and c.fazenda_id <> new.id
  on conflict (email, fazenda_id) do nothing;
  if new.tipo = 'particular' then
    insert into public.usuarios_fazenda (user_id, fazenda_id, nome, perfil, nivel, financeiro, email, modulos, cargo, acessos)
      select distinct on (uf.user_id) uf.user_id, new.id, uf.nome, uf.perfil, uf.nivel, true, uf.email, uf.modulos, uf.cargo, uf.acessos
        from public.usuarios_fazenda uf where uf.perfil in ('admin', 'escritorio') and uf.ativo and uf.fazenda_id <> new.id
    on conflict (user_id, fazenda_id) do nothing;
    insert into public.convites_acesso (email, fazenda_id, nome, perfil, nivel, financeiro, modulos, cargo, acessos)
      select distinct on (c.email) c.email, new.id, c.nome, c.perfil, c.nivel, true, c.modulos, c.cargo, c.acessos
        from public.convites_acesso c where c.perfil in ('admin', 'escritorio') and c.fazenda_id <> new.id
    on conflict (email, fazenda_id) do nothing;
  end if;
  return new;
end $$;

-- conferência
select 'V250 ok' as resultado,
  (select count(*) from information_schema.columns where table_schema = 'public' and table_name in ('usuarios_fazenda', 'convites_acesso') and column_name in ('cargo', 'acessos')) as colunas_novas,
  (select count(*) from pg_proc where proname = 'salvar_acesso') as salvar_acesso;
