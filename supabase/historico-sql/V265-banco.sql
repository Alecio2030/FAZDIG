-- V265 · Lote de confinamento: Adaptação ou Fechado, lote com machos e fêmeas, animais por foto/pesagem/Excel
--        (brinco, sexo, idade e peso), transferência entre lotes e mangas/currais e mudança de fase.
-- Não apaga nem altera dados. Pode rodar mais de uma vez.

-- ===== 1. Campos da fase do confinamento =====
alter table public.lotes add column if not exists conf_fase text;
alter table public.lotes add column if not exists conf_adaptacao_em date;
alter table public.lotes add column if not exists conf_adaptacao_dias smallint;
alter table public.lotes add column if not exists conf_fechado_em date;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lotes_conf_fase_chk') then
    alter table public.lotes add constraint lotes_conf_fase_chk check (conf_fase is null or conf_fase in ('adaptacao', 'fechado'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'lotes_conf_dias_chk') then
    alter table public.lotes add constraint lotes_conf_dias_chk check (conf_adaptacao_dias is null or conf_adaptacao_dias between 1 and 90);
  end if;
end $$;
comment on column public.lotes.conf_fase is 'V265: fase do lote de confinamento: adaptacao ou fechado';
comment on column public.lotes.sexo is 'M, F ou nulo = lote com machos e fêmeas (V265)';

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

-- ===== 3. Dono do lote (não misturar gado de parceiro com gado próprio) =====
create or replace function public.lote_dono_chave(p_lote uuid) returns text language sql stable set search_path to 'public' as $$
  select case when proprietario = 'terceiro' then coalesce(pessoa_terceiro_id::text, 'terceiro') else 'proprio' end from lotes where id = p_lote
$$;

-- ===== 4. Animais no lote pelo brinco: foto, pesagem, Excel ou digitado =====
-- Cada linha: {brinco, sexo, nascimento, aprox, peso}. O sistema decide:
--   já está no lote → só o peso | está em outro lote (ou sem lote) → vem para este | brinco novo → um animal sem brinco
--   do lote, do mesmo sexo, recebe o brinco; se não houver, entra como animal novo.
create or replace function public.confinamento_incluir_animais(p json) returns json
 language plpgsql security definer set search_path to 'public' as $$
declare
  l lotes%rowtype; x record; a record; o record; ini lote_pesos%rowtype;
  v_data date := coalesce(nullif(p->>'data', '')::date, current_date);
  v_pes uuid := nullif(p->>'pesagem', '')::uuid;
  v_linhas json := case when json_typeof(p->'animais') = 'array' then p->'animais' else '[]'::json end;
  v_usados uuid[] := '{}'; v_b text; v_sx char(1); v_nasc date; v_aprox boolean; v_id uuid; v_mov uuid;
  v_ja int := 0; v_transf int := 0; v_ident int := 0; v_novos int := 0; v_pesados int := 0; v_soma numeric := 0;
  v_cab int; v_medio numeric;
begin
  select * into l from lotes where id = (p->>'lote')::uuid for update;
  if not found then raise exception 'Lote não encontrado.'; end if;
  if not public.acesso_fazenda(l.fazenda_id) then raise exception 'Você não tem acesso a esta fazenda.'; end if;
  if l.situacao <> 'ativo' then raise exception 'O lote está extinto. Reabra o lote antes de incluir animais.'; end if;
  if v_data > current_date then raise exception 'A data não pode ser futura.'; end if;
  if json_array_length(v_linhas) = 0 then raise exception 'Nenhum animal na lista.'; end if;
  if json_array_length(v_linhas) > 1000 then raise exception 'Até 1.000 animais por vez.'; end if;
  if v_pes is not null and not exists (select 1 from pesagens where id = v_pes and fazenda_id = l.fazenda_id) then
    raise exception 'Pesagem não encontrada nesta fazenda.';
  end if;

  select upper(btrim(j->>'brinco')) into v_b from json_array_elements(v_linhas) j
   where nullif(btrim(j->>'brinco'), '') is not null group by 1 having count(*) > 1 limit 1;
  if v_b is not null then raise exception 'O brinco % está repetido na lista.', v_b; end if;

  create temp table if not exists _conf_t (animal uuid, lote uuid, peso numeric) on commit drop;
  truncate _conf_t;

  -- Primeiro as linhas com brinco (assim um animal sem brinco do lote não é tomado por uma linha em branco).
  for x in select n, upper(nullif(btrim(j->>'brinco'), '')) as brinco, nullif(upper(btrim(j->>'sexo')), '') as sexo,
                  nullif(j->>'nascimento', '')::date as nasc, coalesce((j->>'aprox')::boolean, true) as aprox, nullif(j->>'peso', '')::numeric as peso
             from json_array_elements(v_linhas) with ordinality t(j, n) order by (nullif(btrim(j->>'brinco'), '') is null), n loop
    if x.sexo is not null and x.sexo not in ('M', 'F') then raise exception 'Linha %: sexo inválido.', x.n; end if;
    if x.peso is not null and (x.peso <= 0 or x.peso > 2000) then raise exception 'Linha %: peso inválido (%).', x.n, x.peso; end if;
    if x.nasc is not null and x.nasc > v_data then raise exception 'Linha %: nascimento depois da data de entrada.', x.n; end if;
    v_id := null;

    if x.brinco is not null then
      select an.id, an.lote_id, an.sexo, an.situacao into a from animais an
       where an.fazenda_id = l.fazenda_id and upper(btrim(an.brinco)) = x.brinco order by (an.situacao = 'ativo') desc limit 1;
      if found then
        if a.situacao <> 'ativo' then raise exception 'O brinco % é de um animal que já saiu do rebanho (venda, morte ou fim da parceria).', x.brinco; end if;
        if x.sexo is not null and a.sexo is not null and x.sexo <> a.sexo then
          raise exception 'O brinco % está no rebanho como %. Confira o sexo na linha %.', x.brinco, case a.sexo when 'M' then 'macho' else 'fêmea' end, x.n;
        end if;
        v_id := a.id;
        if a.lote_id = l.id then
          v_ja := v_ja + 1;
        else
          if a.lote_id is not null and public.lote_dono_chave(a.lote_id) is distinct from public.lote_dono_chave(l.id) then
            raise exception 'O brinco % está no lote %, que é de outro dono (parceria). Não dá para juntar gado de donos diferentes no mesmo lote.', x.brinco, public.codigo_lote_txt(a.lote_id);
          end if;
          insert into _conf_t values (a.id, a.lote_id, x.peso);
          v_transf := v_transf + 1;
        end if;
      end if;
    end if;

    if v_id is null then
      v_sx := coalesce(x.sexo, l.sexo);
      -- animal do lote que ainda está sem brinco
      select an.id, an.data_nascimento into a from animais an
       where an.lote_id = l.id and an.situacao = 'ativo' and an.brinco is null and an.id <> all (v_usados)
         and (v_sx is null or an.sexo = v_sx) order by an.numero_interno limit 1;
      if found then
        v_id := a.id;
        update animais set brinco = x.brinco,
               data_nascimento = coalesce(x.nasc, data_nascimento),
               nascimento_aproximado = case when x.nasc is not null then x.aprox else nascimento_aproximado end
         where id = v_id and (x.brinco is not null or x.nasc is not null);
        v_ident := v_ident + 1;
      else
        v_nasc := coalesce(x.nasc, l.nascimento_ref);
        v_aprox := case when x.nasc is not null then x.aprox else l.nascimento_aproximado end;
        if v_sx is null then raise exception 'Linha %: informe o sexo (animal novo).', x.n; end if;
        if v_nasc is null then raise exception 'Linha %: informe a idade (animal novo não entra sem idade).', x.n; end if;
        insert into animais (fazenda_id, sexo, categoria, raca_id, ferro_id, data_nascimento, nascimento_aproximado, lote_id, lote_original_id, brinco)
        values (l.fazenda_id, v_sx, case when l.sexo is not null then l.categoria end, l.raca_id, l.ferro_id, v_nasc, v_aprox, l.id, l.id, x.brinco)
        returning id into v_id;
        v_novos := v_novos + 1;
      end if;
    end if;
    v_usados := v_usados || v_id;

    if x.peso is not null then
      update animais set peso_atual_kg = x.peso, peso_atual_data = v_data where id = v_id;
      v_pesados := v_pesados + 1; v_soma := v_soma + x.peso;
    end if;
  end loop;

  -- a tela mostra quantos são novos antes de gravar: se o rebanho mudou nesse meio tempo, volta para conferir
  if nullif(p->>'novos', '') is not null and (p->>'novos')::int <> v_novos then
    raise exception 'O rebanho mudou enquanto a lista estava aberta (novos: % na tela, % agora). Confira a lista de novo.', p->>'novos', v_novos;
  end if;

  -- vindos de outros lotes: registra a troca de lote, uma por lote de origem
  for o in select distinct lote from _conf_t loop
    insert into movimentacoes (fazenda_id, data, tipo, lote_origem_id, lote_destino_id, observacoes)
      values (l.fazenda_id, v_data, 'transferencia_lote', o.lote, l.id, 'Entrada no lote ' || public.codigo_lote_txt(l.id) || ' pelo brinco')
      returning id into v_mov;
    insert into movimentacao_itens (fazenda_id, movimentacao_id, animal_id, quantidade, sexo, raca_id, ferro_id, peso_kg, lote_original_id)
      select l.fazenda_id, v_mov, an.id, 1, an.sexo, an.raca_id, an.ferro_id, t.peso, an.lote_id
        from _conf_t t join animais an on an.id = t.animal where t.lote is not distinct from o.lote;
    update animais an set lote_id = l.id, sexo_diferente_lote = false from _conf_t t where an.id = t.animal and t.lote is not distinct from o.lote;
  end loop;

  if exists (select 1 from json_array_elements(v_linhas) j where nullif(btrim(j->>'brinco'), '') is not null) then
    update lotes set controle_individual = true where id = l.id and not controle_individual;
  end if;
  select count(*) into v_cab from animais where lote_id = l.id and situacao = 'ativo';

  -- peso do lote: entrou gado → média de todos os pesados; só pesagem → média dos pesados agora
  if coalesce((p->>'peso_lote')::boolean, false) and v_pesados > 0 then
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
create or replace function public.confinamento_mudar_fase(p json) returns json
 language plpgsql security definer set search_path to 'public' as $$
declare l lotes%rowtype; v_fase text := p->>'fase'; v_data date := coalesce(nullif(p->>'data', '')::date, current_date); v_manga uuid := nullif(p->>'manga', '')::uuid;
begin
  select * into l from lotes where id = (p->>'lote')::uuid for update;
  if not found then raise exception 'Lote não encontrado.'; end if;
  if not public.acesso_fazenda(l.fazenda_id) then raise exception 'Você não tem acesso a esta fazenda.'; end if;
  if l.situacao <> 'ativo' then raise exception 'O lote está extinto.'; end if;
  if l.finalidade is distinct from 'confinamento' then raise exception 'Este lote não é de confinamento.'; end if;
  if v_data > current_date then raise exception 'A data não pode ser futura.'; end if;
  if v_fase = 'fechado' then
    if l.conf_fase = 'fechado' then raise exception 'O lote já está Fechado.'; end if;
    if v_data < coalesce(l.conf_adaptacao_em, l.data_abertura) then raise exception 'A data não pode ser antes do início da adaptação.'; end if;
    update lotes set conf_fase = 'fechado', conf_fechado_em = v_data where id = l.id;
  elsif v_fase = 'adaptacao' then
    update lotes set conf_fase = 'adaptacao', conf_fechado_em = null, conf_adaptacao_em = coalesce(conf_adaptacao_em, data_abertura) where id = l.id;
  else
    raise exception 'Fase inválida.';
  end if;
  if v_manga is not null and v_manga is distinct from l.manga_id then
    perform public.lancar_movimentacao(json_build_object('tipo', 'transferencia_manga', 'fazenda', l.fazenda_id, 'data', v_data, 'lote_origem', l.id, 'manga_destino', v_manga,
      'obs', case v_fase when 'fechado' then 'Fim da adaptação: lote Fechado' end));
  end if;
  return json_build_object('fase', v_fase);
end $$;

-- ===== 7. Transfere animais (todos, escolhidos ou por quantidade) para outro lote, existente ou novo =====
create or replace function public.confinamento_transferir(p json) returns json
 language plpgsql security definer set search_path to 'public' as $$
declare
  l lotes%rowtype; d lotes%rowtype; n json := p->'novo'; r json;
  v_data date := coalesce(nullif(p->>'data', '')::date, current_date);
  v_dest uuid := nullif(p->>'destino', '')::uuid; v_manga uuid := nullif(p->>'manga', '')::uuid; v_fase text;
  v_animais uuid[]; v_qtd int := coalesce(nullif(p->>'quantidade', '')::int, 0); v_novo boolean := false;
  v_medio numeric; v_dpeso date; v_n int;
begin
  select * into l from lotes where id = (p->>'lote')::uuid for update;
  if not found then raise exception 'Lote não encontrado.'; end if;
  if not public.acesso_fazenda(l.fazenda_id) then raise exception 'Você não tem acesso a esta fazenda.'; end if;
  if v_data > current_date then raise exception 'A data não pode ser futura.'; end if;
  if v_manga is not null and not exists (select 1 from areas where id = v_manga and fazenda_id = l.fazenda_id and tipo = 'manga') then
    raise exception 'Manga/curral não encontrado nesta fazenda.';
  end if;

  if coalesce((p->>'todos')::boolean, false) then
    v_animais := array(select id from animais where lote_id = l.id and situacao = 'ativo');
  elsif json_typeof(p->'animais') = 'array' and json_array_length(p->'animais') > 0 then
    v_animais := array(select json_array_elements_text(p->'animais')::uuid);
  else
    if v_qtd < 1 then raise exception 'Informe quais animais ou a quantidade.'; end if;
    v_animais := array(select id from animais where lote_id = l.id and situacao = 'ativo' and (nullif(p->>'sexo', '') is null or sexo = p->>'sexo')
                        order by (brinco is null) desc, numero_interno desc limit v_qtd);
    if coalesce(array_length(v_animais, 1), 0) < v_qtd then
      raise exception 'O lote só tem % % para transferir.', coalesce(array_length(v_animais, 1), 0), case p->>'sexo' when 'M' then 'machos' when 'F' then 'fêmeas' else 'cabeças' end;
    end if;
  end if;
  if coalesce(array_length(v_animais, 1), 0) = 0 then raise exception 'O lote não tem animais para transferir.'; end if;

  if v_dest is null then
    if json_typeof(n) is distinct from 'object' then raise exception 'Informe o lote de destino.'; end if;
    v_fase := n->>'fase';
    if v_fase is null or v_fase not in ('adaptacao', 'fechado') then raise exception 'Informe se o lote novo é de Adaptação ou Fechado.'; end if;
    v_novo := true;
    -- o lote novo herda o dono, a raça, o ferro e a idade do lote de origem
    insert into lotes (fazenda_id, descricao, manga_id, proprietario, pessoa_terceiro_id, data_abertura, sexo, categoria, raca_id, ferro_id, nascimento_ref, nascimento_aproximado,
                       origem, origem_parceria, finalidade, controle_individual, ferro_por_animal, conf_fase, conf_adaptacao_em, conf_adaptacao_dias, conf_fechado_em)
    values (l.fazenda_id, nullif(btrim(n->>'descricao'), ''), v_manga, l.proprietario, l.pessoa_terceiro_id, v_data, l.sexo, l.categoria, l.raca_id, l.ferro_id, l.nascimento_ref, l.nascimento_aproximado,
            case when l.origem = 'parceria' then 'parceria' else 'outros_lotes' end, l.origem_parceria, 'confinamento', l.controle_individual, l.ferro_por_animal, v_fase,
            case when v_fase = 'adaptacao' then v_data else l.conf_adaptacao_em end,
            case when v_fase = 'adaptacao' then coalesce(nullif(n->>'dias', '')::smallint, l.conf_adaptacao_dias) else l.conf_adaptacao_dias end,
            case when v_fase = 'fechado' then v_data end)
    returning * into d;
  else
    select * into d from lotes where id = v_dest and fazenda_id = l.fazenda_id;
    if not found or d.situacao <> 'ativo' then raise exception 'Lote de destino não encontrado ou extinto.'; end if;
    if public.lote_dono_chave(d.id) is distinct from public.lote_dono_chave(l.id) then
      raise exception 'O lote de destino é de outro dono (parceria). Não dá para juntar gado de donos diferentes no mesmo lote.';
    end if;
  end if;

  r := public.lancar_movimentacao(json_build_object('tipo', 'transferencia_lote', 'fazenda', l.fazenda_id, 'data', v_data, 'lote_origem', l.id, 'lote_destino', d.id,
         'animais', to_json(v_animais), 'obs', case when v_novo then 'Formação do lote ' || public.codigo_lote_txt(d.id) || coalesce('. ' || nullif(btrim(p->>'obs'), ''), '') else p->>'obs' end));
  v_n := (r->>'cabecas')::int;

  if v_novo then
    -- peso inicial: o dos próprios animais; sem peso individual, o último médio do lote de origem
    select avg(peso_atual_kg), max(peso_atual_data) into v_medio, v_dpeso from animais where id = any (v_animais) and peso_atual_kg > 0;
    if v_medio is null then
      select coalesce(peso_medio, peso_total / nullif(cabecas, 0)), data into v_medio, v_dpeso from lote_pesos where lote_id = l.id and data <= v_data order by data desc, created_at desc limit 1;
    end if;
    if v_medio is not null then
      v_medio := round(v_medio, 2);
      insert into lote_pesos (fazenda_id, lote_id, data, cabecas, peso_total, peso_medio, inicial)
        values (l.fazenda_id, d.id, least(coalesce(v_dpeso, v_data), v_data), v_n, round(v_medio * v_n, 2), v_medio, true);
      update lotes set peso_inicial_total = round(v_medio * v_n, 2), peso_inicial_medio = v_medio where id = d.id;
    end if;
  elsif v_manga is not null and v_manga is distinct from d.manga_id then
    perform public.lancar_movimentacao(json_build_object('tipo', 'transferencia_manga', 'fazenda', l.fazenda_id, 'data', v_data, 'lote_origem', d.id, 'manga_destino', v_manga));
  end if;

  return json_build_object('destino', d.id, 'numero', d.numero, 'prefixo', (select prefixo from lotes where id = d.id), 'novo', v_novo, 'cabecas', v_n,
    'origem_vazia', not exists (select 1 from animais where lote_id = l.id and situacao = 'ativo'),
    'tem_dieta', public.dieta_vigente(d.id, v_data) is not null);
end $$;

revoke execute on function public.confinamento_incluir_animais(json), public.criar_lote_confinamento(json), public.confinamento_mudar_fase(json),
  public.confinamento_transferir(json), public.agenda_confinamento(uuid), public.lote_dono_chave(uuid) from public, anon;
grant execute on function public.confinamento_incluir_animais(json), public.criar_lote_confinamento(json), public.confinamento_mudar_fase(json),
  public.confinamento_transferir(json), public.agenda_confinamento(uuid), public.lote_dono_chave(uuid) to authenticated;

notify pgrst, 'reload schema';

select 'V265 ok | campos: ' || (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'lotes' and column_name like 'conf\_%')
       || ' | funções: ' || (select count(*) from pg_proc where pronamespace = 'public'::regnamespace
                              and proname in ('confinamento_incluir_animais', 'criar_lote_confinamento', 'confinamento_mudar_fase', 'confinamento_transferir', 'agenda_confinamento')) as conferencia;
