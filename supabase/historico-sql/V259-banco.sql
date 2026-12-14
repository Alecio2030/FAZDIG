-- V259: Usuários e acessos em níveis
--   Master do sistema (admins_sistema) → cadastra o Produtor Master do Grupo
--   Produtor Master → cadastra Produtores, Administradores e Usuários; bloqueia e exclui todos (menos ele mesmo)
--   Produtor (pode tudo) → cadastra Produtores, Administradores e Usuários; bloqueia e exclui Administradores e Usuários
--   Administrador → cadastra e altera os Usuários (não bloqueia nem exclui)
--   Usuário → acessos por operação nas abas (V250)
-- Não apaga dados; pode rodar mais de uma vez.

alter table public.produtor add column if not exists master_email text;
alter table public.usuarios_fazenda add column if not exists excluido boolean not null default false;

-- papel de um e-mail no Grupo: sistema, master, produtor, admin, usuario (null = sem cadastro)
create or replace function public.papel_do_email(p_email text)
returns text language sql stable security definer set search_path to 'public' as $$
  select case
    when exists (select 1 from admins_sistema a where a.email = lower(trim(p_email))) then 'sistema'
    when exists (select 1 from produtor p where lower(p.master_email) = lower(trim(p_email))) then 'master'
    when exists (select 1 from usuarios_fazenda uf left join auth.users u on u.id = uf.user_id
                  where lower(coalesce(uf.email, u.email)) = lower(trim(p_email)) and not uf.excluido and uf.perfil = 'dono')
      or exists (select 1 from convites_acesso c where c.email = lower(trim(p_email)) and c.perfil = 'dono') then 'produtor'
    when exists (select 1 from usuarios_fazenda uf left join auth.users u on u.id = uf.user_id
                  where lower(coalesce(uf.email, u.email)) = lower(trim(p_email)) and not uf.excluido and uf.perfil = 'admin')
      or exists (select 1 from convites_acesso c where c.email = lower(trim(p_email)) and c.perfil = 'admin') then 'admin'
    when exists (select 1 from usuarios_fazenda uf left join auth.users u on u.id = uf.user_id
                  where lower(coalesce(uf.email, u.email)) = lower(trim(p_email)) and not uf.excluido)
      or exists (select 1 from convites_acesso c where c.email = lower(trim(p_email))) then 'usuario'
  end;
$$;
revoke execute on function public.papel_do_email(text) from public, anon;

-- papel de quem está usando (o Master do sistema e o Produtor Master só valem com acesso ativo, menos o do sistema)
create or replace function public.meu_papel_acesso()
returns text language plpgsql stable security definer set search_path to 'public' as $$
declare v_email text;
begin
  if auth.uid() is null then return null; end if;
  if public.e_admin_sistema() then return 'sistema'; end if;
  select lower(email) into v_email from auth.users where id = auth.uid();
  if exists (select 1 from usuarios_fazenda where user_id = auth.uid() and ativo and not excluido and perfil = 'dono') then
    return case when exists (select 1 from produtor where lower(master_email) = v_email) then 'master' else 'produtor' end;
  end if;
  if exists (select 1 from usuarios_fazenda where user_id = auth.uid() and ativo and not excluido and perfil = 'admin') then return 'admin'; end if;
  return 'usuario';
end $$;
revoke execute on function public.meu_papel_acesso() from public, anon;
grant execute on function public.meu_papel_acesso() to authenticated;

-- quem pode mexer em quem
create or replace function public.pode_mexer_acesso(p_eu text, p_alvo text)
returns boolean language sql immutable as $$
  select case
    when p_eu = 'sistema' then p_alvo is distinct from 'sistema'
    when p_eu = 'master' then p_alvo is null or p_alvo in ('produtor', 'admin', 'usuario')
    when p_eu = 'produtor' then p_alvo is null or p_alvo in ('admin', 'usuario')
    when p_eu = 'admin' then p_alvo is null or p_alvo = 'usuario'
    else false end;
$$;

drop function if exists public.salvar_acesso(text, text, text, text, uuid[], boolean, jsonb, boolean, text[], text, jsonb);
create or replace function public.salvar_acesso(p_email text, p_nome text, p_perfil text, p_nivel text, p_fazendas uuid[], p_ativo boolean default true,
  p_agendas jsonb default null, p_financeiro boolean default null, p_modulos text[] default null, p_cargo text default null, p_acessos jsonb default null,
  p_master boolean default false)
