-- V212 · Lotes refeitos (número com as letras da fazenda ou do parceiro, origem Compra/Parceria/Interno,
-- pesagens do lote com GMD, extinção automática) e Parcerias com o próprio registro.
-- Não apaga nem altera dados existentes; pode rodar mais de uma vez.

-- 1) Novos campos do lote
alter table public.lotes add column if not exists prefixo text;
alter table public.lotes add column if not exists prefixo_manual boolean not null default false;
alter table public.lotes add column if not exists ferro_por_animal boolean not null default false;
-- sem chave estrangeira de propósito: uma segunda ligação lotes↔pesagens deixaria ambíguas as consultas que já existem
alter table public.lotes add column if not exists pesagem_inicial_id uuid;
alter table public.lotes add column if not exists data_extincao date;
alter table public.lotes add column if not exists motivo_extincao text;
alter table public.lotes add column if not exists extincao_automatica boolean not null default false;

-- Origem: Compra, Parceria, Interno (os valores antigos continuam valendo para os lotes já gravados)
alter table public.lotes drop constraint if exists lotes_origem_check;
alter table public.lotes add constraint lotes_origem_check
  check (origem is null or origem = any (array['compra','parceria','interno','cria','outra','outros_lotes']));
-- Finalidade: Engorda, Confinamento, Recria, Reprodução, Apascentamento, Outra (os antigos continuam valendo)
alter table public.lotes drop constraint if exists lotes_finalidade_check;
alter table public.lotes add constraint lotes_finalidade_check
  check (finalidade is null or finalidade = any (array['engorda','confinamento','recria','reproducao','apascentamento','outra',
                                                       'cria','engorda_pasto','semiconfinamento','descarte']));

-- 2) Letras do número do lote: 2 letras da fazenda; na parceria, 2 letras do parceiro
create or replace function public.letras_nome(p_nome text)
returns text language sql immutable as $$
  with w as (
    select array_remove(array(
      select x from regexp_split_to_table(
        upper(translate(coalesce(p_nome, ''), 'áàâãäéèêëíìîïóòôõöúùûüçÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ', 'aaaaaeeeeiiiiooooouuuucAAAAAEEEEIIIIOOOOOUUUUC')),
        '[^A-Z0-9]+') x
      where x <> '' and x not in ('DA','DE','DO','DAS','DOS','E')), null) a
  )
  select case
    when coalesce(array_length(a, 1), 0) >= 2 then left(a[1], 1) || left(a[2], 1)
    when coalesce(array_length(a, 1), 0) = 1 then left(a[1], 2)
    else null end
  from w;
$$;

create or replace function public.trg_prefixo_lote()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.prefixo is not null then new.prefixo := upper(left(btrim(new.prefixo), 3)); end if;
  if coalesce(new.prefixo_manual, false) and coalesce(new.prefixo, '') <> '' then return new; end if;
  if new.origem = 'parceria' and new.pessoa_terceiro_id is not null then
    select letras_nome(nome) into new.prefixo from pessoas where id = new.pessoa_terceiro_id;
  else
    select sigla into new.prefixo from fazendas where id = new.fazenda_id;
  end if;
  new.prefixo_manual := false;
  return new;
end $$;
drop trigger if exists trg_prefixo_lote on public.lotes;
create trigger trg_prefixo_lote before insert or update of origem, pessoa_terceiro_id, prefixo, prefixo_manual, fazenda_id
  on public.lotes for each row execute function public.trg_prefixo_lote();

-- preenche os lotes que ainda não têm letras
update public.lotes set prefixo = null where prefixo is null;

