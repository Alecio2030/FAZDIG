-- V299 · Alerta de lançamento em dobro (pedido do dono, 24/12/2026).
-- Não apaga nem altera lançamentos. Pode rodar mais de uma vez.
-- BLOQUEIA o que é certo: mesma foto com o mesmo valor; mesma nota escrita de outro jeito com o mesmo valor; mesmo contrato de financiamento.
-- AVISA (sinal DUPLICADO) o que é parecido: o app mostra o que já existe e pergunta; confirmado, repete o pedido.
-- Só vale para o que a pessoa lança nas telas (request.path); rotinas automáticas e SQL direto passam livres.

create table if not exists public.alerta_duplicado (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  chave text not null,
  motivo text,
  created_at timestamptz not null default now(),
  usado_em timestamptz
);
create index if not exists alerta_duplicado_idx on public.alerta_duplicado (user_id, chave, created_at desc);
alter table public.alerta_duplicado enable row level security;
revoke all on public.alerta_duplicado from anon, authenticated;
comment on table public.alerta_duplicado is 'V299: quem confirmou "É outro lançamento" no alerta de dobro, quando e sobre o quê. Só as funções gravam e leem.';

create index if not exists compras_pessoa_idx on public.compras (pessoa_id);
create index if not exists lancamentos_pessoa_idx on public.lancamentos (pessoa_id);
create index if not exists lancamentos_valor_idx on public.lancamentos (tipo, valor);
create index if not exists compras_valor_idx on public.compras (valor_total);

/* A pessoa confirmou: vale uma vez, por 3 minutos, só para ela. */
create or replace function public.duplicado_ciente(p_chave text, p_motivo text) returns void
language plpgsql security definer set search_path to 'public' as $f$
begin
  if auth.uid() is null then raise exception 'Entre no app.'; end if;
  if coalesce(p_chave, '') !~ '^[0-9a-f]{32}$' then raise exception 'Alerta inválido.'; end if;
  insert into alerta_duplicado (user_id, chave, motivo) values (auth.uid(), p_chave, left(p_motivo, 2000));
end $f$;
revoke all on function public.duplicado_ciente(text, text) from public, anon;
grant execute on function public.duplicado_ciente(text, text) to authenticated;

/* Rota chamada pelo app ('' = fora do app: sem conferência). */
create or replace function public.dup_rota() returns text language sql stable set search_path to 'public' as $f$
  select case when auth.uid() is null then '' else regexp_replace(coalesce(current_setting('request.path', true), ''), '^/?(rpc/)?', '') end
$f$;

/* Pessoas do mesmo CPF ou da mesma empresa (raiz do CNPJ: matriz e filiais). */
create or replace function public.dup_pessoas(p uuid) returns uuid[] language sql stable security definer set search_path to 'public' as $f$
  with x as (select id, regexp_replace(coalesce(cpf_cnpj, ''), '\D', '', 'g') d from pessoas),
       a as (select d from x where id = p)
  select array_agg(x.id) from x, a
   where x.id = p or (a.d <> '' and x.d = a.d) or (length(a.d) = 14 and length(x.d) = 14 and left(x.d, 8) = left(a.d, 8))
$f$;

/* Números de dentro do documento, sem pontos nem zeros à esquerda: "69-000006185" e "6185 série 69" dão {69,6185}. */
create or replace function public.doc_grupos(p text) returns text[] language sql immutable set search_path to 'public' as $f$
  select array_agg(g order by length(g), g) from (
    select ltrim(m[1], '0') g from regexp_matches(replace(coalesce(p, ''), '.', ''), '(\d+)', 'g') m) x where g <> ''
$f$;

