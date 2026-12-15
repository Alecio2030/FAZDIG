-- V265 · Confinamento: lote de Adaptação, Fechado ou Hospital; machos e fêmeas, raças, idades, escores e donos misturados;
--        animais por foto/pesagem/Excel; entradas, saídas, hospital e readaptação com data; formação de lotes parelhos.
--        O controle é por ANIMAL (dono, dias em cada lote, dieta e medicamentos): o lote é só onde ele está.
-- Não apaga nem altera dados. Pode rodar mais de uma vez.

-- ===== 1. Campos da fase do confinamento =====
alter table public.lotes add column if not exists conf_fase text;
alter table public.lotes add column if not exists conf_adaptacao_em date;
alter table public.lotes add column if not exists conf_adaptacao_dias smallint;
alter table public.lotes add column if not exists conf_fechado_em date;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lotes_conf_dias_chk') then
    alter table public.lotes add constraint lotes_conf_dias_chk check (conf_adaptacao_dias is null or conf_adaptacao_dias between 1 and 90);
  end if;
end $$;
comment on column public.lotes.conf_fase is 'V265: fase do lote de confinamento: adaptacao, fechado ou hospital';
comment on column public.lotes.sexo is 'M, F ou nulo = lote com machos e fêmeas (V265)';

-- fase Hospital e histórico das fases
alter table public.lotes drop constraint if exists lotes_conf_fase_chk;
alter table public.lotes add constraint lotes_conf_fase_chk check (conf_fase is null or conf_fase in ('adaptacao', 'fechado', 'hospital'));
-- dono e escore de cada animal (dono_tipo nulo = o sistema acha pela parceria ou pelo lote em que entrou)
alter table public.animais add column if not exists dono_tipo text;
alter table public.animais add column if not exists dono_pessoa_id uuid references public.pessoas(id);
alter table public.animais add column if not exists escore smallint;
alter table public.animais add column if not exists escore_data date;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'animais_dono_chk') then
    alter table public.animais add constraint animais_dono_chk check (dono_tipo is null or dono_tipo = 'proprio' or (dono_tipo = 'parceiro' and dono_pessoa_id is not null));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'animais_escore_chk') then
    alter table public.animais add constraint animais_escore_chk check (escore is null or escore between 1 and 5);
  end if;
end $$;
-- motivo da troca de lote
alter table public.movimentacoes add column if not exists motivo text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'movimentacoes_motivo_chk') then
    alter table public.movimentacoes add constraint movimentacoes_motivo_chk check (motivo is null or motivo in ('apartacao', 'readaptacao', 'hospital', 'alta', 'fechamento', 'troca'));
  end if;
end $$;
create index if not exists movimentacao_itens_animal_idx on public.movimentacao_itens (animal_id);

create table if not exists public.lote_fases (
  id uuid primary key default gen_random_uuid(),
  fazenda_id uuid not null references public.fazendas(id) on delete cascade,
  lote_id uuid not null references public.lotes(id) on delete cascade,
  fase text not null,
  desde date not null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists lote_fases_lote_idx on public.lote_fases (lote_id, desde);
alter table public.lote_fases enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'lote_fases' and policyname = 'lote_fases_select') then
    create policy lote_fases_select on public.lote_fases for select using (public.acesso_fazenda(fazenda_id));
  end if;
end $$;
create or replace function public.trg_lote_fase() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_desde date; v_mudou boolean;
begin
  if new.conf_fase is null then return null; end if;
  v_desde := coalesce(case new.conf_fase when 'fechado' then new.conf_fechado_em when 'adaptacao' then new.conf_adaptacao_em end, new.data_abertura, current_date);
  v_mudou := tg_op = 'INSERT';
  if not v_mudou then v_mudou := old.conf_fase is distinct from new.conf_fase or (new.conf_fase = 'adaptacao' and coalesce(current_setting('fazdig.readaptar', true), '') = '1'); end if;
  if v_mudou then
    insert into lote_fases (fazenda_id, lote_id, fase, desde) values (new.fazenda_id, new.id, new.conf_fase, v_desde);
  else -- só corrigiu a data
    update lote_fases set desde = v_desde where id = (select id from lote_fases where lote_id = new.id order by created_at desc limit 1) and desde is distinct from v_desde;
  end if;
  return null;
end $$;
drop trigger if exists trg_lote_fase on public.lotes;
create trigger trg_lote_fase after insert or update of conf_fase, conf_adaptacao_em, conf_fechado_em on public.lotes for each row execute function public.trg_lote_fase();

-- ===== 1b. Dono, permanência e custo por animal =====
-- A parceria aberta em que o animal está (nulo = não é de parceria, ou ficou para a fazenda no acerto)
create or replace function public.animal_parceria(p_animal uuid) returns uuid language sql stable security definer set search_path to 'public' as $$
  select pr.id from movimentacao_itens i
    join movimentacoes m on m.id = i.movimentacao_id and m.tipo = 'entrada_parceria'
    join parcerias pr on pr.id = m.parceria_id and pr.situacao = 'aberta'
    join animais a on a.id = i.animal_id
   where i.animal_id = p_animal and a.dono_tipo is distinct from 'proprio'
     and not exists (select 1 from parceria_acertos ac join movimentacao_itens f on f.movimentacao_id = ac.mov_transf_id where ac.parceria_id = pr.id and f.animal_id = p_animal)
   order by m.data desc, m.created_at desc limit 1
$$;
-- O dono: nulo = próprio. Informado no animal > parceria aberta > dono do lote em que ele entrou.
create or replace function public.animal_dono(p_animal uuid) returns uuid language sql stable security definer set search_path to 'public' as $$
  select case when a.dono_tipo = 'proprio' then null
              when a.dono_tipo = 'parceiro' then a.dono_pessoa_id
              else coalesce((select pr.pessoa_id from parcerias pr where pr.id = public.animal_parceria(a.id)),
                            (select l.pessoa_terceiro_id from lotes l where l.id = a.lote_original_id and l.proprietario = 'terceiro'
                                and not exists (select 1 from parceria_acertos ac join movimentacao_itens f on f.movimentacao_id = ac.mov_transf_id where f.animal_id = a.id))) end
    from animais a where a.id = p_animal
$$;

-- Parceria lançada para um animal que já tinha dono informado: passa a valer a parceria
create or replace function public.trg_item_parceria_dono() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.animal_id is not null and exists (select 1 from movimentacoes where id = new.movimentacao_id and tipo = 'entrada_parceria') then
    update animais set dono_tipo = null, dono_pessoa_id = null where id = new.animal_id and dono_tipo is not null;
  end if;
  return null;
end $$;
drop trigger if exists trg_item_parceria_dono on public.movimentacao_itens;
create trigger trg_item_parceria_dono after insert on public.movimentacao_itens for each row execute function public.trg_item_parceria_dono();

-- Onde cada animal esteve: um período por lote. O dia da troca conta no lote que recebe (ate = o dia em que saiu).
create or replace function public.animal_estadas(p_animais uuid[])
  returns table(animal_id uuid, lote_id uuid, de date, ate date, motivo text) language sql stable security definer set search_path to 'public' as $$
  with ev as (
    select i.animal_id, m.data, m.created_at, m.motivo, m.tipo, i.lote_original_id as antes, m.lote_origem_id,
           case when m.tipo in ('venda', 'morte', 'saida_parceria', 'transferencia_saida') then null else m.lote_destino_id end as lote
      from movimentacao_itens i join movimentacoes m on m.id = i.movimentacao_id
     where i.animal_id = any (p_animais) and m.tipo <> 'transferencia_manga'
  ),
  prim as (select distinct on (animal_id) * from ev order by animal_id, data, created_at),
  base as ( -- animal que já estava no lote sem entrada lançada
    select a.id as animal_id,
           case when p.animal_id is null then a.lote_id else coalesce(p.lote_origem_id, p.antes) end as lote,
           least(coalesce((select l.data_abertura from lotes l where l.created_at::date = a.created_at::date and l.id = case when p.animal_id is null then a.lote_id else coalesce(p.lote_origem_id, p.antes) end), a.created_at::date), a.created_at::date, p.data) as data
      from animais a left join prim p on p.animal_id = a.id
     where a.id = any (p_animais) and (p.animal_id is null or p.tipo not in ('compra', 'nascimento', 'transferencia_entrada', 'entrada_parceria') or (p.tipo = 'entrada_parceria' and a.created_at < p.created_at))
  ),
  tudo as (
    select b.animal_id, b.lote, b.data, '-infinity'::timestamptz as ordem, null::text as motivo from base b
    union all select e.animal_id, e.lote, e.data, e.created_at, e.motivo from ev e
  ),
  seq as (select t.*, lead(t.data) over w as prox, lag(t.lote) over w as ant from tudo t window w as (partition by t.animal_id order by t.data, t.ordem)),
  -- junta entradas repetidas no mesmo lote (ex.: parceria lançada depois para quem já estava nele)
  marca as (select s.*, sum(case when s.lote is distinct from s.ant or s.ordem = '-infinity' then 1 else 0 end) over (partition by s.animal_id order by s.data, s.ordem) as g from seq s)
  select k.animal_id, k.lote, min(k.data), case when bool_or(k.prox is null) then null else max(k.prox) end, (array_agg(k.motivo order by k.data, k.ordem))[1]
    from marca k where k.lote is not null group by k.animal_id, k.lote, k.g
  having bool_or(k.prox is null) or max(k.prox) > min(k.data)
