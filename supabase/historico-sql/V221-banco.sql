-- Fazenda Digital V221 · Dieta completa: alimentos com minerais e faixas, ração pronta e mistura da fazenda,
-- formulação pelo animal, trato pelo peso do lote, mapa do trato, leitura de cocho e preço da dieta na parceria.
-- Não apaga nada; pode rodar mais de uma vez.

-- =====================================================================================
-- 1. Alimentos: EE, macro e microminerais, faixa (mín/méd/máx), rótulo e mistura
-- =====================================================================================
alter table public.alimentos
  add column if not exists ee numeric,
  add column if not exists ca numeric,
  add column if not exists p numeric,
  add column if not exists mg numeric,
  add column if not exists k numeric,
  add column if not exists na numeric,
  add column if not exists s numeric,
  add column if not exists co numeric,
  add column if not exists cu numeric,
  add column if not exists iodo numeric,
  add column if not exists mn numeric,
  add column if not exists se numeric,
  add column if not exists zn numeric,
  add column if not exists faixas jsonb not null default '{}'::jsonb,
  add column if not exists usar_valor text not null default 'med',
  add column if not exists modo_cadastro text not null default 'ms',
  add column if not exists rotulo jsonb,
  add column if not exists origem text not null default 'usuario';
alter table public.alimentos drop constraint if exists alimentos_fonte_check;
alter table public.alimentos add constraint alimentos_fonte_check check (fonte in ('tabela', 'analise', 'rotulo', 'mistura'));
alter table public.alimentos drop constraint if exists alimentos_ndt_check;
alter table public.alimentos add constraint alimentos_ndt_check check (ndt >= 0 and ndt <= 200); -- gordura passa de 100
alter table public.alimentos drop constraint if exists alimentos_modo_cadastro_check;
alter table public.alimentos add constraint alimentos_modo_cadastro_check check (modo_cadastro in ('ms', 'rotulo', 'mistura'));

-- receita da mistura feita na fazenda (% de cada componente na matéria natural)
create table if not exists public.alimento_receita (
  id uuid primary key default gen_random_uuid(),
  alimento_id uuid not null references public.alimentos (id) on delete cascade,
  componente_id uuid not null references public.alimentos (id) on delete restrict,
  perc_mn numeric not null check (perc_mn > 0 and perc_mn <= 100),
  ordem int not null default 1,
  created_at timestamptz not null default now()
);
create index if not exists alimento_receita_alimento_idx on public.alimento_receita (alimento_id);
alter table public.alimento_receita enable row level security;
drop policy if exists alimento_receita_select on public.alimento_receita;
create policy alimento_receita_select on public.alimento_receita for select using (e_usuario());
drop policy if exists alimento_receita_insert on public.alimento_receita;
create policy alimento_receita_insert on public.alimento_receita for insert with check (e_usuario());
drop policy if exists alimento_receita_update on public.alimento_receita;
create policy alimento_receita_update on public.alimento_receita for update using (e_usuario_completo()) with check (e_usuario_completo());
drop policy if exists alimento_receita_delete on public.alimento_receita;
create policy alimento_receita_delete on public.alimento_receita for delete using (e_usuario());

-- =====================================================================================
-- 2. Dietas: formulação pelo animal, metas de minerais, trato pelo peso e preço para o parceiro
-- =====================================================================================
alter table public.dietas
  add column if not exists modo_formulacao text,
  add column if not exists sexo text,
  add column if not exists grupo_genetico text,
  add column if not exists idade_meses int,
  add column if not exists metas_nutri jsonb,
  add column if not exists acompanhar_peso boolean not null default true,
  add column if not exists preco_tipo text not null default 'medio',
  add column if not exists preco_kg_informado numeric;
alter table public.dietas drop constraint if exists dietas_preco_tipo_check;
alter table public.dietas add constraint dietas_preco_tipo_check check (preco_tipo in ('medio', 'informado'));
alter table public.dieta_itens add column if not exists nutri jsonb;

create or replace function public.salvar_dieta(p jsonb)
returns json language plpgsql set search_path to 'public' as $$
declare v_id uuid; v_num int; it jsonb; i int := 0;
begin
  if p->>'id' is null then
    insert into public.dietas (fazenda_id, data, aptidao, lote_id, descricao, cabecas, pv, ecc, gmd, leite_l, gordura, del,
      genetica_tipo, cms_perc_pv, cms_kg, meta_pb, meta_ndt, meta_fdn_min, observacoes, tratos_dia, fornecimento_auto, fornecer_desde,
      modo_formulacao, sexo, grupo_genetico, idade_meses, metas_nutri, acompanhar_peso, preco_tipo, preco_kg_informado)
    values ((p->>'fazenda_id')::uuid, (p->>'data')::date, p->>'aptidao', nullif(p->>'lote_id','')::uuid, nullif(trim(p->>'descricao'),''),
      coalesce((p->>'cabecas')::int,0), (p->>'pv')::numeric, (p->>'ecc')::smallint, (p->>'gmd')::numeric, (p->>'leite_l')::numeric,
      (p->>'gordura')::numeric, (p->>'del')::int, p->>'genetica_tipo', (p->>'cms_perc_pv')::numeric, (p->>'cms_kg')::numeric,
      (p->>'meta_pb')::numeric, (p->>'meta_ndt')::numeric, (p->>'meta_fdn_min')::numeric, nullif(trim(p->>'observacoes'),''),
      nullif(p->>'tratos_dia','')::smallint, coalesce((p->>'fornecimento_auto')::boolean, false), nullif(p->>'fornecer_desde','')::date,
      nullif(p->>'modo_formulacao',''), nullif(p->>'sexo',''), nullif(p->>'grupo_genetico',''), nullif(p->>'idade_meses','')::int,
      p->'metas_nutri', coalesce((p->>'acompanhar_peso')::boolean, true), coalesce(nullif(p->>'preco_tipo',''), 'medio'),
      nullif(p->>'preco_kg_informado','')::numeric)
    returning id, numero into v_id, v_num;
  else
    v_id := (p->>'id')::uuid;
    update public.dietas set data = (p->>'data')::date, aptidao = p->>'aptidao', lote_id = nullif(p->>'lote_id','')::uuid,
      descricao = nullif(trim(p->>'descricao'),''), cabecas = coalesce((p->>'cabecas')::int,0), pv = (p->>'pv')::numeric,
      ecc = (p->>'ecc')::smallint, gmd = (p->>'gmd')::numeric, leite_l = (p->>'leite_l')::numeric, gordura = (p->>'gordura')::numeric,
      del = (p->>'del')::int, genetica_tipo = p->>'genetica_tipo', cms_perc_pv = (p->>'cms_perc_pv')::numeric, cms_kg = (p->>'cms_kg')::numeric,
      meta_pb = (p->>'meta_pb')::numeric, meta_ndt = (p->>'meta_ndt')::numeric, meta_fdn_min = (p->>'meta_fdn_min')::numeric,
      observacoes = nullif(trim(p->>'observacoes'),''),
      tratos_dia = nullif(p->>'tratos_dia','')::smallint, fornecimento_auto = coalesce((p->>'fornecimento_auto')::boolean, false),
      fornecer_desde = nullif(p->>'fornecer_desde','')::date,
      modo_formulacao = nullif(p->>'modo_formulacao',''), sexo = nullif(p->>'sexo',''), grupo_genetico = nullif(p->>'grupo_genetico',''),
      idade_meses = nullif(p->>'idade_meses','')::int, metas_nutri = p->'metas_nutri',
      acompanhar_peso = coalesce((p->>'acompanhar_peso')::boolean, true), preco_tipo = coalesce(nullif(p->>'preco_tipo',''), 'medio'),
      preco_kg_informado = nullif(p->>'preco_kg_informado','')::numeric
    where id = v_id returning numero into v_num;
    if v_num is null then raise exception 'Dieta não encontrada.'; end if;
    delete from public.dieta_itens where dieta_id = v_id;
  end if;

  for it in select * from jsonb_array_elements(coalesce(p->'itens','[]'::jsonb)) loop
    i := i + 1;
    insert into public.dieta_itens (dieta_id, ordem, alimento_id, nome, tipo, kg_mn, ms, pb, ndt, fdn, preco_kg_mn, nutri)
    values (v_id, i, nullif(it->>'alimento_id','')::uuid, it->>'nome', it->>'tipo', (it->>'kg_mn')::numeric,
      (it->>'ms')::numeric, (it->>'pb')::numeric, (it->>'ndt')::numeric, (it->>'fdn')::numeric, (it->>'preco_kg_mn')::numeric, it->'nutri');
  end loop;

  if coalesce((p->>'fornecimento_auto')::boolean, false) and nullif(p->>'lote_id','') is not null then
    perform public.gerar_fornecimentos((p->>'fazenda_id')::uuid);
  end if;
  return json_build_object('id', v_id, 'numero', v_num);
end $$;

-- =====================================================================================
-- 3. Trato: peso médio do lote, mistura pelos componentes, leitura de cocho, valores
-- =====================================================================================
alter table public.fornecimentos
  add column if not exists peso_medio numeric,
  add column if not exists fator_peso numeric not null default 1,
  add column if not exists fator_cocho numeric not null default 1,
  add column if not exists valor_custo numeric not null default 0,
  add column if not exists valor_cobrado numeric not null default 0;
alter table public.fornecimento_itens
  add column if not exists mistura text,
  add column if not exists mistura_alimento_id uuid;

-- leituras de cocho: até 3 por dia, por curral, por lote ou pelos dois
create table if not exists public.cocho_leituras (
  id uuid primary key default gen_random_uuid(),
  fazenda_id uuid not null references public.fazendas (id) on delete cascade,
  data date not null,
  numero smallint not null check (numero between 1 and 3),
  curral_id uuid references public.areas (id) on delete set null,
  lote_id uuid references public.lotes (id) on delete cascade,
  nota smallint not null check (nota between 0 and 4),
  observacoes text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  check (curral_id is not null or lote_id is not null)
);
create index if not exists cocho_leituras_dia_idx on public.cocho_leituras (fazenda_id, data);
alter table public.cocho_leituras enable row level security;
drop policy if exists cocho_leituras_select on public.cocho_leituras;
create policy cocho_leituras_select on public.cocho_leituras for select using (acesso_fazenda(fazenda_id));
drop policy if exists cocho_leituras_delete on public.cocho_leituras;
create policy cocho_leituras_delete on public.cocho_leituras for delete using (acesso_fazenda(fazenda_id));

/** Ajuste do trato pela nota do cocho: 0 lambido +10% · 1 vazio +5% · 2 pouca sobra 0 · 3 sobra −5% · 4 muita sobra −10%. */
create or replace function public.ajuste_nota_cocho(p_nota int)
returns numeric language sql immutable as $$
  select case p_nota when 0 then 0.10 when 1 then 0.05 when 2 then 0 when 3 then -0.05 when 4 then -0.10 else 0 end
$$;

/** Ajuste da 1ª leitura do dia (antes do 1º trato) para o lote: a do lote ou, se não houver, a do curral dele. */
create or replace function public.ajuste_cocho_dia(p_lote uuid, p_data date)
returns numeric language sql stable set search_path to 'public' as $$
  select public.ajuste_nota_cocho(c.nota)
  from cocho_leituras c join lotes l on l.id = p_lote
  where c.data = p_data and c.numero = 1 and (c.lote_id = p_lote or (c.lote_id is null and c.curral_id = l.manga_id))
  order by (c.lote_id is not null) desc, c.created_at desc
  limit 1
$$;

/** Peso médio do lote no dia: a última pesagem até a data + o GMD da dieta por dia passado; sem pesagem, o peso da dieta. */
create or replace function public.peso_medio_lote_em(p_lote uuid, p_data date, p_dieta uuid)
returns numeric language plpgsql stable set search_path to 'public' as $$
declare d dietas%rowtype; v_data date; v_medio numeric;
begin
  select * into d from dietas where id = p_dieta;
  select lp.data, coalesce(lp.peso_medio, case when lp.cabecas > 0 then lp.peso_total / lp.cabecas end)
    into v_data, v_medio
  from lote_pesos lp where lp.lote_id = p_lote and lp.data <= p_data
  order by lp.data desc, lp.created_at desc limit 1;
  if v_medio is null then
    v_data := coalesce(d.fornecer_desde, d.data);
    v_medio := d.pv;
  end if;
  if v_medio is null then return null; end if;
  return round(v_medio + coalesce(d.gmd, 0) * greatest(p_data - v_data, 0), 2);