returns json language plpgsql security definer set search_path to 'public' as $function$
declare
  v_email text := lower(trim(p_email)); v_user uuid; f uuid; d jsonb;
  v_eu text := public.meu_papel_acesso();
  v_alvo text := public.papel_do_email(p_email);
  v_dono boolean := p_perfil = 'dono';
  v_master boolean := coalesce(p_master, false) and p_perfil = 'dono';
  v_faz uuid[] := p_fazendas;
  v_nivel text := case when p_perfil in ('admin', 'dono') then 'completo' when p_perfil = 'vaqueiro' then 'lancamento' else p_nivel end;
  v_fin boolean := case when p_perfil in ('admin', 'dono') then true when p_perfil = 'vaqueiro' then false else coalesce(p_financeiro, p_perfil = 'escritorio') end;
  v_mod text[] := case when p_perfil = 'vaqueiro' then array['pecuario'] when p_perfil in ('admin', 'dono') or p_modulos is null then null
                       else array(select distinct m from unnest(p_modulos) m where m in ('pecuario', 'agricola', 'frota', 'mais')) end;
  v_cargo text := case when p_perfil in ('admin', 'dono') then null else nullif(trim(p_cargo), '') end;
  v_acessos jsonb := case when p_perfil in ('admin', 'dono') or jsonb_typeof(p_acessos) is distinct from 'object' then null else p_acessos end;
begin
  if v_eu is null or v_eu not in ('sistema', 'master', 'produtor', 'admin') then raise exception 'Só o Produtor ou o Administrador libera e altera acessos.'; end if;
  if v_email is null or v_email !~ '^\S+@\S+\.\S+$' then raise exception 'E-mail inválido.'; end if;
  if p_perfil not in ('gerente', 'funcionario', 'escritorio', 'admin', 'dono', 'vaqueiro') then raise exception 'Perfil inválido.'; end if;
  if v_alvo = 'sistema' then raise exception 'Este e-mail é do Master do sistema e não é alterado por aqui.'; end if;
  -- o que cada um pode cadastrar
  if v_master and v_eu <> 'sistema' then raise exception 'Só o Master do sistema cadastra o Produtor Master.'; end if;
  if v_dono and v_eu not in ('sistema', 'master', 'produtor') then raise exception 'Só o Produtor cadastra outro Produtor.'; end if;
  if p_perfil = 'admin' and v_eu not in ('sistema', 'master', 'produtor') then raise exception 'Só o Produtor cadastra o Administrador.'; end if;
  -- em quem cada um pode mexer
  if not public.pode_mexer_acesso(v_eu, v_alvo) then
    raise exception '%', case v_alvo when 'master' then 'O acesso do Produtor Master só é alterado pelo Master do sistema.'
                                     when 'produtor' then 'O acesso de um Produtor só é alterado pelo Produtor Master.'
                                     else 'O acesso de um Administrador só é alterado pelo Produtor.' end;
  end if;
  if v_nivel not in ('completo', 'lancamento') then raise exception 'Nível de acesso inválido.'; end if;

  select id into v_user from auth.users where lower(email) = v_email;
  if v_user = auth.uid() then raise exception 'Você não pode alterar o seu próprio acesso.'; end if;
  -- bloquear quem já tem conta: só o Master do sistema, o Produtor Master e os Produtores (o Administrador só cancela convite)
  if not p_ativo and v_user is not null and v_eu = 'admin' then raise exception 'Só o Produtor bloqueia ou exclui acessos.'; end if;

  if v_dono and p_ativo then select array_agg(id) into v_faz from fazendas where ativa; end if;
  if p_ativo and not v_dono then
    if p_perfil in ('admin', 'escritorio') then
      select array_agg(distinct x) into v_faz from (select unnest(coalesce(v_faz, '{}'::uuid[])) x union select id from fazendas where ativa and tipo = 'particular') s;
    else
      select array_agg(x) into v_faz from unnest(coalesce(v_faz, '{}'::uuid[])) x where not exists (select 1 from fazendas fz where fz.id = x and fz.tipo = 'particular');
    end if;
  end if;
  if p_ativo and coalesce(array_length(v_faz, 1), 0) = 0 then raise exception 'Marque pelo menos uma fazenda.'; end if;

  -- Produtor Master: um por Grupo (marcar outro tira a marca do anterior, que continua Produtor)
  if v_master then
    update produtor set master_email = v_email where id = (select id from produtor order by created_at limit 1);
  elsif v_alvo = 'master' then
    update produtor set master_email = null where lower(master_email) = v_email;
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
    update usuarios_fazenda set excluido = false where user_id = v_user;
    foreach f in array v_faz loop
      insert into usuarios_fazenda (user_id, fazenda_id, nome, perfil, nivel, ativo, email, financeiro, modulos, cargo, acessos, excluido)
        values (v_user, f, nullif(trim(p_nome), ''), p_perfil, v_nivel, true, v_email, v_fin, v_mod, v_cargo, v_acessos, false)
      on conflict (user_id, fazenda_id) do update
        set nome = excluded.nome, perfil = excluded.perfil, nivel = excluded.nivel, ativo = true, email = excluded.email,
            financeiro = excluded.financeiro, modulos = excluded.modulos, cargo = excluded.cargo, acessos = excluded.acessos, excluido = false;
    end loop;
  end if;
  return json_build_object('situacao', case when p_ativo then 'liberado' else 'bloqueado' end);
end $function$;
revoke execute on function public.salvar_acesso(text, text, text, text, uuid[], boolean, jsonb, boolean, text[], text, jsonb, boolean) from public, anon;
grant execute on function public.salvar_acesso(text, text, text, text, uuid[], boolean, jsonb, boolean, text[], text, jsonb, boolean) to authenticated;

