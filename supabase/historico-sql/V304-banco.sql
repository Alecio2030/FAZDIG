-- V304 · Lançamento por voz em Compras, Despesas e Abastecimento: limite por dia e registro do uso da IA.
-- Não guarda o que a pessoa falou, só quantas vezes usou e o tamanho. Não apaga nem altera dados. Pode rodar mais de uma vez.
create table if not exists public.voz_uso (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  tela text not null,
  entrada int, -- tokens lidos pela IA
  saida int,   -- tokens escritos pela IA
  modelo text,
  created_at timestamptz not null default now()
);
create index if not exists voz_uso_dia on public.voz_uso (created_at desc);
alter table public.voz_uso enable row level security;
revoke all on public.voz_uso from public, anon, authenticated;

-- pode usar agora? (80 por pessoa e 300 no total a cada 24 horas)
create or replace function public.voz_permitir(p_tela text) returns json
language plpgsql security definer set search_path to 'public' as $f$
declare v_id uuid;
begin
  if auth.uid() is null or not exists (select 1 from usuarios_fazenda where user_id = auth.uid() and ativo) then
    return json_build_object('ok', false, 'motivo', 'Entre no app para usar o lançamento por voz.');
  end if;
  -- em teste: compra, despesa e abastecimento por voz só para o Produtor e o Administrador (para liberar a todos, tirar este bloco)
  if p_tela in ('compra', 'despesa', 'abastecimento') and coalesce(meu_papel_acesso(), '') not in ('sistema', 'master', 'produtor', 'admin') then
    return json_build_object('ok', false, 'motivo', 'O lançamento por voz desta tela ainda está em teste. Digite o lançamento.');
  end if;
  if (select count(*) from voz_uso where user_id = auth.uid() and created_at > now() - interval '24 hours') >= 80
     or (select count(*) from voz_uso where created_at > now() - interval '24 hours') >= 300 then
    return json_build_object('ok', false, 'motivo', 'O limite diário do lançamento por voz foi atingido. Digite o lançamento; amanhã a voz volta.');
  end if;
  insert into voz_uso (tela) values (left(coalesce(p_tela, '?'), 30)) returning id into v_id;
  return json_build_object('ok', true, 'id', v_id);
end $f$;

create or replace function public.voz_custo(p_id uuid, p_entrada int, p_saida int, p_modelo text) returns void
language sql security definer set search_path to 'public' as $f$
  update voz_uso set entrada = greatest(p_entrada, 0), saida = greatest(p_saida, 0), modelo = left(p_modelo, 60)
   where id = p_id and user_id = auth.uid() and entrada is null;
$f$;

-- uso do mês, para o Produtor e o Administrador acompanharem o custo
create or replace function public.voz_resumo() returns json
language plpgsql stable security definer set search_path to 'public' as $f$
begin
  if coalesce(meu_papel_acesso(), '') not in ('sistema', 'master', 'produtor', 'admin') then raise exception 'Só o Produtor e o Administrador veem o uso da voz.'; end if;
  return (select json_build_object('vezes', count(*), 'entrada', coalesce(sum(entrada), 0), 'saida', coalesce(sum(saida), 0)) from voz_uso
           where created_at >= date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo');
end $f$;

revoke all on function public.voz_permitir(text), public.voz_custo(uuid, int, int, text), public.voz_resumo() from public, anon;
grant execute on function public.voz_permitir(text), public.voz_custo(uuid, int, int, text), public.voz_resumo() to authenticated;

select 'V304 ok | tabela: ' || (to_regclass('public.voz_uso') is not null)::text as conferencia;
