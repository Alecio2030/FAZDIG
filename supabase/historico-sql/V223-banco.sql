-- Fazenda Digital V223 · Notas recebidas: busca automática na Sefaz (Ambiente Nacional) das NF-e e CT-e
-- emitidas para o CPF/CNPJ das fazendas, com a Ciência da Operação automática e a manifestação do destinatário.
-- Não apaga nada; pode rodar mais de uma vez.

-- =====================================================================================
-- 1. Controle da busca (um por CPF/CNPJ e tipo: a Sefaz numera os documentos por interessado, não por fazenda)
-- =====================================================================================
create table if not exists public.dfe_controle (
  documento text not null,                       -- CPF ou CNPJ, só números
  tipo text not null check (tipo in ('nfe', 'cte')),
  ult_nsu text not null default '000000000000000',
  max_nsu text,
  proxima_em timestamptz,                        -- a Sefaz pede 1 hora de intervalo quando não há nada novo
  ultimo_em timestamptz,
  ultimo_cstat text,
  ultimo_motivo text,
  primary key (documento, tipo)
);

-- =====================================================================================
-- 2. Documentos recebidos
-- =====================================================================================
create table if not exists public.dfe_documentos (
  id uuid primary key default gen_random_uuid(),
  documento text not null,                       -- CPF/CNPJ interessado (a fazenda)
  tipo text not null check (tipo in ('nfe', 'cte')),
  chave text not null,
  fazenda_id uuid references public.fazendas (id) on delete set null,
  nsu text,
  natureza text not null default 'compra' check (natureza in ('compra', 'venda', 'frete', 'emitida', 'outra')),
  numero text,
  serie text,
  emitente_doc text,
  emitente_nome text,
  emitente_ie text,
  data_emissao timestamptz,
  valor numeric,
  tp_nf smallint,
  situacao_sefaz text not null default 'autorizada' check (situacao_sefaz in ('autorizada', 'denegada', 'cancelada')),
  completo boolean not null default false,       -- já tem o XML inteiro (com os itens)
  xml text,
  manifestacao text check (manifestacao in ('ciencia', 'confirmacao', 'desconhecimento', 'nao_realizada')),
  manifestacao_em timestamptz,
  manifestacao_erro text,
  situacao text not null default 'nova' check (situacao in ('nova', 'lancada', 'conferida', 'ignorada')),
  compra_id uuid references public.compras (id) on delete set null,
  observacao text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (documento, tipo, chave)
);
create index if not exists dfe_documentos_fazenda_idx on public.dfe_documentos (fazenda_id, situacao);
create index if not exists dfe_documentos_chave_idx on public.dfe_documentos (chave);