/* 'igual' = a mesma nota escrita de outro jeito; 'diferente' = as duas têm número e são outras; 'sem' = falta número em uma delas. */
create or replace function public.doc_compara(a text, b text) returns text language sql immutable set search_path to 'public' as $f$
  select case when doc_chave(a) is null or doc_chave(b) is null then 'sem'
    when doc_chave(a) = doc_chave(b) and coalesce(doc_serie(a), doc_serie(b), '') = coalesce(doc_serie(b), doc_serie(a), '') then 'igual'
    when doc_grupos(a) = doc_grupos(b) and length((doc_grupos(a))[cardinality(doc_grupos(a))]) >= 3 then 'igual'
    else 'diferente' end
$f$;

/* A foto é a mesma (mesmo arquivo, ainda que enviado de novo)? */
create or replace function public.dup_mesma_foto(a text, b text) returns boolean language sql stable security definer set search_path to 'public' as $f$
  select coalesce(a = b or (select metadata->>'eTag' from storage.objects where bucket_id = 'documentos' and name = a)
                          = (select metadata->>'eTag' from storage.objects where bucket_id = 'documentos' and name = b), false)
$f$;
revoke all on function public.dup_mesma_foto(text, text) from public, anon, authenticated;
revoke all on function public.dup_pessoas(uuid) from public, anon, authenticated;

create or replace function public.dup_dinheiro(v numeric) returns text language sql immutable set search_path to 'public' as $f$
  select translate(to_char(coalesce(v, 0), 'FM999,999,999,990.00'), ',.', '.,')
$f$;

/* Avisa, se a pessoa ainda não confirmou. App antigo (sem a pergunta) não recebe o aviso, para não ficar sem saída. */
create or replace function public.dup_avisar(p_base text, p_achados text[]) returns void
language plpgsql security definer set search_path to 'public' as $f$
declare v_chave text := md5(p_base); v_id uuid;
begin
  if coalesce(cardinality(p_achados), 0) = 0 then return; end if;
  if coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-client-info', '') not like 'fazdig%' then return; end if;
  select id into v_id from alerta_duplicado
   where user_id = auth.uid() and chave = v_chave and created_at > now() - interval '3 minutes' and (usado_em is null or usado_em = now())
   order by created_at desc limit 1;
  if v_id is not null then
    update alerta_duplicado set usado_em = now() where id = v_id and usado_em is null;
    return;
  end if;
  raise exception '%', array_to_string(p_achados[1:4], E'\n') || case when cardinality(p_achados) > 4 then E'\ne mais ' || cardinality(p_achados) - 4 else '' end
    using hint = 'DUPLICADO', detail = v_chave;
end $f$;
revoke all on function public.dup_avisar(text, text[]) from public, anon, authenticated;