end $$;

/** Valores do trato: custo (estoque pelo preço médio) e o cobrado (preço informado da dieta, ou o custo). */
create or replace function public.atualizar_valores_trato(p_fornecimento uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
declare v_custo numeric; v_kg numeric; v_tipo text; v_preco numeric;
begin
  select coalesce(sum(quantidade * coalesce(valor_unitario, 0)), 0) into v_custo from estoque_movimentos where fornecimento_id = p_fornecimento and tipo = 'saida';
  select coalesce(sum(kg_servido), 0) into v_kg from fornecimento_itens where fornecimento_id = p_fornecimento;
  select d.preco_tipo, d.preco_kg_informado into v_tipo, v_preco from fornecimentos f join dietas d on d.id = f.dieta_id where f.id = p_fornecimento;
  update fornecimentos set valor_custo = round(v_custo, 2),
         valor_cobrado = round(case when v_tipo = 'informado' and coalesce(v_preco, 0) > 0 then v_kg * v_preco else v_custo end, 2)
   where id = p_fornecimento;
end $$;

/** Monta os itens do trato pela dieta: kg/cab × cabeças × fator do peso × fator do cocho; mistura sai pelos componentes. */
create or replace function public.montar_itens_trato(p_fornecimento uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
declare f fornecimentos%rowtype; it record; c record; v_fat numeric;
begin
  select * into f from fornecimentos where id = p_fornecimento;
  v_fat := coalesce(f.fator_peso, 1) * coalesce(f.fator_cocho, 1);
  for it in select di.ordem, di.alimento_id, di.nome, di.kg_mn, a.insumo_id,
                   exists (select 1 from alimento_receita r where r.alimento_id = di.alimento_id) as mistura
            from dieta_itens di left join alimentos a on a.id = di.alimento_id
            where di.dieta_id = f.dieta_id and di.kg_mn > 0 order by di.ordem loop
    if it.mistura then
      for c in select r.ordem, r.perc_mn, a.id, a.nome, a.insumo_id
               from alimento_receita r join alimentos a on a.id = r.componente_id
               where r.alimento_id = it.alimento_id order by r.ordem loop
        insert into fornecimento_itens (fornecimento_id, fazenda_id, ordem, alimento_id, insumo_id, nome, kg_previsto, kg_servido, mistura, mistura_alimento_id)
        values (f.id, f.fazenda_id, it.ordem * 100 + c.ordem, c.id, c.insumo_id, c.nome,
                round(it.kg_mn * c.perc_mn / 100 * f.cabecas * v_fat, 2), round(it.kg_mn * c.perc_mn / 100 * f.cabecas * v_fat, 2), it.nome, it.alimento_id);
      end loop;
    else
      insert into fornecimento_itens (fornecimento_id, fazenda_id, ordem, alimento_id, insumo_id, nome, kg_previsto, kg_servido)
      values (f.id, f.fazenda_id, it.ordem * 100, it.alimento_id, it.insumo_id, it.nome, round(it.kg_mn * f.cabecas * v_fat, 2), round(it.kg_mn * f.cabecas * v_fat, 2));
    end if;
  end loop;
end $$;

/** Fatores do trato do dia: o do peso médio e o do cocho (o de ontem ajustado pela 1ª leitura de hoje). */
create or replace function public.fatores_trato(p_lote uuid, p_data date, p_dieta uuid, out peso numeric, out fator_peso numeric, out fator_cocho numeric)
language plpgsql stable set search_path to 'public' as $$
declare d dietas%rowtype; v_ant numeric;
begin
  select * into d from dietas where id = p_dieta;
  peso := public.peso_medio_lote_em(p_lote, p_data, p_dieta);
  fator_peso := case when d.acompanhar_peso and coalesce(d.pv, 0) > 0 and peso is not null then least(greatest(peso / d.pv, 0.5), 2) else 1 end;
  select f.fator_cocho into v_ant from fornecimentos f where f.lote_id = p_lote and f.data < p_data order by f.data desc limit 1;
  fator_cocho := least(greatest(coalesce(v_ant, 1) * (1 + coalesce(public.ajuste_cocho_dia(p_lote, p_data), 0)), 0.6), 1.5);
  fator_peso := round(fator_peso, 4);
  fator_cocho := round(fator_cocho, 4);
end $$;

-- a baixa de cada item acerta os valores do trato
create or replace function public.baixar_item_trato(p_item uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
declare it fornecimento_itens%rowtype; f fornecimentos%rowtype; v_q numeric; v_ja numeric; v_saldo numeric; v_baixa numeric; v_nome text;
begin
  select * into it from fornecimento_itens where id = p_item;
  select * into f from fornecimentos where id = it.fornecimento_id;
  if it.insumo_id is null then
    update fornecimento_itens set falta_kg = kg_servido, sem_estoque = 'sem_ligacao' where id = p_item;
    perform public.atualizar_valores_trato(f.id);
    return;
  end if;
  v_q := public.kg_para_estoque(it.insumo_id, it.kg_servido);
  if v_q is null then
    update fornecimento_itens set falta_kg = kg_servido, sem_estoque = 'sem_conversao' where id = p_item;
    perform public.atualizar_valores_trato(f.id);
    return;
  end if;
  v_ja := it.qtd_estoque;
  if v_q - v_ja <= 0.00005 then
    update fornecimento_itens set falta_kg = 0, sem_estoque = null where id = p_item;
    perform public.atualizar_valores_trato(f.id);
    return;
  end if;
  v_saldo := public.saldo_insumo(f.fazenda_id, it.insumo_id);
  v_baixa := round(least(v_q - v_ja, greatest(v_saldo, 0)), 4);
  if v_baixa > 0 then
    select 'Lote ' || coalesce(numero::text, '') into v_nome from lotes where id = f.lote_id;
    insert into estoque_movimentos (fazenda_id, insumo_id, data, tipo, quantidade, valor_unitario, fornecimento_id, observacoes)
    values (f.fazenda_id, it.insumo_id, f.data, 'saida', v_baixa,
            coalesce(public.custo_medio_insumo(it.insumo_id, f.fazenda_id, f.data), public.custo_medio_insumo(it.insumo_id, f.fazenda_id, current_date), 0),
            f.id, 'Trato – ' || coalesce(v_nome, 'lote') || coalesce(' (' || it.mistura || ')', ''));
  end if;
  update fornecimento_itens
     set qtd_estoque = v_ja + v_baixa,
         falta_kg = case when v_q > 0 then round(it.kg_servido * greatest(0, 1 - (v_ja + v_baixa) / v_q), 3) else 0 end,
         sem_estoque = null
   where id = p_item;
  perform public.atualizar_valores_trato(f.id);
end $$;

create or replace function public.gerar_fornecimentos(p_fazenda uuid default null::uuid)
returns integer language plpgsql security definer set search_path to 'public' as $$
declare l record; d date; v_dieta uuid; v_cab int; v_id uuid; n int := 0; x record; v_f record;
begin
  if p_fazenda is not null and auth.uid() is not null and not public.acesso_fazenda(p_fazenda) then
    raise exception 'Você não tem acesso a esta fazenda.';
  end if;
  -- o que faltou no estoque nos últimos 60 dias: completa (a compra pode ter chegado)
  for x in select fi.id from fornecimento_itens fi join fornecimentos f on f.id = fi.fornecimento_id
           where fi.falta_kg > 0 and fi.sem_estoque is null and fi.insumo_id is not null
             and (p_fazenda is null or f.fazenda_id = p_fazenda) and f.data >= current_date - 60 loop
    perform public.baixar_item_trato(x.id);
  end loop;
  for l in select lo.id, lo.fazenda_id,
             greatest(min(coalesce(dt.fornecer_desde, dt.data)), current_date - 31) as inicio
           from lotes lo join dietas dt on dt.lote_id = lo.id and dt.fornecimento_auto
           where lo.situacao = 'ativo' and (p_fazenda is null or lo.fazenda_id = p_fazenda)
           group by lo.id, lo.fazenda_id loop
    d := greatest(l.inicio, coalesce((select max(f.data) + 1 from fornecimentos f where f.lote_id = l.id), l.inicio));
    while d <= current_date loop
      v_dieta := public.dieta_vigente(l.id, d);
      select count(*) into v_cab from animais where lote_id = l.id and situacao = 'ativo';
      if v_dieta is not null and v_cab > 0 and not exists (select 1 from fornecimentos where lote_id = l.id and data = d) then
        select * into v_f from public.fatores_trato(l.id, d, v_dieta);
        insert into fornecimentos (fazenda_id, lote_id, dieta_id, data, cabecas, peso_medio, fator_peso, fator_cocho)
        values (l.fazenda_id, l.id, v_dieta, d, v_cab, v_f.peso, v_f.fator_peso, v_f.fator_cocho)
        returning id into v_id;
        perform public.montar_itens_trato(v_id);
        for x in select id from fornecimento_itens where fornecimento_id = v_id loop
          perform public.baixar_item_trato(x.id);
        end loop;
        perform public.atualizar_valores_trato(v_id);
        n := n + 1;
      end if;
      d := d + 1;
    end loop;
  end loop;
  return n;
end $$;

/** Refaz o trato do dia (ainda não corrigido à mão) com os fatores atuais: usado depois da 1ª leitura de cocho. */
create or replace function public.refazer_trato_dia(p_lote uuid, p_data date)
returns void language plpgsql security definer set search_path to 'public' as $$
declare f fornecimentos%rowtype; v_f record; x record;
begin
  select * into f from fornecimentos where lote_id = p_lote and data = p_data;
  if f.id is null or f.situacao <> 'automatico' then return; end if;
  select * into v_f from public.fatores_trato(p_lote, p_data, f.dieta_id);
  delete from estoque_movimentos where fornecimento_id = f.id;
  delete from fornecimento_itens where fornecimento_id = f.id;
  update fornecimentos set peso_medio = v_f.peso, fator_peso = v_f.fator_peso, fator_cocho = v_f.fator_cocho where id = f.id;
  perform public.montar_itens_trato(f.id);
  for x in select id from fornecimento_itens where fornecimento_id = f.id loop
    perform public.baixar_item_trato(x.id);
  end loop;
  perform public.atualizar_valores_trato(f.id);
end $$;

/** Grava a leitura de cocho (até 3 por dia; a mesma de novo substitui). A 1ª do dia ajusta o trato do dia. */
create or replace function public.registrar_leitura_cocho(p jsonb)
returns json language plpgsql security definer set search_path to 'public' as $$
declare v_faz uuid := (p->>'fazenda')::uuid; v_data date := coalesce((p->>'data')::date, current_date);
  v_num int := coalesce((p->>'numero')::int, 1); v_curral uuid := nullif(p->>'curral', '')::uuid; v_lote uuid := nullif(p->>'lote', '')::uuid;
  v_nota int := (p->>'nota')::int; v_id uuid; l record; n int := 0;
begin
  if v_faz is null or not public.acesso_fazenda(v_faz) then raise exception 'Você não tem acesso a esta fazenda.'; end if;
  if v_curral is null and v_lote is null then raise exception 'Escolha o curral ou o lote.'; end if;
  if v_nota is null or v_nota not between 0 and 4 then raise exception 'Escolha a nota do cocho (0 a 4).'; end if;
  if v_num not between 1 and 3 then raise exception 'São até 3 leituras por dia.'; end if;
  if v_data > current_date then raise exception 'A leitura não pode ser de data futura.'; end if;
  delete from cocho_leituras
   where fazenda_id = v_faz and data = v_data and numero = v_num
     and coalesce(lote_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(v_lote, '00000000-0000-0000-0000-000000000000'::uuid)
     and coalesce(curral_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(v_curral, '00000000-0000-0000-0000-000000000000'::uuid);
  insert into cocho_leituras (fazenda_id, data, numero, curral_id, lote_id, nota, observacoes)
  values (v_faz, v_data, v_num, v_curral, v_lote, v_nota, nullif(trim(p->>'obs'), ''))
  returning id into v_id;
  if v_num = 1 then
    for l in select id from lotes
             where fazenda_id = v_faz and situacao = 'ativo'
               and ((v_lote is not null and id = v_lote) or (v_lote is null and manga_id = v_curral)) loop
      perform public.refazer_trato_dia(l.id, v_data);
      n := n + 1;
    end loop;
  end if;
  return json_build_object('id', v_id, 'ajuste', public.ajuste_nota_cocho(v_nota), 'lotes', n);
end $$;

/** Resumo do trato do lote: dieta vigente, dias, kg servidos e valores (para a ficha do lote). */
create or replace function public.resumo_trato_lote(p_lote uuid)
returns json language sql stable security definer set search_path to 'public' as $$
  select json_build_object(
    'dieta_id', public.dieta_vigente(p_lote, current_date),
    'dieta_numero', (select numero from dietas where id = public.dieta_vigente(p_lote, current_date)),
    'dias', count(distinct f.data) filter (where f.situacao <> 'sem_trato'),
    'de', min(f.data), 'ate', max(f.data),
    'kg_servido', coalesce((select sum(fi.kg_servido) from fornecimento_itens fi join fornecimentos f2 on f2.id = fi.fornecimento_id where f2.lote_id = p_lote), 0),
    'kg_hoje', coalesce((select sum(fi.kg_servido) from fornecimento_itens fi join fornecimentos f3 on f3.id = fi.fornecimento_id where f3.lote_id = p_lote and f3.data = current_date), 0),
    'valor_custo', coalesce(sum(f.valor_custo), 0),
    'valor_cobrado', coalesce(sum(f.valor_cobrado), 0),
    'peso_medio_hoje', (select peso_medio from fornecimentos where lote_id = p_lote and data = current_date))
  from fornecimentos f where f.lote_id = p_lote and exists (select 1 from lotes x where x.id = p_lote and public.acesso_fazenda(x.fazenda_id))
$$;

/** Dieta e medicamentos de uma parceria no período: o cobrado (preço da dieta) e o custo do estoque. */
create or replace function public.custo_dieta_parceria(p_parceria uuid, p_de date, p_ate date)
returns json language plpgsql stable security definer set search_path to 'public' as $$
declare v_lotes uuid[]; v_cob numeric; v_custo numeric; v_san numeric; v_faz uuid;
begin
  select fazenda_id into v_faz from parcerias where id = p_parceria;
  if v_faz is null or not public.acesso_fazenda(v_faz) then raise exception 'Parceria não encontrada.'; end if;
  select array_agg(distinct x) into v_lotes from (
    select lote_destino_id x from movimentacoes where parceria_id = p_parceria
    union select lote_origem_id from movimentacoes where parceria_id = p_parceria
    union select lote_id from parcerias where id = p_parceria) t where x is not null;
  select coalesce(sum(valor_cobrado), 0), coalesce(sum(valor_custo), 0) into v_cob, v_custo
    from fornecimentos where lote_id = any (coalesce(v_lotes, '{}')) and data between p_de and p_ate;
  select coalesce(sum(em.quantidade * coalesce(em.valor_unitario, 0) * case when em.tipo = 'entrada' then -1 else 1 end), 0) into v_san
    from estoque_movimentos em join sanidade s on s.id = em.sanidade_id
   where s.lote_id = any (coalesce(v_lotes, '{}')) and s.data between p_de and p_ate;
  return json_build_object('dieta_cobrada', round(v_cob, 2), 'dieta_custo', round(v_custo, 2), 'medicamentos', round(v_san, 2),
                           'cobrado', round(v_cob + v_san, 2), 'custo', round(v_custo + v_san, 2));
end $$;

-- =====================================================================================
-- 4. Parceria: preço cobrado da dieta e a diferença na Receita de Venda de Materiais e Insumos
-- =====================================================================================
alter table public.parceria_acertos_finais
  add column if not exists receita_insumos numeric,
  add column if not exists dieta_custo_estoque numeric;

create or replace function public.acerto_final_parceria(p jsonb)
returns json language plpgsql security definer set search_path to 'public' as $$
declare m jsonb := p->'mov'; a jsonb := coalesce(p->'acerto', '{}'::jsonb); r parcerias%rowtype;
  v_faz uuid := (m->>'fazenda')::uuid; v_data date := coalesce((m->>'data')::date, current_date);
  v_orig uuid := nullif(m->>'lote_origem', '')::uuid; v_pes uuid := nullif(m->>'pesagem', '')::uuid;
  v_qtd int := coalesce(nullif(m->>'quantidade', '')::int, 0);
  v_set uuid[] := coalesce(array(select jsonb_array_elements_text(m->'animais')::uuid), '{}');
  v_n int; v_mov json; v_mov_id uuid; v_ac uuid; v_lanc uuid; v_rest int; v_g json;
  v_quem text := coalesce(nullif(a->>'quem_recebe_venda', ''), 'parceiro');
  v_rf numeric := round(coalesce(nullif(a->>'receber_fazenda', '')::numeric, 0), 2);
  v_rp numeric := round(coalesce(nullif(a->>'receber_parceiro', '')::numeric, 0), 2);
  v_venc date := coalesce(nullif(a->>'vencimento', '')::date, v_data);
  num text := 'FM999,999,990.00';
  v_v2 boolean := coalesce(nullif(a->>'versao_calculo', '')::int, 1) >= 2; v_quem_lanc text;
  v_rec_ins numeric := round(coalesce(nullif(a->>'receita_insumos', '')::numeric, 0), 2); v_lanc2 uuid; v_parte numeric;
begin
  if v_faz is null or not acesso_fazenda(v_faz) then raise exception 'Você não tem acesso a esta fazenda.'; end if;
  select * into r from parcerias where id = nullif(p->>'parceria', '')::uuid and fazenda_id = v_faz;
  if not found then raise exception 'Parceria não encontrada nesta fazenda.'; end if;
  if r.situacao <> 'aberta' then raise exception 'A parceria nº % já foi encerrada.', r.numero; end if;
  if r.modalidade <> 'rendimento' then raise exception 'O acerto final pelo rendimento de carcaça é da parceria de engorda.'; end if;
  if v_data < r.data_entrada then raise exception 'O acerto não pode ser antes da entrada da parceria (%).', to_char(r.data_entrada, 'DD/MM/YYYY'); end if;
  if v_orig is null then raise exception 'Escolha o lote.'; end if;
  if coalesce(nullif(a->>'peso_carcaca', '')::numeric, 0) <= 0 then raise exception 'Informe o peso total de carcaça.'; end if;
  if coalesce(nullif(a->>'valor_arroba', '')::numeric, 0) <= 0 then raise exception 'Informe o valor da arroba.'; end if;
  if v_quem not in ('fazenda', 'parceiro') then raise exception 'Informe quem recebe o valor da venda do gado.'; end if;

  -- os animais que saem (mesma regra da saída da parceria)
  if array_length(v_set, 1) is null and v_pes is not null then
    v_set := array(select an.id from pesagem_itens i join animais an on an.lote_id = v_orig and an.situacao = 'ativo' and upper(an.brinco) = upper(i.brinco)
                    where i.pesagem_id = v_pes and i.quantidade = 1 and i.brinco is not null);
    if coalesce(array_length(v_set, 1), 0) <> (select sum(quantidade) from pesagem_itens where pesagem_id = v_pes) then v_set := '{}'; end if;
  end if;
  if array_length(v_set, 1) is null then
    if v_qtd < 1 then raise exception 'Informe a quantidade de cabeças ou escolha os animais.'; end if;
    v_set := array(select id from animais where lote_id = v_orig and situacao = 'ativo' order by (brinco is null) desc, numero_interno desc limit v_qtd);
    if coalesce(array_length(v_set, 1), 0) < v_qtd then raise exception 'O lote só tem % cabeças no rebanho.', coalesce(array_length(v_set, 1), 0); end if;
  end if;
  v_n := array_length(v_set, 1);
  if v_n > parceria_cab_em(r.id, v_data) then
    raise exception 'A parceria nº % tem % cabeças em aberto, e a saída é de %.', r.numero, parceria_cab_em(r.id, v_data), v_n;
  end if;

  v_mov := lancar_movimentacao((m || jsonb_build_object('tipo', 'saida_parceria', 'animais', to_jsonb(v_set), 'quantidade', 0))::json);
  v_mov_id := (v_mov->>'id')::uuid;
  update movimentacoes set parceria_id = r.id where id = v_mov_id;

  insert into parceria_acertos_finais (fazenda_id, parceria_id, mov_saida_id, data, cabecas, peso_bruto_inicial, barriga_kg_cab, barriga_total,
    peso_liquido_inicial, peso_bruto_final, peso_carcaca, rendimento_carcaca, perc_fazenda, perc_parceiro, rendimento_fazenda, rendimento_parceiro,
    capital_final_parceiro, valor_arroba, valor_kg_carcaca, total_apurado, custo_dieta, perc_dieta_fazenda, perc_dieta_parceiro, dieta_fazenda,
    dieta_parceiro, dieta_paga_por, imposto_fazenda, imposto_parceiro, valor_liquido, investimento_parceiro, receber_fazenda, receber_parceiro,
    quem_recebe_venda, vencimento, perc_conversao, carcaca_inicial, tem_imposto, imposto_perc, imposto_total, imposto_divisao,
    resultado_fazenda, resultado_parceiro, dias, imposto_pago_por, receita_insumos, dieta_custo_estoque)
  values (v_faz, r.id, v_mov_id, v_data, v_n,
    nullif(a->>'peso_bruto_inicial', '')::numeric, nullif(a->>'barriga_kg_cab', '')::numeric, nullif(a->>'barriga_total', '')::numeric,
    nullif(a->>'peso_liquido_inicial', '')::numeric, nullif(a->>'peso_bruto_final', '')::numeric, nullif(a->>'peso_carcaca', '')::numeric,
    nullif(a->>'rendimento_carcaca', '')::numeric, nullif(a->>'perc_fazenda', '')::numeric, nullif(a->>'perc_parceiro', '')::numeric,
    nullif(a->>'rendimento_fazenda', '')::numeric, nullif(a->>'rendimento_parceiro', '')::numeric, nullif(a->>'capital_final_parceiro', '')::numeric,
    nullif(a->>'valor_arroba', '')::numeric, nullif(a->>'valor_kg_carcaca', '')::numeric, nullif(a->>'total_apurado', '')::numeric,
    nullif(a->>'custo_dieta', '')::numeric, nullif(a->>'perc_dieta_fazenda', '')::numeric, nullif(a->>'perc_dieta_parceiro', '')::numeric,
    nullif(a->>'dieta_fazenda', '')::numeric, nullif(a->>'dieta_parceiro', '')::numeric, nullif(a->>'dieta_paga_por', ''),
    nullif(a->>'imposto_fazenda', '')::numeric, nullif(a->>'imposto_parceiro', '')::numeric, nullif(a->>'valor_liquido', '')::numeric,
    nullif(a->>'investimento_parceiro', '')::numeric, v_rf, v_rp, v_quem, v_venc,
    nullif(a->>'perc_conversao', '')::numeric, nullif(a->>'carcaca_inicial', '')::numeric, coalesce((a->>'tem_imposto')::boolean, false),
    nullif(a->>'imposto_perc', '')::numeric, nullif(a->>'imposto_total', '')::numeric, nullif(a->>'imposto_divisao', ''),
    nullif(a->>'resultado_fazenda', '')::numeric, nullif(a->>'resultado_parceiro', '')::numeric, nullif(a->>'dias', '')::int,
    nullif(a->>'imposto_pago_por', ''), v_rec_ins, nullif(a->>'dieta_custo_estoque', '')::numeric)
  returning id into v_ac;

  -- V216: na folha nova (versao_calculo 2), receber_fazenda / receber_parceiro já são o acerto do dinheiro (quem paga a quem),
  -- qualquer que seja quem recebeu a venda; na folha antiga, continua pela parte de quem não recebeu a venda.
  if v_v2 then
    if v_rf > 0 then v_quem_lanc := 'receber'; elsif v_rp > 0 then v_quem_lanc := 'pagar'; end if;
  elsif v_quem = 'parceiro' and v_rf > 0 then v_quem_lanc := 'receber';
  elsif v_quem = 'fazenda' and v_rp > 0 then v_quem_lanc := 'pagar';
  end if;
  if v_quem_lanc = 'receber' then
    -- V221: a diferença do preço da dieta (parte do parceiro) vai para a Receita de Venda de Materiais e Insumos
    v_parte := least(greatest(v_rec_ins, 0), v_rf);
    insert into lancamentos (fazenda_id, tipo, pessoa_id, descricao, conta_contabil_id, valor, data_emissao, data_vencimento, vencimento_original,
      situacao, parcela, total_parcelas, parceria_id, created_by)
    values (v_faz, 'receber', r.pessoa_id, 'Parceria nº ' || r.numero || ' – acerto final da engorda (' || v_n || ' cab.)',
      conta_do_tipo('parceria_rendimento', v_faz), v_rf - v_parte, v_data, v_venc, v_venc, 'aberto', 1, 1, r.id, auth.uid())
    returning id into v_lanc;
    if v_parte > 0 then
      insert into lancamentos (fazenda_id, tipo, pessoa_id, descricao, conta_contabil_id, valor, data_emissao, data_vencimento, vencimento_original,
        situacao, parcela, total_parcelas, parceria_id, created_by)
      values (v_faz, 'receber', r.pessoa_id, 'Parceria nº ' || r.numero || ' – dieta: diferença do preço cobrado (venda de insumos)',
        conta_do_tipo('venda_materiais', v_faz), v_parte, v_data, v_venc, v_venc, 'aberto', 1, 1, r.id, auth.uid())
      returning id into v_lanc2;
    end if;
  elsif v_quem_lanc = 'pagar' then
    insert into lancamentos (fazenda_id, tipo, pessoa_id, descricao, valor, data_emissao, data_vencimento, vencimento_original,
      situacao, parcela, total_parcelas, parceria_id, created_by)
    values (v_faz, 'pagar', r.pessoa_id, 'Parceria nº ' || r.numero || ' – acerto final da engorda: a pagar ao parceiro (' || v_n || ' cab.)',
      v_rp, v_data, v_venc, v_venc, 'aberto', 1, 1, r.id, auth.uid())
    returning id into v_lanc;
  end if;
  update parceria_acertos_finais set lancamento_id = v_lanc where id = v_ac;

  v_rest := parceria_cab_em(r.id, v_data);
  if v_rest <= 0 then update parcerias set situacao = 'encerrada', data_saida = v_data where id = r.id; end if;
  v_g := parceria_gerar(r.id);

  return json_build_object('id', v_mov_id, 'cabecas', v_n, 'parceria', r.numero, 'restam', greatest(v_rest, 0),
    'receber_fazenda', v_rf, 'receber_parceiro', v_rp, 'quem', v_quem, 'lancado', v_lanc is not null, 'receita_insumos', coalesce(v_parte, 0));
end $$;
grant execute on function public.acerto_final_parceria(jsonb) to authenticated;

-- corrigir o trato também acerta os valores (mesmo quando não houve trato)
create or replace function public.corrigir_fornecimento(p jsonb)
returns json language plpgsql security definer set search_path to 'public' as $$
declare f fornecimentos%rowtype; x jsonb; v_sem boolean := coalesce((p->>'sem_trato')::boolean, false); r record;
begin
  select * into f from fornecimentos where id = (p->>'id')::uuid;
  if f.id is null then raise exception 'Trato não encontrado.'; end if;
  if not public.acesso_fazenda(f.fazenda_id) then raise exception 'Você não tem acesso a esta fazenda.'; end if;
  delete from estoque_movimentos where fornecimento_id = f.id;
  update fornecimento_itens set qtd_estoque = 0, falta_kg = 0, sem_estoque = null where fornecimento_id = f.id;
  if v_sem then
    update fornecimento_itens set kg_servido = 0 where fornecimento_id = f.id;
  else
    for x in select * from jsonb_array_elements(coalesce(p->'itens', '[]'::jsonb)) loop
      if coalesce((x->>'kg_servido')::numeric, 0) < 0 then raise exception 'Quantidade negativa.'; end if;
      update fornecimento_itens set kg_servido = round((x->>'kg_servido')::numeric, 2)
       where id = (x->>'id')::uuid and fornecimento_id = f.id;
    end loop;
  end if;
  update fornecimentos set situacao = case when v_sem then 'sem_trato'
                                           when exists (select 1 from fornecimento_itens where fornecimento_id = f.id and kg_servido <> kg_previsto) then 'corrigido'
                                           else 'automatico' end,
         observacoes = coalesce(nullif(trim(p->>'obs'), ''), observacoes), updated_by = auth.uid()
   where id = f.id;
  for r in select id from fornecimento_itens where fornecimento_id = f.id and kg_servido > 0 loop
    perform public.baixar_item_trato(r.id);
  end loop;
  perform public.atualizar_valores_trato(f.id);
  return json_build_object('id', f.id, 'situacao', (select situacao from fornecimentos where id = f.id));
end $$;

grant execute on function public.registrar_leitura_cocho(jsonb) to authenticated;
grant execute on function public.resumo_trato_lote(uuid) to authenticated;
grant execute on function public.custo_dieta_parceria(uuid, date, date) to authenticated;

-- =====================================================================================
-- 5. Base de alimentos de referência
-- =====================================================================================
-- V221 · base de alimentos de referência (não mexe nos que já existem com o mesmo nome)
insert into public.alimentos (nome, tipo, ms, pb, ndt, fdn, ee, ca, p, mg, k, na, s, co, cu, iodo, mn, se, zn, faixas, fonte, origem, ativo)
select v.nome, v.tipo, v.ms, v.pb, v.ndt, v.fdn, v.ee, v.ca, v.p, v.mg, v.k, v.na, v.s, v.co, v.cu, v.iodo, v.mn, v.se, v.zn, v.faixas, 'tabela', 'base', true
from (values
('Silagem de milho', 'volumoso', 32, 7.5, 64, 52, 2.9, 0.25, 0.2, 0.17, 1.1, 0.01, 0.12, null, 6, null, 30, null, 25, '{"ms": {"min": 25.6, "med": 32, "max": 38.4}, "pb": {"min": 5.62, "med": 7.5, "max": 9.38}, "ndt": {"min": 57.6, "med": 64, "max": 70.4}, "fdn": {"min": 45.76, "med": 52, "max": 58.24}, "ee": {"min": 2.03, "med": 2.9, "max": 3.77}, "ca": {"min": 0.16, "med": 0.25, "max": 0.34}, "p": {"min": 0.14, "med": 0.2, "max": 0.26}}'::jsonb),
('Silagem de sorgo', 'volumoso', 30, 7.0, 58, 58, 2.5, 0.3, 0.18, 0.2, 1.3, 0.01, 0.1, null, 6, null, 40, null, 25, '{"ms": {"min": 24.0, "med": 30, "max": 36.0}, "pb": {"min": 5.25, "med": 7.0, "max": 8.75}, "ndt": {"min": 52.2, "med": 58, "max": 63.8}, "fdn": {"min": 51.04, "med": 58, "max": 64.96}, "ee": {"min": 1.75, "med": 2.5, "max": 3.25}, "ca": {"min": 0.2, "med": 0.3, "max": 0.41}, "p": {"min": 0.13, "med": 0.18, "max": 0.23}}'::jsonb),
('Silagem de milheto', 'volumoso', 28, 8.5, 56, 62, 2.6, 0.35, 0.22, 0.22, 1.6, 0.02, 0.14, null, 7, null, 45, null, 28, '{"ms": {"min": 22.4, "med": 28, "max": 33.6}, "pb": {"min": 6.38, "med": 8.5, "max": 10.62}, "ndt": {"min": 50.4, "med": 56, "max": 61.6}, "fdn": {"min": 54.56, "med": 62, "max": 69.44}, "ee": {"min": 1.82, "med": 2.6, "max": 3.38}, "ca": {"min": 0.23, "med": 0.35, "max": 0.47}, "p": {"min": 0.15, "med": 0.22, "max": 0.29}}'::jsonb),
('Silagem de girassol', 'volumoso', 28, 9.5, 56, 50, 8.0, 0.9, 0.25, 0.3, 1.8, 0.02, 0.18, null, 9, null, 40, null, 30, '{"ms": {"min": 22.4, "med": 28, "max": 33.6}, "pb": {"min": 7.12, "med": 9.5, "max": 11.88}, "ndt": {"min": 50.4, "med": 56, "max": 61.6}, "fdn": {"min": 44.0, "med": 50, "max": 56.0}, "ee": {"min": 5.6, "med": 8.0, "max": 10.4}, "ca": {"min": 0.59, "med": 0.9, "max": 1.22}, "p": {"min": 0.17, "med": 0.25, "max": 0.33}}'::jsonb),
('Silagem de capim-elefante', 'volumoso', 25, 6.0, 52, 68, 2.5, 0.35, 0.2, 0.2, 1.6, 0.02, 0.15, null, 6, null, 60, null, 30, '{"ms": {"min": 20.0, "med": 25, "max": 30.0}, "pb": {"min": 4.5, "med": 6.0, "max": 7.5}, "ndt": {"min": 46.8, "med": 52, "max": 57.2}, "fdn": {"min": 59.84, "med": 68, "max": 76.16}, "ee": {"min": 1.75, "med": 2.5, "max": 3.25}, "ca": {"min": 0.23, "med": 0.35, "max": 0.47}, "p": {"min": 0.14, "med": 0.2, "max": 0.26}}'::jsonb),
('Silagem de capim (braquiária ou panicum)', 'volumoso', 30, 7.0, 54, 68, 2.4, 0.4, 0.2, 0.25, 1.6, 0.02, 0.15, null, 7, null, 70, null, 30, '{"ms": {"min": 24.0, "med": 30, "max": 36.0}, "pb": {"min": 5.25, "med": 7.0, "max": 8.75}, "ndt": {"min": 48.6, "med": 54, "max": 59.4}, "fdn": {"min": 59.84, "med": 68, "max": 76.16}, "ee": {"min": 1.68, "med": 2.4, "max": 3.12}, "ca": {"min": 0.26, "med": 0.4, "max": 0.54}, "p": {"min": 0.14, "med": 0.2, "max": 0.26}}'::jsonb),
('Silagem de cana-de-açúcar', 'volumoso', 28, 3.5, 58, 58, 1.5, 0.25, 0.08, 0.15, 0.9, 0.01, 0.08, null, 4, null, 50, null, 20, '{"ms": {"min": 22.4, "med": 28, "max": 33.6}, "pb": {"min": 2.62, "med": 3.5, "max": 4.38}, "ndt": {"min": 52.2, "med": 58, "max": 63.8}, "fdn": {"min": 51.04, "med": 58, "max": 64.96}, "ee": {"min": 1.05, "med": 1.5, "max": 1.95}, "ca": {"min": 0.16, "med": 0.25, "max": 0.34}, "p": {"min": 0.06, "med": 0.08, "max": 0.1}}'::jsonb),
('Silagem de soja (planta inteira)', 'volumoso', 33, 16.0, 58, 48, 5.0, 1.1, 0.3, 0.35, 1.5, 0.02, 0.22, null, 9, null, 50, null, 35, '{"ms": {"min": 26.4, "med": 33, "max": 39.6}, "pb": {"min": 12.0, "med": 16.0, "max": 20.0}, "ndt": {"min": 52.2, "med": 58, "max": 63.8}, "fdn": {"min": 42.24, "med": 48, "max": 53.76}, "ee": {"min": 3.5, "med": 5.0, "max": 6.5}, "ca": {"min": 0.72, "med": 1.1, "max": 1.49}, "p": {"min": 0.21, "med": 0.3, "max": 0.39}}'::jsonb),
('Pré-secado de tifton', 'volumoso', 50, 12.0, 58, 70, 2.5, 0.45, 0.25, 0.22, 1.8, 0.03, 0.25, null, 8, null, 80, null, 30, '{"ms": {"min": 42.5, "med": 50, "max": 57.5}, "pb": {"min": 8.4, "med": 12.0, "max": 15.6}, "ndt": {"min": 51.04, "med": 58, "max": 64.96}, "fdn": {"min": 63.0, "med": 70, "max": 77.0}, "ee": {"min": 1.75, "med": 2.5, "max": 3.25}, "ca": {"min": 0.29, "med": 0.45, "max": 0.61}, "p": {"min": 0.16, "med": 0.25, "max": 0.34}}'::jsonb),
('Feno de tifton 85', 'volumoso', 88, 10.0, 55, 75, 2.0, 0.4, 0.22, 0.25, 1.6, 0.03, 0.22, null, 7, null, 80, null, 28, '{"ms": {"min": 74.8, "med": 88, "max": 100}, "pb": {"min": 7.0, "med": 10.0, "max": 13.0}, "ndt": {"min": 48.4, "med": 55, "max": 61.6}, "fdn": {"min": 67.5, "med": 75, "max": 82.5}, "ee": {"min": 1.4, "med": 2.0, "max": 2.6}, "ca": {"min": 0.26, "med": 0.4, "max": 0.54}, "p": {"min": 0.14, "med": 0.22, "max": 0.3}}'::jsonb),
('Feno de coast-cross', 'volumoso', 88, 9.0, 54, 76, 2.0, 0.4, 0.2, 0.22, 1.5, 0.03, 0.2, null, 7, null, 80, null, 28, '{"ms": {"min": 74.8, "med": 88, "max": 100}, "pb": {"min": 6.3, "med": 9.0, "max": 11.7}, "ndt": {"min": 47.52, "med": 54, "max": 60.48}, "fdn": {"min": 68.4, "med": 76, "max": 83.6}, "ee": {"min": 1.4, "med": 2.0, "max": 2.6}, "ca": {"min": 0.26, "med": 0.4, "max": 0.54}, "p": {"min": 0.13, "med": 0.2, "max": 0.27}}'::jsonb),
('Feno de braquiária', 'volumoso', 88, 6.5, 50, 75, 1.8, 0.35, 0.15, 0.25, 1.3, 0.02, 0.15, null, 6, null, 90, null, 25, '{"ms": {"min": 74.8, "med": 88, "max": 100}, "pb": {"min": 4.55, "med": 6.5, "max": 8.45}, "ndt": {"min": 44.0, "med": 50, "max": 56.0}, "fdn": {"min": 67.5, "med": 75, "max": 82.5}, "ee": {"min": 1.26, "med": 1.8, "max": 2.34}, "ca": {"min": 0.23, "med": 0.35, "max": 0.47}, "p": {"min": 0.1, "med": 0.15, "max": 0.2}}'::jsonb),
('Feno de alfafa', 'volumoso', 89, 18.0, 60, 45, 2.5, 1.4, 0.25, 0.3, 2.3, 0.1, 0.27, null, 9, null, 30, null, 25, '{"ms": {"min": 75.65, "med": 89, "max": 100}, "pb": {"min": 12.6, "med": 18.0, "max": 23.4}, "ndt": {"min": 52.8, "med": 60, "max": 67.2}, "fdn": {"min": 40.5, "med": 45, "max": 49.5}, "ee": {"min": 1.75, "med": 2.5, "max": 3.25}, "ca": {"min": 0.91, "med": 1.4, "max": 1.89}, "p": {"min": 0.16, "med": 0.25, "max": 0.34}}'::jsonb),
('Feno de rama de mandioca', 'volumoso', 88, 18.0, 58, 45, 5.0, 1.2, 0.25, 0.3, 1.2, 0.02, 0.25, null, 8, null, 60, null, 40, '{"ms": {"min": 74.8, "med": 88, "max": 100}, "pb": {"min": 12.6, "med": 18.0, "max": 23.4}, "ndt": {"min": 51.04, "med": 58, "max": 64.96}, "fdn": {"min": 40.5, "med": 45, "max": 49.5}, "ee": {"min": 3.5, "med": 5.0, "max": 6.5}, "ca": {"min": 0.78, "med": 1.2, "max": 1.62}, "p": {"min": 0.16, "med": 0.25, "max": 0.34}}'::jsonb),
('Capim-elefante BRS Capiaçu picado', 'volumoso', 22, 6.5, 52, 70, 2.0, 0.35, 0.2, 0.2, 1.8, 0.02, 0.15, null, 6, null, 70, null, 30, '{"ms": {"min": 18.7, "med": 22, "max": 25.3}, "pb": {"min": 4.55, "med": 6.5, "max": 8.45}, "ndt": {"min": 45.76, "med": 52, "max": 58.24}, "fdn": {"min": 63.0, "med": 70, "max": 77.0}, "ee": {"min": 1.4, "med": 2.0, "max": 2.6}, "ca": {"min": 0.23, "med": 0.35, "max": 0.47}, "p": {"min": 0.13, "med": 0.2, "max": 0.27}}'::jsonb),
('Pasto de braquiária (seca)', 'volumoso', 50, 4.5, 45, 75, 1.5, 0.3, 0.1, 0.2, 0.8, 0.01, 0.1, null, 5, null, 90, null, 20, '{"ms": {"min": 42.5, "med": 50, "max": 57.5}, "pb": {"min": 3.15, "med": 4.5, "max": 5.85}, "ndt": {"min": 39.6, "med": 45, "max": 50.4}, "fdn": {"min": 67.5, "med": 75, "max": 82.5}, "ee": {"min": 1.05, "med": 1.5, "max": 1.95}, "ca": {"min": 0.2, "med": 0.3, "max": 0.41}, "p": {"min": 0.07, "med": 0.1, "max": 0.14}}'::jsonb),
('Pasto de mombaça ou tanzânia (águas)', 'volumoso', 25, 11.0, 60, 68, 2.2, 0.45, 0.25, 0.25, 2.0, 0.02, 0.18, null, 7, null, 90, null, 30, '{"ms": {"min": 21.25, "med": 25, "max": 28.75}, "pb": {"min": 7.7, "med": 11.0, "max": 14.3}, "ndt": {"min": 52.8, "med": 60, "max": 67.2}, "fdn": {"min": 61.2, "med": 68, "max": 74.8}, "ee": {"min": 1.54, "med": 2.2, "max": 2.86}, "ca": {"min": 0.29, "med": 0.45, "max": 0.61}, "p": {"min": 0.16, "med": 0.25, "max": 0.34}}'::jsonb),
('Pasto de mombaça ou tanzânia (seca)', 'volumoso', 45, 6.0, 48, 74, 1.6, 0.35, 0.14, 0.22, 1.1, 0.01, 0.12, null, 5, null, 90, null, 22, '{"ms": {"min": 38.25, "med": 45, "max": 51.75}, "pb": {"min": 4.2, "med": 6.0, "max": 7.8}, "ndt": {"min": 42.24, "med": 48, "max": 53.76}, "fdn": {"min": 66.6, "med": 74, "max": 81.4}, "ee": {"min": 1.12, "med": 1.6, "max": 2.08}, "ca": {"min": 0.23, "med": 0.35, "max": 0.47}, "p": {"min": 0.09, "med": 0.14, "max": 0.19}}'::jsonb),
('Pasto de tifton (águas)', 'volumoso', 25, 14.0, 62, 70, 2.5, 0.45, 0.28, 0.25, 2.2, 0.03, 0.25, null, 8, null, 80, null, 30, '{"ms": {"min": 21.25, "med": 25, "max": 28.75}, "pb": {"min": 9.8, "med": 14.0, "max": 18.2}, "ndt": {"min": 54.56, "med": 62, "max": 69.44}, "fdn": {"min": 63.0, "med": 70, "max": 77.0}, "ee": {"min": 1.75, "med": 2.5, "max": 3.25}, "ca": {"min": 0.29, "med": 0.45, "max": 0.61}, "p": {"min": 0.18, "med": 0.28, "max": 0.38}}'::jsonb),
('Bagaço de cana in natura', 'volumoso', 50, 2.0, 40, 80, 0.8, 0.2, 0.05, 0.08, 0.4, 0.01, 0.05, null, 3, null, 40, null, 15, '{"ms": {"min": 42.5, "med": 50, "max": 57.5}, "pb": {"min": 1.4, "med": 2.0, "max": 2.6}, "ndt": {"min": 35.2, "med": 40, "max": 44.8}, "fdn": {"min": 72.0, "med": 80, "max": 88.0}, "ee": {"min": 0.56, "med": 0.8, "max": 1.04}, "ca": {"min": 0.13, "med": 0.2, "max": 0.27}, "p": {"min": 0.03, "med": 0.05, "max": 0.07}}'::jsonb),
('Bagaço de cana hidrolisado', 'volumoso', 50, 2.0, 52, 72, 0.8, 0.3, 0.05, 0.08, 0.4, 0.05, 0.05, null, 3, null, 40, null, 15, '{"ms": {"min": 42.5, "med": 50, "max": 57.5}, "pb": {"min": 1.4, "med": 2.0, "max": 2.6}, "ndt": {"min": 45.76, "med": 52, "max": 58.24}, "fdn": {"min": 64.8, "med": 72, "max": 79.2}, "ee": {"min": 0.56, "med": 0.8, "max": 1.04}, "ca": {"min": 0.2, "med": 0.3, "max": 0.41}, "p": {"min": 0.03, "med": 0.05, "max": 0.07}}'::jsonb),
('Palha de milho', 'volumoso', 88, 3.5, 45, 80, 1.2, 0.3, 0.08, 0.2, 1.2, 0.01, 0.1, null, 4, null, 40, null, 20, '{"ms": {"min": 74.8, "med": 88, "max": 100}, "pb": {"min": 2.45, "med": 3.5, "max": 4.55}, "ndt": {"min": 39.6, "med": 45, "max": 50.4}, "fdn": {"min": 72.0, "med": 80, "max": 88.0}, "ee": {"min": 0.84, "med": 1.2, "max": 1.56}, "ca": {"min": 0.2, "med": 0.3, "max": 0.41}, "p": {"min": 0.05, "med": 0.08, "max": 0.11}}'::jsonb),
('Palhada de soja', 'volumoso', 88, 5.0, 40, 70, 1.5, 0.9, 0.08, 0.3, 0.8, 0.01, 0.1, null, 5, null, 40, null, 20, '{"ms": {"min": 74.8, "med": 88, "max": 100}, "pb": {"min": 3.5, "med": 5.0, "max": 6.5}, "ndt": {"min": 35.2, "med": 40, "max": 44.8}, "fdn": {"min": 63.0, "med": 70, "max": 77.0}, "ee": {"min": 1.05, "med": 1.5, "max": 1.95}, "ca": {"min": 0.59, "med": 0.9, "max": 1.22}, "p": {"min": 0.05, "med": 0.08, "max": 0.11}}'::jsonb),
('Casca de café', 'volumoso', 88, 9.0, 50, 60, 2.0, 0.4, 0.12, 0.15, 3.0, 0.02, 0.15, null, 15, null, 30, null, 15, '{"ms": {"min": 74.8, "med": 88, "max": 100}, "pb": {"min": 6.3, "med": 9.0, "max": 11.7}, "ndt": {"min": 44.0, "med": 50, "max": 56.0}, "fdn": {"min": 54.0, "med": 60, "max": 66.0}, "ee": {"min": 1.4, "med": 2.0, "max": 2.6}, "ca": {"min": 0.26, "med": 0.4, "max": 0.54}, "p": {"min": 0.08, "med": 0.12, "max": 0.16}}'::jsonb),
('Casca de algodão', 'volumoso', 90, 4.0, 42, 85, 1.7, 0.15, 0.08, 0.15, 1.0, 0.02, 0.08, null, 10, null, 20, null, 15, '{"ms": {"min": 76.5, "med": 90, "max": 100}, "pb": {"min": 2.8, "med": 4.0, "max": 5.2}, "ndt": {"min": 36.96, "med": 42, "max": 47.04}, "fdn": {"min": 76.5, "med": 85, "max": 93.5}, "ee": {"min": 1.19, "med": 1.7, "max": 2.21}, "ca": {"min": 0.1, "med": 0.15, "max": 0.2}, "p": {"min": 0.05, "med": 0.08, "max": 0.11}}'::jsonb),
('Milho grão inteiro', 'concentrado', 88, 9.0, 82, 12, 4.0, 0.03, 0.28, 0.11, 0.4, 0.01, 0.11, null, 3, null, 7, null, 20, '{"ms": {"min": 84.48, "med": 88, "max": 91.52}, "pb": {"min": 7.92, "med": 9.0, "max": 10.08}, "ndt": {"min": 78.72, "med": 82, "max": 85.28}, "fdn": {"min": 9.0, "med": 12, "max": 15.0}, "ee": {"min": 3.2, "med": 4.0, "max": 4.8}, "ca": {"min": 0.02, "med": 0.03, "max": 0.04}, "p": {"min": 0.22, "med": 0.28, "max": 0.34}}'::jsonb),
('Milho floculado', 'concentrado', 85, 9.0, 90, 10, 4.0, 0.03, 0.28, 0.11, 0.4, 0.01, 0.11, null, 3, null, 7, null, 20, '{"ms": {"min": 81.6, "med": 85, "max": 88.4}, "pb": {"min": 7.92, "med": 9.0, "max": 10.08}, "ndt": {"min": 86.4, "med": 90, "max": 93.6}, "fdn": {"min": 7.5, "med": 10, "max": 12.5}, "ee": {"min": 3.2, "med": 4.0, "max": 4.8}, "ca": {"min": 0.02, "med": 0.03, "max": 0.04}, "p": {"min": 0.22, "med": 0.28, "max": 0.34}}'::jsonb),
('Milho reidratado ensilado', 'concentrado', 65, 9.0, 87, 11, 4.0, 0.03, 0.28, 0.11, 0.4, 0.01, 0.11, null, 3, null, 7, null, 20, '{"ms": {"min": 62.4, "med": 65, "max": 67.6}, "pb": {"min": 7.92, "med": 9.0, "max": 10.08}, "ndt": {"min": 83.52, "med": 87, "max": 90.48}, "fdn": {"min": 8.25, "med": 11, "max": 13.75}, "ee": {"min": 3.2, "med": 4.0, "max": 4.8}, "ca": {"min": 0.02, "med": 0.03, "max": 0.04}, "p": {"min": 0.22, "med": 0.28, "max": 0.34}}'::jsonb),
('Silagem de grão úmido de milho', 'concentrado', 65, 9.0, 86, 11, 4.0, 0.03, 0.28, 0.11, 0.4, 0.01, 0.11, null, 3, null, 7, null, 20, '{"ms": {"min": 62.4, "med": 65, "max": 67.6}, "pb": {"min": 7.92, "med": 9.0, "max": 10.08}, "ndt": {"min": 82.56, "med": 86, "max": 89.44}, "fdn": {"min": 8.25, "med": 11, "max": 13.75}, "ee": {"min": 3.2, "med": 4.0, "max": 4.8}, "ca": {"min": 0.02, "med": 0.03, "max": 0.04}, "p": {"min": 0.22, "med": 0.28, "max": 0.34}}'::jsonb),
('Sorgo reidratado ensilado', 'concentrado', 65, 9.5, 82, 12, 3.0, 0.04, 0.32, 0.15, 0.4, 0.01, 0.13, null, 4, null, 15, null, 18, '{"ms": {"min": 62.4, "med": 65, "max": 67.6}, "pb": {"min": 8.36, "med": 9.5, "max": 10.64}, "ndt": {"min": 78.72, "med": 82, "max": 85.28}, "fdn": {"min": 9.0, "med": 12, "max": 15.0}, "ee": {"min": 2.4, "med": 3.0, "max": 3.6}, "ca": {"min": 0.02, "med": 0.04, "max": 0.06}, "p": {"min": 0.26, "med": 0.32, "max": 0.38}}'::jsonb),
('Milheto grão', 'concentrado', 88, 12.0, 76, 15, 4.5, 0.05, 0.32, 0.15, 0.45, 0.02, 0.14, null, 7, null, 20, null, 30, '{"ms": {"min": 84.48, "med": 88, "max": 91.52}, "pb": {"min": 10.56, "med": 12.0, "max": 13.44}, "ndt": {"min": 72.96, "med": 76, "max": 79.04}, "fdn": {"min": 11.25, "med": 15, "max": 18.75}, "ee": {"min": 3.6, "med": 4.5, "max": 5.4}, "ca": {"min": 0.03, "med": 0.05, "max": 0.07}, "p": {"min": 0.26, "med": 0.32, "max": 0.38}}'::jsonb),
('Trigo grão', 'concentrado', 88, 13.0, 84, 12, 2.0, 0.05, 0.38, 0.14, 0.45, 0.01, 0.15, null, 6, null, 40, null, 35, '{"ms": {"min": 84.48, "med": 88, "max": 91.52}, "pb": {"min": 11.44, "med": 13.0, "max": 14.56}, "ndt": {"min": 80.64, "med": 84, "max": 87.36}, "fdn": {"min": 9.0, "med": 12, "max": 15.0}, "ee": {"min": 1.6, "med": 2.0, "max": 2.4}, "ca": {"min": 0.03, "med": 0.05, "max": 0.07}, "p": {"min": 0.3, "med": 0.38, "max": 0.46}}'::jsonb),
('Triguilho', 'concentrado', 88, 13.0, 80, 15, 2.0, 0.06, 0.38, 0.14, 0.45, 0.01, 0.15, null, 6, null, 40, null, 35, '{"ms": {"min": 84.48, "med": 88, "max": 91.52}, "pb": {"min": 11.44, "med": 13.0, "max": 14.56}, "ndt": {"min": 76.8, "med": 80, "max": 83.2}, "fdn": {"min": 11.25, "med": 15, "max": 18.75}, "ee": {"min": 1.6, "med": 2.0, "max": 2.4}, "ca": {"min": 0.04, "med": 0.06, "max": 0.08}, "p": {"min": 0.3, "med": 0.38, "max": 0.46}}'::jsonb),
('Cevada grão', 'concentrado', 88, 12.0, 80, 20, 2.0, 0.06, 0.38, 0.14, 0.5, 0.02, 0.15, null, 6, null, 18, null, 30, '{"ms": {"min": 84.48, "med": 88, "max": 91.52}, "pb": {"min": 10.56, "med": 12.0, "max": 13.44}, "ndt": {"min": 76.8, "med": 80, "max": 83.2}, "fdn": {"min": 15.0, "med": 20, "max": 25.0}, "ee": {"min": 1.6, "med": 2.0, "max": 2.4}, "ca": {"min": 0.04, "med": 0.06, "max": 0.08}, "p": {"min": 0.3, "med": 0.38, "max": 0.46}}'::jsonb),
('Aveia grão', 'concentrado', 89, 12.0, 72, 30, 5.0, 0.08, 0.38, 0.14, 0.45, 0.02, 0.2, null, 6, null, 40, null, 35, '{"ms": {"min": 85.44, "med": 89, "max": 92.56}, "pb": {"min": 10.56, "med": 12.0, "max": 13.44}, "ndt": {"min": 69.12, "med": 72, "max": 74.88}, "fdn": {"min": 22.5, "med": 30, "max": 37.5}, "ee": {"min": 4.0, "med": 5.0, "max": 6.0}, "ca": {"min": 0.05, "med": 0.08, "max": 0.11}, "p": {"min": 0.3, "med": 0.38, "max": 0.46}}'::jsonb),
('Quirera de arroz', 'concentrado', 88, 8.5, 82, 3, 1.0, 0.04, 0.15, 0.06, 0.2, 0.01, 0.08, null, 3, null, 15, null, 15, '{"ms": {"min": 84.48, "med": 88, "max": 91.52}, "pb": {"min": 7.48, "med": 8.5, "max": 9.52}, "ndt": {"min": 78.72, "med": 82, "max": 85.28}, "fdn": {"min": 2.25, "med": 3, "max": 3.75}, "ee": {"min": 0.8, "med": 1.0, "max": 1.2}, "ca": {"min": 0.02, "med": 0.04, "max": 0.06}, "p": {"min": 0.12, "med": 0.15, "max": 0.18}}'::jsonb),
('Raspa de mandioca', 'concentrado', 88, 3.0, 80, 8, 0.8, 0.15, 0.1, 0.1, 0.8, 0.03, 0.05, null, 3, null, 10, null, 10, '{"ms": {"min": 84.48, "med": 88, "max": 91.52}, "pb": {"min": 2.64, "med": 3.0, "max": 3.36}, "ndt": {"min": 76.8, "med": 80, "max": 83.2}, "fdn": {"min": 6.0, "med": 8, "max": 10.0}, "ee": {"min": 0.64, "med": 0.8, "max": 0.96}, "ca": {"min": 0.09, "med": 0.15, "max": 0.21}, "p": {"min": 0.08, "med": 0.1, "max": 0.12}}'::jsonb),
('Farinha de varredura de mandioca', 'concentrado', 88, 2.5, 82, 8, 0.6, 0.15, 0.08, 0.08, 0.6, 0.03, 0.05, null, 3, null, 10, null, 10, '{"ms": {"min": 84.48, "med": 88, "max": 91.52}, "pb": {"min": 2.2, "med": 2.5, "max": 2.8}, "ndt": {"min": 78.72, "med": 82, "max": 85.28}, "fdn": {"min": 6.0, "med": 8, "max": 10.0}, "ee": {"min": 0.48, "med": 0.6, "max": 0.72}, "ca": {"min": 0.09, "med": 0.15, "max": 0.21}, "p": {"min": 0.06, "med": 0.08, "max": 0.1}}'::jsonb),
('Farelo de arroz integral', 'concentrado', 90, 14.0, 75, 25, 15.0, 0.1, 1.7, 0.9, 1.6, 0.03, 0.18, null, 9, null, 250, null, 60, '{"ms": {"min": 84.6, "med": 90, "max": 95.4}, "pb": {"min": 11.9, "med": 14.0, "max": 16.1}, "ndt": {"min": 69.0, "med": 75, "max": 81.0}, "fdn": {"min": 20.0, "med": 25, "max": 30.0}, "ee": {"min": 10.5, "med": 15.0, "max": 19.5}, "ca": {"min": 0.06, "med": 0.1, "max": 0.14}, "p": {"min": 1.27, "med": 1.7, "max": 2.12}}'::jsonb),
('Farelo de arroz desengordurado', 'concentrado', 90, 16.0, 62, 28, 2.0, 0.12, 1.9, 1.0, 1.8, 0.03, 0.2, null, 10, null, 280, null, 70, '{"ms": {"min": 84.6, "med": 90, "max": 95.4}, "pb": {"min": 13.6, "med": 16.0, "max": 18.4}, "ndt": {"min": 57.04, "med": 62, "max": 66.96}, "fdn": {"min": 22.4, "med": 28, "max": 33.6}, "ee": {"min": 1.4, "med": 2.0, "max": 2.6}, "ca": {"min": 0.07, "med": 0.12, "max": 0.17}, "p": {"min": 1.42, "med": 1.9, "max": 2.38}}'::jsonb),
('Gérmen de milho', 'concentrado', 90, 11.0, 85, 25, 9.0, 0.05, 0.6, 0.25, 0.7, 0.02, 0.18, null, 5, null, 15, null, 50, '{"ms": {"min": 84.6, "med": 90, "max": 95.4}, "pb": {"min": 9.35, "med": 11.0, "max": 12.65}, "ndt": {"min": 78.2, "med": 85, "max": 91.8}, "fdn": {"min": 20.0, "med": 25, "max": 30.0}, "ee": {"min": 6.3, "med": 9.0, "max": 11.7}, "ca": {"min": 0.03, "med": 0.05, "max": 0.07}, "p": {"min": 0.45, "med": 0.6, "max": 0.75}}'::jsonb),
('Farelo de glúten de milho 21 (Refinazil)', 'concentrado', 89, 22.0, 78, 35, 3.0, 0.1, 0.9, 0.4, 1.4, 0.2, 0.45, null, 7, null, 25, null, 70, '{"ms": {"min": 83.66, "med": 89, "max": 94.34}, "pb": {"min": 18.7, "med": 22.0, "max": 25.3}, "ndt": {"min": 71.76, "med": 78, "max": 84.24}, "fdn": {"min": 28.0, "med": 35, "max": 42.0}, "ee": {"min": 2.1, "med": 3.0, "max": 3.9}, "ca": {"min": 0.06, "med": 0.1, "max": 0.14}, "p": {"min": 0.68, "med": 0.9, "max": 1.12}}'::jsonb),
('Melaço de cana', 'concentrado', 75, 4.0, 75, 0, 0.2, 1.0, 0.1, 0.4, 4.5, 0.2, 0.6, null, 60, null, 50, null, 20, '{"ms": {"min": 70.5, "med": 75, "max": 79.5}, "pb": {"min": 3.4, "med": 4.0, "max": 4.6}, "ndt": {"min": 69.0, "med": 75, "max": 81.0}, "fdn": {"min": 0, "med": 0, "max": 0}, "ee": {"min": 0.14, "med": 0.2, "max": 0.26}, "ca": {"min": 0.6, "med": 1.0, "max": 1.4}, "p": {"min": 0.08, "med": 0.1, "max": 0.12}}'::jsonb),
('Glicerina bruta', 'concentrado', 90, 0.0, 80, 0, 0.5, 0.01, 0.01, 0.01, 0.1, 2.0, 0.01, null, null, null, null, null, null, '{"ms": {"min": 84.6, "med": 90, "max": 95.4}, "pb": {"min": 0, "med": 0, "max": 0}, "ndt": {"min": 73.6, "med": 80, "max": 86.4}, "fdn": {"min": 0, "med": 0, "max": 0}, "ee": {"min": 0.35, "med": 0.5, "max": 0.65}, "ca": {"min": 0.01, "med": 0.01, "max": 0.01}, "p": {"min": 0.01, "med": 0.01, "max": 0.01}}'::jsonb),
('Gordura protegida (sabão de cálcio)', 'concentrado', 97, 0.0, 180, 0, 84.0, 9.0, 0.0, 0.0, 0.0, 0.0, 0.0, null, null, null, null, null, null, '{"ms": {"min": 91.18, "med": 97, "max": 100}, "pb": {"min": 0, "med": 0, "max": 0}, "ndt": {"min": 165.6, "med": 180, "max": 95}, "fdn": {"min": 0, "med": 0, "max": 0}, "ee": {"min": 58.8, "med": 84.0, "max": 109.2}, "ca": {"min": 5.4, "med": 9.0, "max": 12.6}, "p": {"min": 0, "med": 0, "max": 0}}'::jsonb),
('Resíduo úmido de cervejaria', 'concentrado', 25, 28.0, 70, 48, 7.0, 0.35, 0.6, 0.2, 0.1, 0.02, 0.35, null, 10, null, 40, null, 80, '{"ms": {"min": 23.5, "med": 25, "max": 26.5}, "pb": {"min": 23.8, "med": 28.0, "max": 32.2}, "ndt": {"min": 64.4, "med": 70, "max": 75.6}, "fdn": {"min": 38.4, "med": 48, "max": 57.6}, "ee": {"min": 4.9, "med": 7.0, "max": 9.1}, "ca": {"min": 0.21, "med": 0.35, "max": 0.49}, "p": {"min": 0.45, "med": 0.6, "max": 0.75}}'::jsonb),
('Bagaço de laranja úmido', 'concentrado', 20, 7.0, 78, 23, 3.0, 1.8, 0.12, 0.15, 1.0, 0.08, 0.08, null, 6, null, 7, null, 15, '{"ms": {"min": 18.8, "med": 20, "max": 21.2}, "pb": {"min": 5.95, "med": 7.0, "max": 8.05}, "ndt": {"min": 71.76, "med": 78, "max": 84.24}, "fdn": {"min": 18.4, "med": 23, "max": 27.6}, "ee": {"min": 2.1, "med": 3.0, "max": 3.9}, "ca": {"min": 1.08, "med": 1.8, "max": 2.52}, "p": {"min": 0.09, "med": 0.12, "max": 0.15}}'::jsonb),
('Resíduo de panificação', 'concentrado', 85, 13.0, 88, 5, 8.0, 0.1, 0.25, 0.08, 0.3, 0.8, 0.15, null, 4, null, 10, null, 20, '{"ms": {"min": 79.9, "med": 85, "max": 90.1}, "pb": {"min": 11.05, "med": 13.0, "max": 14.95}, "ndt": {"min": 80.96, "med": 88, "max": 95}, "fdn": {"min": 4.0, "med": 5, "max": 6.0}, "ee": {"min": 5.6, "med": 8.0, "max": 10.4}, "ca": {"min": 0.06, "med": 0.1, "max": 0.14}, "p": {"min": 0.19, "med": 0.25, "max": 0.31}}'::jsonb),
('Soja grão integral crua', 'concentrado', 90, 38.0, 92, 15, 18.0, 0.27, 0.6, 0.25, 1.9, 0.01, 0.3, null, 16, null, 30, null, 50, '{"ms": {"min": 84.6, "med": 90, "max": 95.4}, "pb": {"min": 32.3, "med": 38.0, "max": 43.7}, "ndt": {"min": 84.64, "med": 92, "max": 95}, "fdn": {"min": 12.0, "med": 15, "max": 18.0}, "ee": {"min": 12.6, "med": 18.0, "max": 23.4}, "ca": {"min": 0.16, "med": 0.27, "max": 0.38}, "p": {"min": 0.45, "med": 0.6, "max": 0.75}}'::jsonb),
('Soja grão tostada', 'concentrado', 90, 37.0, 92, 15, 18.0, 0.27, 0.6, 0.25, 1.9, 0.01, 0.3, null, 16, null, 30, null, 50, '{"ms": {"min": 84.6, "med": 90, "max": 95.4}, "pb": {"min": 31.45, "med": 37.0, "max": 42.55}, "ndt": {"min": 84.64, "med": 92, "max": 95}, "fdn": {"min": 12.0, "med": 15, "max": 18.0}, "ee": {"min": 12.6, "med": 18.0, "max": 23.4}, "ca": {"min": 0.16, "med": 0.27, "max": 0.38}, "p": {"min": 0.45, "med": 0.6, "max": 0.75}}'::jsonb),
('Farelo de algodão 28%', 'concentrado', 90, 28.0, 60, 42, 2.0, 0.2, 1.0, 0.5, 1.5, 0.05, 0.35, null, 15, null, 20, null, 60, '{"ms": {"min": 84.6, "med": 90, "max": 95.4}, "pb": {"min": 23.8, "med": 28.0, "max": 32.2}, "ndt": {"min": 55.2, "med": 60, "max": 64.8}, "fdn": {"min": 33.6, "med": 42, "max": 50.4}, "ee": {"min": 1.4, "med": 2.0, "max": 2.6}, "ca": {"min": 0.12, "med": 0.2, "max": 0.28}, "p": {"min": 0.75, "med": 1.0, "max": 1.25}}'::jsonb),
('Torta de algodão', 'concentrado', 92, 30.0, 70, 38, 8.0, 0.2, 1.0, 0.5, 1.5, 0.05, 0.35, null, 15, null, 20, null, 60, '{"ms": {"min": 86.48, "med": 92, "max": 97.52}, "pb": {"min": 25.5, "med": 30.0, "max": 34.5}, "ndt": {"min": 64.4, "med": 70, "max": 75.6}, "fdn": {"min": 30.4, "med": 38, "max": 45.6}, "ee": {"min": 5.6, "med": 8.0, "max": 10.4}, "ca": {"min": 0.12, "med": 0.2, "max": 0.28}, "p": {"min": 0.75, "med": 1.0, "max": 1.25}}'::jsonb),
('Farelo de girassol', 'concentrado', 90, 32.0, 60, 40, 2.0, 0.4, 1.0, 0.7, 1.4, 0.03, 0.35, null, 30, null, 35, null, 90, '{"ms": {"min": 84.6, "med": 90, "max": 95.4}, "pb": {"min": 27.2, "med": 32.0, "max": 36.8}, "ndt": {"min": 55.2, "med": 60, "max": 64.8}, "fdn": {"min": 32.0, "med": 40, "max": 48.0}, "ee": {"min": 1.4, "med": 2.0, "max": 2.6}, "ca": {"min": 0.24, "med": 0.4, "max": 0.56}, "p": {"min": 0.75, "med": 1.0, "max": 1.25}}'::jsonb),
('Torta de girassol', 'concentrado', 92, 28.0, 70, 38, 10.0, 0.4, 1.0, 0.7, 1.4, 0.03, 0.35, null, 30, null, 35, null, 90, '{"ms": {"min": 86.48, "med": 92, "max": 97.52}, "pb": {"min": 23.8, "med": 28.0, "max": 32.2}, "ndt": {"min": 64.4, "med": 70, "max": 75.6}, "fdn": {"min": 30.4, "med": 38, "max": 45.6}, "ee": {"min": 7.0, "med": 10.0, "max": 13.0}, "ca": {"min": 0.24, "med": 0.4, "max": 0.56}, "p": {"min": 0.75, "med": 1.0, "max": 1.25}}'::jsonb),
('Farelo de amendoim', 'concentrado', 90, 50.0, 77, 20, 2.0, 0.3, 0.65, 0.3, 1.3, 0.05, 0.3, null, 15, null, 30, null, 40, '{"ms": {"min": 84.6, "med": 90, "max": 95.4}, "pb": {"min": 42.5, "med": 50.0, "max": 57.5}, "ndt": {"min": 70.84, "med": 77, "max": 83.16}, "fdn": {"min": 16.0, "med": 20, "max": 24.0}, "ee": {"min": 1.4, "med": 2.0, "max": 2.6}, "ca": {"min": 0.18, "med": 0.3, "max": 0.42}, "p": {"min": 0.49, "med": 0.65, "max": 0.81}}'::jsonb),
('Farelo de canola', 'concentrado', 90, 38.0, 72, 30, 3.5, 0.75, 1.15, 0.55, 1.4, 0.1, 0.7, null, 7, null, 55, null, 70, '{"ms": {"min": 84.6, "med": 90, "max": 95.4}, "pb": {"min": 32.3, "med": 38.0, "max": 43.7}, "ndt": {"min": 66.24, "med": 72, "max": 77.76}, "fdn": {"min": 24.0, "med": 30, "max": 36.0}, "ee": {"min": 2.45, "med": 3.5, "max": 4.55}, "ca": {"min": 0.45, "med": 0.75, "max": 1.05}, "p": {"min": 0.86, "med": 1.15, "max": 1.44}}'::jsonb),
('DDGS de milho (alto teor de gordura)', 'concentrado', 90, 28.0, 85, 35, 10.0, 0.05, 0.85, 0.35, 1.0, 0.2, 0.7, null, 6, null, 15, null, 60, '{"ms": {"min": 84.6, "med": 90, "max": 95.4}, "pb": {"min": 23.8, "med": 28.0, "max": 32.2}, "ndt": {"min": 78.2, "med": 85, "max": 91.8}, "fdn": {"min": 28.0, "med": 35, "max": 42.0}, "ee": {"min": 7.0, "med": 10.0, "max": 13.0}, "ca": {"min": 0.03, "med": 0.05, "max": 0.07}, "p": {"min": 0.64, "med": 0.85, "max": 1.06}}'::jsonb),
('WDG de milho (úmido)', 'concentrado', 35, 30.0, 85, 35, 9.0, 0.05, 0.85, 0.35, 1.0, 0.2, 0.7, null, 6, null, 15, null, 60, '{"ms": {"min": 32.9, "med": 35, "max": 37.1}, "pb": {"min": 25.5, "med": 30.0, "max": 34.5}, "ndt": {"min": 78.2, "med": 85, "max": 91.8}, "fdn": {"min": 28.0, "med": 35, "max": 42.0}, "ee": {"min": 6.3, "med": 9.0, "max": 11.7}, "ca": {"min": 0.03, "med": 0.05, "max": 0.07}, "p": {"min": 0.64, "med": 0.85, "max": 1.06}}'::jsonb),
('Farelo de glúten de milho 60', 'concentrado', 90, 62.0, 86, 8, 2.5, 0.05, 0.5, 0.08, 0.35, 0.1, 0.8, null, 30, null, 8, null, 35, '{"ms": {"min": 84.6, "med": 90, "max": 95.4}, "pb": {"min": 52.7, "med": 62.0, "max": 71.3}, "ndt": {"min": 79.12, "med": 86, "max": 92.88}, "fdn": {"min": 6.4, "med": 8, "max": 9.6}, "ee": {"min": 1.75, "med": 2.5, "max": 3.25}, "ca": {"min": 0.03, "med": 0.05, "max": 0.07}, "p": {"min": 0.38, "med": 0.5, "max": 0.62}}'::jsonb),
('Levedura seca de cana', 'concentrado', 90, 32.0, 72, 3, 1.5, 0.8, 0.9, 0.25, 1.8, 0.1, 0.4, null, 15, null, 20, null, 60, '{"ms": {"min": 84.6, "med": 90, "max": 95.4}, "pb": {"min": 27.2, "med": 32.0, "max": 36.8}, "ndt": {"min": 66.24, "med": 72, "max": 77.76}, "fdn": {"min": 2.4, "med": 3, "max": 3.6}, "ee": {"min": 1.05, "med": 1.5, "max": 1.95}, "ca": {"min": 0.48, "med": 0.8, "max": 1.12}, "p": {"min": 0.68, "med": 0.9, "max": 1.12}}'::jsonb),
('Sulfato de amônio', 'aditivo', 99, 131.0, 0, 0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 24.0, null, null, null, null, null, null, '{}'::jsonb),
('Calcário calcítico', 'mineral', 99, 0.0, 0, 0, 0.0, 37.0, 0.0, 1.0, 0.0, 0.0, 0.0, null, null, null, null, null, null, '{}'::jsonb),
('Fosfato bicálcico', 'mineral', 99, 0.0, 0, 0, 0.0, 23.0, 18.0, 0.6, 0.0, 0.0, 0.0, null, null, null, null, null, null, '{}'::jsonb),
('Sal comum (cloreto de sódio)', 'mineral', 99, 0.0, 0, 0, 0.0, 0.0, 0.0, 0.0, 0.0, 39.0, 0.0, null, null, null, null, null, null, '{}'::jsonb),
('Bicarbonato de sódio', 'mineral', 99, 0.0, 0, 0, 0.0, 0.0, 0.0, 0.0, 0.0, 27.0, 0.0, null, null, null, null, null, null, '{}'::jsonb),
('Óxido de magnésio', 'mineral', 99, 0.0, 0, 0, 0.0, 3.0, 0.0, 54.0, 0.0, 0.0, 0.0, null, null, null, null, null, null, '{}'::jsonb),
('Cloreto de potássio', 'mineral', 99, 0.0, 0, 0, 0.0, 0.0, 0.0, 0.0, 50.0, 1.0, 0.0, null, null, null, null, null, null, '{}'::jsonb),
('Núcleo mineral para confinamento (referência – troque pelo rótulo)', 'mineral', 99, 0, 0, 0, 0, 18.0, 6.0, 1.0, null, 10.0, 2.0, 40, 1000, 60, 1200, 15, 3000, '{}'::jsonb),
('Sal mineral para pasto 80 g P (referência – troque pelo rótulo)', 'mineral', 99, 0, 0, 0, 0, 14.0, 8.0, 0.5, null, 13.0, 1.5, 60, 1000, 60, 1000, 18, 3500, '{}'::jsonb)
) as v(nome, tipo, ms, pb, ndt, fdn, ee, ca, p, mg, k, na, s, co, cu, iodo, mn, se, zn, faixas)
where not exists (select 1 from public.alimentos a where lower(a.nome) = lower(v.nome));

-- composição completa (EE e minerais) também para os alimentos de tabela que já existiam com o mesmo nome
update public.alimentos set ee = coalesce(ee, 4.0), ca = coalesce(ca, 0.03), p = coalesce(p, 0.28), mg = coalesce(mg, 0.11), k = coalesce(k, 0.4), na = coalesce(na, 0.01), s = coalesce(s, 0.11), cu = coalesce(cu, 3), zn = coalesce(zn, 20), mn = coalesce(mn, 7) where nome = 'Milho grão moído' and fonte = 'tabela' and origem is distinct from 'base';
update public.alimentos set ee = coalesce(ee, 3.0), ca = coalesce(ca, 0.04), p = coalesce(p, 0.32), mg = coalesce(mg, 0.15), k = coalesce(k, 0.4), na = coalesce(na, 0.01), s = coalesce(s, 0.13), cu = coalesce(cu, 4), zn = coalesce(zn, 18), mn = coalesce(mn, 15) where nome = 'Sorgo grão moído' and fonte = 'tabela' and origem is distinct from 'base';
update public.alimentos set ee = coalesce(ee, 1.8), ca = coalesce(ca, 0.35), p = coalesce(p, 0.7), mg = coalesce(mg, 0.3), k = coalesce(k, 2.3), na = coalesce(na, 0.03), s = coalesce(s, 0.42), cu = coalesce(cu, 18), zn = coalesce(zn, 55), mn = coalesce(mn, 40) where nome = 'Farelo de soja' and fonte = 'tabela' and origem is distinct from 'base';
update public.alimentos set ee = coalesce(ee, 2.0), ca = coalesce(ca, 0.2), p = coalesce(p, 1.1), mg = coalesce(mg, 0.55), k = coalesce(k, 1.6), na = coalesce(na, 0.05), s = coalesce(s, 0.4), cu = coalesce(cu, 15), zn = coalesce(zn, 65), mn = coalesce(mn, 22) where nome = 'Farelo de algodão' and fonte = 'tabela' and origem is distinct from 'base';
update public.alimentos set ee = coalesce(ee, 3.0), ca = coalesce(ca, 1.8), p = coalesce(p, 0.12), mg = coalesce(mg, 0.15), k = coalesce(k, 1.0), na = coalesce(na, 0.08), s = coalesce(s, 0.08), cu = coalesce(cu, 6), zn = coalesce(zn, 15), mn = coalesce(mn, 7) where nome = 'Polpa cítrica' and fonte = 'tabela' and origem is distinct from 'base';
update public.alimentos set ee = coalesce(ee, 19.0), ca = coalesce(ca, 0.15), p = coalesce(p, 0.6), mg = coalesce(mg, 0.35), k = coalesce(k, 1.2), na = coalesce(na, 0.02), s = coalesce(s, 0.25), cu = coalesce(cu, 8), zn = coalesce(zn, 35), mn = coalesce(mn, 12) where nome = 'Caroço de algodão' and fonte = 'tabela' and origem is distinct from 'base';
update public.alimentos set ee = coalesce(ee, 2.0), ca = coalesce(ca, 0.55), p = coalesce(p, 0.17), mg = coalesce(mg, 0.25), k = coalesce(k, 1.4), na = coalesce(na, 0.02), s = coalesce(s, 0.12), cu = coalesce(cu, 12), zn = coalesce(zn, 40), mn = coalesce(mn, 20) where nome = 'Casca de soja' and fonte = 'tabela' and origem is distinct from 'base';
update public.alimentos set ee = coalesce(ee, 4.0), ca = coalesce(ca, 0.13), p = coalesce(p, 1.1), mg = coalesce(mg, 0.6), k = coalesce(k, 1.4), na = coalesce(na, 0.05), s = coalesce(s, 0.22), cu = coalesce(cu, 12), zn = coalesce(zn, 110), mn = coalesce(mn, 120) where nome = 'Farelo de trigo' and fonte = 'tabela' and origem is distinct from 'base';
update public.alimentos set ee = coalesce(ee, 9.0), ca = coalesce(ca, 0.05), p = coalesce(p, 0.85), mg = coalesce(mg, 0.35), k = coalesce(k, 1.0), na = coalesce(na, 0.2), s = coalesce(s, 0.7), cu = coalesce(cu, 6), zn = coalesce(zn, 60), mn = coalesce(mn, 15) where nome = 'DDG de milho' and fonte = 'tabela' and origem is distinct from 'base';
update public.alimentos set ee = coalesce(ee, 2.9), ca = coalesce(ca, 0.25), p = coalesce(p, 0.2), mg = coalesce(mg, 0.17), k = coalesce(k, 1.1), na = coalesce(na, 0.01), s = coalesce(s, 0.12), cu = coalesce(cu, 6), zn = coalesce(zn, 25), mn = coalesce(mn, 30) where nome = 'Silagem de milho' and fonte = 'tabela' and origem is distinct from 'base';
update public.alimentos set ee = coalesce(ee, 2.5), ca = coalesce(ca, 0.3), p = coalesce(p, 0.18), mg = coalesce(mg, 0.2), k = coalesce(k, 1.3), na = coalesce(na, 0.01), s = coalesce(s, 0.1), cu = coalesce(cu, 6), zn = coalesce(zn, 25), mn = coalesce(mn, 40) where nome = 'Silagem de sorgo' and fonte = 'tabela' and origem is distinct from 'base';
update public.alimentos set ee = coalesce(ee, 2.0), ca = coalesce(ca, 0.4), p = coalesce(p, 0.22), mg = coalesce(mg, 0.25), k = coalesce(k, 1.6), na = coalesce(na, 0.03), s = coalesce(s, 0.22), cu = coalesce(cu, 7), zn = coalesce(zn, 28), mn = coalesce(mn, 80) where nome = 'Feno de tifton' and fonte = 'tabela' and origem is distinct from 'base';
update public.alimentos set ee = coalesce(ee, 1.5), ca = coalesce(ca, 0.25), p = coalesce(p, 0.08), mg = coalesce(mg, 0.15), k = coalesce(k, 0.9), na = coalesce(na, 0.01), s = coalesce(s, 0.08), cu = coalesce(cu, 4), zn = coalesce(zn, 20), mn = coalesce(mn, 50) where nome = 'Cana-de-açúcar picada' and fonte = 'tabela' and origem is distinct from 'base';
update public.alimentos set ee = coalesce(ee, 2.0), ca = coalesce(ca, 0.35), p = coalesce(p, 0.2), mg = coalesce(mg, 0.2), k = coalesce(k, 1.8), na = coalesce(na, 0.02), s = coalesce(s, 0.15), cu = coalesce(cu, 6), zn = coalesce(zn, 30), mn = coalesce(mn, 70) where nome = 'Capim-elefante picado' and fonte = 'tabela' and origem is distinct from 'base';
update public.alimentos set ee = coalesce(ee, 2.0), ca = coalesce(ca, 0.4), p = coalesce(p, 0.2), mg = coalesce(mg, 0.25), k = coalesce(k, 1.6), na = coalesce(na, 0.02), s = coalesce(s, 0.15), cu = coalesce(cu, 7), zn = coalesce(zn, 30), mn = coalesce(mn, 90) where nome = 'Pasto de braquiária (águas)' and fonte = 'tabela' and origem is distinct from 'base';
update public.alimentos set ee = coalesce(ee, 0), ca = coalesce(ca, 0), p = coalesce(p, 0), mg = coalesce(mg, 0), k = coalesce(k, 0), na = coalesce(na, 0), s = coalesce(s, 0), cu = coalesce(cu, null), zn = coalesce(zn, null), mn = coalesce(mn, null) where nome = 'Ureia pecuária' and fonte = 'tabela' and origem is distinct from 'base';

notify pgrst, 'reload schema';

select 'V221 ok | alimentos: ' || (select count(*) from public.alimentos) || ' (base: ' || (select count(*) from public.alimentos where origem = 'base') || ')'
    || ' | dietas: ' || (select count(*) from public.dietas) as conferencia;