-- Excluir: some da lista e não entra mais; o que a pessoa lançou continua guardado (e na Auditoria com o nome dela)
create or replace function public.excluir_acesso(p_email text)
returns json language plpgsql security definer set search_path to 'public' as $$
declare
  v_email text := lower(trim(p_email)); v_user uuid;
  v_eu text := public.meu_papel_acesso();
  v_alvo text := public.papel_do_email(p_email);
begin
  if v_eu is null or v_eu not in ('sistema', 'master', 'produtor') then raise exception 'Só o Produtor bloqueia ou exclui acessos.'; end if;
  if v_alvo is null then raise exception 'Não há acesso cadastrado para este e-mail.'; end if;
  if v_alvo = 'sistema' then raise exception 'Este e-mail é do Master do sistema e não é excluído por aqui.'; end if;
  select id into v_user from auth.users where lower(email) = v_email;
  if v_user = auth.uid() then raise exception 'Você não pode excluir o seu próprio acesso.'; end if;
  if not public.pode_mexer_acesso(v_eu, v_alvo) then
    raise exception '%', case v_alvo when 'master' then 'O Produtor Master só é excluído pelo Master do sistema.'
                                     when 'produtor' then 'Um Produtor só é excluído pelo Produtor Master.'
                                     else 'Sem permissão para excluir este acesso.' end;
  end if;
  if v_alvo = 'master' then update produtor set master_email = null where lower(master_email) = v_email; end if;
  delete from convites_acesso where email = v_email;
  delete from agenda_participantes where email = v_email;
  update usuarios_fazenda set ativo = false, excluido = true
    where lower(email) = v_email or (v_user is not null and user_id = v_user);
  return json_build_object('situacao', 'excluido');
end $$;
revoke execute on function public.excluir_acesso(text) from public, anon;
grant execute on function public.excluir_acesso(text) to authenticated;

drop function if exists public.listar_acessos();
create or replace function public.listar_acessos()
returns table(email text, nome text, perfil text, nivel text, ativo boolean, fazenda_id uuid, fazenda text, situacao text, sou_eu boolean,
              financeiro boolean, modulos text[], cargo text, acessos jsonb, master boolean, excluido boolean)
language plpgsql stable security definer set search_path to 'public' as $function$
declare v_master text := (select lower(master_email) from produtor order by created_at limit 1);
begin
  if not public.e_dono() and not public.e_admin_sistema() then raise exception 'Só o Produtor ou o Administrador pode ver os acessos.'; end if;
  return query
    select coalesce(uf.email, lower(u.email))::text, uf.nome, uf.perfil, uf.nivel, uf.ativo, uf.fazenda_id, fz.nome, 'conta'::text, uf.user_id = auth.uid(),
           (uf.financeiro or uf.perfil in ('dono', 'admin')), uf.modulos, uf.cargo, uf.acessos,
           lower(coalesce(uf.email, u.email)) = v_master, uf.excluido
      from usuarios_fazenda uf join fazendas fz on fz.id = uf.fazenda_id left join auth.users u on u.id = uf.user_id
     where public.e_admin_sistema()
        or not exists (select 1 from admins_sistema a where a.email = lower(coalesce(uf.email, u.email)))
    union all
    select c.email, c.nome, c.perfil, c.nivel, true, c.fazenda_id, fz.nome, 'convite'::text, false,
           (c.financeiro or c.perfil = 'admin'), c.modulos, c.cargo, c.acessos, c.email = v_master, false
      from convites_acesso c join fazendas fz on fz.id = c.fazenda_id;
end $function$;
revoke execute on function public.listar_acessos() from public, anon;
grant execute on function public.listar_acessos() to authenticated;

-- convite aceito volta a valer mesmo para quem tinha sido excluído
create or replace function public.aceitar_convites()
returns integer language plpgsql security definer set search_path to 'public' as $function$
declare v_email text; n int;
begin
  if auth.uid() is null then return 0; end if;
  select lower(email) into v_email from auth.users where id = auth.uid();
  insert into usuarios_fazenda (user_id, fazenda_id, nome, perfil, nivel, ativo, email, financeiro, modulos, cargo, acessos, excluido)
    select auth.uid(), c.fazenda_id, c.nome, c.perfil, c.nivel, true, v_email, c.financeiro, c.modulos, c.cargo, c.acessos, false
    from convites_acesso c where c.email = v_email
  on conflict (user_id, fazenda_id) do update
    set nome = excluded.nome, perfil = excluded.perfil, nivel = excluded.nivel, ativo = true, email = excluded.email,
        financeiro = excluded.financeiro, modulos = excluded.modulos, cargo = excluded.cargo, acessos = excluded.acessos, excluido = false;
  get diagnostics n = row_count;
  delete from convites_acesso where email = v_email;
  update usuarios_fazenda set email = v_email where user_id = auth.uid() and email is distinct from v_email;
  return n;
end $function$;

select 'V259 ok | produtor master: ' || coalesce((select master_email from produtor order by created_at limit 1), '(a definir)')
       || ' | excluidos: ' || (select count(distinct user_id) from usuarios_fazenda where excluido) as conferencia;