-- ---------- compras ----------
create or replace function public.dup_compra() returns trigger language plpgsql security definer set search_path to 'public' as $f$
declare v_rota text := dup_rota(); v_ps uuid[]; v_num int; v_ach text[]; v_a text[]; v_imob boolean;
begin
  if v_rota not in ('salvar_compra', 'salvar_despesa', 'lancar_compra_animais') then return new; end if;
  if new.situacao in ('cancelada', 'a_completar') or new.venda_grupo_id is not null or coalesce(new.valor_total, 0) <= 0 or new.pessoa_id is null then return new; end if;
  if tg_op = 'UPDATE' and old.situacao = new.situacao and new.pessoa_id is not distinct from old.pessoa_id and new.data = old.data
     and new.valor_total = old.valor_total and new.numero_documento is not distinct from old.numero_documento then return new; end if;

  -- compra de produtos: nº da nota, ou dizer que não tem
  if v_rota = 'salvar_compra' and (tg_op = 'INSERT' or old.situacao = 'a_completar') and doc_chave(new.numero_documento) is null
     and coalesce(new.numero_documento, '') !~* 'sem\s*nota' then
    raise exception 'Informe o nº da nota ou do documento. Se a compra não tem nota, escreva SEM NOTA no campo do número.';
  end if;

  v_ps := dup_pessoas(new.pessoa_id);
  v_imob := exists (select 1 from plano_contas where id = new.conta_contabil_id and codigo like '1.06.%');

  -- certo: mesma nota escrita de outro jeito (ou em outra filial), com o mesmo valor
  select c.numero into v_num from compras c left join plano_contas pc on pc.id = c.conta_contabil_id
   where c.id <> new.id and c.situacao <> 'cancelada' and c.pessoa_id = any (v_ps) and abs(c.valor_total - new.valor_total) <= 0.01
     and doc_compara(c.numero_documento, new.numero_documento) = 'igual' and coalesce(pc.codigo like '1.06.%', false) = v_imob order by c.numero limit 1;
  if v_num is not null then
    raise exception 'Lançamento em dobro: a nota % já está na compra nº %, com o mesmo valor. Nada foi gravado.', new.numero_documento, v_num;
  end if;
  -- certo: mesma foto e mesmo valor
  if new.arquivo_documento is not null then
    select 'na compra nº ' || c.numero into v_a[1] from compras c where c.id <> new.id and c.situacao <> 'cancelada' and c.valor_total = new.valor_total and c.arquivo_documento is not null
      and dup_mesma_foto(c.arquivo_documento, new.arquivo_documento) limit 1;
    if v_a[1] is null then
      select 'no título nº ' || l.numero into v_a[1] from lancamentos l where l.tipo = 'pagar' and l.situacao <> 'cancelado' and l.compra_id is null and l.valor = new.valor_total and l.arquivo_documento is not null
        and dup_mesma_foto(l.arquivo_documento, new.arquivo_documento) limit 1;
    end if;
    if v_a[1] is not null then raise exception 'Lançamento em dobro: esta mesma foto, com o mesmo valor, já está %. Nada foi gravado.', v_a[1]; end if;
  end if;

  -- parecido com outra compra
  select array_agg(t order by numero) into v_ach from (
    select c.numero, 'Compra nº ' || c.numero || ' · ' || p.nome || coalesce(' · doc. ' || c.numero_documento, '') || ' · ' || to_char(c.data, 'DD/MM/YYYY') || ' · ' || dup_dinheiro(c.valor_total) t
      from compras c join pessoas p on p.id = c.pessoa_id cross join lateral (select doc_compara(c.numero_documento, new.numero_documento) k) x
     where c.id <> new.id and c.situacao not in ('cancelada', 'a_completar') and c.venda_grupo_id is null and c.pessoa_id = any (v_ps)
       and c.data between new.data - 7 and new.data + 7
       and ((abs(c.valor_total - new.valor_total) <= 0.01 and (x.k <> 'diferente' or c.data = new.data))
         or (x.k = 'sem' and abs(c.valor_total - new.valor_total) <= new.valor_total * 0.005))) q;
  -- parecido com título lançado direto no Contas a pagar (o valor inteiro, ou uma parcela dele)
  select array_agg(t order by numero) into v_a from (
    select min(l.numero) numero, 'Contas a pagar, título nº ' || min(l.numero) || case when count(*) > 1 then ' e mais ' || count(*) - 1 else '' end || ' · ' || min(p.nome) || coalesce(' · doc. ' || l.documento, '')
        || ' · ' || to_char(l.data_emissao, 'DD/MM/YYYY') || ' · ' || count(*) || ' × ' || dup_dinheiro(l.valor) t
      from lancamentos l join pessoas p on p.id = l.pessoa_id cross join lateral (select doc_compara(l.documento, new.numero_documento) k) x
     where l.tipo = 'pagar' and l.situacao <> 'cancelado' and l.valor > 0 and titulo_avulso(l) and l.pessoa_id = any (v_ps)
       and ((abs(l.valor - new.valor_total) <= 0.01 and l.data_emissao between new.data - 7 and new.data + 7 and (x.k <> 'diferente' or l.data_emissao = new.data))
         or (l.data_emissao between new.data - 3 and new.data + 3 and round(new.valor_total / l.valor) between 2 and 48 and x.k <> 'diferente'
             and abs(round(new.valor_total / l.valor) * l.valor - new.valor_total) <= 0.06))
     group by l.documento, l.data_emissao, l.valor) q;
  v_ach := coalesce(v_ach, '{}') || coalesce(v_a, '{}');
  -- sem nº de nota e igual à soma de duas compras do mesmo fornecedor
  if cardinality(v_ach) = 0 and doc_chave(new.numero_documento) is null and new.valor_total >= 500 then
    select array_agg(t) into v_ach from (
      select 'Soma das compras nº ' || a.numero || ' (' || dup_dinheiro(a.valor_total) || ') e nº ' || b.numero || ' (' || dup_dinheiro(b.valor_total) || ') · ' || p.nome t
        from compras a join compras b on b.numero > a.numero join pessoas p on p.id = a.pessoa_id
       where a.id <> new.id and b.id <> new.id and a.situacao = 'confirmada' and b.situacao = 'confirmada' and a.pessoa_id = any (v_ps) and b.pessoa_id = any (v_ps)
         and a.data between new.data - 7 and new.data + 7 and b.data between new.data - 7 and new.data + 7
         and abs(a.valor_total + b.valor_total - new.valor_total) <= 1 limit 3) q;
  end if;
  perform dup_avisar(concat_ws('|', 'compra', new.pessoa_id, new.data, new.valor_total, doc_chave(new.numero_documento)), v_ach);
  return new;