/** O usuário vê os documentos das fazendas a que tem acesso (e os que ainda não foram ligados a uma fazenda do mesmo CPF/CNPJ). */
create or replace function public.dfe_pode_ver(p_documento text, p_fazenda uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select case when p_fazenda is not null then public.acesso_fazenda(p_fazenda)
    else exists (select 1 from fazendas f where regexp_replace(coalesce(f.cpf_cnpj, ''), '\D', '', 'g') = p_documento and public.acesso_fazenda(f.id)) end
$$;

alter table public.dfe_documentos enable row level security;
drop policy if exists dfe_documentos_select on public.dfe_documentos;
create policy dfe_documentos_select on public.dfe_documentos for select using (public.dfe_pode_ver(documento, fazenda_id));
drop policy if exists dfe_documentos_update on public.dfe_documentos;
create policy dfe_documentos_update on public.dfe_documentos for update using (public.dfe_pode_ver(documento, fazenda_id)) with check (public.dfe_pode_ver(documento, fazenda_id));

alter table public.dfe_controle enable row level security;
drop policy if exists dfe_controle_select on public.dfe_controle;
create policy dfe_controle_select on public.dfe_controle for select using (public.dfe_pode_ver(documento, null));

-- =====================================================================================
-- 3. Lançada: a compra com a mesma chave marca a nota recebida (vale para NF-e e CT-e)
-- =====================================================================================
create or replace function public.tg_compra_dfe()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.chave_nfe is not null and length(regexp_replace(new.chave_nfe, '\D', '', 'g')) = 44 then
    update dfe_documentos set situacao = 'lancada', compra_id = new.id, updated_at = now()
     where chave = regexp_replace(new.chave_nfe, '\D', '', 'g') and (compra_id is distinct from new.id or situacao <> 'lancada');
  end if;
  return new;
end $$;
drop trigger if exists compra_dfe on public.compras;
create trigger compra_dfe after insert or update of chave_nfe on public.compras for each row execute function public.tg_compra_dfe();

-- compra excluída: a nota volta para "a conferir"
create or replace function public.tg_dfe_compra_excluida()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  update dfe_documentos set situacao = 'nova', compra_id = null, updated_at = now() where compra_id = old.id;
  return old;
end $$;
drop trigger if exists compra_dfe_excluida on public.compras;
create trigger compra_dfe_excluida before delete on public.compras for each row execute function public.tg_dfe_compra_excluida();

/** Nota que chega já lançada antes (por foto ou XML): fica como lançada. */
create or replace function public.tg_dfe_ja_lancada()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_id uuid;
begin
  if new.situacao = 'nova' then
    select id into v_id from compras where regexp_replace(coalesce(chave_nfe, ''), '\D', '', 'g') = new.chave limit 1;
    if v_id is not null then new.situacao := 'lancada'; new.compra_id := v_id; end if;
  end if;
  return new;
end $$;
drop trigger if exists dfe_ja_lancada on public.dfe_documentos;
create trigger dfe_ja_lancada before insert on public.dfe_documentos for each row execute function public.tg_dfe_ja_lancada();


-- =====================================================================================
-- 3b. Gravação pela função dfe (só o servidor): junta o resumo com o XML completo, sem perder o que já havia
-- =====================================================================================
create or replace function public.dfe_gravar(p jsonb)
returns int language plpgsql security definer set search_path to 'public' as $$
declare d jsonb; n int := 0;
begin
  for d in select * from jsonb_array_elements(coalesce(p, '[]'::jsonb)) loop
    insert into dfe_documentos as x (documento, tipo, chave, fazenda_id, nsu, natureza, numero, serie, emitente_doc, emitente_nome, emitente_ie,
      data_emissao, valor, tp_nf, situacao_sefaz, completo, xml)
    values (d->>'documento', d->>'tipo', d->>'chave', nullif(d->>'fazenda_id', '')::uuid, d->>'nsu', coalesce(d->>'natureza', 'compra'),
      d->>'numero', d->>'serie', d->>'emitente_doc', d->>'emitente_nome', d->>'emitente_ie', nullif(d->>'data_emissao', '')::timestamptz,
      nullif(d->>'valor', '')::numeric, nullif(d->>'tp_nf', '')::smallint, coalesce(d->>'situacao_sefaz', 'autorizada'),
      coalesce((d->>'completo')::boolean, false), d->>'xml')
    on conflict (documento, tipo, chave) do update set
      nsu = excluded.nsu,
      fazenda_id = coalesce(x.fazenda_id, excluded.fazenda_id),
      natureza = case when excluded.completo then excluded.natureza else x.natureza end,
      numero = coalesce(excluded.numero, x.numero),
      serie = coalesce(excluded.serie, x.serie),
      emitente_doc = coalesce(excluded.emitente_doc, x.emitente_doc),
      emitente_nome = coalesce(excluded.emitente_nome, x.emitente_nome),
      emitente_ie = coalesce(excluded.emitente_ie, x.emitente_ie),
      data_emissao = coalesce(excluded.data_emissao, x.data_emissao),
      valor = coalesce(excluded.valor, x.valor),
      tp_nf = coalesce(excluded.tp_nf, x.tp_nf),
      situacao_sefaz = case when x.situacao_sefaz = 'cancelada' then 'cancelada' else excluded.situacao_sefaz end,
      completo = x.completo or excluded.completo,
      xml = case when excluded.completo then excluded.xml else x.xml end,
      updated_at = now();
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.dfe_gravar(jsonb) from public, anon, authenticated;
grant execute on function public.dfe_gravar(jsonb) to service_role;

/** Evento de cancelamento recebido: a nota fica cancelada. */
create or replace function public.dfe_cancelada(p_documento text, p_tipo text, p_chave text)
returns void language sql security definer set search_path to 'public' as $$
  update dfe_documentos set situacao_sefaz = 'cancelada', updated_at = now() where documento = p_documento and tipo = p_tipo and chave = p_chave
$$;
revoke all on function public.dfe_cancelada(text, text, text) from public, anon, authenticated;
grant execute on function public.dfe_cancelada(text, text, text) to service_role;

-- =====================================================================================
-- 4. Busca automática: de hora em hora (cada CPF/CNPJ só é consultado quando a Sefaz permite)
-- =====================================================================================
create extension if not exists pg_net;
create extension if not exists pg_cron;

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'dfe_cron') then
    perform vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'dfe_cron', 'Chave da busca automática de notas (função dfe)');
  end if;
