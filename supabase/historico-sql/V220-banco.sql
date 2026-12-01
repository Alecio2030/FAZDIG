-- Fazenda Digital V220 (já traz o banco da V216 e da V217, que ainda não tinham sido rodados)
-- Não apaga nada; pode rodar mais de uma vez.

-- ===== V216 · acerto final da engorda pela planilha de cálculos =====
alter table public.parceria_acertos_finais
  add column if not exists perc_conversao numeric,
  add column if not exists carcaca_inicial numeric,
  add column if not exists tem_imposto boolean not null default false,
  add column if not exists imposto_perc numeric,
  add column if not exists imposto_total numeric,
  add column if not exists imposto_divisao text,
  add column if not exists resultado_fazenda numeric,
  add column if not exists resultado_parceiro numeric,
  add column if not exists dias int,
  add column if not exists imposto_pago_por text; -- V220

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
    resultado_fazenda, resultado_parceiro, dias, imposto_pago_por)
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
    nullif(a->>'imposto_pago_por', ''))
  returning id into v_ac;

  -- V216: na folha nova (versao_calculo 2), receber_fazenda / receber_parceiro já são o acerto do dinheiro (quem paga a quem),
  -- qualquer que seja quem recebeu a venda; na folha antiga, continua pela parte de quem não recebeu a venda.
  if v_v2 then
    if v_rf > 0 then v_quem_lanc := 'receber'; elsif v_rp > 0 then v_quem_lanc := 'pagar'; end if;
  elsif v_quem = 'parceiro' and v_rf > 0 then v_quem_lanc := 'receber';
  elsif v_quem = 'fazenda' and v_rp > 0 then v_quem_lanc := 'pagar';
  end if;
  if v_quem_lanc = 'receber' then
    insert into lancamentos (fazenda_id, tipo, pessoa_id, descricao, conta_contabil_id, valor, data_emissao, data_vencimento, vencimento_original,
      situacao, parcela, total_parcelas, parceria_id, created_by)
    values (v_faz, 'receber', r.pessoa_id, 'Parceria nº ' || r.numero || ' – acerto final da engorda (' || v_n || ' cab.)',
      conta_do_tipo('parceria_rendimento', v_faz), v_rf, v_data, v_venc, v_venc, 'aberto', 1, 1, r.id, auth.uid())
    returning id into v_lanc;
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
    'receber_fazenda', v_rf, 'receber_parceiro', v_rp, 'quem', v_quem, 'lancado', v_lanc is not null);
end $$;
grant execute on function public.acerto_final_parceria(jsonb) to authenticated;

notify pgrst, 'reload schema';


-- ===== V217 · Cadastro de manga: fertilidade pode ficar sem marcar (currais) =====
alter table public.areas alter column fertilidade drop not null;
alter table public.areas alter column fertilidade drop default;

-- ===== V217 · Parceria: quem vai pagando os custos e imposto (%) da liquidação =====
alter table public.parcerias
  add column if not exists custos_pagos_por text,
  add column if not exists tem_imposto boolean,
  add column if not exists imposto_perc numeric;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'parcerias_custos_pagos_por_chk') then
    alter table public.parcerias add constraint parcerias_custos_pagos_por_chk check (custos_pagos_por is null or custos_pagos_por in ('fazenda', 'parceiro'));
  end if;
end $$;

-- ===== V217 · Entrada por parceria: brinco de cada animal =====
create or replace function public.lancar_entrada_parceria_itens(p jsonb)
 returns json language plpgsql security definer set search_path to 'public' as $function$
declare m jsonb := p->'mov'; c jsonb := coalesce(p->'parceria', '{}'::jsonb); it jsonb; k int := 0;
  v_faz uuid := (m->>'fazenda')::uuid; v_data date := coalesce((m->>'data')::date, current_date);
  v_mod text := c->>'modalidade'; v_prev date := nullif(c->>'data_prevista', '')::date;
  v_preco numeric := nullif(c->>'preco_cab_mes', '')::numeric; v_pf numeric := nullif(c->>'perc_fazenda', '')::numeric;
  v_pp numeric := nullif(c->>'perc_parceiro', '')::numeric; v_kg numeric := coalesce(nullif(c->>'kg_arroba', '')::numeric, 30);
  v_lote json; v_lote_id uuid; v_mov json; v_movs uuid[] := '{}'; v_lotes uuid[] := '{}'; v_res jsonb := '[]';
  v_cab int := 0; v_peso numeric := 0; v_sem_peso boolean := false; v_pi numeric; v_id uuid; v_num int; v_g json; v_l uuid;
  v_qtd int; v_exist uuid[]; v_mid uuid; v_min int; v_max int;
  v_br jsonb; v_i int; v_an uuid; v_b text;
