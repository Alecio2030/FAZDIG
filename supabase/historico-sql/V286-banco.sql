-- V286: 1) código das contas 9.99.99.999 em todo o plano (1.1.03.002 -> 1.01.03.002). Confere o balancete e a razão antes e depois.
--       2) todo lançamento novo nasce com conta contábil: pelo tipo, pelos produtos, pela descrição ou, sem achar, Outros a Classificar (999).
--       3) trava de documento repetido por CPF/CNPJ em compras, títulos avulsos e vendas, e de confirmação em dobro.
-- Pode rodar mais de uma vez.

do $$
declare r record; v_def text; v_nova text; v_dif int;
begin
  if exists (select 1 from plano_contas where codigo ~ '^[12]\.[0-9](\.|$)') then
    create temp table _antes on commit drop as
      select 'b' as q, regexp_replace(b.codigo, '^([12])\.([0-9])(?=\.|$)', '\1.0\2') as codigo, b.valor from public.balancete_patrimonial(current_date) b
      union all
      select 'e', regexp_replace(e.codigo, '^([12])\.([0-9])(?=\.|$)', '\1.0\2'), round(sum(e.valor), 2) from public.eventos_patrimonial(current_date) e group by 2;

    -- funções que citam os códigos
    for r in select p.oid from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.prosrc ~ '''[12]\.[0-9][.%'']' loop
      v_def := pg_get_functiondef(r.oid);
      v_nova := regexp_replace(v_def, '''([12])\.([0-9])(?=[.%''])', '''\1.0\2', 'g');
      if v_nova <> v_def then execute v_nova; end if;
    end loop;

    update plano_contas set codigo = regexp_replace(codigo, '^([12])\.([0-9])(?=\.|$)', '\1.0\2') where codigo ~ '^[12]\.[0-9](\.|$)';

    create temp table _depois on commit drop as
      select 'b' as q, b.codigo, b.valor from public.balancete_patrimonial(current_date) b
      union all
      select 'e', e.codigo, round(sum(e.valor), 2) from public.eventos_patrimonial(current_date) e group by 2;
    select count(*) into v_dif from ((select * from _antes except all select * from _depois) union all (select * from _depois except all select * from _antes)) d;
    if v_dif > 0 then raise exception 'V286: o balancete mudou em % linhas; nada foi gravado.', v_dif; end if;
    if (select count(*) from _depois) = 0 then raise exception 'V286: balancete vazio na conferência; nada foi gravado.'; end if;
  end if;

end $$;

-- ===== conta pela descrição do item =====
create or replace function public.conta_pela_descricao(p_desc text, p_faz uuid, p_tipo text) returns uuid
language plpgsql stable security definer set search_path = public as $f$
declare d text := translate(lower(coalesce(p_desc, '')), 'áàâãéêíóôõúüç', 'aaaaeeiooouuc'); k text; v uuid;
begin
  if p_faz is not null and public.unidade_particular(p_faz) then
    return public.conta_do_tipo(case when p_tipo = 'receber' then 'particular_receita' else 'particular_despesa' end);
  end if;
  if p_tipo = 'pagar' then
    k := case
      when d ~ '(despesas?|gastos?) (diversas?|diversos|gerais)|outras despesas' then 'outras_despesas'
      when d ~ '\m(frete|carreto|transporte)' then 'estoque_outro' -- frete de compra entra no custo dos produtos
      when d ~ '\m(internet|telefone|celular|banda larga)' then 'internet'
      when d ~ '\menergia\M|\medp\M' then 'energia'
      when d ~ '\m(contabil|contador|honorario|advoga)' then 'honorarios'
      when d ~ '\m(inss|fgts|senar|e-?social)\M' then 'encargos'
      when d ~ '\m(itr|darf|licenciamento|ipva)\M' then 'impostos'
      when d ~ '\mseguros?\M' then 'seguros'
      when d ~ '\m(revisao|lubrificacao|manutencao|conserto|mecanica)' then 'manut_maquinas'
    end;
    if k is not null then v := public.conta_na_unidade(public.conta_do_tipo(k), p_faz); end if;
  end if;
  return coalesce(v, public.conta_a_classificar(p_faz, p_tipo));
