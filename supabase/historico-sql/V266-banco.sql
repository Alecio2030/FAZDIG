-- =====================================================================
-- V266 · Confinamento: datas de entrada e de pesagem alteráveis, pesagem animal por animal, dono e escore no cadastro
-- Pode rodar mais de uma vez. Não apaga nem altera dados já gravados.
-- =====================================================================

-- ===== 1. Peso inicial do lote = soma dos pesos dos animais (só quando todos foram pesados naquela data e ainda não há outra pesagem) =====
create or replace function public.conf_refazer_inicial(p_lote uuid) returns boolean language plpgsql security definer set search_path to 'public' as $$
declare ini lote_pesos%rowtype; v_cab int; v_pes int; v_tot numeric;
begin
  select * into ini from lote_pesos where lote_id = p_lote and inicial;
  if not found or exists (select 1 from lote_pesos where lote_id = p_lote and not inicial) then return false; end if;
  select count(*), count(x.kg), sum(x.kg) into v_cab, v_pes, v_tot
    from animais a left join lateral (select h.peso_kg as kg from animal_pesos h where h.animal_id = a.id and h.data = ini.data order by h.created_at desc limit 1) x on true
   where a.lote_id = p_lote and a.situacao = 'ativo';
  if v_cab = 0 or v_pes < v_cab then return false; end if;
  update lote_pesos set cabecas = v_cab, peso_total = v_tot, peso_medio = round(v_tot / v_cab, 2) where id = ini.id;
  update lotes set peso_inicial_total = v_tot, peso_inicial_medio = round(v_tot / v_cab, 2) where id = p_lote;
  return true;
end $$;

-- ===== 2. Entrada de animais: data da entrada separada da data do peso; animal novo recebe o escore do lote =====
create or replace function public.confinamento_incluir_animais(p json) returns json
 language plpgsql security definer set search_path to 'public' as $$