$$;

-- Peso de um animal num dia (o último até ele; sem nenhum antes, o primeiro depois)
create or replace function public.peso_animal_em(p_animal uuid, p_data date) returns numeric language sql stable security definer set search_path to 'public' as $$
  select coalesce((select peso_kg from animal_pesos where animal_id = p_animal and data <= p_data order by data desc, created_at desc limit 1),
                  (select peso_kg from animal_pesos where animal_id = p_animal and data > p_data order by data, created_at limit 1))
$$;

-- Dieta e medicamentos de cada animal no período, em todos os lotes por onde passou.
-- Trato do dia: repartido entre os que estavam no lote naquele dia, pelo peso de cada um (sem o peso de todos, por cabeça).
-- Medicamento: do animal tratado; aplicação no lote inteiro, por cabeça.
create or replace function public.custo_por_animal(p_animais uuid[], p_de date, p_ate date)
  returns table(animal_id uuid, dieta_custo numeric, dieta_cobrada numeric, medicamentos numeric, dias_trato int) language sql stable security definer set search_path to 'public' as $$
  with meus as materialized (select * from public.animal_estadas(p_animais)),
  lts as (select distinct lote_id from meus),
  outros as ( -- todos os que já passaram por esses lotes
    select a.id from animais a where a.lote_id in (select lote_id from lts) or a.lote_original_id in (select lote_id from lts)
    union select i.animal_id from movimentacao_itens i join movimentacoes m on m.id = i.movimentacao_id
     where i.animal_id is not null and (m.lote_origem_id in (select lote_id from lts) or m.lote_destino_id in (select lote_id from lts))
  ),
  est as materialized (select * from public.animal_estadas(array(select id from outros)) e where e.lote_id in (select lote_id from lts)),
  ev as ( -- o que repartir: tratos e aplicações no lote
    select 'd' as tipo, f.id, f.lote_id, f.data, f.valor_custo as custo, f.valor_cobrado as cobrado from fornecimentos f
     where f.lote_id in (select lote_id from lts) and f.data between p_de and p_ate
    union all
    select 's', s.id, s.lote_id, s.data, sum(em.quantidade * coalesce(em.valor_unitario, 0) * case when em.tipo = 'entrada' then -1 else 1 end), 0
      from sanidade s join estoque_movimentos em on em.sanidade_id = s.id
     where s.lote_id in (select lote_id from lts) and s.animal_id is null and s.data between p_de and p_ate group by s.id
  ),
  pres as ( -- quem estava; se todos saíram naquele dia, quem saiu
    select v.tipo, v.id, v.data, v.custo, v.cobrado, e.animal_id, (e.ate is not null and e.ate = v.data) as saiu
      from ev v join est e on e.lote_id = v.lote_id and e.de <= v.data and (e.ate is null or e.ate >= v.data)
  ),
  quem as (
    select q.*, case when q.tipo = 'd' then public.peso_animal_em(q.animal_id, q.data) end as peso
      from (select p.*, bool_and(p.saiu) over (partition by p.tipo, p.id) as todos_sairam from pres p) q where q.todos_sairam or not q.saiu
  ),
  parte as (
    select q.*, case when q.tipo = 'd' and count(*) over w = count(q.peso) over w and sum(q.peso) over w > 0 then q.peso / sum(q.peso) over w else 1.0 / count(*) over w end as fr
      from quem q window w as (partition by q.tipo, q.id)
  ),
  ind as (
    select s.animal_id, sum(em.quantidade * coalesce(em.valor_unitario, 0) * case when em.tipo = 'entrada' then -1 else 1 end) as v
      from sanidade s join estoque_movimentos em on em.sanidade_id = s.id where s.animal_id = any (p_animais) and s.data between p_de and p_ate group by s.animal_id
  )
  select a.id, coalesce(sum(t.custo * t.fr) filter (where t.tipo = 'd'), 0), coalesce(sum(t.cobrado * t.fr) filter (where t.tipo = 'd'), 0),
         coalesce(sum(t.custo * t.fr) filter (where t.tipo = 's'), 0) + coalesce(max(ind.v), 0), (count(distinct t.data) filter (where t.tipo = 'd'))::int
    from unnest(p_animais) a(id) left join parte t on t.animal_id = a.id left join ind on ind.animal_id = a.id group by a.id
$$;

-- Acerto da parceria: só a parte dos animais dela, em todos os lotes por onde passaram (antes: o lote inteiro).
create or replace function public.custo_parceria_animais(p_parceria uuid, p_de date, p_ate date, p_animais uuid[]) returns json
 language plpgsql stable security definer set search_path to 'public' as $$
declare v_faz uuid; v_an uuid[]; r record; v_lotes uuid[]; v_cob numeric; v_custo numeric; v_san numeric;
begin
  select fazenda_id into v_faz from parcerias where id = p_parceria;
  if v_faz is null or not public.acesso_fazenda(v_faz) then raise exception 'Parceria não encontrada.'; end if;
  if coalesce(array_length(p_animais, 1), 0) > 0 then
    v_an := array(select id from animais where id = any (p_animais) and fazenda_id = v_faz);
  else -- os que ainda estão na parceria (os que já saíram foram acertados na saída deles); se não houver mais nenhum, todos
    v_an := array(select distinct i.animal_id from movimentacao_itens i join movimentacoes m on m.id = i.movimentacao_id join animais a on a.id = i.animal_id
                   where m.parceria_id = p_parceria and m.tipo = 'entrada_parceria' and a.situacao = 'ativo' and public.animal_parceria(a.id) = p_parceria);
    if coalesce(array_length(v_an, 1), 0) = 0 then
      v_an := array(select distinct i.animal_id from movimentacao_itens i join movimentacoes m on m.id = i.movimentacao_id
                     where m.parceria_id = p_parceria and m.tipo = 'entrada_parceria' and i.animal_id is not null);
    end if;
  end if;
  if coalesce(array_length(v_an, 1), 0) = 0 then
    -- parceria sem animais ligados: o lote inteiro, como antes
    v_lotes := array(select distinct x from (select lote_destino_id x from movimentacoes where parceria_id = p_parceria union select lote_origem_id from movimentacoes where parceria_id = p_parceria
                                             union select lote_id from parcerias where id = p_parceria) t where x is not null);
    select coalesce(sum(valor_cobrado), 0), coalesce(sum(valor_custo), 0) into v_cob, v_custo from fornecimentos where lote_id = any (v_lotes) and data between p_de and p_ate;
    select coalesce(sum(em.quantidade * coalesce(em.valor_unitario, 0) * case when em.tipo = 'entrada' then -1 else 1 end), 0) into v_san
      from estoque_movimentos em join sanidade s on s.id = em.sanidade_id where s.lote_id = any (v_lotes) and s.data between p_de and p_ate;
  else
    select sum(c.dieta_cobrada), sum(c.dieta_custo), sum(c.medicamentos) into v_cob, v_custo, v_san from public.custo_por_animal(v_an, p_de, p_ate) c;
  end if;
  return json_build_object('dieta_cobrada', round(v_cob, 2), 'dieta_custo', round(v_custo, 2), 'medicamentos', round(v_san, 2),
                           'cobrado', round(v_cob + v_san, 2), 'custo', round(v_custo + v_san, 2), 'cabecas', coalesce(array_length(v_an, 1), 0));
end $$;
create or replace function public.custo_dieta_parceria(p_parceria uuid, p_de date, p_ate date) returns json
 language sql stable security definer set search_path to 'public' as $$ select public.custo_parceria_animais(p_parceria, p_de, p_ate, null) $$;