end $f$;
drop trigger if exists trg_zz_dup on public.compras;
create trigger trg_zz_dup before insert or update of pessoa_id, data, valor_total, numero_documento on public.compras for each row execute function public.dup_compra();

-- ---------- contas a pagar e a receber (títulos lançados direto) ----------
create or replace function public.dup_titulo() returns trigger language plpgsql security definer set search_path to 'public' as $f$
declare v_rota text := dup_rota(); v_ps uuid[]; v_num int; v_ach text[]; v_a text[];
begin
  if v_rota not in ('salvar_titulo', 'salvar_lanc_classificar', 'conciliar_lancar') then return new; end if;
  if new.situacao = 'cancelado' or coalesce(new.valor, 0) <= 0 or not titulo_avulso(new) then return new; end if;
  v_ps := dup_pessoas(new.pessoa_id);

  if new.arquivo_documento is not null then
    select l.numero into v_num from lancamentos l where l.id <> new.id and l.created_at <> now() and l.tipo = new.tipo and l.situacao <> 'cancelado' and l.valor = new.valor and l.arquivo_documento is not null
      and dup_mesma_foto(l.arquivo_documento, new.arquivo_documento) order by l.numero limit 1;
    if v_num is not null then raise exception 'Lançamento em dobro: esta mesma foto, com o mesmo valor, já está no título nº %. Nada foi gravado.', v_num; end if;
    if new.tipo = 'pagar' then
      select c.numero into v_num from compras c where c.situacao <> 'cancelada' and c.valor_total = new.valor and c.arquivo_documento is not null
        and dup_mesma_foto(c.arquivo_documento, new.arquivo_documento) order by c.numero limit 1;
      if v_num is not null then raise exception 'Lançamento em dobro: esta mesma foto, com o mesmo valor, já está na compra nº %. Nada foi gravado.', v_num; end if;
    end if;
  end if;

  select array_agg(t order by numero) into v_ach from (
    select l.numero, 'Título nº ' || l.numero || coalesce(' · ' || p.nome, ' · sem fornecedor') || coalesce(' · ' || left(l.descricao, 60), '') || coalesce(' · doc. ' || l.documento, '')
        || ' · vence ' || to_char(l.data_vencimento, 'DD/MM/YYYY') || ' · ' || dup_dinheiro(l.valor) || case when l.situacao = 'pago' then ' · já pago' else '' end t
      from lancamentos l left join pessoas p on p.id = l.pessoa_id cross join lateral (select doc_compara(l.documento, new.documento) k) x
     where l.id <> new.id and l.created_at <> now() and l.tipo = new.tipo and l.situacao <> 'cancelado' and l.financiamento_id is null and l.valor = new.valor
       and ((l.pessoa_id = any (v_ps) and (new.valor >= 50 or x.k = 'igual')
             and (l.data_vencimento = new.data_vencimento
               or (x.k <> 'diferente' and l.data_vencimento between new.data_vencimento - 5 and new.data_vencimento + 5)
               or (x.k <> 'diferente' and l.data_emissao between new.data_emissao - 3 and new.data_emissao + 3 and coalesce(l.parcela, 1) = coalesce(new.parcela, 1))))
         -- Despesas a classificar: mesmo valor e mesma data na mesma fazenda, qualquer fornecedor (regra da V227)
         or (v_rota = 'salvar_lanc_classificar' and l.data_emissao = new.data_emissao and l.fazenda_id is not distinct from new.fazenda_id)
         or (l.pessoa_id is null and new.valor >= 50 and x.k <> 'diferente' and l.data_vencimento between new.data_vencimento - 3 and new.data_vencimento + 3)
         -- a mesma relação de parcelas em nome de outra pessoa
         or (new.valor >= 50 and new.total_parcelas >= 3 and l.total_parcelas >= 3 and l.data_vencimento = new.data_vencimento and x.k <> 'diferente'))) q;
  -- parcela de uma compra que já está no sistema pelo total
  if new.tipo = 'pagar' and coalesce(cardinality(v_ach), 0) = 0 then
    select array_agg(t) into v_a from (
      select 'Compra nº ' || c.numero || ' · ' || p.nome || coalesce(' · doc. ' || c.numero_documento, '') || ' · ' || to_char(c.data, 'DD/MM/YYYY') || ' · ' || dup_dinheiro(c.valor_total)
          || ' (este título é 1/' || round(c.valor_total / new.valor) || ' dela)' t
        from compras c join pessoas p on p.id = c.pessoa_id
       where c.situacao = 'confirmada' and c.pessoa_id = any (v_ps) and new.valor >= 50 and c.data between new.data_emissao - 3 and new.data_emissao + 3
         and round(c.valor_total / new.valor) between 2 and 48 and abs(round(c.valor_total / new.valor) * new.valor - c.valor_total) <= 0.06
         and doc_compara(c.numero_documento, new.documento) <> 'diferente' order by c.numero limit 4) q;
    v_ach := coalesce(v_a, '{}');
  end if;
  -- uma confirmação vale para todas as parcelas do mesmo lançamento
  perform dup_avisar(concat_ws('|', 'titulo', new.tipo, new.pessoa_id, new.data_emissao, new.documento, new.descricao), v_ach);
  return new;