end $$;

/** A função dfe confere a chave da busca automática (só o servidor chama). */
create or replace function public.dfe_chave_cron_ok(p text)
returns boolean language sql stable security definer set search_path to 'public', 'vault' as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'dfe_cron' and decrypted_secret = p)
$$;
revoke all on function public.dfe_chave_cron_ok(text) from public, anon, authenticated;
grant execute on function public.dfe_chave_cron_ok(text) to service_role;

create or replace function public.dfe_disparar()
returns void language plpgsql security definer set search_path to 'public', 'vault' as $$
begin
  perform net.http_post(
    url := 'https://ultkkwvojisfgpebnhhl.supabase.co/functions/v1/dfe',
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-dfe-chave', (select decrypted_secret from vault.decrypted_secrets where name = 'dfe_cron')),
    body := '{"acao":"automatico"}'::jsonb,
    timeout_milliseconds := 290000);
end $$;
revoke all on function public.dfe_disparar() from public, anon, authenticated;

-- envio SOAP pelo curl/OpenSSL do banco: o Ambiente Nacional pede o certificado numa renegociação do TLS,
-- que o servidor das funções (Deno/rustls) não faz. Só o servidor (service_role) chama.
create extension if not exists http with schema extensions;
create or replace function public.dfe_soap(p_url text, p_acao text, p_envelope text, p_cert text, p_chave text)
returns json language plpgsql security definer set search_path to 'public', 'extensions' set statement_timeout to '90s' as $$
declare r extensions.http_response;
begin
  perform extensions.http_reset_curlopt();
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT', '45');
  perform extensions.http_set_curlopt('CURLOPT_CONNECTTIMEOUT', '15');
  perform extensions.http_set_curlopt('CURLOPT_SSLCERT_BLOB', p_cert);
  perform extensions.http_set_curlopt('CURLOPT_SSLKEY_BLOB', p_chave);
  select * into r from extensions.http((
    'POST', p_url, array[]::extensions.http_header[],
    'application/soap+xml; charset=utf-8; action="' || p_acao || '"', p_envelope)::extensions.http_request);
  perform extensions.http_reset_curlopt();
  return json_build_object('status', r.status, 'conteudo', r.content);
exception when others then
  perform extensions.http_reset_curlopt();
  return json_build_object('status', 0, 'erro', sqlerrm);
end $$;
revoke all on function public.dfe_soap(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.dfe_soap(text, text, text, text, text) to service_role;

-- ponte da NF-e no Netlify (netlify/functions/sefaz.mjs): chave guardada no cofre
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'dfe_relay') then
    perform vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'dfe_relay', 'Chave da ponte com a Receita (função sefaz do Netlify)');
  end if;
end $$;
/** A ponte do Netlify confere a chave que recebeu (sem saber qual é). */
create or replace function public.dfe_relay_ok(p text)
returns boolean language sql stable security definer set search_path to 'public', 'vault' as $$
  select coalesce(length(p) >= 32 and exists (select 1 from vault.decrypted_secrets where name = 'dfe_relay' and decrypted_secret = p), false)
$$;
revoke all on function public.dfe_relay_ok(text) from public;
grant execute on function public.dfe_relay_ok(text) to anon, authenticated, service_role;
/** A função dfe pega a chave para chamar a ponte (só o servidor). */
create or replace function public.dfe_relay_chave()
returns text language sql stable security definer set search_path to 'public', 'vault' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'dfe_relay'
$$;
revoke all on function public.dfe_relay_chave() from public, anon, authenticated;
grant execute on function public.dfe_relay_chave() to service_role;

select cron.unschedule(jobid) from cron.job where jobname = 'dfe-busca-notas';
select cron.schedule('dfe-busca-notas', '23 * * * *', 'select public.dfe_disparar()');

-- =====================================================================================
-- 5. Conferência
-- =====================================================================================
notify pgrst, 'reload schema';
select 'V223 ok | notas recebidas: ' || (select count(*) from public.dfe_documentos)
    || ' | busca automática: ' || (select count(*) from cron.job where jobname = 'dfe-busca-notas') as conferencia;
