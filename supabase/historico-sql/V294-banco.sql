-- Fazenda Digital V294 - Contas a pagar: autorizar (antes de pagar, opcional) e aprovar (depois de pago), vários de uma vez.
-- Não apaga nem altera lançamentos já feitos. Pode rodar mais de uma vez.

create table if not exists public.financeiro_config (
  id int primary key default 1 check (id = 1),
  exige_autorizacao boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
insert into public.financeiro_config (id) values (1) on conflict do nothing;

create table if not exists public.titulo_autorizacoes (
  id uuid primary key default gen_random_uuid(),
  lancamento_id uuid not null references public.lancamentos(id) on delete cascade,
  valor numeric(14,2) not null,        -- saldo do título quando foi autorizado
  pessoa_id uuid,                      -- a quem foi autorizado pagar
  autorizado_por uuid default auth.uid(),
  autorizado_em timestamptz not null default now(),
  retirada_por uuid,
  retirada_em timestamptz
);
create unique index if not exists titulo_autorizacoes_viva on public.titulo_autorizacoes (lancamento_id) where retirada_em is null;

-- só as funções abaixo leem e gravam
do $m$
declare t text;
begin
  foreach t in array array['financeiro_config', 'titulo_autorizacoes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $m$;

-- A autorização vale enquanto o saldo não passar do autorizado e o credor for o mesmo
create or replace function public.titulo_autorizado(p_id uuid) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from titulo_autorizacoes a join lancamentos l on l.id = a.lancamento_id
                 where a.lancamento_id = p_id and a.retirada_em is null
                   and l.valor - coalesce(l.valor_pago, 0) <= a.valor + 0.005 and l.pessoa_id is not distinct from a.pessoa_id)
$$;

-- Trava: chamada ao dar a baixa e ao passar no cartão
create or replace function public.conferir_autorizacao(p_id uuid) returns void
language plpgsql stable security definer set search_path to 'public' as $$
declare l lancamentos%rowtype;
begin
  if not coalesce((select exige_autorizacao from financeiro_config where id = 1), false) or public.e_dono() then return; end if;
  -- conciliação: o banco já debitou; o pagamento vai para a aprovação
  if current_setting('fazdig.conciliando', true) = '1' then return; end if;
  select * into l from lancamentos where id = p_id;
  -- lançado e pago no mesmo ato (despesa à vista): vai para a aprovação
  if l.tipo <> 'pagar' or l.created_at = now() or public.titulo_autorizado(p_id) then return; end if;
  raise exception 'O título nº % ainda não foi autorizado. Peça ao Produtor para autorizar em Contas a pagar › Autorizar.', l.numero;
end $$;

do $m$
declare d text; n text;
begin
  d := pg_get_functiondef('public.baixar_titulo(jsonb)'::regprocedure);
  if position('conferir_autorizacao' in d) = 0 then
    n := replace(d, 'v_saldo := l.valor - l.valor_pago;', 'perform public.conferir_autorizacao(l.id); -- V294' || chr(10) || '  v_saldo := l.valor - l.valor_pago;');
    if n = d then raise exception 'baixar_titulo: trecho nao encontrado'; end if;
    execute n;
  end if;
  d := pg_get_functiondef('public.titulo_no_cartao(jsonb)'::regprocedure);
  if position('conferir_autorizacao' in d) = 0 then
    n := replace(d, 'v_venc := fatura_vencimento(', 'perform public.conferir_autorizacao(l.id); -- V294' || chr(10) || '  v_venc := fatura_vencimento(');
    if n = d then raise exception 'titulo_no_cartao: trecho nao encontrado'; end if;
    execute n;
  end if;
  d := pg_get_functiondef('public.conciliar_baixar(jsonb)'::regprocedure);
  if position('fazdig.conciliando' in d) = 0 then
    n := replace(d, 'v_res := baixar_titulo(', 'perform set_config(''fazdig.conciliando'', ''1'', true); -- V294' || chr(10) || '  v_res := baixar_titulo(');
    if n = d then raise exception 'conciliar_baixar: trecho nao encontrado'; end if;
    execute n;
  end if;
end $m$;

-- O que a tela precisa: se exige, e quais títulos em aberto estão autorizados
create or replace function public.autorizacao_situacao() returns json
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if auth.uid() is null or not (public.ve_financeiro(null) or public.e_admin_sistema()) then
    return json_build_object('exige', false, 'autorizados', '[]'::json);
  end if;
  return json_build_object(
    'exige', coalesce((select exige_autorizacao from financeiro_config where id = 1), false),
    'autorizados', coalesce((select json_agg(json_build_object('id', a.lancamento_id, 'em', a.autorizado_em))
       from titulo_autorizacoes a join lancamentos l on l.id = a.lancamento_id
       where a.retirada_em is null and l.situacao in ('aberto', 'parcial') and public.acesso_fazenda(l.fazenda_id) and public.titulo_autorizado(l.id)), '[]'::json));
end $$;

create or replace function public.definir_exige_autorizacao(p_exige boolean) returns boolean
language plpgsql security definer set search_path to 'public' as $$
begin
  if not public.e_dono() then raise exception 'Só o Produtor ou o Administrador mudam esta opção.'; end if;
  update financeiro_config set exige_autorizacao = coalesce(p_exige, false), updated_at = now(), updated_by = auth.uid() where id = 1;
  return coalesce(p_exige, false);
end $$;

create or replace function public.autorizar_titulos(p_ids uuid[]) returns json
language plpgsql security definer set search_path to 'public' as $$
declare l record; v_n int := 0; v_total numeric := 0;
begin
  if not public.e_dono() then raise exception 'Só o Produtor ou o Administrador autorizam pagamentos.'; end if;
  for l in select id, pessoa_id, valor - coalesce(valor_pago, 0) as saldo from lancamentos
           where id = any (p_ids) and tipo = 'pagar' and situacao in ('aberto', 'parcial') and public.acesso_fazenda(fazenda_id) order by id for update loop
    if not public.titulo_autorizado(l.id) then
      update titulo_autorizacoes set retirada_em = now(), retirada_por = auth.uid() where lancamento_id = l.id and retirada_em is null;
      insert into titulo_autorizacoes (lancamento_id, valor, pessoa_id, autorizado_por) values (l.id, l.saldo, l.pessoa_id, auth.uid());
    end if;
    v_n := v_n + 1; v_total := v_total + l.saldo;
  end loop;
  if v_n = 0 then raise exception 'Nenhum título em aberto entre os marcados.'; end if;
  return json_build_object('titulos', v_n, 'total', v_total);
end $$;

create or replace function public.retirar_autorizacao(p_ids uuid[]) returns int
language plpgsql security definer set search_path to 'public' as $$
declare v_n int;
begin
  if not public.e_dono() then raise exception 'Só o Produtor ou o Administrador retiram a autorização.'; end if;
  update titulo_autorizacoes a set retirada_em = now(), retirada_por = auth.uid()
    from lancamentos l where l.id = a.lancamento_id and public.acesso_fazenda(l.fazenda_id) and a.lancamento_id = any (p_ids) and a.retirada_em is null;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- Aprova de uma vez os pagamentos (ou recebimentos) marcados. O que outra pessoa já resolveu no meio tempo é pulado.
create or replace function public.aprovar_baixas(p_ids uuid[]) returns json
language plpgsql security definer set search_path to 'public' as $$
declare b record; v_n int := 0; v_total numeric := 0;
begin
  if not public.e_dono() then raise exception 'Só o Produtor ou o Administrador aprovam pagamentos.'; end if;
  for b in select id, valor_pago from baixas where id = any (p_ids) and situacao = 'pendente' and public.acesso_fazenda(fazenda_id) order by id for update loop
    perform public.confirmar_baixa(b.id, true, null);
    v_n := v_n + 1; v_total := v_total + b.valor_pago;
  end loop;
  if v_n = 0 then raise exception 'Nenhum dos marcados está aguardando aprovação.'; end if;
  return json_build_object('baixas', v_n, 'total', v_total);
end $$;

revoke all on function public.titulo_autorizado(uuid), public.conferir_autorizacao(uuid), public.autorizacao_situacao(), public.definir_exige_autorizacao(boolean),
  public.autorizar_titulos(uuid[]), public.retirar_autorizacao(uuid[]), public.aprovar_baixas(uuid[]) from public, anon, authenticated;
grant execute on function public.autorizacao_situacao(), public.definir_exige_autorizacao(boolean), public.autorizar_titulos(uuid[]), public.retirar_autorizacao(uuid[]), public.aprovar_baixas(uuid[]) to authenticated;

select 'V294 ok | exige autorizacao: ' || (select case when exige_autorizacao then 'sim' else 'nao' end from public.financeiro_config)
  || ' | aguardando aprovacao: ' || (select count(*) from public.baixas where situacao = 'pendente') as conferencia;
