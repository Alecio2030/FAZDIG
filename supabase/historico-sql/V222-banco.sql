-- Fazenda Digital V222 · Rótulo completo (fibras, NNP, cromo, vitaminas e aditivos), modo de uso do fabricante
-- e adaptação do gado à dieta (escada de fases que sai sozinha no trato).
-- Não apaga nada; pode rodar mais de uma vez.

-- =====================================================================================
-- 1. Alimentos: novos nutrientes e modo de uso
-- =====================================================================================
alter table public.alimentos
  add column if not exists fda numeric,
  add column if not exists fb numeric,
  add column if not exists mm numeric,
  add column if not exists nnp numeric,
  add column if not exists cr numeric,
  add column if not exists fe numeric,
  add column if not exists fluor numeric,
  add column if not exists vit_a numeric,
  add column if not exists vit_d numeric,
  add column if not exists vit_e numeric,
  add column if not exists monensina numeric,
  add column if not exists lasalocida numeric,
  add column if not exists virginiamicina numeric,
  add column if not exists levedura numeric,
  add column if not exists mos numeric,
  add column if not exists betaglucana numeric,
  add column if not exists uso jsonb;

comment on column public.alimentos.nnp is 'NNP em equivalente proteico, % da MS (ureia pura ≈ 281)';
comment on column public.alimentos.vit_a is 'UI por kg de MS';
comment on column public.alimentos.levedura is 'UFC por kg de MS';
comment on column public.alimentos.uso is 'Modo de uso do fabricante: mistura, consumo, dose e adaptação';