end $f$;
drop trigger if exists trg_zz_dup on public.lancamentos;
create trigger trg_zz_dup before insert on public.lancamentos for each row execute function public.dup_titulo();

-- ---------- vendas ----------
create or replace function public.dup_venda() returns trigger language plpgsql security definer set search_path to 'public' as $f$
declare v_ach text[]; v_ps uuid[];
begin
  if dup_rota() not in ('salvar_venda', 'salvar_venda_contrato') or coalesce(new.valor_total, 0) <= 0 then return new; end if;
  v_ps := dup_pessoas(new.pessoa_id);
  select array_agg(t order by numero) into v_ach from (
    select v.numero, 'Venda nº ' || v.numero || ' · ' || p.nome || coalesce(' · NF ' || v.numero_documento, '') || coalesce(' · ' || v.cabecas || ' cab.', '') || ' · ' || to_char(v.data, 'DD/MM/YYYY') || ' · ' || dup_dinheiro(v.valor_total) t
      from vendas v join pessoas p on p.id = v.pessoa_id
     where v.id <> new.id and coalesce(v.situacao, '') not in ('cancelada', 'cancelado') and v.pessoa_id = any (v_ps) and v.fazenda_id is not distinct from new.fazenda_id
       and v.valor_total = new.valor_total and v.cabecas is not distinct from new.cabecas and v.data between new.data - 1 and new.data + 1
       and (v.data = new.data or doc_compara(v.numero_documento, new.numero_documento) <> 'diferente')) q;
  perform dup_avisar(concat_ws('|', 'venda', new.fazenda_id, new.pessoa_id, new.data, new.valor_total, new.cabecas), v_ach);
  return new;