declare
  l lotes%rowtype; x record; a record; ini lote_pesos%rowtype;
  v_data date := coalesce(nullif(p->>'data', '')::date, current_date);
  v_data_peso date := coalesce(nullif(p->>'data_peso', '')::date, nullif(p->>'data', '')::date, current_date); -- V266: o peso pode ter outra data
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
  if greatest(v_data, v_data_peso) > current_date then raise exception 'A data não pode ser futura.'; end if;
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
        insert into animais (fazenda_id, sexo, categoria, raca_id, ferro_id, data_nascimento, nascimento_aproximado, lote_id, lote_original_id, brinco, escore, escore_data, dono_tipo, dono_pessoa_id)
        values (l.fazenda_id, v_sx, case when l.sexo is not null then l.categoria end, coalesce(v_raca, l.raca_id), l.ferro_id, v_nasc, v_aprox, l.id, l.id, x.brinco, l.ecc, case when l.ecc is not null then v_data end,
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
      update animais set peso_atual_kg = x.peso, peso_atual_data = v_data_peso where id = v_id;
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
        values (l.fazenda_id, l.id, v_data_peso, v_cab, round(v_medio * v_cab, 2), v_medio, v_pes, true);
      update lotes set peso_inicial_total = round(v_medio * v_cab, 2), peso_inicial_medio = v_medio,
                       pesagem_inicial_id = coalesce(pesagem_inicial_id, v_pes) where id = l.id;
    elsif ini.data = v_data_peso and v_novos + v_transf > 0 and not exists (select 1 from lote_pesos where lote_id = l.id and not inicial) then
      -- mais animais chegando no mesmo dia: refaz o peso inicial
      update lote_pesos set cabecas = v_cab, peso_total = round(v_medio * v_cab, 2), peso_medio = v_medio, pesagem_id = coalesce(pesagem_id, v_pes) where id = ini.id;
      update lotes set peso_inicial_total = round(v_medio * v_cab, 2), peso_inicial_medio = v_medio where id = l.id;
    else
      insert into lote_pesos (fazenda_id, lote_id, data, cabecas, peso_total, peso_medio, pesagem_id)
        values (l.fazenda_id, l.id, v_data_peso, v_cab, round(v_medio * v_cab, 2), v_medio, v_pes);
    end if;
  end if;

  return json_build_object('lote', l.id, 'cabecas', v_cab, 'ja', v_ja, 'transferidos', v_transf, 'identificados', v_ident, 'novos', v_novos, 'pesados', v_pesados);
end $$;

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
    r2 := public.confinamento_incluir_animais(json_build_object('lote', v_id, 'data', p->>'data', 'data_peso', p->>'data_peso', 'pesagem', p->>'pesagem', 'novos', p->>'novos',
                                                                'peso_lote', false, 'animais', p->'animais'));
    return json_build_object('id', v_id, 'numero', (r->>'numero')::int, 'cabecas', (r2->>'cabecas')::int,
                             'transferidos', (r2->>'transferidos')::int, 'novos', (r2->>'novos')::int);
  end if;
  return r;
end $$;

create or replace function public.confinamento_animais(p_fazenda uuid, p_lote uuid default null, p_custos boolean default false) returns json
 language plpgsql stable security definer set search_path to 'public' as $$
declare v_ids uuid[];
begin
  if not public.acesso_fazenda(p_fazenda) then raise exception 'Você não tem acesso a esta fazenda.'; end if;
  v_ids := array(select a.id from animais a join lotes l on l.id = a.lote_id where a.fazenda_id = p_fazenda and a.situacao = 'ativo' and l.finalidade = 'confinamento' and (p_lote is null or l.id = p_lote));
  return coalesce((
    with est as materialized (select e.*, l.finalidade, l.conf_fase from public.animal_estadas(v_ids) e join lotes l on l.id = e.lote_id),
    cus as (select * from public.custo_por_animal(case when p_custos then v_ids else '{}'::uuid[] end, '1900-01-01', current_date))
    select json_agg(json_build_object('id', a.id, 'brinco', a.brinco, 'numero', a.numero_interno, 'sexo', btrim(a.sexo), 'raca', r.nome, 'meses', public.idade_meses(a.data_nascimento), 'aprox', a.nascimento_aproximado, 'escore', coalesce(a.escore, l.ecc),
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

-- ===== 3. Alterar a data em que os animais entraram no lote =====
-- {lote, data, animais[] (vazio = todos), de (só os que entraram nesta data), pesos: muda junto os pesos lançados no dia da entrada}
create or replace function public.confinamento_alterar_entrada(p json) returns json language plpgsql security definer set search_path to 'public' as $$
declare
  l lotes%rowtype; x record; v_data date := nullif(p->>'data', '')::date; v_de date := nullif(p->>'de', '')::date;
  v_pesos boolean := coalesce((p->>'pesos')::boolean, false); v_ids uuid[]; v_mov uuid; v_n int := 0; v_k int; v_np int := 0; v_b text;
begin
  select * into l from lotes where id = (p->>'lote')::uuid for update;
  if not found then raise exception 'Lote não encontrado.'; end if;
  if not public.acesso_fazenda(l.fazenda_id) then raise exception 'Você não tem acesso a esta fazenda.'; end if;
  if v_data is null then raise exception 'Informe a data.'; end if;
  if v_data > current_date then raise exception 'A data não pode ser futura.'; end if;
  if v_data < l.data_abertura then raise exception 'O lote é de %: a entrada não pode ser antes. Altere primeiro a data do lote.', to_char(l.data_abertura, 'DD/MM/YYYY'); end if;
  if json_typeof(p->'animais') = 'array' and json_array_length(p->'animais') > 0 then
    v_ids := array(select distinct q::uuid from json_array_elements_text(p->'animais') q);
    if exists (select 1 from unnest(v_ids) q(id) left join animais a on a.id = q.id and a.lote_id = l.id and a.situacao = 'ativo' where a.id is null) then
      raise exception 'Algum animal não está mais neste lote. Atualize a tela.';
    end if;
  else
    v_ids := array(select id from animais where lote_id = l.id and situacao = 'ativo');
  end if;

  for x in
    select m.id as mov, m.tipo, m.created_at as criado, e.de as antiga, array_agg(e.animal_id) as ids
      from public.animal_estadas(v_ids) e
      left join lateral (select mv.id, mv.tipo, mv.created_at from movimentacao_itens i join movimentacoes mv on mv.id = i.movimentacao_id
                          where i.animal_id = e.animal_id and mv.lote_destino_id = l.id and mv.data = e.de and mv.tipo <> 'transferencia_manga' order by mv.created_at limit 1) m on true
     where e.lote_id = l.id and e.ate is null and (v_de is null or e.de = v_de)
     group by m.id, m.tipo, m.created_at, e.de
  loop
    if x.antiga = v_data then continue; end if;
    if x.mov is not null and x.tipo <> 'transferencia_lote' then
      raise exception 'Há animais que entraram por %: altere a data nesse lançamento.', case x.tipo when 'compra' then 'compra' when 'entrada_parceria' then 'parceria' when 'nascimento' then 'nascimento' else 'transferência entre fazendas' end;
    end if;
    -- a nova data tem de caber entre o que aconteceu antes e depois com cada animal
    select coalesce(a.brinco, 'nº ' || a.numero_interno) || ' tem movimentação em ' || to_char(m.data, 'DD/MM/YYYY') into v_b
      from movimentacao_itens i join movimentacoes m on m.id = i.movimentacao_id join animais a on a.id = i.animal_id
     where i.animal_id = any (x.ids) and m.id is distinct from x.mov and m.tipo <> 'transferencia_manga'
       and case when x.mov is not null and (m.data, m.created_at) < (x.antiga, x.criado) then m.data > v_data else m.data < v_data end limit 1;
    if v_b is not null then raise exception 'O animal %. Escolha outra data.', v_b; end if;

    if x.mov is null then
      insert into movimentacoes (fazenda_id, data, tipo, lote_destino_id, observacoes) values (l.fazenda_id, v_data, 'transferencia_lote', l.id, 'Data de entrada no lote') returning id into v_mov;
      insert into movimentacao_itens (fazenda_id, movimentacao_id, animal_id, quantidade, sexo, raca_id, ferro_id)
        select l.fazenda_id, v_mov, a.id, 1, a.sexo, a.raca_id, a.ferro_id from animais a where a.id = any (x.ids);
    elsif exists (select 1 from movimentacao_itens where movimentacao_id = x.mov and (animal_id is null or animal_id <> all (x.ids))) then
      -- só parte dos que entraram juntos: separa num lançamento próprio
      insert into movimentacoes (fazenda_id, data, tipo, lote_origem_id, lote_destino_id, motivo, observacoes, created_at)
        select fazenda_id, v_data, tipo, lote_origem_id, lote_destino_id, motivo, observacoes, created_at from movimentacoes where id = x.mov returning id into v_mov;
      update movimentacao_itens set movimentacao_id = v_mov where movimentacao_id = x.mov and animal_id = any (x.ids);
    else
      update movimentacoes set data = v_data where id = x.mov;
    end if;
    v_n := v_n + array_length(x.ids, 1);

    if v_pesos then
      update animal_pesos h set data = v_data where h.animal_id = any (x.ids) and h.origem = 'cadastro' and h.data = x.antiga
         and not exists (select 1 from animal_pesos o where o.animal_id = h.animal_id and o.origem = 'cadastro' and o.data = v_data);
      get diagnostics v_k = row_count;
      v_np := v_np + v_k;
      if v_k > 0 and not exists (select 1 from animais a join animal_pesos h on h.animal_id = a.id and h.data = x.antiga where a.lote_id = l.id and a.situacao = 'ativo') then
        update lote_pesos set data = v_data where lote_id = l.id and inicial and data = x.antiga and pesagem_id is null
           and not exists (select 1 from lote_pesos o where o.lote_id = l.id and not o.inicial and o.data <= v_data);
      end if;
    end if;
  end loop;
  perform public.conf_refazer_inicial(l.id);
  return json_build_object('cabecas', v_n, 'pesos', v_np);
end $$;

-- ===== 4. Alterar a data de uma pesagem do lote (os pesos dos animais vão junto) =====
create or replace function public.lote_alterar_data_pesagem(p json) returns json language plpgsql security definer set search_path to 'public' as $$
declare lp lote_pesos%rowtype; v_data date := nullif(p->>'data', '')::date; v_n int; v_ids uuid[]; v_b text;
begin
  select * into lp from lote_pesos where id = (p->>'id')::uuid for update;
  if not found then raise exception 'Pesagem não encontrada.'; end if;
  if not public.acesso_fazenda(lp.fazenda_id) then raise exception 'Você não tem acesso a esta fazenda.'; end if;
  if v_data is null then raise exception 'Informe a data.'; end if;
  if v_data > current_date then raise exception 'A data não pode ser futura.'; end if;
  if v_data = lp.data then return json_build_object('pesos', 0); end if;
  if exists (select 1 from lote_pesos where lote_id = lp.lote_id and id <> lp.id and data = v_data) then raise exception 'O lote já tem outra pesagem em %.', to_char(v_data, 'DD/MM/YYYY'); end if;
  if lp.inicial and exists (select 1 from lote_pesos where lote_id = lp.lote_id and not inicial and data < v_data) then raise exception 'A pesagem inicial não pode ficar depois das outras.'; end if;
  if not lp.inicial and exists (select 1 from lote_pesos where lote_id = lp.lote_id and inicial and data > v_data) then raise exception 'A pesagem não pode ficar antes da inicial.'; end if;
  v_ids := array(select a.id from animais a where a.lote_id = lp.lote_id
                 union select i.animal_id from movimentacao_itens i join movimentacoes m on m.id = i.movimentacao_id where m.lote_origem_id = lp.lote_id and m.data >= lp.data and i.animal_id is not null);
  select coalesce(a.brinco, 'nº ' || a.numero_interno) into v_b from animal_pesos h join animal_pesos o on o.animal_id = h.animal_id and o.origem = 'cadastro' and o.data = v_data join animais a on a.id = h.animal_id
   where h.animal_id = any (v_ids) and h.origem = 'cadastro' and h.data = lp.data limit 1;
  if v_b is not null then raise exception 'O animal % já tem peso em %.', v_b, to_char(v_data, 'DD/MM/YYYY'); end if;
  if lp.pesagem_id is not null then update pesagens set data = v_data where id = lp.pesagem_id and fazenda_id = lp.fazenda_id and data is distinct from v_data; end if;
  update animal_pesos set data = v_data where animal_id = any (v_ids) and origem = 'cadastro' and data = lp.data;
  get diagnostics v_n = row_count;
  update lote_pesos set data = v_data where id = lp.id;
  return json_build_object('pesos', v_n);
end $$;

-- ===== 5. Pesagem animal por animal: {lote, data, inicial, pesagem, animais: [{id, peso}]} =====
-- Pode ser gravada aos poucos: na mesma data, soma com o que já foi lançado.
create or replace function public.confinamento_pesar(p json) returns json language plpgsql security definer set search_path to 'public' as $$
declare
  l lotes%rowtype; lp lote_pesos%rowtype; v_data date := nullif(p->>'data', '')::date; v_ini boolean := coalesce((p->>'inicial')::boolean, false);
  v_pes uuid := nullif(p->>'pesagem', '')::uuid; v_linhas json := case when json_typeof(p->'animais') = 'array' then p->'animais' else '[]'::json end;
  v_cab int; v_pesados int; v_tot numeric; v_med numeric; v_n int;
begin
  select * into l from lotes where id = (p->>'lote')::uuid for update;
  if not found then raise exception 'Lote não encontrado.'; end if;
  if not public.acesso_fazenda(l.fazenda_id) then raise exception 'Você não tem acesso a esta fazenda.'; end if;
  if l.situacao <> 'ativo' then raise exception 'O lote está extinto.'; end if;
  if v_data is null then raise exception 'Informe a data da pesagem.'; end if;
  if v_data > current_date then raise exception 'A data não pode ser futura.'; end if;
  if json_array_length(v_linhas) = 0 then raise exception 'Nenhum peso informado.'; end if;
  if v_pes is not null and not exists (select 1 from pesagens where id = v_pes and fazenda_id = l.fazenda_id) then raise exception 'Pesagem não encontrada nesta fazenda.'; end if;
  if exists (select 1 from json_array_elements(v_linhas) j left join animais a on a.id = (j->>'id')::uuid and a.lote_id = l.id and a.situacao = 'ativo' where a.id is null) then
    raise exception 'Algum animal não está mais neste lote. Abra o lote de novo.';
  end if;
  if exists (select 1 from json_array_elements(v_linhas) j group by j->>'id' having count(*) > 1) then raise exception 'O mesmo animal está duas vezes na lista.'; end if;
  if exists (select 1 from json_array_elements(v_linhas) j where coalesce(nullif(j->>'peso', '')::numeric, 0) <= 0 or (j->>'peso')::numeric > 2000) then raise exception 'Há peso inválido na lista.'; end if;

  if v_ini then
    select * into lp from lote_pesos where lote_id = l.id and inicial;
    if exists (select 1 from lote_pesos where lote_id = l.id and not inicial and data <= v_data) then raise exception 'A pesagem inicial tem de ser antes das outras.'; end if;
    if lp.id is not null and lp.data <> v_data then
      perform public.lote_alterar_data_pesagem(json_build_object('id', lp.id, 'data', v_data));
    end if;
  else
    if exists (select 1 from lote_pesos where lote_id = l.id and inicial and data >= v_data) then raise exception 'A data tem de ser depois da pesagem inicial.'; end if;
    select * into lp from lote_pesos where lote_id = l.id and not inicial and data = v_data order by created_at limit 1;
  end if;

  insert into animal_pesos (fazenda_id, animal_id, data, peso_kg, origem)
    select l.fazenda_id, (j->>'id')::uuid, v_data, (j->>'peso')::numeric, 'cadastro' from json_array_elements(v_linhas) j
  on conflict (animal_id, data) where origem = 'cadastro' do update set peso_kg = excluded.peso_kg, created_at = now();
  get diagnostics v_n = row_count;

  select count(*), count(x.kg), sum(x.kg) into v_cab, v_pesados, v_tot
    from animais a left join lateral (select h.peso_kg as kg from animal_pesos h where h.animal_id = a.id and h.data = v_data order by h.created_at desc limit 1) x on true
   where a.lote_id = l.id and a.situacao = 'ativo';
  v_med := round(v_tot / v_pesados, 2);
  if v_pesados < v_cab then v_tot := round(v_tot / v_pesados * v_cab, 2); end if;
  if l.conf_fase is distinct from 'hospital' then
    if lp.id is not null then
      update lote_pesos set cabecas = v_cab, peso_total = v_tot, peso_medio = v_med, pesagem_id = coalesce(v_pes, pesagem_id) where id = lp.id;
    else
      insert into lote_pesos (fazenda_id, lote_id, data, cabecas, peso_total, peso_medio, pesagem_id, inicial) values (l.fazenda_id, l.id, v_data, v_cab, v_tot, v_med, v_pes, v_ini);
    end if;
    if v_ini then update lotes set peso_inicial_total = v_tot, peso_inicial_medio = v_med, pesagem_inicial_id = coalesce(v_pes, pesagem_inicial_id) where id = l.id; end if;
  end if;
  return json_build_object('gravados', v_n, 'pesados', v_pesados, 'cabecas', v_cab, 'total', v_tot, 'medio', v_med);
end $$;

-- ===== 6. De quem é o animal (para o cadastro) =====
create or replace function public.animal_propriedade(p_animal uuid) returns json language plpgsql stable security definer set search_path to 'public' as $$
declare v_faz uuid; v_dono uuid; v_par uuid;
begin
  select fazenda_id into v_faz from animais where id = p_animal;
  if v_faz is null or not public.acesso_fazenda(v_faz) then raise exception 'Animal não encontrado.'; end if;
  v_dono := public.animal_dono(p_animal);
  v_par := public.animal_parceria(p_animal);
  return json_build_object('dono', v_dono, 'nome', (select nome from pessoas where id = v_dono), 'parceria', (select numero from parcerias where id = v_par));
end $$;

-- ===== 7. Permissões =====
revoke execute on function public.conf_refazer_inicial(uuid), public.confinamento_incluir_animais(json), public.criar_lote_confinamento(json), public.confinamento_animais(uuid, uuid, boolean),
  public.confinamento_alterar_entrada(json), public.lote_alterar_data_pesagem(json), public.confinamento_pesar(json), public.animal_propriedade(uuid) from public, anon, authenticated;
grant execute on function public.confinamento_incluir_animais(json), public.criar_lote_confinamento(json), public.confinamento_animais(uuid, uuid, boolean),
  public.confinamento_alterar_entrada(json), public.lote_alterar_data_pesagem(json), public.confinamento_pesar(json), public.animal_propriedade(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';

select 'V266 ok | funções: ' || count(*) as conferencia from pg_proc where pronamespace = 'public'::regnamespace
   and proname in ('conf_refazer_inicial', 'confinamento_alterar_entrada', 'lote_alterar_data_pesagem', 'confinamento_pesar', 'animal_propriedade');