/** Recalcula a composição de uma mistura feita na fazenda pela receita (pesos pela MS de cada componente). */
create or replace function public.recalcular_mistura(p_id uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
declare
  cols text[] := array['pb','ndt','fdn','ee','fda','fb','mm','nnp','ca','p','mg','k','na','s','co','cu','iodo','mn','se','zn','cr','fe','fluor',
                       'vit_a','vit_d','vit_e','monensina','lasalocida','virginiamicina','levedura','mos','betaglucana'];
  c text; v_tot numeric; v_kgms numeric; v_val numeric;
begin
  select sum(perc_mn) into v_tot from alimento_receita where alimento_id = p_id;
  if coalesce(v_tot, 0) <= 0 then return; end if;
  select sum(r.perc_mn / v_tot * a.ms / 100) into v_kgms
    from alimento_receita r join alimentos a on a.id = r.componente_id where r.alimento_id = p_id;
  if coalesce(v_kgms, 0) <= 0 then return; end if;
  update alimentos set ms = round(v_kgms * 100, 2) where id = p_id;
  foreach c in array cols loop
    execute format(
      'select case when count(a.%1$I) = 0 then null else round(sum(r.perc_mn / $2 * a.ms / 100 * coalesce(a.%1$I, 0)) / $3, 3) end
         from alimento_receita r join alimentos a on a.id = r.componente_id where r.alimento_id = $1', c)
      into v_val using p_id, v_tot, v_kgms;
    if c in ('pb', 'ndt', 'fdn') then v_val := coalesce(v_val, 0); end if;
    execute format('update alimentos set %I = $1 where id = $2', c) using v_val, p_id;
  end loop;
end $$;
grant execute on function public.recalcular_mistura(uuid) to authenticated;

-- quando um componente muda (ex.: o rótulo novo do núcleo), as misturas que o usam se refazem sozinhas
create or replace function public.tg_alimento_misturas()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare m record;
begin
  if new.modo_cadastro = 'mistura' then return new; end if;
  for m in select distinct alimento_id from alimento_receita where componente_id = new.id loop
    perform public.recalcular_mistura(m.alimento_id);
  end loop;
  return new;
end $$;
drop trigger if exists alimento_misturas on public.alimentos;
create trigger alimento_misturas after update on public.alimentos
  for each row when (pg_trigger_depth() < 1) execute function public.tg_alimento_misturas();

-- =====================================================================================
-- 2. Dieta: plano de adaptação
-- =====================================================================================
alter table public.dietas add column if not exists adaptacao jsonb;
alter table public.fornecimentos
  add column if not exists adaptacao_dia int,
  add column if not exists adaptacao_fase int,
  add column if not exists adaptacao_texto text;

create or replace function public.salvar_dieta(p jsonb)
returns json language plpgsql set search_path to 'public' as $$
declare v_id uuid; v_num int; it jsonb; i int := 0;
begin
  if p->>'id' is null then
    insert into public.dietas (fazenda_id, data, aptidao, lote_id, descricao, cabecas, pv, ecc, gmd, leite_l, gordura, del,
      genetica_tipo, cms_perc_pv, cms_kg, meta_pb, meta_ndt, meta_fdn_min, observacoes, tratos_dia, fornecimento_auto, fornecer_desde,
      modo_formulacao, sexo, grupo_genetico, idade_meses, metas_nutri, acompanhar_peso, preco_tipo, preco_kg_informado, adaptacao)
    values ((p->>'fazenda_id')::uuid, (p->>'data')::date, p->>'aptidao', nullif(p->>'lote_id','')::uuid, nullif(trim(p->>'descricao'),''),
      coalesce((p->>'cabecas')::int,0), (p->>'pv')::numeric, (p->>'ecc')::smallint, (p->>'gmd')::numeric, (p->>'leite_l')::numeric,
      (p->>'gordura')::numeric, (p->>'del')::int, p->>'genetica_tipo', (p->>'cms_perc_pv')::numeric, (p->>'cms_kg')::numeric,
      (p->>'meta_pb')::numeric, (p->>'meta_ndt')::numeric, (p->>'meta_fdn_min')::numeric, nullif(trim(p->>'observacoes'),''),
      nullif(p->>'tratos_dia','')::smallint, coalesce((p->>'fornecimento_auto')::boolean, false), nullif(p->>'fornecer_desde','')::date,
      nullif(p->>'modo_formulacao',''), nullif(p->>'sexo',''), nullif(p->>'grupo_genetico',''), nullif(p->>'idade_meses','')::int,
      p->'metas_nutri', coalesce((p->>'acompanhar_peso')::boolean, true), coalesce(nullif(p->>'preco_tipo',''), 'medio'),
      nullif(p->>'preco_kg_informado','')::numeric, p->'adaptacao')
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
      preco_kg_informado = nullif(p->>'preco_kg_informado','')::numeric, adaptacao = p->'adaptacao'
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

/**
 * Itens do trato pela dieta.
 * Fora da adaptação: kg/cab × cabeças × fator do peso × fator do cocho (como na V221).
 * V222 — na adaptação (dia 1 = 1º dia do lote nesta dieta): o concentrado (tudo o que não é volumoso) e o volumoso
 * vêm do % do peso vivo da fase, divididos entre os insumos de cada grupo na proporção da dieta final;
 * o volumoso pode ser o da dieta, outro alimento (vai no trato) ou o pasto (não vai). A leitura de cocho continua valendo.
 * A mistura feita na fazenda sai pelos componentes.
 */
create or replace function public.montar_itens_trato(p_fornecimento uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
declare f fornecimentos%rowtype; d dietas%rowtype; it record; c record; v_fat numeric;
  v_ad jsonb; v_fase jsonb; v_nfase int; v_dia int; v_peso numeric;
  v_conc_mn numeric; v_conc_ms numeric; v_vol_mn numeric; v_vol_ms numeric;
  v_fc numeric := null; v_fv numeric := null; v_alvo numeric; v_kg numeric; v_vol record; v_ult int;
begin
  select * into f from fornecimentos where id = p_fornecimento;
  select * into d from dietas where id = f.dieta_id;
  v_fat := coalesce(f.fator_peso, 1) * coalesce(f.fator_cocho, 1);
  v_ad := d.adaptacao;

  -- fase da adaptação do dia
  if coalesce((v_ad->>'ativo')::boolean, false) and jsonb_array_length(coalesce(v_ad->'fases', '[]'::jsonb)) > 0 then
    v_dia := f.data - coalesce(d.fornecer_desde, d.data) + 1;
    select x.value, x.ordinality::int into v_fase, v_nfase
      from jsonb_array_elements(v_ad->'fases') with ordinality x
     where (x.value->>'ate')::int >= v_dia
     order by (x.value->>'ate')::int limit 1;
    select max((x->>'ate')::int) into v_ult from jsonb_array_elements(v_ad->'fases') x;
  end if;

  if v_fase is not null and v_dia >= 1 then
    v_peso := coalesce(f.peso_medio, d.pv);
    select coalesce(sum(kg_mn) filter (where tipo <> 'volumoso'), 0), coalesce(sum(kg_mn * ms / 100) filter (where tipo <> 'volumoso'), 0),
           coalesce(sum(kg_mn) filter (where tipo = 'volumoso'), 0), coalesce(sum(kg_mn * ms / 100) filter (where tipo = 'volumoso'), 0)
      into v_conc_mn, v_conc_ms, v_vol_mn, v_vol_ms
      from dieta_itens where dieta_id = d.id and kg_mn > 0;
    if v_peso > 0 then
      -- concentrado: % do PV como vai no cocho ou na MS
      v_alvo := coalesce((v_fase->>'conc')::numeric, 0) / 100 * v_peso;
      if v_ad->>'baseConc' = 'ms' then v_alvo := case when v_conc_ms > 0 then v_alvo / (v_conc_ms / v_conc_mn) else 0 end; end if;
      v_fc := case when v_conc_mn > 0 then v_alvo / v_conc_mn else 0 end;
      -- volumoso da própria dieta
      if coalesce(v_ad->>'volumoso', 'dieta') = 'dieta' and v_vol_mn > 0 then
        v_alvo := coalesce((v_fase->>'vol')::numeric, 0) / 100 * v_peso;
        if coalesce(v_ad->>'baseVol', 'ms') = 'ms' then v_alvo := v_alvo / (v_vol_ms / v_vol_mn); end if;
        v_fv := v_alvo / v_vol_mn;
      end if;
      update fornecimentos set adaptacao_dia = v_dia, adaptacao_fase = v_nfase,
             adaptacao_texto = 'dia ' || v_dia || ' de ' || v_ult || ' (fase ' || v_nfase || ': concentrado '
               || replace(to_char((v_fase->>'conc')::numeric, 'FM990.00'), '.', ',') || '% do PV'
               || case when coalesce((v_fase->>'vol')::numeric, 0) > 0 and coalesce(v_ad->>'volumoso', 'dieta') <> 'pasto'
                       then ' + volumoso ' || replace(to_char((v_fase->>'vol')::numeric, 'FM990.00'), '.', ',') || '%' else '' end || ')'
       where id = f.id;
    end if;
  else
    update fornecimentos set adaptacao_dia = null, adaptacao_fase = null, adaptacao_texto = null where id = f.id;
  end if;

  for it in select di.ordem, di.alimento_id, di.nome, di.kg_mn, di.tipo, a.insumo_id,
                   exists (select 1 from alimento_receita r where r.alimento_id = di.alimento_id) as mistura
            from dieta_itens di left join alimentos a on a.id = di.alimento_id
            where di.dieta_id = f.dieta_id and di.kg_mn > 0 order by di.ordem loop
    -- kg do item no dia para o lote
    if v_fc is not null then
      v_kg := it.kg_mn * (case when it.tipo = 'volumoso' then coalesce(v_fv, 1) else v_fc end) * f.cabecas * coalesce(f.fator_cocho, 1);
    else
      v_kg := it.kg_mn * f.cabecas * v_fat;
    end if;
    if it.mistura then
      for c in select r.ordem, r.perc_mn, a.id, a.nome, a.insumo_id
               from alimento_receita r join alimentos a on a.id = r.componente_id
               where r.alimento_id = it.alimento_id order by r.ordem loop
        insert into fornecimento_itens (fornecimento_id, fazenda_id, ordem, alimento_id, insumo_id, nome, kg_previsto, kg_servido, mistura, mistura_alimento_id)
        values (f.id, f.fazenda_id, it.ordem * 100 + c.ordem, c.id, c.insumo_id, c.nome,
                round(v_kg * c.perc_mn / 100, 2), round(v_kg * c.perc_mn / 100, 2), it.nome, it.alimento_id);
      end loop;
    else
      insert into fornecimento_itens (fornecimento_id, fazenda_id, ordem, alimento_id, insumo_id, nome, kg_previsto, kg_servido)
      values (f.id, f.fazenda_id, it.ordem * 100, it.alimento_id, it.insumo_id, it.nome, round(v_kg, 2), round(v_kg, 2));
    end if;
  end loop;

  -- volumoso da adaptação que não é da dieta (ex.: feno ou silagem na entrada de uma dieta de grão inteiro)
  if v_fc is not null and v_ad->>'volumoso' = 'alimento' and coalesce((v_fase->>'vol')::numeric, 0) > 0 and nullif(v_ad->>'volumosoId', '') is not null then
    select id, nome, ms, insumo_id into v_vol from alimentos where id = (v_ad->>'volumosoId')::uuid;
    if v_vol.id is not null and v_vol.ms > 0 then
      v_alvo := (v_fase->>'vol')::numeric / 100 * v_peso;
      if coalesce(v_ad->>'baseVol', 'ms') = 'ms' then v_alvo := v_alvo / (v_vol.ms / 100); end if;
      v_kg := v_alvo * f.cabecas * coalesce(f.fator_cocho, 1);
      insert into fornecimento_itens (fornecimento_id, fazenda_id, ordem, alimento_id, insumo_id, nome, kg_previsto, kg_servido)
      values (f.id, f.fazenda_id, 32000, v_vol.id, v_vol.insumo_id, v_vol.nome || ' (adaptação)', round(v_kg, 2), round(v_kg, 2));
    end if;
  end if;
end $$;

-- =====================================================================================
-- 3. Base de referência: NNP da ureia e insumos que faltavam (rótulos e aditivos)
-- =====================================================================================
update public.alimentos set nnp = pb where nnp is null and lower(nome) in ('ureia pecuária', 'ureia', 'ureia pecuaria');
update public.alimentos set nnp = pb where nnp is null and lower(nome) = 'sulfato de amônio';

insert into public.alimentos (nome, tipo, ms, pb, ndt, fdn, ee, fda, mm, nnp, ca, p, mg, k, na, s, co, cu, iodo, mn, se, zn, cr,
  vit_a, vit_d, vit_e, monensina, levedura, faixas, fonte, origem, ativo, uso)
select v.nome, v.tipo, v.ms, v.pb, v.ndt, v.fdn, v.ee, v.fda, v.mm, v.nnp, v.ca, v.p, v.mg, v.k, v.na, v.s, v.co, v.cu, v.iodo, v.mn, v.se, v.zn, v.cr,
  v.vit_a, v.vit_d, v.vit_e, v.monensina, v.levedura, '{}'::jsonb, 'tabela', 'base', true, v.uso
from (values
('Sorgo grão inteiro', 'concentrado', 88, 9.5, 76, 12, 3.0, 6, 1.8, null::numeric, 0.04, 0.32, 0.15, 0.4, 0.01, 0.13, null::numeric, 4, null::numeric, 15, null::numeric, 18, null::numeric,
  null::numeric, null::numeric, null::numeric, null::numeric, null::numeric, null::jsonb),
('Milho grão quebrado (quirera de milho)', 'concentrado', 88, 9.0, 84, 11, 4.0, 3.5, 1.4, null, 0.03, 0.28, 0.11, 0.4, 0.01, 0.11, null, 3, null, 7, null, 20, null,
  null, null, null, null, null, null),
('Núcleo proteico para grão inteiro (referência – troque pelo rótulo)', 'concentrado', 88, 40, 52, 18, 2.3, 11.4, 22.7, 17.6, 4.5, 0.9, 0.7, 2.0, 1.1, 1.0, 2.4, 80, 5, 90, 1.0, 240, 3.5,
  16800, 2100, 90, 225, 4000000000, '{"misturaPerc": 15, "misturaComNome": "Milho grão inteiro", "consumoPvMin": 1.8, "consumoPvMax": 2.2, "texto": "Referência dos núcleos de grão inteiro: troque pelos valores do rótulo do seu produto.", "adaptacao": {"ativo": true, "modelo": "sem_volumoso", "baseConc": "mn", "baseVol": "ms", "volumoso": "alimento", "fases": [{"ate": 4, "conc": 1.2, "vol": 1.0}, {"ate": 8, "conc": 1.4, "vol": 0.8}, {"ate": 12, "conc": 1.6, "vol": 0.6}, {"ate": 15, "conc": 1.8, "vol": 0.2}]}}'::jsonb),
('Sal proteinado de seca (referência – troque pelo rótulo)', 'concentrado', 92, 45, 50, 10, 1.5, 6, 35, 25, 6, 1.5, 0.5, 0.5, 8, 1.5, 10, 300, 15, 300, 4, 1000, null,
  null, null, null, null, null, '{"dosePvMin": 0.1, "dosePvMax": 0.2, "texto": "Suplemento de pasto na seca: dose usual de 1 a 2 g por kg de peso vivo. Troque pelos valores do rótulo."}'::jsonb),
('Suplemento proteico-energético (referência – troque pelo rótulo)', 'concentrado', 90, 25, 68, 18, 3, 8, 12, 8, 2, 0.8, 0.3, 0.8, 2, 0.6, 5, 150, 8, 150, 2, 500, null,
  null, null, null, null, null, '{"dosePvMin": 0.3, "dosePvMax": 0.5, "texto": "Semiconfinamento/terminação a pasto: 0,3% a 0,5% do peso vivo. Troque pelos valores do rótulo."}'::jsonb),
('Ração de terminação 18% (referência – troque pelo rótulo)', 'concentrado', 88, 20, 75, 20, 3.5, 9, 7, 5, 1.2, 0.6, 0.3, 0.9, 0.5, 0.3, 1, 30, 1.5, 40, 0.4, 90, null,
  6000, 800, 30, 30, null, null),
('Monensina sódica premix 10% (referência)', 'aditivo', 95, 0, 0, 0, 0, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null,
  null, null, null, 105000, null, '{"doseMinG": 2, "doseMaxG": 3, "texto": "Dose usual de 200 a 300 mg de monensina por cabeça por dia (2 a 3 g do premix a 10%). Tóxica para equinos."}'::jsonb),
('Levedura viva (Saccharomyces cerevisiae, referência)', 'aditivo', 92, 40, 70, 3, 1, null, 7, null, null, null, null, null, null, null, null, null, null, null, null, null, null,
  null, null, null, null, 20000000000000, '{"doseMinG": 5, "doseMaxG": 10, "texto": "Dose usual do fabricante por cabeça por dia; confira no rótulo."}'::jsonb),
('Calcário dolomítico', 'mineral', 99, 0, 0, 0, 0, null, 99, null, 22, 0, null, null, null, null, null, null, null, null, null, null, null,
  null, null, null, null, null, null),
('Flor de enxofre', 'mineral', 99, 0, 0, 0, 0, null, 99, null, 0, 0, 0, 0, 0, 98, null, null, null, null, null, null, null,
  null, null, null, null, null, null)
) as v(nome, tipo, ms, pb, ndt, fdn, ee, fda, mm, nnp, ca, p, mg, k, na, s, co, cu, iodo, mn, se, zn, cr, vit_a, vit_d, vit_e, monensina, levedura, uso)
where not exists (select 1 from public.alimentos a where lower(a.nome) = lower(v.nome));
-- o núcleo de referência aponta para o milho grão inteiro da base
update public.alimentos n set uso = jsonb_set(n.uso, '{misturaComId}', to_jsonb(m.id::text))
  from public.alimentos m
 where n.nome = 'Núcleo proteico para grão inteiro (referência – troque pelo rótulo)' and m.nome = 'Milho grão inteiro' and m.origem = 'base'
   and n.uso->>'misturaComId' is null;
-- FDA e cinzas dos principais alimentos da base (referência média)
update public.alimentos x set fda = coalesce(x.fda, v.fda), mm = coalesce(x.mm, v.mm)
from (values ('Silagem de milho', 30, 4.5), ('Silagem de sorgo', 35, 6), ('Silagem de capim (braquiária ou panicum)', 42, 9), ('Silagem de cana-de-açúcar', 38, 4),
  ('Feno de tifton 85', 37, 7), ('Feno de braquiária', 40, 8), ('Feno de alfafa', 32, 9), ('Bagaço de cana in natura', 55, 3), ('Bagaço de cana hidrolisado', 50, 4),
  ('Milho grão inteiro', 3.5, 1.4), ('Milho grão moído', 3.5, 1.4), ('Milho floculado', 3.5, 1.4), ('Sorgo grão moído', 6, 1.8), ('Farelo de soja', 7, 7),
  ('Farelo de algodão 28%', 30, 6), ('Farelo de algodão', 22, 7), ('Caroço de algodão', 38, 4.5), ('Casca de soja', 46, 5), ('Polpa cítrica', 22, 7), ('Farelo de trigo', 13, 6),
  ('DDG de milho', 18, 5), ('DDGS de milho (alto teor de gordura)', 16, 5), ('Soja grão integral crua', 11, 5.5), ('Pasto de braquiária (águas)', 35, 9),
  ('Cana-de-açúcar picada', 30, 3), ('Capim-elefante picado', 42, 9)) as v(nome, fda, mm)
where x.nome = v.nome and x.origem = 'base';

-- =====================================================================================
-- 4. Conferência
-- =====================================================================================
notify pgrst, 'reload schema';
select 'V222 ok | alimentos: ' || (select count(*) from public.alimentos) || ' (base: ' || (select count(*) from public.alimentos where origem = 'base') || ')'
    || ' | com modo de uso: ' || (select count(*) from public.alimentos where uso is not null) as conferencia;