end $f$;
drop trigger if exists trg_zz_dup on public.vendas;
create trigger trg_zz_dup before insert on public.vendas for each row execute function public.dup_venda();

-- ---------- abastecimentos ----------
create or replace function public.dup_abastecimento() returns trigger language plpgsql security definer set search_path to 'public' as $f$
declare v_ach text[];
begin
  if dup_rota() not in ('salvar_abastecimento', 'salvar_abastecimento_rateio') then return new; end if;
  select array_agg(t order by numero) into v_ach from (
    select a.numero, 'Abastecimento nº ' || a.numero || ' · ' || v.nome || ' · ' || to_char(a.data, 'DD/MM/YYYY') || ' · ' || replace(trim_scale(a.litros)::text, '.', ',') || ' L' || coalesce(' · leitura ' || replace(trim_scale(a.leitura)::text, '.', ','), '') t
      from frota_abastecimentos a join frota_veiculos v on v.id = a.veiculo_id
     where a.id <> new.id and a.veiculo_id = new.veiculo_id and a.litros = new.litros and a.data between new.data - 1 and new.data + 1
       and (a.data = new.data or (new.leitura is not null and a.leitura = new.leitura))) q;
  perform dup_avisar(concat_ws('|', 'abast', new.veiculo_id, new.data, new.litros), v_ach);
  return new;
end $f$;
drop trigger if exists trg_zz_dup on public.frota_abastecimentos;
create trigger trg_zz_dup before insert on public.frota_abastecimentos for each row execute function public.dup_abastecimento();

-- ---------- financiamentos ----------
create or replace function public.dup_financiamento() returns trigger language plpgsql security definer set search_path to 'public' as $f$
declare v_num int; v_ps uuid[];
begin
  if dup_rota() <> 'salvar_financiamento' or doc_chave(new.contrato) is null then return new; end if;
  if tg_op = 'UPDATE' and new.contrato is not distinct from old.contrato and new.credor_id is not distinct from old.credor_id
     and new.data_liberacao = old.data_liberacao and new.valor_liberado = old.valor_liberado then return new; end if;
  v_ps := dup_pessoas(new.credor_id);
  select numero into v_num from financiamentos f where f.id <> new.id and doc_chave(f.contrato) = doc_chave(new.contrato) and f.credor_id = any (v_ps)
    and f.data_liberacao = new.data_liberacao and f.valor_liberado = new.valor_liberado order by numero limit 1;
  if v_num is not null then
    raise exception 'Financiamento em dobro: o contrato %, com a mesma liberação e o mesmo valor, já é o financiamento nº %. Nada foi gravado.', new.contrato, v_num;
  end if;
  return new;
end $f$;
drop trigger if exists trg_zz_dup on public.financiamentos;
create trigger trg_zz_dup before insert or update of contrato, credor_id, data_liberacao, valor_liberado on public.financiamentos for each row execute function public.dup_financiamento();

revoke all on function public.dup_compra() from public, anon, authenticated;
revoke all on function public.dup_titulo() from public, anon, authenticated;
revoke all on function public.dup_venda() from public, anon, authenticated;
revoke all on function public.dup_abastecimento() from public, anon, authenticated;
revoke all on function public.dup_financiamento() from public, anon, authenticated;

select 'V299 ok | gatilhos: ' || (select count(*) from pg_trigger where tgname = 'trg_zz_dup') || ' de 5 | nota igual: ' || public.doc_compara('000006185 série 69', '69-000006185') as conferencia;
