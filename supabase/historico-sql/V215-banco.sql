-- V215 · Parceria: a entrada pode usar os animais que JÁ ESTÃO no lote informado (lote aberto antes em Pecuário › Lotes),
-- sem criar animais novos (item com "existentes": true). O resto é igual à V208/V213.
-- Não apaga nem altera dados existentes; pode rodar mais de uma vez.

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

select 'V215 ok | parcerias: ' || (select count(*) from public.parcerias) as conferencia;