begin
  if v_faz is null or not acesso_fazenda(v_faz) then raise exception 'Você não tem acesso a esta fazenda.'; end if;
  if nullif(m->>'pessoa', '') is null then raise exception 'Informe o parceiro (dono dos animais).'; end if;
  if jsonb_array_length(coalesce(p->'itens', '[]')) = 0 then raise exception 'Informe pelo menos um item.'; end if;
  if v_data > current_date then raise exception 'A data não pode ser futura.'; end if;
  if coalesce(v_mod, '') not in ('apascentamento', 'rendimento') then raise exception 'Escolha o tipo da parceria: Engorda ou Apascentamento.'; end if;
  if v_prev is not null and v_prev <= v_data then raise exception 'A data do acerto final precisa ser depois da entrada.'; end if;
  if v_mod = 'apascentamento' then
    if v_prev is null then raise exception 'Informe a data do acerto final (o contas a receber vai até ela).'; end if;
    if coalesce(v_preco, 0) <= 0 then raise exception 'Informe o R$ por cabeça por mês.'; end if;
    v_pf := null; v_pp := null;
  else
    if v_pf is null or v_pp is null or abs(v_pf + v_pp - 100) > 0.001 then raise exception 'Ganho de peso: os %% da fazenda e do parceiro precisam somar 100%%.'; end if;
    if v_kg <= 0 then raise exception 'Informe os kg da arroba.'; end if;
    v_preco := null;
  end if;

  for it in select * from jsonb_array_elements(p->'itens') loop
    k := k + 1;
    v_pi := nullif(it->>'peso_total', '')::numeric;
    if v_mod = 'rendimento' and coalesce(v_pi, 0) <= 0 then raise exception 'Item %: na engorda, informe o peso (kg): é a base do acerto final.', k; end if;
    v_lote := null; v_lote_id := null;
    if coalesce(nullif(it->>'lote', '')::int, 0) > 0 then
      v_lote := lote_pelo_numero(v_faz, (it->>'lote')::int, nullif(it->>'sexo', ''), nullif(it->>'categoria', ''), nullif(it->>'raca', '')::uuid,
                  nullif(it->>'ferro', '')::uuid, nullif(it->>'nascimento', '')::date, coalesce((it->>'nasc_aprox')::boolean, true), v_data);
      v_lote_id := (v_lote->>'id')::uuid;
    end if;

    if coalesce((it->>'existentes')::boolean, false) then
      -- V215: os animais já estão no lote: a parceria usa esses (os que ainda não são de outra parceria)
      if v_lote_id is null then raise exception 'Item %: informe o lote dos animais que já estão na fazenda.', k; end if;
      v_qtd := coalesce(nullif(it->>'quantidade', '')::int, 0);
      if v_qtd < 1 then raise exception 'Item %: informe a quantidade.', k; end if;
      v_exist := array(select a.id from animais a
                        where a.lote_id = v_lote_id and a.situacao = 'ativo'
                          and not exists (select 1 from movimentacao_itens mi join movimentacoes mm on mm.id = mi.movimentacao_id
                                           where mi.animal_id = a.id and mm.tipo = 'entrada_parceria')
                        order by a.numero_interno limit v_qtd);
      if coalesce(array_length(v_exist, 1), 0) < v_qtd then
        raise exception 'Item %: o lote nº % tem % animais fora de parceria, e o item é de %.', k, it->>'lote', coalesce(array_length(v_exist, 1), 0), v_qtd;
      end if;
      insert into movimentacoes (fazenda_id, data, tipo, lote_destino_id, pessoa_id, documento, observacoes)
        values (v_faz, v_data, 'entrada_parceria', v_lote_id, (m->>'pessoa')::uuid, nullif(trim(m->>'documento'), ''),
                coalesce(nullif(trim(m->>'obs'), ''), 'Animais que já estavam no lote'))
        returning id into v_mid;
      insert into movimentacao_itens (fazenda_id, movimentacao_id, animal_id, quantidade, sexo, raca_id, ferro_id, peso_kg, lote_original_id)
        select v_faz, v_mid, a.id, 1, a.sexo, a.raca_id, a.ferro_id, case when v_pi is not null then round(v_pi / v_qtd, 2) end, v_lote_id
          from animais a where a.id = any (v_exist);
      select min(numero_interno), max(numero_interno) into v_min, v_max from animais where id = any (v_exist);
      v_mov := json_build_object('id', v_mid, 'cabecas', v_qtd, 'de', v_min, 'ate', v_max);
    else
      v_mov := lancar_movimentacao(json_build_object('tipo', 'entrada_parceria', 'fazenda', v_faz, 'data', v_data, 'lote_destino', v_lote_id,
        'quantidade', it->>'quantidade', 'peso_total', v_pi, 'sexo', nullif(it->>'sexo', ''), 'categoria', nullif(it->>'categoria', ''),
        'raca', nullif(it->>'raca', ''), 'ferro', nullif(it->>'ferro', ''), 'nascimento', nullif(it->>'nascimento', ''),
        'nasc_aprox', coalesce((it->>'nasc_aprox')::boolean, true), 'pessoa', m->>'pessoa', 'documento', m->>'documento', 'obs', m->>'obs'));
      -- V217: brinco de cada animal, na ordem do nº do sistema (em branco = fica só com o nº do sistema)
      v_br := coalesce(it->'brincos', '[]'::jsonb);
      if jsonb_typeof(v_br) = 'array' and jsonb_array_length(v_br) > 0 then
        v_i := 0;
        for v_an in select a.id from movimentacao_itens mi join animais a on a.id = mi.animal_id
                     where mi.movimentacao_id = (v_mov->>'id')::uuid order by a.numero_interno loop
          v_b := nullif(trim(v_br->>v_i), '');
          v_i := v_i + 1;
          if v_b is not null then
            if exists (select 1 from animais where fazenda_id = v_faz and upper(brinco) = upper(v_b) and id <> v_an) then
              raise exception 'Item %: o brinco % já existe nesta fazenda.', k, v_b;
            end if;
            update animais set brinco = v_b where id = v_an;
          end if;
        end loop;
      end if;
    end if;
    v_movs := v_movs || (v_mov->>'id')::uuid;
    if v_lote_id is not null and not v_lote_id = any (v_lotes) then v_lotes := v_lotes || v_lote_id; end if;
    v_cab := v_cab + (v_mov->>'cabecas')::int;
    if v_pi is null then v_sem_peso := true; else v_peso := v_peso + v_pi; end if;
    v_res := v_res || jsonb_build_object('mov', v_mov->>'id', 'cabecas', (v_mov->>'cabecas')::int, 'de', (v_mov->>'de')::int, 'ate', (v_mov->>'ate')::int,
      'lote', (v_lote->>'numero')::int, 'lote_novo', (v_lote->>'novo')::boolean);
  end loop;

  select coalesce(max(numero), 0) + 1 into v_num from parcerias where fazenda_id = v_faz;
  insert into parcerias (fazenda_id, numero, mov_entrada_id, lote_id, pessoa_id, modalidade, data_entrada, data_prevista, preco_cab_mes,
    cabecas_entrada, peso_entrada_kg, kg_arroba, perc_fazenda, perc_parceiro, observacoes, venda_id)
  values (v_faz, v_num, v_movs[1], v_lotes[1], (m->>'pessoa')::uuid, v_mod, v_data, v_prev, v_preco, v_cab,
    case when v_sem_peso then null else v_peso end, v_kg, v_pf, v_pp, nullif(trim(m->>'obs'), ''),
    (select id from vendas where id = nullif(c->>'venda_id', '')::uuid and fazenda_id = v_faz))
  returning id into v_id;
  update movimentacoes set parceria_id = v_id where id = any (v_movs);

  foreach v_l in array v_lotes loop
    if not exists (select 1 from animais a where a.lote_id = v_l and a.situacao = 'ativo'
                    and a.id not in (select animal_id from movimentacao_itens where movimentacao_id = any (v_movs))) then
      update lotes set proprietario = 'terceiro', pessoa_terceiro_id = (m->>'pessoa')::uuid, origem = 'parceria',
        origem_parceria = case v_mod when 'apascentamento' then 'apascentamento' else 'engorda' end
       where id = v_l;
    end if;
  end loop;

  v_g := parceria_gerar(v_id);
  return json_build_object('ids', to_json(v_movs), 'id', v_movs[1], 'cabecas', v_cab, 'itens', v_res, 'parceria', v_num,
    'titulos', (v_g->>'titulos')::int, 'total', (v_g->>'total')::numeric);
end $function$;


notify pgrst, 'reload schema';

select 'V220 ok | acertos finais: ' || (select count(*) from public.parceria_acertos_finais)
    || ' | parcerias: ' || (select count(*) from public.parcerias) as conferencia;