-- 3) Pesagens do lote (Inicial = ordem 0; 1ª, 2ª... parciais)
create table if not exists public.lote_pesos (
  id uuid primary key default gen_random_uuid(),
  fazenda_id uuid not null references public.fazendas(id) on delete cascade,
  lote_id uuid not null references public.lotes(id) on delete cascade,
  data date not null,
  cabecas integer,
  peso_total numeric check (peso_total is null or peso_total >= 0),
  peso_medio numeric check (peso_medio is null or peso_medio >= 0),
  pesagem_id uuid, -- sem chave estrangeira: com ela, lote_pesos viraria uma ligação lotes↔pesagens e deixaria ambíguas as consultas existentes
  inicial boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists lote_pesos_lote on public.lote_pesos (lote_id, data);
create unique index if not exists lote_pesos_um_inicial on public.lote_pesos (lote_id) where inicial;
alter table public.lote_pesos enable row level security;
drop policy if exists lote_pesos_select on public.lote_pesos;
create policy lote_pesos_select on public.lote_pesos for select using (acesso_fazenda(fazenda_id));
drop policy if exists lote_pesos_insert on public.lote_pesos;
create policy lote_pesos_insert on public.lote_pesos for insert with check (acesso_fazenda(fazenda_id));
drop policy if exists lote_pesos_update on public.lote_pesos;
create policy lote_pesos_update on public.lote_pesos for update using (acesso_fazenda(fazenda_id)) with check (acesso_fazenda(fazenda_id));
drop policy if exists lote_pesos_delete on public.lote_pesos;
create policy lote_pesos_delete on public.lote_pesos for delete using (acesso_fazenda(fazenda_id));

-- os pesos que já estavam no lote passam para a tabela (uma vez só)
insert into public.lote_pesos (fazenda_id, lote_id, data, peso_total, peso_medio, inicial)
select l.fazenda_id, l.id, coalesce(l.data_abertura, current_date), l.peso_inicial_total, l.peso_inicial_medio, true
  from public.lotes l
 where (l.peso_inicial_total is not null or l.peso_inicial_medio is not null)
   and not exists (select 1 from public.lote_pesos p where p.lote_id = l.id and p.inicial);
insert into public.lote_pesos (fazenda_id, lote_id, data, peso_total, peso_medio)
select l.fazenda_id, l.id, l.peso_parcial_data, l.peso_parcial_total, l.peso_parcial_medio
  from public.lotes l
 where l.peso_parcial_data is not null and (l.peso_parcial_total is not null or l.peso_parcial_medio is not null)
   and not exists (select 1 from public.lote_pesos p where p.lote_id = l.id and not p.inicial and p.data = l.peso_parcial_data);

-- 4) Extinção automática: o lote que fica sem animais (venda, morte, saída da parceria, troca de lote,
--    transferência) é encerrado sozinho, com a data e o motivo; se um animal volta (ex.: venda excluída), reabre.
create or replace function public.trg_lote_extincao()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_motivo text; v_data date; v_num int;
begin
  -- saiu do lote antigo
  if old.lote_id is not null and old.situacao = 'ativo'
     and (new.lote_id is distinct from old.lote_id or new.situacao <> 'ativo' or new.fazenda_id is distinct from old.fazenda_id) then
    if not exists (select 1 from animais a where a.lote_id = old.lote_id and a.situacao = 'ativo') then
      if new.situacao = 'vendido' then v_motivo := 'Venda';
      elsif new.situacao = 'morto' then v_motivo := 'Morte';
      elsif new.situacao = 'saiu_parceria' then v_motivo := 'Saída da parceria';
      elsif new.fazenda_id is distinct from old.fazenda_id then v_motivo := 'Transferência para outra fazenda';
      elsif new.lote_id is not null then
        select numero into v_num from lotes where id = new.lote_id;
        v_motivo := 'Animais passados para o lote nº ' || coalesce(v_num::text, '?');
      else v_motivo := 'Animais retirados do lote';
      end if;
      select max(m.data) into v_data from movimentacoes m where m.lote_origem_id = old.lote_id;
      update lotes set situacao = 'encerrado', data_extincao = coalesce(v_data, current_date),
                       motivo_extincao = v_motivo, extincao_automatica = true
       where id = old.lote_id and situacao = 'ativo';
    end if;
  end if;
  -- entrou (ou voltou) num lote encerrado automaticamente: reabre
  if new.lote_id is not null and new.situacao = 'ativo'
     and (tg_op = 'INSERT' or new.lote_id is distinct from old.lote_id or old.situacao <> 'ativo') then
    update lotes set situacao = 'ativo', data_extincao = null, motivo_extincao = null, extincao_automatica = false
     where id = new.lote_id and situacao = 'encerrado' and extincao_automatica;
  end if;
  return null;
end $$;
drop trigger if exists trg_lote_extincao on public.animais;
create trigger trg_lote_extincao after insert or update of lote_id, situacao, fazenda_id
  on public.animais for each row execute function public.trg_lote_extincao();

-- 5) Encerrar / reabrir o lote pela tela (só sem animais)
create or replace function public.encerrar_lote(p_lote uuid, p_data date, p_motivo text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare v_faz uuid;
begin
  select fazenda_id into v_faz from lotes where id = p_lote;
  if v_faz is null or not acesso_fazenda(v_faz) then raise exception 'Lote não encontrado.'; end if;
  if exists (select 1 from animais where lote_id = p_lote and situacao = 'ativo') then
    raise exception 'O lote ainda tem animais. A baixa é automática quando eles saem (venda, morte, troca de lote...).';
  end if;
  if coalesce(btrim(p_motivo), '') = '' then raise exception 'Informe o motivo da extinção.'; end if;
  update lotes set situacao = 'encerrado', data_extincao = coalesce(p_data, current_date), motivo_extincao = btrim(p_motivo),
                   extincao_automatica = false where id = p_lote;
end $$;

create or replace function public.reabrir_lote(p_lote uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
declare v_faz uuid;
begin
  select fazenda_id into v_faz from lotes where id = p_lote;
  if v_faz is null or not acesso_fazenda(v_faz) then raise exception 'Lote não encontrado.'; end if;
  update lotes set situacao = 'ativo', data_extincao = null, motivo_extincao = null, extincao_automatica = false where id = p_lote;
end $$;

-- lotes já encerrados sem data: a data da última saída
update public.lotes l set data_extincao = coalesce((select max(m.data) from public.movimentacoes m where m.lote_origem_id = l.id), l.data_abertura)
 where l.situacao = 'encerrado' and l.data_extincao is null;

notify pgrst, 'reload schema';

select 'V212 ok | lotes com letras: ' || (select count(*) from public.lotes where prefixo is not null)
    || ' | pesos de lote: ' || (select count(*) from public.lote_pesos) as conferencia;