end $f$;

do $$
declare v_def text; v_nova text;
begin
  select pg_get_functiondef(p.oid) into v_def from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'classificar_lancamento';
  if v_def not like '%V286%' then
    v_nova := replace(v_def, 'if v_chave is not null then new.conta_contabil_id := public.conta_do_tipo(v_chave); end if;',
      'if v_chave is not null then new.conta_contabil_id := public.conta_do_tipo(v_chave); end if;
  -- V286: nenhum lançamento fica sem conta
  if new.conta_contabil_id is null then
    new.conta_contabil_id := public.conta_pela_descricao(coalesce((select ci.descricao from compra_itens ci where ci.compra_id = new.compra_id order by ci.valor_total desc limit 1), new.descricao), new.fazenda_id, new.tipo);
  end if;');
    if v_nova = v_def then raise exception 'V286: classificar_lancamento diferente do esperado.'; end if;
    execute v_nova;
  end if;
end $$;

-- títulos de compra que tinham ficado sem conta (só preenche o que estava em branco)
update lancamentos l set conta_contabil_id = public.conta_pela_descricao((select ci.descricao from compra_itens ci where ci.compra_id = l.compra_id order by ci.valor_total desc limit 1), l.fazenda_id, l.tipo)
 where l.compra_id is not null and l.conta_contabil_id is null and l.situacao <> 'cancelado';

-- ===== documento repetido =====
-- "000.044.139 série 000" e "44139" são o mesmo número; sem número de verdade (0, S/N) devolve nulo
create or replace function public.doc_chave(p text) returns text language sql immutable set search_path = public as $f$
  select case when k ~ '[1-9]' then k end from (select ltrim(regexp_replace(regexp_replace(upper(regexp_replace(coalesce(p, ''), '\s*s[ée]rie.*$', '', 'i')), '[^A-Z0-9]', '', 'g'), '^(NFCE|NFE|NF)', ''), '0') as k) x
$f$;
create or replace function public.doc_serie(p text) returns text language sql immutable set search_path = public as $f$
  select nullif(ltrim(coalesce(substring(p from '(?i)s[ée]rie\s*([0-9]+)'), ''), '0'), '')
$f$;
create or replace function public.doc_pessoa(p uuid) returns text language sql stable security definer set search_path = public as $f$
  select coalesce(nullif(regexp_replace(coalesce(cpf_cnpj, ''), '\D', '', 'g'), ''), id::text) from pessoas where id = p
$f$;
-- títulos lançados direto no contas a pagar/receber (não vieram de compra, venda, financiamento...)
create or replace function public.titulo_avulso(l public.lancamentos) returns boolean language sql immutable set search_path = public as $f$
  select l.compra_id is null and l.venda_id is null and l.financiamento_id is null and l.recorrencia_id is null and l.frete_id is null
    and l.venda_producao_id is null and l.colheita_id is null and l.fech_colheita_id is null and l.vale_colheita_id is null
    and l.cafe_secagem_id is null and l.cafe_pilagem_id is null and l.cafe_movimento_id is null and l.cafe_contrato_id is null
    and l.parceria_id is null and l.parceria_acerto_id is null and l.frota_uso_id is null and l.frota_fechamento_id is null
$f$;

create or replace function public.trava_doc_compra() returns trigger language plpgsql security definer set search_path = public as $f$
declare k text := public.doc_chave(new.numero_documento); s text := public.doc_serie(new.numero_documento); pk text; v_num int; v_imob boolean;
begin
  if new.pessoa_id is null or new.situacao = 'cancelada' then return new; end if;
  if tg_op = 'UPDATE' and new.numero_documento is not distinct from old.numero_documento and new.pessoa_id is not distinct from old.pessoa_id then return new; end if;
  pk := public.doc_pessoa(new.pessoa_id);
  perform pg_advisory_xact_lock(hashtextextended('compra:' || pk, 0)); -- duas confirmações ao mesmo tempo: a segunda espera a primeira
  if k is not null then
    -- a mesma nota só pode estar em duas compras quando uma é do Imobilizado e a outra é de produtos
    v_imob := exists (select 1 from plano_contas where id = new.conta_contabil_id and codigo like '1.06.%');
    select c.numero into v_num from compras c left join plano_contas pc on pc.id = c.conta_contabil_id
     where c.id <> new.id and c.situacao <> 'cancelada' and c.pessoa_id in (select id from pessoas where public.doc_pessoa(id) = pk)
       and public.doc_chave(c.numero_documento) = k and coalesce(public.doc_serie(c.numero_documento), s, '') = coalesce(s, public.doc_serie(c.numero_documento), '')
       and coalesce(pc.codigo like '1.06.%', false) = v_imob
     order by c.numero limit 1;
    if v_num is not null then raise exception 'Documento repetido: o nº % deste CPF/CNPJ já está na compra nº %. Nada foi gravado.', new.numero_documento, v_num; end if;
    select l.numero into v_num from lancamentos l
     where l.tipo = 'pagar' and l.situacao <> 'cancelado' and public.titulo_avulso(l) and l.pessoa_id in (select id from pessoas where public.doc_pessoa(id) = pk)
       and public.doc_chave(l.documento) = k and coalesce(public.doc_serie(l.documento), s, '') = coalesce(s, public.doc_serie(l.documento), '')
     order by l.numero limit 1;
    if v_num is not null then raise exception 'Documento repetido: o nº % deste CPF/CNPJ já está no Contas a pagar, título nº %. Nada foi gravado.', new.numero_documento, v_num; end if;
  end if;
  -- confirmada duas vezes (vale também sem nº de documento)
  if tg_op = 'INSERT' and coalesce(new.valor_total, 0) > 0 then
    select c.numero into v_num from compras c
     where c.id <> new.id and c.pessoa_id = new.pessoa_id and c.fazenda_id is not distinct from new.fazenda_id and c.data = new.data and c.valor_total = new.valor_total
       and c.numero_documento is not distinct from new.numero_documento and c.created_at <> now() and c.created_at > clock_timestamp() - interval '20 seconds' limit 1;
    if v_num is not null then raise exception 'Esta compra acabou de ser gravada (compra nº %): a segunda confirmação foi recusada.', v_num; end if;
  end if;
  return new;
end $f$;
drop trigger if exists trg_trava_doc on public.compras;
create trigger trg_trava_doc before insert or update of numero_documento, pessoa_id on public.compras for each row execute function public.trava_doc_compra();

create or replace function public.trava_doc_titulo() returns trigger language plpgsql security definer set search_path = public as $f$
declare k text := public.doc_chave(new.documento); s text := public.doc_serie(new.documento); pk text; v_num int;
begin
  if new.pessoa_id is null or k is null or new.situacao = 'cancelado' or not public.titulo_avulso(new) then return new; end if;
  if tg_op = 'UPDATE' and new.documento is not distinct from old.documento and new.pessoa_id is not distinct from old.pessoa_id then return new; end if;
  pk := public.doc_pessoa(new.pessoa_id);
  perform pg_advisory_xact_lock(hashtextextended('compra:' || pk, 0));
  if new.tipo = 'pagar' then
    select c.numero into v_num from compras c
     where c.situacao <> 'cancelada' and c.pessoa_id in (select id from pessoas where public.doc_pessoa(id) = pk)
       and public.doc_chave(c.numero_documento) = k and coalesce(public.doc_serie(c.numero_documento), s, '') = coalesce(s, public.doc_serie(c.numero_documento), '')
     order by c.numero limit 1;
    if v_num is not null then raise exception 'Documento repetido: o nº % deste CPF/CNPJ já está na compra nº %, e o título dela já está no Contas a pagar. Nada foi gravado.', new.documento, v_num; end if;
  end if;
  -- parcelas do mesmo lançamento nascem juntas (mesmo created_at) e repetem o documento
  select l.numero into v_num from lancamentos l
   where l.id <> new.id and l.tipo = new.tipo and l.situacao <> 'cancelado' and l.created_at <> new.created_at and public.titulo_avulso(l)
     and l.pessoa_id in (select id from pessoas where public.doc_pessoa(id) = pk)
     and public.doc_chave(l.documento) = k and coalesce(public.doc_serie(l.documento), s, '') = coalesce(s, public.doc_serie(l.documento), '')
   order by l.numero limit 1;
  if v_num is not null then raise exception 'Documento repetido: o nº % deste CPF/CNPJ já está no título nº %. Nada foi gravado.', new.documento, v_num; end if;
  return new;
end $f$;
drop trigger if exists trg_trava_doc on public.lancamentos;
create trigger trg_trava_doc before insert or update of documento, pessoa_id on public.lancamentos for each row execute function public.trava_doc_titulo();

-- venda: o nº da NF é de quem emite (CPF/CNPJ da fazenda) + série. A NF-e do sistema que junta várias vendas passa livre.
create or replace function public.trava_doc_venda() returns trigger language plpgsql security definer set search_path = public as $f$
declare k text := public.doc_chave(new.numero_documento); s text := nullif(ltrim(coalesce(new.documento_serie, ''), '0'), ''); pk text; v_num int;
begin
  if k is null or new.fazenda_id is null or auth.uid() is null or pg_trigger_depth() > 1 then return new; end if;
  if tg_op = 'UPDATE' and new.numero_documento is not distinct from old.numero_documento then return new; end if;
  select nullif(regexp_replace(coalesce(cpf_cnpj, ''), '\D', '', 'g'), '') into pk from fazendas where id = new.fazenda_id;
  pk := coalesce(pk, new.fazenda_id::text);
  perform pg_advisory_xact_lock(hashtextextended('venda:' || pk, 0));
  select v.numero into v_num from vendas v join fazendas f on f.id = v.fazenda_id
   where v.id <> new.id and coalesce(v.situacao, '') not in ('cancelada', 'cancelado')
     and coalesce(nullif(regexp_replace(coalesce(f.cpf_cnpj, ''), '\D', '', 'g'), ''), f.id::text) = pk
     and public.doc_chave(v.numero_documento) = k and coalesce(nullif(ltrim(coalesce(v.documento_serie, ''), '0'), ''), s, '') = coalesce(s, nullif(ltrim(coalesce(v.documento_serie, ''), '0'), ''), '')
   order by v.numero limit 1;
  if v_num is not null then raise exception 'Documento repetido: a NF nº % deste CPF/CNPJ já está na venda nº %. Nada foi gravado.', new.numero_documento, v_num; end if;
  return new;
end $f$;
drop trigger if exists trg_trava_doc on public.vendas;
create trigger trg_trava_doc before insert or update of numero_documento on public.vendas for each row execute function public.trava_doc_venda();

revoke execute on function public.trava_doc_compra(), public.trava_doc_titulo(), public.trava_doc_venda() from public, anon, authenticated;
-- lê o CPF/CNPJ: só as travas usam
revoke execute on function public.doc_pessoa(uuid) from public, anon, authenticated;
revoke execute on function public.conta_pela_descricao(text, uuid, text) from public, anon;
grant execute on function public.conta_pela_descricao(text, uuid, text) to authenticated;

-- cópia do que for excluído em acertos feitos direto no banco (sem acesso pelo app)
create table if not exists public.excluidos_copia (id bigint generated always as identity primary key, quando timestamptz not null default now(), motivo text, tabela text, dados jsonb);
alter table public.excluidos_copia enable row level security;

select 'V286 ok | contas 1 e 2 no formato antigo: ' || (select count(*) from plano_contas where codigo ~ '^[12]\.[0-9](\.|$)')
  || ' | títulos de compra sem conta: ' || (select count(*) from lancamentos where compra_id is not null and conta_contabil_id is null and situacao <> 'cancelado')
  || ' | travas: ' || (select count(*) from pg_trigger where tgname = 'trg_trava_doc') as conferencia;
