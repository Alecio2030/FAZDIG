-- V263: Mercado nos Dados Econômicos (só para os Produtores)
--   mercado_conab: preço recebido pelo produtor, última semana de cada produto e UF (Conab, arquivo PrecosSemanalUF.txt; R$/kg)
--   mercado_indices: séries do Banco Central (SGS): Selic meta, CDI, IPCA (mês e 12 meses), INPC, IGP-M e dólar PTAX (venda)
--   A função "mercado" do Supabase busca tudo; o pg_cron chama todo dia útil às 18:37 (21:37 UTC), e o app tem "Buscar agora".
--   Se a Conab ou o BC falharem (o portal da Conab às vezes apresenta certificado inválido), ficam os últimos valores bons.
-- Não apaga dados; pode rodar mais de uma vez.

create table if not exists public.mercado_conab (
  id_produto int not null,
  uf text not null,
  produto text not null,
  classificacao text,
  semana_inicio date,
  semana_fim date not null,
  preco_kg numeric not null,
  preco_kg_anterior numeric,
  atualizado_em timestamptz not null default now(),
  primary key (id_produto, uf)
);
create table if not exists public.mercado_indices (
  serie int primary key,
  nome text not null,
  unidade text,
  data date not null,
  valor numeric not null,
  data_anterior date,
  valor_anterior numeric,
  atualizado_em timestamptz not null default now()
);
create table if not exists public.mercado_buscas (
  id bigserial primary key,
  em timestamptz not null default now(),
  fonte text not null,
  ok boolean not null,
  detalhe text
);
alter table public.mercado_conab enable row level security;
alter table public.mercado_indices enable row level security;
alter table public.mercado_buscas enable row level security;
drop policy if exists mercado_conab_ver on public.mercado_conab;
create policy mercado_conab_ver on public.mercado_conab for select to authenticated using (true);
drop policy if exists mercado_indices_ver on public.mercado_indices;
create policy mercado_indices_ver on public.mercado_indices for select to authenticated using (true);
drop policy if exists mercado_buscas_ver on public.mercado_buscas;
create policy mercado_buscas_ver on public.mercado_buscas for select to authenticated using (public.e_dono() or public.e_admin_sistema());

-- chave do pg_cron para chamar a função (no cofre; criada uma vez)
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'mercado_cron') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(24), 'hex'), 'mercado_cron', 'Chave do pg_cron para a função mercado');
  end if;
end $$;

-- a função "mercado" confere a chave por aqui (só o serviço lê o cofre)
create or replace function public.mercado_chave_confere(p_chave text)
returns boolean language sql stable security definer set search_path to 'public', 'vault' as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'mercado_cron' and decrypted_secret = p_chave);
$$;
revoke execute on function public.mercado_chave_confere(text) from public, anon, authenticated;

create or replace function public.mercado_disparar()
returns void language plpgsql security definer set search_path to 'public', 'vault' as $$
begin
  perform net.http_post(
    url := 'https://ultkkwvojisfgpebnhhl.supabase.co/functions/v1/mercado',
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-mercado-chave', (select decrypted_secret from vault.decrypted_secrets where name = 'mercado_cron')),
    body := '{"acao":"atualizar"}'::jsonb,
    timeout_milliseconds := 120000);
end $$;
revoke execute on function public.mercado_disparar() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'mercado-atualizar') then perform cron.unschedule('mercado-atualizar'); end if;
  perform cron.schedule('mercado-atualizar', '37 21 * * 1-5', 'select public.mercado_disparar()');
end $$;

-- preços informados pelo Produtor (praça dele): valem mais que os da Conab; bezerro, vaca, novilha, boi magro e açúcar só por aqui
create table if not exists public.mercado_informados (
  chave text primary key,
  preco numeric not null,
  peso_kg numeric,
  data date not null default current_date,
  informado_por text,
  atualizado_em timestamptz not null default now()
);
alter table public.mercado_informados enable row level security;
drop policy if exists mercado_informados_ver on public.mercado_informados;
create policy mercado_informados_ver on public.mercado_informados for select to authenticated using (true);

create or replace function public.salvar_preco_informado(p_chave text, p_preco numeric, p_peso numeric default null)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if public.meu_papel_acesso() not in ('sistema', 'master', 'produtor') then raise exception 'Só o Produtor informa preços.'; end if;
  if p_preco is null or p_preco <= 0 then
    delete from mercado_informados where chave = p_chave;
    return;
  end if;
  insert into mercado_informados (chave, preco, peso_kg, data, informado_por, atualizado_em)
    values (p_chave, p_preco, nullif(p_peso, 0), current_date, (select lower(email) from auth.users where id = auth.uid()), now())
  on conflict (chave) do update set preco = excluded.preco, peso_kg = excluded.peso_kg, data = excluded.data,
    informado_por = excluded.informado_por, atualizado_em = excluded.atualizado_em;
end $$;
revoke execute on function public.salvar_preco_informado(text, numeric, numeric) from public, anon;
grant execute on function public.salvar_preco_informado(text, numeric, numeric) to authenticated;

select 'V263 ok | tabelas: ' || (select count(*) from pg_tables where schemaname = 'public' and tablename in ('mercado_conab', 'mercado_indices', 'mercado_buscas'))
       || ' | agendado: ' || (select count(*) from cron.job where jobname = 'mercado-atualizar') as conferencia;
