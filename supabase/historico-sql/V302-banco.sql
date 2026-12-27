-- V302 · "O que você quer lançar?": guarda o que as pessoas procuraram e não acharam, para completar o manual.
-- Não apaga nem altera dados. Pode rodar mais de uma vez.
create table if not exists public.assistente_perguntas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  pergunta text not null check (length(pergunta) between 3 and 200),
  created_at timestamptz not null default now()
);
create index if not exists assistente_perguntas_idx on public.assistente_perguntas (user_id, created_at desc);
alter table public.assistente_perguntas enable row level security;
revoke all on public.assistente_perguntas from public, anon, authenticated;
comment on table public.assistente_perguntas is 'V302: o que foi procurado em "O que você quer lançar?" e não foi achado. Só as funções gravam e leem.';

create or replace function public.assistente_nao_achou(p_pergunta text) returns void
language plpgsql security definer set search_path to 'public' as $f$
declare v text := left(regexp_replace(trim(coalesce(p_pergunta, '')), '\s+', ' ', 'g'), 200);
begin
  if auth.uid() is null or not exists (select 1 from usuarios_fazenda where user_id = auth.uid() and ativo) then return; end if;
  if length(v) < 3 then return; end if;
  -- no máximo 50 por pessoa por dia, e a mesma pergunta uma vez por dia
  if (select count(*) from assistente_perguntas where user_id = auth.uid() and created_at > now() - interval '1 day') >= 50 then return; end if;
  if exists (select 1 from assistente_perguntas where user_id = auth.uid() and created_at > now() - interval '1 day' and lower(pergunta) = lower(v)) then return; end if;
  insert into assistente_perguntas (user_id, pergunta) values (auth.uid(), v);
end $f$;

create or replace function public.assistente_nao_achadas() returns table (pergunta text, vezes int, ultima timestamptz)
language plpgsql stable security definer set search_path to 'public' as $f$
begin
  if coalesce(meu_papel_acesso(), '') not in ('sistema', 'master', 'produtor', 'admin') then raise exception 'Só o Produtor e o Administrador veem esta lista.'; end if;
  return query select min(a.pergunta), count(*)::int, max(a.created_at) from assistente_perguntas a
    where a.created_at > now() - interval '90 days' group by lower(a.pergunta) order by 2 desc, 3 desc limit 50;
end $f$;

revoke all on function public.assistente_nao_achou(text), public.assistente_nao_achadas() from public, anon;
grant execute on function public.assistente_nao_achou(text), public.assistente_nao_achadas() to authenticated;

select 'V302 ok | tabela: ' || (to_regclass('public.assistente_perguntas') is not null)::text as conferencia;