-- Parcerias abertas com animais neste lote (pode haver mais de uma, e gado próprio junto)
create or replace function public.parcerias_do_lote(p_lote uuid)
  returns table(id uuid, numero int, pessoa_id uuid, nome text, modalidade text, cabecas int, animais uuid[]) language sql stable security definer set search_path to 'public' as $$
  select pr.id, pr.numero, pr.pessoa_id, pe.nome, pr.modalidade, count(*)::int, array_agg(a.id)
    from animais a join lotes l on l.id = a.lote_id join parcerias pr on pr.id = public.animal_parceria(a.id) left join pessoas pe on pe.id = pr.pessoa_id
   where a.lote_id = p_lote and a.situacao = 'ativo' and public.acesso_fazenda(l.fazenda_id) group by pr.id, pe.nome order by pr.numero
$$;
create or replace function public.lote_tem_varios_donos(p_lote uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select count(distinct coalesce(public.animal_dono(a.id)::text, 'proprio')) > 1 from animais a where a.lote_id = p_lote and a.situacao = 'ativo'
$$;

-- ===== 2. Lote com machos e fêmeas (sexo nulo) nas funções que já existem =====
-- Troca só os trechos do sexo; se o trecho não for achado, para com erro (nada fica pela metade).
do $$
declare r record; v_def text;
begin
  for r in select * from (values
    ('abrir_lote', $a$p_sexo not in ('M','F') then$a$, $b$p_sexo not in ('M','F','X') then$b$),
    ('abrir_lote', $a$  if p_quantidade is null or p_quantidade < 0$a$,
                   $b$  if p_sexo = 'X' and coalesce(p_quantidade, 0) > 0 then raise exception 'No lote com machos e fêmeas, informe o sexo de cada animal.'; end if;
  if p_quantidade is null or p_quantidade < 0$b$),
    ('abrir_lote', $a$nullif(trim(p_obs), ''), p_sexo,$a$, $b$nullif(trim(p_obs), ''), nullif(p_sexo, 'X'),$b$),
    ('montar_lote', $a$if a.sexo is distinct from v_sexo then$a$, $b$if v_sexo is not null and a.sexo is distinct from v_sexo then$b$),
    ('montar_lote', $a$situacao = 'ativo' and sexo = v_sexo$a$, $b$situacao = 'ativo' and (v_sexo is null or sexo = v_sexo)$b$),
    ('montar_lote', $a$case v_sexo when 'M' then 'machos' else 'fêmeas' end, v_onde, v_qtd$a$,
                    $b$case v_sexo when 'M' then 'machos' when 'F' then 'fêmeas' else 'animais' end, v_onde, v_qtd$b$),
    ('lancar_movimentacao', $a$select id from animais where lote_id = v_orig and situacao = 'ativo'$a$,
                    $b$select id from animais where lote_id = v_orig and situacao = 'ativo' and (v_sexo is null or sexo = v_sexo or (select lx.sexo from lotes lx where lx.id = v_orig) is not null)$b$),
    ('lancar_movimentacao', $a$    if v_qtd < 1 then raise exception 'Informe a quantidade de cabeças ou escolha os animais.'; end if;$a$,
                    $b$    if v_tipo in ('venda', 'morte', 'saida_parceria') and public.lote_tem_varios_donos(v_orig) then raise exception 'Este lote tem gado de mais de um dono: escolha os animais pelo brinco.'; end if;
    if v_qtd < 1 then raise exception 'Informe a quantidade de cabeças ou escolha os animais.'; end if;$b$),
    -- saída da parceria por quantidade: só os animais dela, mesmo com outros no lote
    ('lancar_saida_parceria', $a$v_set := array(select id from animais where lote_id = v_orig and situacao = 'ativo' order by$a$,
                    $b$v_set := array(select id from animais where lote_id = v_orig and situacao = 'ativo' and (public.animal_parceria(id) = r.id or not exists (select 1 from public.parcerias_do_lote(v_orig) pl where pl.id = r.id)) order by$b$),
    ('acerto_final_parceria', $a$v_set := array(select id from animais where lote_id = v_orig and situacao = 'ativo' order by$a$,
                    $b$v_set := array(select id from animais where lote_id = v_orig and situacao = 'ativo' and (public.animal_parceria(id) = r.id or not exists (select 1 from public.parcerias_do_lote(v_orig) pl where pl.id = r.id)) order by$b$),
    ('lancar_saida_parceria', $a$  v_n := array_length(v_set, 1);$a$,
                    $b$  if exists (select 1 from unnest(v_set) q(a) where public.animal_parceria(q.a) is distinct from r.id) and exists (select 1 from public.parcerias_do_lote(v_orig) pl where pl.id = r.id) then raise exception 'Há animais escolhidos que não são da parceria nº %.', r.numero; end if;
  v_n := array_length(v_set, 1);$b$),
    ('acerto_final_parceria', $a$  v_n := array_length(v_set, 1);$a$,
                    $b$  if exists (select 1 from unnest(v_set) q(a) where public.animal_parceria(q.a) is distinct from r.id) and exists (select 1 from public.parcerias_do_lote(v_orig) pl where pl.id = r.id) then raise exception 'Há animais escolhidos que não são da parceria nº %.', r.numero; end if;
  v_n := array_length(v_set, 1);$b$),
    -- cabeças que ficam para a fazenda no rendimento passam a ser próprias (e voltam se a saída for excluída)
    ('lancar_saida_parceria', $a$  v_nt := array_length(v_saem, 1);$a$,
                    $b$  if array_length(v_fica, 1) is not null then update animais set dono_tipo = 'proprio', dono_pessoa_id = null where id = any (v_fica); end if;
  v_nt := array_length(v_saem, 1);$b$),
    ('excluir_movimentacao', $a$delete from parceria_acertos where id = ac.id;$a$,
                    $b$if coalesce(ac.cab_fazenda, 0) > 0 then update animais set dono_tipo = null where dono_tipo = 'proprio' and situacao = 'ativo' and id in (select i.animal_id from movimentacao_itens i join movimentacoes mm on mm.id = i.movimentacao_id where mm.parceria_id = v_par and mm.tipo = 'entrada_parceria'); end if;
      delete from parceria_acertos where id = ac.id;$b$),
    -- parceria lançada para quem já está no lote: primeiro os marcados como desse parceiro
    ('lancar_entrada_parceria_itens', $a$order by a.numero_interno limit v_qtd);$a$,
                    $b$order by (public.animal_dono(a.id) is not distinct from (m->>'pessoa')::uuid) desc, a.numero_interno limit v_qtd);$b$),
    ('trg_lote_extincao', $a$where id = old.lote_id and situacao = 'ativo';$a$, $b$where id = old.lote_id and situacao = 'ativo' and conf_fase is distinct from 'hospital';$b$),
    -- entrou ou saiu gado depois da última pesagem do lote: o trato segue o peso de quem está lá
    ('peso_medio_lote_em', $a$  if v_medio is null then return null; end if;$a$,
                    $b$  if exists (select 1 from lotes lx where lx.id = p_lote and lx.finalidade = 'confinamento')
     and exists (select 1 from movimentacoes mx where mx.tipo <> 'transferencia_manga' and (mx.lote_origem_id = p_lote or mx.lote_destino_id = p_lote) and mx.data >= coalesce(v_data, '1900-01-01') and mx.data <= p_data)
     and not exists (select 1 from animais ax where ax.lote_id = p_lote and ax.situacao = 'ativo' and ax.peso_atual_kg is null) then
    return coalesce((select round(avg(ax.peso_atual_kg + coalesce(d.gmd, 0) * greatest(p_data - ax.peso_atual_data, 0)), 2) from animais ax where ax.lote_id = p_lote and ax.situacao = 'ativo'), v_medio);
  end if;
  if v_medio is null then return null; end if;$b$),
    ('agenda_automatica_extra', $a$union all select * from public.agenda_pastos(p_fazenda)$a$,
                    $b$union all select * from public.agenda_pastos(p_fazenda) union all select * from public.agenda_confinamento(p_fazenda)$b$)
  ) t(f, de, para) loop
    if r.f = 'agenda_automatica_extra' then
      create or replace function public.agenda_confinamento(p_fazenda uuid)
        returns table(tipo text, data date, titulo text, detalhe text, ref uuid) language sql stable security definer set search_path to 'public' as $f$
        -- lote em adaptação com o prazo chegando: passar para Fechado (sai da agenda quando a fase muda)
        select 'confinamento'::text, l.conf_adaptacao_em + l.conf_adaptacao_dias,
               'Passar para Fechado: lote ' || coalesce(l.prefixo || ' ', '') || lpad(l.numero::text, 3, '0') || coalesce(' – ' || l.descricao, ''),
               'Em adaptação desde ' || to_char(l.conf_adaptacao_em, 'DD/MM/YYYY') || ' (' || l.conf_adaptacao_dias || ' dias previstos)', l.id
          from lotes l
         where l.fazenda_id = p_fazenda and l.situacao = 'ativo' and l.finalidade = 'confinamento' and l.conf_fase = 'adaptacao'
           and l.conf_adaptacao_em is not null and l.conf_adaptacao_dias is not null and public.acesso_fazenda(p_fazenda)
           and exists (select 1 from animais a where a.lote_id = l.id and a.situacao = 'ativo')
      $f$;
    end if;
    select pg_get_functiondef(p.oid) into v_def from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = r.f;
    if position(r.para in v_def) > 0 then continue; end if; -- já trocado
    if position(r.de in v_def) = 0 then raise exception 'V265: trecho não encontrado em %: %', r.f, r.de; end if;
    execute replace(v_def, r.de, r.para);
  end loop;
end $$;


-- ===== 3. Apoio =====
create or replace function public.texto_chave(p text) returns text language sql immutable set search_path to 'public' as $$
  select btrim(regexp_replace(translate(lower(coalesce(p, '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc'), '[^a-z0-9]+', ' ', 'g'))
$$;
-- Raça pelo nome escrito na lista; a que não existir é cadastrada
create or replace function public.raca_pelo_nome(p_nome text) returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v uuid;
begin
  if public.texto_chave(p_nome) = '' then return null; end if;
  select id into v from racas where public.texto_chave(nome) = public.texto_chave(p_nome) order by created_at limit 1;
  if v is null then insert into racas (nome) values (left(btrim(p_nome), 60)) returning id into v; end if;
  return v;
end $$;

-- Passa animais para um lote: registra a troca (uma por lote de origem) e muda o lote. Aceita origem sem lote.
create or replace function public.conf_passar_animais(p_animais uuid[], p_destino uuid, p_data date, p_motivo text, p_obs text) returns int
 language plpgsql security definer set search_path to 'public' as $$
declare d lotes%rowtype; o record; v_mov uuid; v_n int := 0; v_k int; v_ult date;
begin
  select * into d from lotes where id = p_destino for update;
  if not found then raise exception 'Lote de destino não encontrado.'; end if;
  if p_data > current_date then raise exception 'A data não pode ser futura.'; end if;
  if exists (select 1 from unnest(p_animais) x(id) left join animais a on a.id = x.id and a.fazenda_id = d.fazenda_id and a.situacao = 'ativo' where a.id is null) then
    raise exception 'Algum animal já saiu do rebanho ou é de outra fazenda. Atualize a tela.';
  end if;
  select max(m.data) into v_ult from movimentacao_itens i join movimentacoes m on m.id = i.movimentacao_id where i.animal_id = any (p_animais) and m.tipo <> 'transferencia_manga';
  if v_ult > p_data then raise exception 'Há animal com movimentação em %, depois da data informada. Corrija a data.', to_char(v_ult, 'DD/MM/YYYY'); end if;
  if d.situacao <> 'ativo' then
    if not d.extincao_automatica then raise exception 'O lote de destino está extinto.'; end if;
    update lotes set situacao = 'ativo', data_extincao = null, motivo_extincao = null, extincao_automatica = false where id = d.id;
  end if;
  -- só o confinamento mistura donos e sexos
  if d.finalidade is distinct from 'confinamento' then
    if exists (select 1 from unnest(p_animais) x(id) where public.animal_dono(x.id) is distinct from case when d.proprietario = 'terceiro' then d.pessoa_terceiro_id end) then
      raise exception 'Só lote de Confinamento junta gado próprio com de parceiro.';
    end if;
  elsif d.sexo is not null and exists (select 1 from animais where id = any (p_animais) and sexo is distinct from d.sexo) then
    update lotes set sexo = null where id = d.id;
  end if;
  for o in select distinct lote_id from animais where id = any (p_animais) and lote_id is distinct from d.id loop
    insert into movimentacoes (fazenda_id, data, tipo, lote_origem_id, lote_destino_id, motivo, observacoes)
      values (d.fazenda_id, p_data, 'transferencia_lote', o.lote_id, d.id, p_motivo, nullif(btrim(p_obs), '')) returning id into v_mov;
    insert into movimentacao_itens (fazenda_id, movimentacao_id, animal_id, quantidade, sexo, raca_id, ferro_id, lote_original_id)
      select d.fazenda_id, v_mov, a.id, 1, a.sexo, a.raca_id, a.ferro_id, a.lote_id from animais a where a.id = any (p_animais) and a.lote_id is not distinct from o.lote_id;
    update animais set lote_id = d.id, sexo_diferente_lote = false where id = any (p_animais) and lote_id is not distinct from o.lote_id;
    get diagnostics v_k = row_count;
    v_n := v_n + v_k;
  end loop;
  return v_n;
end $$;

-- Abre um lote de confinamento para os animais informados (herda deles o dono, o sexo, a raça e a idade quando são todos iguais)
create or replace function public.conf_abrir_para(p_fazenda uuid, p_animais uuid[], p_data date, p_fase text, p_dias int, p_manga uuid, p_desc text) returns uuid
 language plpgsql security definer set search_path to 'public' as $$
declare x record; v_id uuid; v_medio numeric; v_dp date; v_n int := coalesce(array_length(p_animais, 1), 0);
begin
  if p_fase is null or p_fase not in ('adaptacao', 'fechado', 'hospital') then raise exception 'Informe a fase do lote novo.'; end if;
  if p_manga is not null and not exists (select 1 from areas where id = p_manga and fazenda_id = p_fazenda and tipo = 'manga') then raise exception 'Manga/curral não encontrado nesta fazenda.'; end if;
  select count(distinct coalesce(dono::text, 'proprio')) as donos, min(dono::text)::uuid as dono, case when count(distinct sexo) = 1 then min(sexo::text) end as sexo,
         case when count(distinct raca_id) = 1 and count(raca_id) = count(*) then min(raca_id::text)::uuid end as raca,
         case when count(distinct ferro_id) = 1 and count(ferro_id) = count(*) then min(ferro_id::text)::uuid end as ferro,
         to_timestamp(avg(extract(epoch from data_nascimento)))::date as nasc, bool_or(brinco is not null) as ind
    into x from (select a.*, public.animal_dono(a.id) as dono from animais a where a.id = any (p_animais)) t;
  insert into lotes (fazenda_id, descricao, manga_id, proprietario, pessoa_terceiro_id, data_abertura, sexo, raca_id, ferro_id, nascimento_ref, nascimento_aproximado,
                     origem, finalidade, controle_individual, conf_fase, conf_adaptacao_em, conf_adaptacao_dias, conf_fechado_em)
  values (p_fazenda, nullif(btrim(p_desc), ''), p_manga, case when x.donos = 1 and x.dono is not null then 'terceiro' else 'proprio' end, case when x.donos = 1 then x.dono end, p_data,
          case when p_fase <> 'hospital' then x.sexo end, x.raca, x.ferro, x.nasc, true, case when x.donos = 1 and x.dono is not null then 'parceria' else 'outros_lotes' end, 'confinamento', coalesce(x.ind, false), p_fase,
          case when p_fase = 'adaptacao' then p_data end, case when p_fase = 'adaptacao' then coalesce(p_dias, 15) end, case when p_fase = 'fechado' then p_data end)
  returning id into v_id;
  if v_n > 0 and p_fase <> 'hospital' then
    select round(avg(peso_atual_kg), 2), max(peso_atual_data) into v_medio, v_dp from animais where id = any (p_animais) and peso_atual_kg > 0;
    if v_medio is not null then
      insert into lote_pesos (fazenda_id, lote_id, data, cabecas, peso_total, peso_medio, inicial) values (p_fazenda, v_id, least(coalesce(v_dp, p_data), p_data), v_n, round(v_medio * v_n, 2), v_medio, true);
      update lotes set peso_inicial_total = round(v_medio * v_n, 2), peso_inicial_medio = v_medio where id = v_id;
    end if;
  end if;
  return v_id;
end $$;

-- O lote Hospital da fazenda (um só, fica sempre aberto)
create or replace function public.conf_hospital(p_fazenda uuid, p_data date) returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v uuid;
begin
  if not public.acesso_fazenda(p_fazenda) then raise exception 'Você não tem acesso a esta fazenda.'; end if;
  perform pg_advisory_xact_lock(hashtext('conf_hospital' || p_fazenda::text));
  select id into v from lotes where fazenda_id = p_fazenda and conf_fase = 'hospital' order by (situacao = 'ativo') desc, created_at limit 1;
  if v is null then v := public.conf_abrir_para(p_fazenda, '{}', p_data, 'hospital', null, null, 'Hospital');
  else update lotes set situacao = 'ativo', data_extincao = null, motivo_extincao = null, extincao_automatica = false where id = v and situacao <> 'ativo'; end if;
  return v;
end $$;

-- ===== 4. Animais no lote pelo brinco: foto, pesagem, Excel ou digitado =====
-- Cada linha: {brinco, sexo, nascimento, aprox, peso, raca, escore, dono ('proprio' ou id do parceiro)}. O sistema decide:
--   já está no lote → peso e escore | está em outro lote (ou sem lote) → vem para este | brinco novo → um animal sem brinco
--   do lote, do mesmo sexo, recebe o brinco; se não houver, entra como animal novo, com a data de entrada dele.
create or replace function public.confinamento_incluir_animais(p json) returns json
 language plpgsql security definer set search_path to 'public' as $$
declare
  l lotes%rowtype; x record; a record; ini lote_pesos%rowtype;
  v_data date := coalesce(nullif(p->>'data', '')::date, current_date);
  v_pes uuid := nullif(p->>'pesagem', '')::uuid;
  v_linhas json := case when json_typeof(p->'animais') = 'array' then p->'animais' else '[]'::json end;
  v_usados uuid[] := '{}'; v_vem uuid[] := '{}'; v_criados uuid[] := '{}'; v_b text; v_sx char(1); v_nasc date; v_aprox boolean; v_id uuid; v_mov uuid;
  v_ja int := 0; v_transf int := 0; v_ident int := 0; v_novos int := 0; v_pesados int := 0; v_soma numeric := 0;
  v_cab int; v_medio numeric; v_conf boolean; v_raca uuid; v_dono uuid; v_dono_lote uuid;
begin
  select * into l from lotes where id = (p->>'lote')::uuid for update;
  if not found then raise exception 'Lote não encontrado.'; end if;
  if not public.acesso_fazenda(l.fazenda_id) then raise exception 'Você não tem acesso a esta fazenda.'; end if;
  if l.situacao <> 'ativo' then raise exception 'O lote está extinto. Reabra o lote antes de incluir animais.'; end if;
  if v_data > current_date then raise exception 'A data não pode ser futura.'; end if;
  if json_array_length(v_linhas) = 0 then raise exception 'Nenhum animal na lista.'; end if;
  if json_array_length(v_linhas) > 1000 then raise exception 'Até 1.000 animais por vez.'; end if;
  if v_pes is not null and not exists (select 1 from pesagens where id = v_pes and fazenda_id = l.fazenda_id) then raise exception 'Pesagem não encontrada nesta fazenda.'; end if;
  v_conf := l.finalidade = 'confinamento';
  v_dono_lote := case when l.proprietario = 'terceiro' then l.pessoa_terceiro_id end;

  select upper(btrim(j->>'brinco')) into v_b from json_array_elements(v_linhas) j
   where nullif(btrim(j->>'brinco'), '') is not null group by 1 having count(*) > 1 limit 1;
  if v_b is not null then raise exception 'O brinco % está repetido na lista.', v_b; end if;

  -- Primeiro as linhas com brinco (assim um animal sem brinco do lote não é tomado por uma linha em branco).
  for x in select n, upper(nullif(btrim(j->>'brinco'), '')) as brinco, nullif(upper(btrim(j->>'sexo')), '') as sexo,
                  nullif(j->>'nascimento', '')::date as nasc, coalesce((j->>'aprox')::boolean, true) as aprox, nullif(j->>'peso', '')::numeric as peso,
                  nullif(btrim(j->>'raca'), '') as raca, nullif(j->>'escore', '')::smallint as escore, nullif(j->>'dono', '') as dono
             from json_array_elements(v_linhas) with ordinality t(j, n) order by (nullif(btrim(j->>'brinco'), '') is null), n loop
    if x.sexo is not null and x.sexo not in ('M', 'F') then raise exception 'Linha %: sexo inválido.', x.n; end if;
    if x.peso is not null and (x.peso <= 0 or x.peso > 2000) then raise exception 'Linha %: peso inválido (%).', x.n, x.peso; end if;
    if x.escore is not null and x.escore not between 1 and 5 then raise exception 'Linha %: escore de 1 a 5.', x.n; end if;
    if x.nasc is not null and x.nasc > v_data then raise exception 'Linha %: nascimento depois da data de entrada.', x.n; end if;
    v_id := null;
    v_raca := public.raca_pelo_nome(x.raca);
    v_dono := case when x.dono is null then v_dono_lote when x.dono = 'proprio' then null else x.dono::uuid end;
    if v_dono is not null and not exists (select 1 from pessoas where id = v_dono) then raise exception 'Linha %: parceiro não encontrado.', x.n; end if;
    if not v_conf and v_dono is distinct from v_dono_lote then raise exception 'Só lote de Confinamento junta gado próprio com de parceiro.'; end if;

    if x.brinco is not null then
      select an.id, an.lote_id, an.sexo, an.situacao into a from animais an
       where an.fazenda_id = l.fazenda_id and upper(btrim(an.brinco)) = x.brinco order by (an.situacao = 'ativo') desc limit 1;
      if found then
        if a.situacao <> 'ativo' then raise exception 'O brinco % é de um animal que já saiu do rebanho (venda, morte ou fim da parceria).', x.brinco; end if;
        if x.sexo is not null and a.sexo is not null and x.sexo <> a.sexo then
          raise exception 'O brinco % está no rebanho como %. Confira o sexo na linha %.', x.brinco, case a.sexo when 'M' then 'macho' else 'fêmea' end, x.n;
        end if;
        v_id := a.id;
        if x.dono is not null and v_dono is distinct from public.animal_dono(v_id) then
          raise exception 'O brinco % no rebanho é %. Confira o dono na linha %.', x.brinco, coalesce('de ' || (select nome from pessoas where id = public.animal_dono(v_id)), 'próprio'), x.n;
        end if;
        if a.lote_id is not distinct from l.id then v_ja := v_ja + 1;
        else v_vem := v_vem || v_id; v_transf := v_transf + 1; end if;
      end if;
    end if;

    if v_id is null then
      v_sx := coalesce(x.sexo, l.sexo);
      -- animal do lote que ainda está sem brinco (do mesmo sexo e do mesmo dono)
      select an.id into a from animais an
       where an.lote_id = l.id and an.situacao = 'ativo' and an.brinco is null and an.id <> all (v_usados)
         and (v_sx is null or an.sexo = v_sx) and (x.dono is null or public.animal_dono(an.id) is not distinct from v_dono) order by an.numero_interno limit 1;
      if found then
        v_id := a.id;
        update animais set brinco = coalesce(x.brinco, brinco), data_nascimento = coalesce(x.nasc, data_nascimento),
               nascimento_aproximado = case when x.nasc is not null then x.aprox else nascimento_aproximado end where id = v_id;
        v_ident := v_ident + 1;
      else
        v_nasc := coalesce(x.nasc, l.nascimento_ref);
        v_aprox := case when x.nasc is not null then x.aprox else l.nascimento_aproximado end;
        if v_sx is null then raise exception 'Linha %: informe o sexo (animal novo).', x.n; end if;
        if v_nasc is null then raise exception 'Linha %: informe a idade (animal novo não entra sem idade).', x.n; end if;
        if l.sexo is not null and v_sx <> l.sexo and v_conf then update lotes set sexo = null where id = l.id; l.sexo := null; end if;
        insert into animais (fazenda_id, sexo, categoria, raca_id, ferro_id, data_nascimento, nascimento_aproximado, lote_id, lote_original_id, brinco, dono_tipo, dono_pessoa_id)
        values (l.fazenda_id, v_sx, case when l.sexo is not null then l.categoria end, coalesce(v_raca, l.raca_id), l.ferro_id, v_nasc, v_aprox, l.id, l.id, x.brinco,
                case when v_dono is null then 'proprio' else 'parceiro' end, v_dono)
        returning id into v_id;
        v_criados := v_criados || v_id;
        v_novos := v_novos + 1;
      end if;
    end if;
    v_usados := v_usados || v_id;
    update animais set raca_id = coalesce(raca_id, v_raca), escore = coalesce(x.escore, escore), escore_data = case when x.escore is not null then v_data else escore_data end
     where id = v_id and (v_raca is not null or x.escore is not null);
    if x.peso is not null then
      update animais set peso_atual_kg = x.peso, peso_atual_data = v_data where id = v_id;
      v_pesados := v_pesados + 1; v_soma := v_soma + x.peso;
    end if;
  end loop;

  -- a tela mostra quantos são novos antes de gravar: se o rebanho mudou nesse meio tempo, volta para conferir
  if nullif(p->>'novos', '') is not null and (p->>'novos')::int <> v_novos then
    raise exception 'O rebanho mudou enquanto a lista estava aberta (novos: % na tela, % agora). Confira a lista de novo.', p->>'novos', v_novos;
  end if;

  if v_transf > 0 then perform public.conf_passar_animais(v_vem, l.id, v_data, 'troca', 'Entrada no lote pelo brinco'); end if;
  -- animais novos: registra a data de entrada de cada um (dali em diante é que contam dieta e dias)
  if v_novos > 0 then
    insert into movimentacoes (fazenda_id, data, tipo, lote_destino_id, observacoes) values (l.fazenda_id, v_data, 'transferencia_lote', l.id, 'Animais novos incluídos no lote') returning id into v_mov;
    insert into movimentacao_itens (fazenda_id, movimentacao_id, animal_id, quantidade, sexo, raca_id, ferro_id, peso_kg)
      select l.fazenda_id, v_mov, an.id, 1, an.sexo, an.raca_id, an.ferro_id, an.peso_atual_kg from animais an where an.id = any (v_criados);
  end if;

  if exists (select 1 from json_array_elements(v_linhas) j where nullif(btrim(j->>'brinco'), '') is not null) then
    update lotes set controle_individual = true where id = l.id and not controle_individual;
  end if;
  select count(*) into v_cab from animais where lote_id = l.id and situacao = 'ativo';

  -- peso do lote: entrou gado → média de todos os pesados; só pesagem → média dos pesados agora
  if coalesce((p->>'peso_lote')::boolean, false) and v_pesados > 0 and l.conf_fase is distinct from 'hospital' then
    if v_novos + v_transf > 0 then
      select avg(peso_atual_kg) into v_medio from animais where lote_id = l.id and situacao = 'ativo' and peso_atual_kg > 0;
    else
      v_medio := v_soma / v_pesados;
    end if;
    v_medio := round(v_medio, 2);
    select * into ini from lote_pesos where lote_id = l.id and inicial;
    if not found then
      insert into lote_pesos (fazenda_id, lote_id, data, cabecas, peso_total, peso_medio, pesagem_id, inicial)
        values (l.fazenda_id, l.id, v_data, v_cab, round(v_medio * v_cab, 2), v_medio, v_pes, true);
      update lotes set peso_inicial_total = round(v_medio * v_cab, 2), peso_inicial_medio = v_medio,
                       pesagem_inicial_id = coalesce(pesagem_inicial_id, v_pes) where id = l.id;
    elsif ini.data = v_data and v_novos + v_transf > 0 and not exists (select 1 from lote_pesos where lote_id = l.id and not inicial) then
      -- mais animais chegando no mesmo dia: refaz o peso inicial
      update lote_pesos set cabecas = v_cab, peso_total = round(v_medio * v_cab, 2), peso_medio = v_medio, pesagem_id = coalesce(pesagem_id, v_pes) where id = ini.id;
      update lotes set peso_inicial_total = round(v_medio * v_cab, 2), peso_inicial_medio = v_medio where id = l.id;
    else
      insert into lote_pesos (fazenda_id, lote_id, data, cabecas, peso_total, peso_medio, pesagem_id)
        values (l.fazenda_id, l.id, v_data, v_cab, round(v_medio * v_cab, 2), v_medio, v_pes);
    end if;
  end if;

  return json_build_object('lote', l.id, 'cabecas', v_cab, 'ja', v_ja, 'transferidos', v_transf, 'identificados', v_ident, 'novos', v_novos, 'pesados', v_pesados);
end $$;

-- ===== 5. Abre o lote de confinamento já com a fase e os animais (tudo ou nada) =====
create or replace function public.criar_lote_confinamento(p json) returns json
 language plpgsql set search_path to 'public' as $$
declare r json; r2 json; v_id uuid; c json := coalesce(p->'conf', '{}'::json); v_fase text := c->>'fase'; v_ini date;
begin
  if v_fase is null or v_fase not in ('adaptacao', 'fechado') then raise exception 'Informe se o lote é de Adaptação ou Fechado.'; end if;
  r := public.criar_lote(p->'criar');
  v_id := (r->>'id')::uuid;
  v_ini := coalesce(nullif(c->>'data', '')::date, nullif(p->'criar'->'abrir'->>'abertura', '')::date, current_date);
  update lotes set conf_fase = v_fase,
                   conf_adaptacao_em = case when v_fase = 'adaptacao' then v_ini end,
                   conf_adaptacao_dias = case when v_fase = 'adaptacao' then nullif(c->>'dias', '')::smallint end,
                   conf_fechado_em = case when v_fase = 'fechado' then v_ini end
   where id = v_id;
  if json_typeof(p->'animais') = 'array' and json_array_length(p->'animais') > 0 then
    r2 := public.confinamento_incluir_animais(json_build_object('lote', v_id, 'data', p->>'data', 'pesagem', p->>'pesagem', 'novos', p->>'novos',
                                                                'peso_lote', false, 'animais', p->'animais'));
    return json_build_object('id', v_id, 'numero', (r->>'numero')::int, 'cabecas', (r2->>'cabecas')::int,
                             'transferidos', (r2->>'transferidos')::int, 'novos', (r2->>'novos')::int);
  end if;
  return r;
end $$;

-- ===== 6. Muda a fase do lote inteiro (mesmo número: dieta, pesagens e parceria continuam nele) =====
-- fase: fechado | adaptacao (corrige engano: volta à data que tinha) | readaptacao (começa outra adaptação na data)
create or replace function public.confinamento_mudar_fase(p json) returns json
 language plpgsql security definer set search_path to 'public' as $$
declare l lotes%rowtype; v_fase text := p->>'fase'; v_data date := coalesce(nullif(p->>'data', '')::date, current_date); v_manga uuid := nullif(p->>'manga', '')::uuid;
begin
  select * into l from lotes where id = (p->>'lote')::uuid for update;
  if not found then raise exception 'Lote não encontrado.'; end if;
  if not public.acesso_fazenda(l.fazenda_id) then raise exception 'Você não tem acesso a esta fazenda.'; end if;
  if l.situacao <> 'ativo' then raise exception 'O lote está extinto.'; end if;
  if l.finalidade is distinct from 'confinamento' or l.conf_fase = 'hospital' then raise exception 'Este lote não é de Adaptação nem Fechado.'; end if;
  if v_data > current_date then raise exception 'A data não pode ser futura.'; end if;
  if v_fase = 'fechado' then
    if l.conf_fase = 'fechado' then raise exception 'O lote já está Fechado.'; end if;
    if v_data < coalesce(l.conf_adaptacao_em, l.data_abertura) then raise exception 'A data não pode ser antes do início da adaptação.'; end if;
    update lotes set conf_fase = 'fechado', conf_fechado_em = v_data where id = l.id;
  elsif v_fase = 'adaptacao' then
    update lotes set conf_fase = 'adaptacao', conf_fechado_em = null, conf_adaptacao_em = coalesce(conf_adaptacao_em, data_abertura) where id = l.id;
  elsif v_fase = 'readaptacao' then
    if v_data < coalesce(l.conf_fechado_em, l.conf_adaptacao_em, l.data_abertura) then raise exception 'A readaptação não pode começar antes da fase atual do lote.'; end if;
    perform set_config('fazdig.readaptar', '1', true);
    update lotes set conf_fase = 'adaptacao', conf_fechado_em = null, conf_adaptacao_em = v_data, conf_adaptacao_dias = coalesce(nullif(p->>'dias', '')::smallint, conf_adaptacao_dias, 15) where id = l.id;
    perform set_config('fazdig.readaptar', '', true);
  else
    raise exception 'Fase inválida.';
  end if;
  if v_manga is not null and v_manga is distinct from l.manga_id then
    perform public.lancar_movimentacao(json_build_object('tipo', 'transferencia_manga', 'fazenda', l.fazenda_id, 'data', v_data, 'lote_origem', l.id, 'manga_destino', v_manga,
      'obs', case v_fase when 'fechado' then 'Fim da adaptação: lote Fechado' when 'readaptacao' then 'Readaptação do lote' end));
  end if;
  return json_build_object('fase', v_fase);
end $$;

-- ===== 7. Move animais: para outro lote (aberto ou novo), hospital, readaptação ou de volta ao lote de antes =====
-- quem: {lote + todos | quantidade + sexo | animais[]} ou só animais[] (de vários lotes) · para: destino | novo | hospital | volta
create or replace function public.confinamento_transferir(p json) returns json
 language plpgsql security definer set search_path to 'public' as $$
declare
  l lotes%rowtype; d lotes%rowtype; n json := p->'novo'; g record;
  v_faz uuid := nullif(p->>'fazenda', '')::uuid; v_data date := coalesce(nullif(p->>'data', '')::date, current_date);
  v_dest uuid := nullif(p->>'destino', '')::uuid; v_manga uuid := nullif(p->>'manga', '')::uuid; v_motivo text := coalesce(nullif(p->>'motivo', ''), 'troca');
  v_animais uuid[]; v_qtd int := coalesce(nullif(p->>'quantidade', '')::int, 0); v_novo boolean := false; v_n int := 0; v_sem int := 0; v_txt text := '';
begin
  if nullif(p->>'lote', '') is not null then
    select * into l from lotes where id = (p->>'lote')::uuid for update;
    if not found then raise exception 'Lote não encontrado.'; end if;
    v_faz := l.fazenda_id;
  end if;
  if v_faz is null or not public.acesso_fazenda(v_faz) then raise exception 'Você não tem acesso a esta fazenda.'; end if;
  if v_data > current_date then raise exception 'A data não pode ser futura.'; end if;
  if v_manga is not null and not exists (select 1 from areas where id = v_manga and fazenda_id = v_faz and tipo = 'manga') then raise exception 'Manga/curral não encontrado nesta fazenda.'; end if;

  if json_typeof(p->'animais') = 'array' and json_array_length(p->'animais') > 0 then
    v_animais := array(select distinct x::uuid from json_array_elements_text(p->'animais') x);
    if exists (select 1 from unnest(v_animais) q(id) left join animais a on a.id = q.id and a.fazenda_id = v_faz and a.situacao = 'ativo' and (l.id is null or a.lote_id = l.id) where a.id is null) then
      raise exception 'Algum animal escolhido não está mais neste lote ou já saiu do rebanho. Atualize a tela.';
    end if;
  elsif l.id is null then raise exception 'Informe os animais.';
  elsif coalesce((p->>'todos')::boolean, false) then
    v_animais := array(select id from animais where lote_id = l.id and situacao = 'ativo');
  else
    if v_qtd < 1 then raise exception 'Informe quais animais ou a quantidade.'; end if;
    if public.lote_tem_varios_donos(l.id) then raise exception 'Este lote tem gado de mais de um dono: escolha os animais pelo brinco.'; end if;
    v_animais := array(select id from animais where lote_id = l.id and situacao = 'ativo' and (nullif(p->>'sexo', '') is null or sexo = p->>'sexo')
                        order by (brinco is null) desc, numero_interno desc limit v_qtd);
    if coalesce(array_length(v_animais, 1), 0) < v_qtd then
      raise exception 'O lote só tem % % para transferir.', coalesce(array_length(v_animais, 1), 0), case p->>'sexo' when 'M' then 'machos' when 'F' then 'fêmeas' else 'cabeças' end;
    end if;
  end if;
  if coalesce(array_length(v_animais, 1), 0) = 0 then raise exception 'O lote não tem animais para transferir.'; end if;

  if coalesce((p->>'volta')::boolean, false) then
    -- cada um volta para o lote em que estava antes do hospital
    for g in select volta, array_agg(id) as ids from (
               select a.id, (select m.lote_origem_id from movimentacao_itens i join movimentacoes m on m.id = i.movimentacao_id
                              where i.animal_id = a.id and m.tipo = 'transferencia_lote' and m.lote_destino_id = a.lote_id order by m.data desc, m.created_at desc limit 1) as volta
                 from animais a where a.id = any (v_animais)) t group by volta loop
      if g.volta is null then v_sem := v_sem + array_length(g.ids, 1); continue; end if;
      v_n := v_n + public.conf_passar_animais(g.ids, g.volta, v_data, 'alta', p->>'obs');
      v_txt := v_txt || case when v_txt = '' then '' else ', ' end || array_length(g.ids, 1) || ' para o lote ' || (select coalesce(prefixo || ' ', '') || lpad(numero::text, 3, '0') from lotes where id = g.volta);
    end loop;
    if v_n = 0 then raise exception 'Não achei o lote de antes destes animais: escolha o lote de destino.'; end if;
    return json_build_object('cabecas', v_n, 'sem_origem', v_sem, 'texto', v_txt, 'tem_dieta', true, 'origem_vazia', false);
  end if;

  if coalesce((p->>'hospital')::boolean, false) then v_dest := public.conf_hospital(v_faz, v_data); v_motivo := 'hospital';
  elsif v_dest is null then
    if json_typeof(n) is distinct from 'object' then raise exception 'Informe o lote de destino.'; end if;
    v_dest := public.conf_abrir_para(v_faz, v_animais, v_data, n->>'fase', nullif(n->>'dias', '')::int, v_manga, n->>'descricao');
    v_novo := true;
  end if;
  select * into d from lotes where id = v_dest and fazenda_id = v_faz;
  if not found then raise exception 'Lote de destino não encontrado nesta fazenda.'; end if;
  if l.id = d.id then raise exception 'O lote de destino é o mesmo de origem.'; end if;

  v_n := public.conf_passar_animais(v_animais, d.id, v_data, v_motivo, p->>'obs');
  if v_n = 0 then raise exception 'Estes animais já estão no lote de destino.'; end if;
  if not v_novo and v_manga is not null and v_manga is distinct from d.manga_id then
    perform public.lancar_movimentacao(json_build_object('tipo', 'transferencia_manga', 'fazenda', v_faz, 'data', v_data, 'lote_origem', d.id, 'manga_destino', v_manga));
  end if;
  return json_build_object('destino', d.id, 'numero', d.numero, 'prefixo', d.prefixo, 'novo', v_novo, 'cabecas', v_n, 'hospital', d.conf_fase = 'hospital',
    'origem_vazia', l.id is not null and not exists (select 1 from animais where lote_id = l.id and situacao = 'ativo'),
    'tem_dieta', public.dieta_vigente(d.id, v_data) is not null);
end $$;

-- Troca de lote feita no cadastro do animal: fica registrada com a data
create or replace function public.trocar_lote_animal(p_animal uuid, p_lote uuid, p_data date) returns void language plpgsql security definer set search_path to 'public' as $$
declare a animais%rowtype; v_mov uuid;
begin
  select * into a from animais where id = p_animal for update;
  if not found or not public.acesso_fazenda(a.fazenda_id) then raise exception 'Animal não encontrado.'; end if;
  if a.lote_id is not distinct from p_lote or a.situacao <> 'ativo' then return; end if;
  if p_lote is not null and not exists (select 1 from lotes where id = p_lote and fazenda_id = a.fazenda_id) then raise exception 'Lote não encontrado nesta fazenda.'; end if;
  insert into movimentacoes (fazenda_id, data, tipo, lote_origem_id, lote_destino_id, motivo, observacoes) values (a.fazenda_id, p_data, 'transferencia_lote', a.lote_id, p_lote, 'troca', 'Pelo cadastro do animal') returning id into v_mov;
  insert into movimentacao_itens (fazenda_id, movimentacao_id, animal_id, quantidade, sexo, raca_id, ferro_id, lote_original_id) values (a.fazenda_id, v_mov, a.id, 1, a.sexo, a.raca_id, a.ferro_id, a.lote_id);
  update animais set lote_id = p_lote, sexo_diferente_lote = true where id = a.id;
end $$;

-- ===== 8. Formação de lotes parelhos (a tela propõe os grupos; aqui grava todos de uma vez, tudo ou nada) =====
create or replace function public.confinamento_apartar(p json) returns json
 language plpgsql security definer set search_path to 'public' as $$
declare
  v_faz uuid := (p->>'fazenda')::uuid; v_data date := coalesce(nullif(p->>'data', '')::date, current_date);
  g json; v_ids uuid[]; v_dest uuid; v_manga uuid; v_res jsonb := '[]'; v_n int := 0; v_k int; v_todos uuid[] := '{}'; d lotes%rowtype; v_novo boolean; v_dests uuid[] := '{}';
begin
  if v_faz is null or not public.acesso_fazenda(v_faz) then raise exception 'Você não tem acesso a esta fazenda.'; end if;
  if json_typeof(p->'grupos') is distinct from 'array' or json_array_length(p->'grupos') = 0 then raise exception 'Nenhum lote para formar.'; end if;
  for g in select * from json_array_elements(p->'grupos') loop
    v_ids := array(select distinct x::uuid from json_array_elements_text(g->'animais') x);
    if coalesce(array_length(v_ids, 1), 0) = 0 then raise exception 'Há um grupo sem animais.'; end if;
    if v_ids && v_todos then raise exception 'O mesmo animal está em dois grupos.'; end if;
    v_todos := v_todos || v_ids;
    if exists (select 1 from unnest(v_ids) q(id) left join animais a on a.id = q.id and a.fazenda_id = v_faz and a.situacao = 'ativo' where a.id is null) then
      raise exception 'Algum animal já saiu do rebanho. Atualize a lista.';
    end if;
    v_dest := nullif(g->>'destino', '')::uuid; v_manga := nullif(g->>'manga', '')::uuid; v_novo := v_dest is null;
    if v_novo then v_dest := public.conf_abrir_para(v_faz, v_ids, v_data, g->>'fase', nullif(g->>'dias', '')::int, v_manga, g->>'descricao');
    elsif not exists (select 1 from lotes where id = v_dest and fazenda_id = v_faz and finalidade = 'confinamento' and conf_fase in ('adaptacao', 'fechado')) then
      raise exception 'O lote de destino precisa ser de Confinamento (Adaptação ou Fechado).';
    end if;
    if v_dest = any (v_dests) then raise exception 'Dois grupos estão indo para o mesmo lote.'; end if;
    v_dests := v_dests || v_dest;
    v_k := public.conf_passar_animais(v_ids, v_dest, v_data, 'apartacao', 'Formação de lotes parelhos');
    v_n := v_n + v_k;
    select * into d from lotes where id = v_dest;
    if not v_novo and v_manga is not null and v_manga is distinct from d.manga_id then
      perform public.lancar_movimentacao(json_build_object('tipo', 'transferencia_manga', 'fazenda', v_faz, 'data', v_data, 'lote_origem', v_dest, 'manga_destino', v_manga));
    end if;
    v_res := v_res || jsonb_build_object('id', v_dest, 'numero', d.numero, 'prefixo', d.prefixo, 'novo', v_novo, 'cabecas', array_length(v_ids, 1), 'entraram', v_k,
                                         'tem_dieta', public.dieta_vigente(v_dest, v_data) is not null);
  end loop;
  return json_build_object('lotes', v_res, 'movidos', v_n);
end $$;

-- ===== 9. Painel do confinamento e ficha por animal =====
create or replace function public.confinamento_animais(p_fazenda uuid, p_lote uuid default null, p_custos boolean default false) returns json
 language plpgsql stable security definer set search_path to 'public' as $$
declare v_ids uuid[];
begin
  if not public.acesso_fazenda(p_fazenda) then raise exception 'Você não tem acesso a esta fazenda.'; end if;
  v_ids := array(select a.id from animais a join lotes l on l.id = a.lote_id where a.fazenda_id = p_fazenda and a.situacao = 'ativo' and l.finalidade = 'confinamento' and (p_lote is null or l.id = p_lote));
  return coalesce((
    with est as materialized (select e.*, l.finalidade, l.conf_fase from public.animal_estadas(v_ids) e join lotes l on l.id = e.lote_id),
    cus as (select * from public.custo_por_animal(case when p_custos then v_ids else '{}'::uuid[] end, '1900-01-01', current_date))
    select json_agg(json_build_object('id', a.id, 'brinco', a.brinco, 'numero', a.numero_interno, 'sexo', btrim(a.sexo), 'raca', r.nome, 'meses', public.idade_meses(a.data_nascimento), 'escore', a.escore,
      'peso', a.peso_atual_kg, 'peso_data', a.peso_atual_data, 'lote', a.lote_id, 'dono', dn.id, 'dono_nome', pe.nome, 'parceria', pr.numero,
      'no_lote_desde', at.de, 'motivo', at.motivo, 'conf_desde', cf.desde, 'dias_conf', cf.dias, 'hospital', cf.hosp,
      'peso_ini', pi.peso_kg, 'gmd', case when a.peso_atual_data > pi.data then round((a.peso_atual_kg - pi.peso_kg) / (a.peso_atual_data - pi.data), 3) end,
      'volta', case when l.conf_fase = 'hospital' then (select json_build_object('id', lo.id, 'numero', lo.numero, 'prefixo', lo.prefixo) from est ex join lotes lo on lo.id = ex.lote_id where ex.animal_id = a.id and ex.ate is not null order by ex.ate desc, ex.de desc limit 1) end,
      'dieta', round(c.dieta_custo, 2), 'dieta_cobrada', round(c.dieta_cobrada, 2), 'medicamentos', round(c.medicamentos, 2)) order by a.brinco nulls last, a.numero_interno)
    from animais a join lotes l on l.id = a.lote_id left join racas r on r.id = a.raca_id
    cross join lateral (select public.animal_dono(a.id) as id) dn left join pessoas pe on pe.id = dn.id
    left join parcerias pr on pr.id = public.animal_parceria(a.id)
    left join lateral (select e.de, e.motivo from est e where e.animal_id = a.id and e.ate is null limit 1) at on true
    left join lateral (select min(e.de) as desde, sum(coalesce(e.ate, current_date) - e.de)::int as dias, count(*) filter (where e.conf_fase = 'hospital')::int as hosp from est e where e.animal_id = a.id and e.finalidade = 'confinamento') cf on true
    left join lateral (select ap.data, ap.peso_kg from animal_pesos ap where ap.animal_id = a.id order by (ap.data >= cf.desde) desc, case when ap.data >= cf.desde then ap.data end, ap.data desc limit 1) pi on true
    left join cus c on c.animal_id = a.id
    where a.id = any (v_ids)), '[]'::json);
end $$;

-- Quem entrou e quem saiu do lote, por data
create or replace function public.lote_entradas_saidas(p_lote uuid)
  returns table(data date, sentido text, cabecas int, tipo text, motivo text, outro_lote text, brincos text, observacoes text) language sql stable security definer set search_path to 'public' as $$
  select m.data, case when m.lote_destino_id = p_lote then 'entrada' else 'saida' end, sum(i.quantidade)::int, m.tipo, m.motivo,
         (select coalesce(o.prefixo || ' ', '') || lpad(o.numero::text, 3, '0') || coalesce(' – ' || o.descricao, '') from lotes o where o.id = case when m.lote_destino_id = p_lote then m.lote_origem_id else m.lote_destino_id end),
         string_agg(a.brinco, ', ' order by a.brinco), m.observacoes
    from movimentacoes m join movimentacao_itens i on i.movimentacao_id = m.id left join animais a on a.id = i.animal_id
   where (m.lote_destino_id = p_lote or m.lote_origem_id = p_lote) and m.tipo <> 'transferencia_manga'
     and public.acesso_fazenda((select fazenda_id from lotes where id = p_lote))
   group by m.id order by m.data desc, m.created_at desc
$$;

-- ===== 10. Permissões: as de apoio só rodam por dentro das outras =====
do $$ declare f text;
begin
  for f in select p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in
    ('animal_parceria', 'animal_dono', 'animal_estadas', 'peso_animal_em', 'custo_por_animal', 'lote_tem_varios_donos', 'raca_pelo_nome', 'conf_passar_animais', 'conf_abrir_para', 'conf_hospital', 'trg_lote_fase', 'trg_item_parceria_dono',
     'agenda_confinamento', 'custo_parceria_animais', 'custo_dieta_parceria', 'parcerias_do_lote', 'confinamento_incluir_animais', 'criar_lote_confinamento', 'confinamento_mudar_fase',
     'confinamento_transferir', 'trocar_lote_animal', 'confinamento_apartar', 'confinamento_animais', 'lote_entradas_saidas') loop
    execute 'revoke execute on function ' || f || ' from public, anon, authenticated';
  end loop;
  for f in select p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in
    ('agenda_confinamento', 'custo_parceria_animais', 'custo_dieta_parceria', 'parcerias_do_lote', 'confinamento_incluir_animais', 'criar_lote_confinamento', 'confinamento_mudar_fase',
     'confinamento_transferir', 'trocar_lote_animal', 'confinamento_apartar', 'confinamento_animais', 'lote_entradas_saidas') loop
    execute 'grant execute on function ' || f || ' to authenticated, service_role';
  end loop;
end $$;

notify pgrst, 'reload schema';

select 'V265 ok | campos: ' || (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'lotes' and column_name like 'conf\_%')
       || ' | funções: ' || (select count(*) from pg_proc where pronamespace = 'public'::regnamespace
                              and proname in ('confinamento_incluir_animais', 'criar_lote_confinamento', 'confinamento_mudar_fase', 'confinamento_transferir', 'confinamento_apartar', 'confinamento_animais', 'custo_por_animal', 'agenda_confinamento')) as conferencia;
