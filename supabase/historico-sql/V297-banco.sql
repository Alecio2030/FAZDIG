-- V297 (23/12/2026): fornecedor/cliente obrigatório; transferências com NF, GTA, custo e gado por itens (lote opcional); NF-e lança sozinha.
-- Não apaga nem altera dados. Pode rodar mais de uma vez.

-- ===== 1. Trava: fornecedor e cliente obrigatórios =====
create or replace function public.exigir_pessoa() returns trigger language plpgsql set search_path to 'public' as $$
begin
  if new.pessoa_id is not null then return new; end if;
  if tg_op = 'UPDATE' then
    -- o que já estava sem nome (lançado antes da trava) continua podendo ser pago e classificado
    if old.pessoa_id is null and (tg_table_name <> 'compras' or old.situacao is not distinct from new.situacao) then return new; end if;
  end if;
  if tg_table_name = 'compras' then
    if new.situacao in ('a_completar', 'cancelada') then return new; end if; -- entrada parcial: o fornecedor entra ao completar
    raise exception 'Informe o fornecedor. Nada foi gravado.';
  elsif tg_table_name = 'vendas' then
    raise exception 'Informe o cliente. Nada foi gravado.';
  else
    if new.recorrencia_id is not null or new.situacao = 'cancelado' then return new; end if; -- conta contínua antiga (rotina automática)
    raise exception '%', case when new.tipo = 'receber' then 'Informe o cliente (quem paga). Nada foi gravado.' else 'Informe o fornecedor. Nada foi gravado.' end;
  end if;
end $$;
drop trigger if exists trg_exigir_pessoa on public.compras;
create trigger trg_exigir_pessoa before insert or update of pessoa_id, situacao on public.compras for each row execute function public.exigir_pessoa();
drop trigger if exists trg_exigir_pessoa on public.vendas;
create trigger trg_exigir_pessoa before insert or update of pessoa_id on public.vendas for each row execute function public.exigir_pessoa();
drop trigger if exists trg_exigir_pessoa on public.lancamentos;
create trigger trg_exigir_pessoa before insert or update of pessoa_id on public.lancamentos for each row execute function public.exigir_pessoa();

-- ===== 2. Transferências: documentos, custo e gado por itens =====
alter table public.transferencias
  add column if not exists nf_numero text, add column if not exists nf_serie text, add column if not exists nf_chave text, add column if not exists foto_nf text,
  add column if not exists gta_numero text, add column if not exists gtas jsonb,
  add column if not exists nfe_nota_id uuid references public.nfe_notas(id) on delete set null,
  add column if not exists valor_original numeric, add column if not exists depreciacao_acumulada numeric, add column if not exists dados_bem jsonb;
alter table public.transferencia_animais
  add column if not exists lote_origem_id uuid references public.lotes(id) on delete set null,
  add column if not exists criado boolean not null default false;
alter table public.imobilizado_alocacoes add column if not exists rateio_anterior jsonb;

create table if not exists public.transferencia_gado (
  id uuid primary key default gen_random_uuid(),
  transferencia_id uuid not null references public.transferencias(id) on delete cascade,
  ordem int not null, quantidade int not null check (quantidade > 0),
  sexo char(1) not null check (sexo in ('M', 'F')), faixa_de int not null,
  raca_id uuid not null references public.racas(id),
  lote_origem_id uuid references public.lotes(id) on delete set null,
  lote_destino_id uuid references public.lotes(id) on delete set null,
  brincos text
);
create index if not exists transferencia_gado_transf on public.transferencia_gado (transferencia_id);
alter table public.transferencia_gado enable row level security;
drop policy if exists transferencia_gado_select on public.transferencia_gado;
create policy transferencia_gado_select on public.transferencia_gado for select to authenticated
  using (exists (select 1 from public.transferencias t where t.id = transferencia_id)); -- a RLS de transferencias decide
revoke all on public.transferencia_gado from anon;
revoke insert, update, delete, truncate on public.transferencia_gado from authenticated;
grant select on public.transferencia_gado to authenticated;

alter table public.movimentacoes drop constraint if exists mov_tem_lote;
alter table public.movimentacoes add constraint mov_tem_lote check (lote_origem_id is not null or lote_destino_id is not null
  or tipo in ('venda', 'morte', 'saida_parceria', 'compra', 'entrada_parceria', 'transferencia_saida', 'transferencia_entrada'));

/** Guarda NF, GTA e fotos na transferência (e nas movimentações e no estoque de gado dela). */
create or replace function public.transferencia_docs(p_id uuid, p jsonb) returns void
language plpgsql security definer set search_path to 'public' as $$
declare t transferencias%rowtype; v_nf text := nullif(trim(p->>'nf_numero'), ''); v_num int; v_gta text; v_foto text;
begin
  select * into t from transferencias where id = p_id;
  if v_nf is not null then
    select numero into v_num from transferencias where id <> p_id and fazenda_id is not distinct from t.fazenda_id
      and ltrim(nf_numero, '0') = ltrim(v_nf, '0') and coalesce(nf_serie, '') = coalesce(nullif(trim(p->>'nf_serie'), ''), '') limit 1;
    if v_num is not null then raise exception 'A NF nº % já está na transferência nº %. Nada foi gravado.', v_nf, v_num; end if;
  end if;
  select string_agg(trim(concat_ws(' ', nullif(trim(g->>'uf'), ''), trim(g->>'numero'), nullif(trim(g->>'serie'), ''))), ', '), min(nullif(g->>'arquivo', ''))
    into v_gta, v_foto from jsonb_array_elements(case when jsonb_typeof(p->'gtas') = 'array' then p->'gtas' else '[]'::jsonb end) g where nullif(trim(g->>'numero'), '') is not null;
  update transferencias set nf_numero = v_nf, nf_serie = nullif(trim(p->>'nf_serie'), ''), nf_chave = nullif(trim(p->>'nf_chave'), ''),
    foto_nf = nullif(p->>'foto_nf', ''), gta_numero = v_gta, gtas = case when v_gta is not null then p->'gtas' end where id = p_id;
  update movimentacoes set nf_numero = v_nf, gta_numero = v_gta, foto_nf = nullif(p->>'foto_nf', ''), foto_gta = v_foto,
    documento = concat_ws(' · ', 'Transf. nº ' || t.numero, 'NF ' || v_nf, 'GTA ' || v_gta) where transferencia_id = p_id;
end $$;
revoke all on function public.transferencia_docs(uuid, jsonb) from public, anon, authenticated;

create or replace function public.transferir_gado_itens(p jsonb) returns json
language plpgsql security definer set search_path to 'public' as $$
declare
  v_de uuid := (p->>'fazenda_id')::uuid; v_para uuid := nullif(p->>'para_fazenda_id', '')::uuid;
  v_data date := coalesce(nullif(p->>'data', '')::date, current_date); v_obs text := nullif(trim(p->>'observacoes'), '');
  v_nome_de text; v_nome_para text; v_id uuid; v_num int; it jsonb; v_i int := 0;
  v_qtd int; v_sexo char(1); v_faixa int; v_raca uuid; v_lo uuid; v_ld uuid; v_ids uuid[]; v_auto uuid[]; v_brincos text[]; v_novos uuid[];
  v_falta int; v_n int; v_txt text; v_nasc date; a record; g record; v_novo int; v_trocados int := 0; v_tot int := 0; v_sem int := 0; v_criado uuid;
  v_ms uuid; v_me uuid; v_ms1 uuid; v_me1 uuid; v_q jsonb; v_usa_de boolean; v_usa_para boolean; v_aceita boolean; k record; v_tem int; v_valor numeric;
  v_todos uuid[] := '{}';
begin
  if not acesso_completo(v_de) or not acesso_completo(v_para) then raise exception 'É preciso acesso completo nas duas fazendas.'; end if;
  if v_para is null or unidade_particular(v_para) then raise exception 'Escolha a fazenda de destino.'; end if;
  if v_de = v_para then raise exception 'A origem e o destino são a mesma fazenda.'; end if;
  perform transferencia_confere_fazendas(v_de, v_para);
  if v_data > current_date then raise exception 'A data não pode ser futura.'; end if;
  if jsonb_array_length(coalesce(p->'itens', '[]')) = 0 then raise exception 'Informe os animais.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('transf-gado:' || v_de, 0));
  v_usa_de := estoque_gado_usado(v_de); v_usa_para := estoque_gado_usado(v_para);
  select coalesce(valor, valor_padrao)::numeric = 1 into v_aceita from parametros where chave = 'venda_gado_negativo';
  select nome into v_nome_de from fazendas where id = v_de; select nome into v_nome_para from fazendas where id = v_para;
  insert into transferencias (fazenda_id, para_fazenda_id, data, tipo, destino, observacoes) values (v_de, v_para, v_data, 'gado', 'lote', v_obs) returning id, numero into v_id, v_num;

  for it in select * from jsonb_array_elements(p->'itens') loop
    v_i := v_i + 1;
    v_qtd := coalesce(nullif(it->>'quantidade', '')::int, 0); v_sexo := nullif(it->>'sexo', ''); v_faixa := nullif(it->>'faixa_de', '')::int;
    v_raca := nullif(it->>'raca_id', '')::uuid; v_lo := nullif(it->>'lote_origem_id', '')::uuid; v_ld := nullif(it->>'lote_destino_id', '')::uuid;
    v_ids := coalesce(array(select jsonb_array_elements_text(coalesce(it->'animais', '[]'))::uuid), '{}');
    v_brincos := coalesce(array(select upper(trim(x)) from jsonb_array_elements_text(coalesce(it->'brincos_novos', '[]')) x where trim(x) <> ''), '{}');
    if v_qtd < 1 or v_qtd > 5000 then raise exception 'Item %: informe a quantidade.', v_i; end if;
    if v_sexo is null or v_sexo not in ('M', 'F') then raise exception 'Item %: informe o sexo.', v_i; end if;
    if v_faixa is null or not exists (select 1 from faixas_idade where trim(sexo) = v_sexo and de = v_faixa) then raise exception 'Item %: informe a idade.', v_i; end if;
    if v_raca is null then raise exception 'Item %: informe a raça.', v_i; end if;
    if v_lo is not null and not exists (select 1 from lotes where id = v_lo and fazenda_id = v_de) then raise exception 'Item %: o lote de origem não é desta fazenda.', v_i; end if;
    if v_ld is not null and not exists (select 1 from lotes where id = v_ld and fazenda_id = v_para and situacao = 'ativo') then raise exception 'Item %: o lote de destino não está aberto na outra fazenda.', v_i; end if;
    if cardinality(v_ids) + cardinality(v_brincos) > v_qtd then raise exception 'Item %: há mais brincos do que cabeças.', v_i; end if;

    -- animais identificados
    if cardinality(v_ids) > 0 then
      select count(distinct x.id) into v_n from animais x where x.id = any (v_ids) and x.fazenda_id = v_de and x.situacao = 'ativo' and x.sexo = v_sexo and (v_lo is null or x.lote_id = v_lo) and not x.id = any (v_todos);
      if v_n <> cardinality(v_ids) then raise exception 'Item %: algum animal escolhido não está mais nesta fazenda (ou no lote), é de outro sexo ou está repetido.', v_i; end if;
      -- o acerto da parceria é da fazenda onde ela foi aberta
      select string_agg(distinct pr.numero::text, ', ') into v_txt from animais x join parcerias pr on pr.id = animal_parceria(x.id) where x.id = any (v_ids);
      if v_txt is not null then raise exception 'Item %: há animal na parceria aberta nº % desta fazenda. Dê a saída da parceria antes de transferir.', v_i, v_txt; end if;
    end if;

    -- os outros: do rebanho, sem brinco, do mesmo sexo, idade e raça (raça em branco no cadastro também serve)
    v_falta := v_qtd - cardinality(v_ids);
    v_auto := array(select x.id from animais x
      where x.fazenda_id = v_de and x.situacao = 'ativo' and x.sexo = v_sexo and x.brinco is null and not coalesce(x.controle_genealogico, false)
        and (x.raca_id = v_raca or x.raca_id is null) and x.data_nascimento is not null
        and faixa_fiscal(v_sexo, greatest(idade_meses(x.data_nascimento, v_data), 0)) = v_faixa
        and (v_lo is null or x.lote_id = v_lo) and not x.id = any (v_ids) and not x.id = any (v_todos) and animal_dono(x.id) is null
      order by (x.raca_id is null), x.numero_interno desc limit v_falta);
    v_falta := v_falta - cardinality(v_auto);
    if v_falta > 0 then
      select count(*) into v_n from animais x where x.fazenda_id = v_de and x.situacao = 'ativo' and x.sexo = v_sexo and x.brinco is not null and x.raca_id = v_raca
        and x.data_nascimento is not null and faixa_fiscal(v_sexo, greatest(idade_meses(x.data_nascimento, v_data), 0)) = v_faixa
        and (v_lo is null or x.lote_id = v_lo) and not x.id = any (v_ids) and not x.id = any (v_todos) and animal_dono(x.id) is null;
      if v_n > 0 and v_falta > cardinality(v_brincos) then raise exception 'Item %: há % animais com brinco ou registro nessa condição. Informe o brinco ou o registro dos que vão.', v_i, v_n; end if;
      if v_lo is not null then raise exception 'Item %: o lote de origem não tem % cabeças desse sexo, idade e raça.', v_i, v_qtd; end if;
      if not v_usa_de then raise exception 'Item %: faltam % cabeças desse sexo, idade e raça no rebanho da fazenda.', v_i, v_falta; end if;
    end if;

    v_txt := null;
    select string_agg(z.b, ', ') into v_txt from (select x.brinco b from animais x where x.id = any (v_ids) and x.brinco is not null union all select unnest(v_brincos)) z
      where exists (select 1 from animais y where y.fazenda_id = v_para and y.situacao = 'ativo' and upper(y.brinco) = upper(z.b));
    if v_txt is not null then raise exception 'Na outra fazenda já há animal com o brinco %.', v_txt; end if;

    insert into transferencia_gado (transferencia_id, ordem, quantidade, sexo, faixa_de, raca_id, lote_origem_id, lote_destino_id, brincos)
      values (v_id, v_i, v_qtd, v_sexo, v_faixa, v_raca, v_lo, v_ld,
        nullif(concat_ws(', ', (select string_agg(coalesce(x.registro, x.brinco), ', ' order by x.brinco) from animais x where x.id = any (v_ids)), array_to_string(v_brincos, ', ')), ''));

    -- brinco digitado que não estava no cadastro: identifica os animais sem brinco que vão
    v_n := 0;
    foreach v_criado in array v_auto loop
      v_n := v_n + 1;
      update animais set raca_id = coalesce(raca_id, v_raca), brinco = case when v_n <= cardinality(v_brincos) then v_brincos[v_n] else brinco end
        where id = v_criado and (raca_id is null or v_n <= cardinality(v_brincos));
    end loop;
    v_brincos := v_brincos[(cardinality(v_auto) + 1):];
    update animais set raca_id = v_raca where id = any (v_ids) and raca_id is null;
    v_ids := v_ids || v_auto; v_todos := v_todos || v_ids;

    -- estoque de gado: a idade de cada animal; sem cadastro, a do item
    select coalesce(jsonb_object_agg(z.k, z.n), '{}') into v_q from (
      select ch.k, sum(ch.n)::int n from (
        select v_sexo::text || case when x.data_nascimento is null then v_faixa else faixa_fiscal(v_sexo, greatest(idade_meses(x.data_nascimento, v_data), 0)) end k, 1 n from animais x where x.id = any (v_ids) and animal_dono(x.id) is null
        union all select v_sexo::text || v_faixa, v_falta where v_falta > 0) ch group by ch.k) z;
    if v_usa_de and not coalesce(v_aceita, false) then
      for k in select key, (value #>> '{}')::int q from jsonb_each(v_q) loop
        select e.saldo into v_tem from estoque_fiscal_gado(v_de, v_data) e where e.chave = k.key;
        if k.q > coalesce(v_tem, 0) then raise exception 'Item %: no Estoque de gado desta fazenda há % cabeças nessa idade, e vão %.', v_i, greatest(coalesce(v_tem, 0), 0), k.q; end if;
      end loop;
    end if;

    -- uma saída e uma entrada por lote de origem
    v_ms1 := null; v_me1 := null;
    for g in select x.lote_id, array_agg(x.id order by x.numero_interno) ids from animais x where x.id = any (v_ids) group by x.lote_id
             union all select null::uuid, '{}'::uuid[] where v_falta > 0 loop
      insert into movimentacoes (fazenda_id, data, tipo, lote_origem_id, documento, observacoes, transferencia_id)
        values (v_de, v_data, 'transferencia_saida', g.lote_id, 'Transf. nº ' || v_num, 'Para ' || v_nome_para || coalesce(' · ' || v_obs, ''), v_id) returning id into v_ms;
      insert into movimentacoes (fazenda_id, data, tipo, lote_destino_id, documento, observacoes, transferencia_id)
        values (v_para, v_data, 'transferencia_entrada', v_ld, 'Transf. nº ' || v_num, 'De ' || v_nome_de || coalesce(' · ' || v_obs, ''), v_id) returning id into v_me;
      v_ms1 := coalesce(v_ms1, v_ms); v_me1 := coalesce(v_me1, v_me);
      v_novos := g.ids;
      if cardinality(g.ids) > 0 then
        insert into movimentacao_itens (fazenda_id, movimentacao_id, animal_id, quantidade, sexo, raca_id, ferro_id, peso_kg, lote_original_id)
          select v_de, v_ms, x.id, 1, x.sexo, x.raca_id, x.ferro_id, x.peso_atual_kg, x.lote_id from animais x where x.id = any (g.ids);
        for a in select id, numero_interno, lote_id from animais where id = any (g.ids) order by numero_interno loop
          if exists (select 1 from animais where fazenda_id = v_para and numero_interno = a.numero_interno) then
            update fazendas set animal_ultimo = animal_ultimo + 1 where id = v_para returning animal_ultimo into v_novo; v_trocados := v_trocados + 1;
          else
            v_novo := a.numero_interno; update fazendas set animal_ultimo = greatest(animal_ultimo, v_novo) where id = v_para;
          end if;
          insert into transferencia_animais (transferencia_id, animal_id, numero_origem, numero_destino, lote_origem_id) values (v_id, a.id, a.numero_interno, v_novo, a.lote_id);
          -- é o mesmo registro: genealogia, DEPs, pesos, reprodução e sanidade seguem com ele
          update animais set fazenda_id = v_para, lote_id = v_ld, numero_interno = v_novo, sexo_diferente_lote = false where id = a.id;
        end loop;
      else
        insert into movimentacao_itens (fazenda_id, movimentacao_id, quantidade, sexo, raca_id) values (v_de, v_ms, v_falta, v_sexo, v_raca);
        -- a fazenda controla só pela quantidade: na outra entram cadastrados, com a idade no meio da faixa
        select (v_data - make_interval(months => case when f.ate is null then f.de + 6 else round((f.de + f.ate) / 2.0)::int end))::date into v_nasc from faixas_idade f where trim(f.sexo) = v_sexo and f.de = v_faixa;
        for v_j in 1 .. v_falta loop
          insert into animais (fazenda_id, sexo, raca_id, data_nascimento, nascimento_aproximado, lote_id, lote_original_id, brinco)
            values (v_para, v_sexo, v_raca, v_nasc, true, v_ld, v_ld, v_brincos[v_j]) returning id, numero_interno into v_criado, v_novo;
          insert into transferencia_animais (transferencia_id, animal_id, numero_destino, criado) values (v_id, v_criado, v_novo, true);
          v_novos := v_novos || v_criado;
        end loop;
        v_sem := v_sem + v_falta;
      end if;
      insert into movimentacao_itens (fazenda_id, movimentacao_id, animal_id, quantidade, sexo, raca_id, ferro_id, peso_kg, lote_original_id)
        select v_para, v_me, x.id, 1, x.sexo, x.raca_id, x.ferro_id, x.peso_atual_kg, v_ld from animais x where x.id = any (v_novos);
    end loop;
    if v_usa_de and v_q <> '{}'::jsonb then
      insert into estoque_fiscal_lanc (fazenda_id, data, tipo, quantidades, quantidades_gta, movimentacao_id, observacoes, created_by)
        values (v_de, v_data, 'movimentacao', jsonb_negar(v_q), '{}', v_ms1, 'Transferência nº ' || v_num || ' para ' || v_nome_para, auth.uid());
    end if;
    if (v_usa_de or v_usa_para) and v_q <> '{}'::jsonb then
      insert into estoque_fiscal_lanc (fazenda_id, data, tipo, quantidades, quantidades_gta, movimentacao_id, observacoes, created_by)
        values (v_para, v_data, 'movimentacao', v_q, '{}', v_me1, 'Transferência nº ' || v_num || ' de ' || v_nome_de, auth.uid());
    end if;
    -- gado de parceiro (com brinco): sai e entra no estoque do parceiro; não leva custo
    for k in select z.dono, jsonb_object_agg(z.k, z.n) q from (
        select animal_dono(x.id) dono, v_sexo::text || case when x.data_nascimento is null then v_faixa else faixa_fiscal(v_sexo, greatest(idade_meses(x.data_nascimento, v_data), 0)) end k, count(*)::int n
          from animais x where x.id = any (v_ids) group by 1, 2) z where z.dono is not null group by z.dono loop
      if v_usa_de then
        insert into estoque_fiscal_lanc (fazenda_id, data, tipo, dono, parceiro_id, quantidades, quantidades_gta, movimentacao_id, observacoes, created_by)
          values (v_de, v_data, 'movimentacao', 'terceiro', k.dono, jsonb_negar(k.q), '{}', v_ms1, 'Transferência nº ' || v_num || ' para ' || v_nome_para, auth.uid());
      end if;
      if v_usa_de or v_usa_para then
        insert into estoque_fiscal_lanc (fazenda_id, data, tipo, dono, parceiro_id, quantidades, quantidades_gta, movimentacao_id, observacoes, created_by)
          values (v_para, v_data, 'movimentacao', 'terceiro', k.dono, k.q, '{}', v_me1, 'Transferência nº ' || v_num || ' de ' || v_nome_de, auth.uid());
      end if;
    end loop;
    v_tot := v_tot + v_qtd;
  end loop;

  perform transferencia_docs(v_id, p);
  -- com GTA ou NF, conta também no estoque "Com GTA"; a GTA já emitida em Mais › GTA fica ligada (não conta duas vezes)
  update gtas x set movimentacao_id = (select m.id from movimentacoes m join estoque_fiscal_lanc l on l.movimentacao_id = m.id where m.transferencia_id = v_id and m.tipo = 'transferencia_saida' order by m.created_at limit 1)
    where v_usa_de and x.fazenda_id = v_de and x.direcao = 'saida' and x.movimentacao_id is null and x.venda_id is null
      and exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p->'gtas') = 'array' then p->'gtas' else '[]'::jsonb end) j where nullif(j->>'numero', '') is not null
                  and regexp_replace(upper(coalesce(j->>'uf', '') || (j->>'numero') || coalesce(j->>'serie', '')), '[^A-Z0-9]', '', 'g') = regexp_replace(upper(coalesce(x.numero, '')), '[^A-Z0-9]', '', 'g'));
  perform transferencia_fiscal(v_id);
  v_valor := coalesce((select -sum(c.valor) from custo_gado(v_data) c where c.tipo = 'transferencia' and c.origem_id = v_id and c.valor < 0), 0);
  update transferencias set valor = v_valor where id = v_id;
  return json_build_object('id', v_id, 'numero', v_num, 'cabecas', v_tot, 'renumerados', v_trocados, 'sem_cadastro', v_sem, 'valor', v_valor);
end $$;

/** Estoque de gado "Com GTA" da transferência: conta quando há NF ou GTA. */
create or replace function public.transferencia_fiscal(p_id uuid) returns void language sql security definer set search_path to 'public' as $$
  update estoque_fiscal_lanc l set quantidades_gta = case when t.nf_numero is not null or t.gta_numero is not null then l.quantidades else '{}'::jsonb end, nf_numero = t.nf_numero, gta_numero = t.gta_numero
    from movimentacoes m join transferencias t on t.id = m.transferencia_id where l.movimentacao_id = m.id and t.id = p_id
$$;
revoke all on function public.transferencia_fiscal(uuid) from public, anon, authenticated;

-- ===== 3. Custo do gado: a transferência tira o custo médio de uma fazenda e leva para a outra =====
create or replace function public.custo_gado(p_ate date)
returns table(data date, fazenda_id uuid, tipo text, origem text, origem_id uuid, documento text, historico text, pessoa text, cabecas numeric, valor numeric)
language plpgsql stable set search_path to 'public' as $$
#variable_conflict use_column
declare r record; v_cab numeric; v_pool numeric; v_custo numeric; jcab jsonb := '{}'; jsal jsonb := '{}'; v_f text; v_d text;
begin
  -- V297: todas as fazendas juntas, em ordem de data (o custo passa de uma para a outra na transferência)
  for r in
    with razao as (
      select e.fazenda_id as faz, e.data as d, e.tipo as t, m.venda_id as ven, m.transferencia_id as tra, m.tipo as mt, e.created_at as em,
        coalesce((select sum(nullif(q.v, '')::numeric) from jsonb_each_text(e.quantidades) q(k, v)), 0) as q
      from estoque_fiscal_lanc e left join movimentacoes m on m.id = e.movimentacao_id
      where e.dono = 'proprio' and e.tipo not in ('evolucao', 'comunicacao') and e.data <= p_ate
    ),
    ini as (select faz, min(d) as d, sum(q) as q from razao where t = 'inicial' group by faz)
    select c.fazenda_id as faz, c.data as d, 1::numeric as ord, c.created_at as em, 'compra'::text as t, 0::numeric as q, c.valor_total as v, c.id as oid,
        'Compra nº ' || c.numero as doc, 'Gado comprado: ' || coalesce(c.cabecas::text, '?') || ' cab.' as hist,
        (select p.nome from pessoas p where p.id = c.pessoa_id) as pes, c.cabecas::numeric as cab, null::uuid as tra, null::uuid as para
      from compras c
      where c.tipo = 'animais' and c.situacao <> 'cancelada' and c.data <= p_ate
        and not exists (select 1 from ini i join gado_custo_inicial g on g.fazenda_id = i.faz where i.faz = c.fazenda_id and c.data < i.d)
    union all
    select i.faz, i.d, 1, null, 'inicial', 0, round(i.q * g.valor_cabeca, 2), i.faz, 'Estoque inicial', 'Rebanho inicial: ' || i.q || ' cab.', null, i.q, null, null
      from ini i join gado_custo_inicial g on g.fazenda_id = i.faz where i.q > 0 and g.valor_cabeca > 0
    union all
    select z.faz, z.d, case when z.t = 'inicial' then 0 when z.q >= 0 then 2 else 3 end, z.em, z.t, z.q, 0, z.ven,
        'Venda nº ' || coalesce((select ve.numero::text from vendas ve where ve.id = z.ven), ''), null,
        (select p.nome from vendas ve join pessoas p on p.id = ve.pessoa_id where ve.id = z.ven), abs(z.q), null, null
      from razao z where z.q <> 0 and z.tra is null
    union all
    -- transferência com estoque de gado na origem: um evento só (sai e entra); sem estoque na origem, só entram as cabeças
    select t.fazenda_id, t.data, 2.5, t.created_at, 'transferencia', sum(z.q), 0, null, 'Transf. nº ' || t.numero, null, null, abs(sum(z.q)), t.id, t.para_fazenda_id
      from razao z join transferencias t on t.id = z.tra where z.mt = 'transferencia_saida' and z.q <> 0 group by t.id
    union all
    select z.faz, z.d, 2, z.em, 'entrada', z.q, 0, null, null, null, null, z.q, null, null
      from razao z where z.mt = 'transferencia_entrada' and z.q <> 0 and not exists (select 1 from razao y where y.tra = z.tra and y.mt = 'transferencia_saida')
    order by 2, 3, 4, 1, 8, 6, 13
  loop
    v_f := r.faz::text; v_cab := coalesce((jcab->>v_f)::numeric, 0); v_pool := coalesce((jsal->>v_f)::numeric, 0);
    if r.v <> 0 then
      v_pool := v_pool + r.v;
      return query select r.d, r.faz, r.t, case when r.t = 'compra' then 'compra' else 'estoque' end, r.oid, r.doc, r.hist, r.pes, r.cab, r.v;
    elsif r.t = 'transferencia' then
      v_custo := case when v_cab <= 0 then 0 when -r.q >= v_cab then v_pool else round(v_pool / v_cab * -r.q, 2) end;
      v_cab := greatest(v_cab + r.q, 0); v_pool := v_pool - v_custo; v_d := r.para::text;
      jcab := jsonb_set(jcab, array[v_d], to_jsonb(coalesce((jcab->>v_d)::numeric, 0) - r.q)); jsal := jsonb_set(jsal, array[v_d], to_jsonb(coalesce((jsal->>v_d)::numeric, 0) + v_custo));
      if v_custo <> 0 then
        return query select r.d, r.faz, r.t, 'estoque'::text, r.tra, r.doc, 'Custo do gado transferido (saída): ' || r.cab || ' cab.', null::text, r.cab, -v_custo;
        return query select r.d, r.para, r.t, 'estoque'::text, r.tra, r.doc, 'Custo do gado transferido (entrada): ' || r.cab || ' cab.', null::text, r.cab, v_custo;
      end if;
    elsif r.q > 0 then
      v_cab := v_cab + r.q;
    elsif r.oid is not null or r.t = 'morte' then
      v_custo := case when v_cab <= 0 or -r.q >= v_cab then v_pool else round(v_pool / v_cab * -r.q, 2) end;
      v_cab := greatest(v_cab + r.q, 0);
      v_pool := v_pool - v_custo;
      if v_custo <> 0 then
        return query select r.d, r.faz, case when r.oid is not null then 'venda' else 'morte' end, case when r.oid is not null then 'venda' else 'estoque' end,
          coalesce(r.oid, r.faz), case when r.oid is not null then r.doc else 'Morte' end,
          'Custo médio do gado: ' || r.cab || ' cab.', r.pes, r.cab, -v_custo;
      end if;
    else
      v_cab := greatest(v_cab + r.q, 0);
    end if;
    jcab := jsonb_set(jcab, array[v_f], to_jsonb(v_cab)); jsal := jsonb_set(jsal, array[v_f], to_jsonb(v_pool));
  end loop;
end $$;

-- ===== 4. Imobilizado: valores e depreciação acumulada vão com o bem; a depreciação dos meses antes da transferência fica na fazenda de origem =====
do $m$
declare d text; n text;
begin
  d := replace(pg_get_functiondef('public.movimentos_resultado(text[],date,date,text)'::regprocedure), chr(13), '');
  if position('g.tipo <> ''transferencia''' in d) = 0 then
    n := replace(d, 'where g.valor < 0 and g.data between p_de and p_ate', 'where g.valor < 0 and g.tipo <> ''transferencia'' and g.data between p_de and p_ate');
    if n = d then raise exception 'movimentos_resultado: trecho nao encontrado'; end if;
    execute n;
  end if;
  d := replace(pg_get_functiondef('public.depreciacao_mensal(date,date)'::regprocedure), chr(13), '');
  if position('rateio_anterior' in d) = 0 then
    n := replace(d, '  rat as (', '  quotas_f as ( -- V297: na data da quota, a fazenda e os centros de antes da transferência
    select q.id, coalesce(al.de, case when al.tem then null else q.fazenda_id end) as fazenda_id, q.numero, q.codigo_patrimonial, q.nome, q.exaustao, q.mes, q.quota, coalesce(al.tem, false) as antes, al.rat
    from quotas q left join lateral (
      select true as tem, x.de_fazenda_id as de, x.rateio_anterior as rat from imobilizado_alocacoes x
      where x.imobilizado_id = q.id and x.rateio_anterior is not null and x.data > (q.mes + interval ''1 month'' - interval ''1 day'')::date
      order by x.data, x.created_at limit 1) al on true
  ),
  rat as (
    select q.*, (j->>''centro_custo_id'')::uuid as centro, (j->>''percentual'')::numeric as percentual
    from quotas_f q, jsonb_array_elements(q.rat) j where q.antes
    union all');
    n := replace(n, 'from quotas q join imobilizado_rateios r on r.imobilizado_id = q.id', 'from quotas_f q join imobilizado_rateios r on r.imobilizado_id = q.id and not q.antes');
    n := replace(n, 'from quotas q join rateios_padrao rp', 'from quotas_f q join rateios_padrao rp');
    n := replace(n, 'where not exists (select 1 from imobilizado_rateios r where r.imobilizado_id = q.id)' || chr(10) || '    union all', 'where not (q.antes and jsonb_array_length(q.rat) > 0) and (q.antes or not exists (select 1 from imobilizado_rateios r where r.imobilizado_id = q.id))' || chr(10) || '    union all');
    n := replace(n, 'from quotas q' || chr(10) || '    where not exists (select 1 from imobilizado_rateios r where r.imobilizado_id = q.id)', 'from quotas_f q' || chr(10) || '    where not (q.antes and jsonb_array_length(q.rat) > 0) and (q.antes or not exists (select 1 from imobilizado_rateios r where r.imobilizado_id = q.id))');
    if (length(n) - length(replace(n, 'quotas_f', ''))) / 8 <> 5 then raise exception 'depreciacao_mensal: trechos nao encontrados'; end if;
    execute n;
  end if;
  d := replace(pg_get_functiondef('public.transferir_imobilizado(jsonb)'::regprocedure), chr(13), '');
  if position('rateio_anterior' in d) = 0 then
    n := replace(d, 'insert into imobilizado_alocacoes (imobilizado_id, data, de_fazenda_id, para_fazenda_id, observacoes)', 'insert into imobilizado_alocacoes (imobilizado_id, data, de_fazenda_id, para_fazenda_id, observacoes, rateio_anterior)');
    n := replace(n, 'nullif(trim(p->>''observacoes''),''''));', 'nullif(trim(p->>''observacoes''),''''),
    coalesce((select jsonb_agg(jsonb_build_object(''centro_custo_id'', x.centro_custo_id, ''percentual'', x.percentual)) from imobilizado_rateios x where x.imobilizado_id = v_id), ''[]''));');
    n := replace(n, 'insert into imobilizado_rateios values (v_id, v_centro, 100);', 'insert into imobilizado_rateios values (v_id, v_centro, 100);
  update frota_veiculos set centro_custo_id = v_centro where imobilizado_id = v_id; -- V297: a frota acompanha
  update frota_planos fp set fazenda_id = v_para from frota_veiculos fv where fv.id = fp.veiculo_id and fv.imobilizado_id = v_id and v_para is not null;');
    if position('v_id), ''[]''));' in n) = 0 or position('frota_planos' in n) = 0 then raise exception 'transferir_imobilizado: trechos nao encontrados'; end if;
    execute n;
  end if;
  -- gado prenhe: a agenda segue a fazenda onde o animal está
  d := replace(pg_get_functiondef((select oid from pg_proc where proname = 'agenda_automatica' and pronamespace = 'public'::regnamespace)), chr(13), '');
  if position('ax.fazenda_id = p_fazenda' in d) = 0 then
    n := replace(d, 'where e.fazenda_id = p_fazenda and e.tipo = ''dg'' and e.subtipo = ''prenhe''', 'where exists (select 1 from animais ax where ax.id = e.animal_id and ax.fazenda_id = p_fazenda and ax.situacao = ''ativo'') and e.tipo = ''dg'' and e.subtipo = ''prenhe''');
    if n = d then raise exception 'agenda_automatica: trecho nao encontrado'; end if;
    execute n;
  end if;
end $m$;

/** Valor de aquisição, depreciação acumulada e valor contábil do bem numa data (o que vai na transferência e na NF). */
create or replace function public.bem_valores(p_id uuid, p_data date) returns json language plpgsql stable security definer set search_path to 'public' as $$
declare b imobilizados%rowtype; v_dep numeric;
begin
  select * into b from imobilizados where id = p_id;
  if b.id is null or not acesso_fazenda(b.fazenda_id) then raise exception 'Bem não encontrado.'; end if;
  select coalesce(sum(d.valor), 0) into v_dep from depreciacao_mensal('1900-01-01', p_data) d where d.imobilizado_id = p_id;
  return json_build_object('valor_original', b.valor_aquisicao, 'depreciacao', v_dep, 'contabil', b.valor_aquisicao - v_dep, 'data_ativacao', b.data_ativacao, 'vida_util', b.vida_util,
    'vida_unidade', b.vida_unidade, 'residual_perc', b.residual_perc, 'metodo', b.metodo, 'categoria', b.categoria, 'documento', b.documento, 'chave_nfe', b.chave_nfe, 'codigo', b.codigo_patrimonial, 'nome', b.nome);
end $$;

create or replace function public.transferir_bem(p jsonb) returns json language plpgsql security definer set search_path to 'public' as $$
declare b imobilizados%rowtype; v_res json; v_id uuid; v_num int; v_centro uuid; v_val json; v_data date := coalesce(nullif(p->>'data','')::date, current_date);
begin
  select * into b from imobilizados where id = (p->>'id')::uuid;
  if b.id is null then raise exception 'Bem não encontrado.'; end if;
  if b.situacao = 'formacao' then raise exception 'Bem em formação não se transfere: conclua a formação antes.'; end if;
  v_val := bem_valores(b.id, v_data);
  v_res := public.transferir_imobilizado(p);
  select centro_custo_id into v_centro from imobilizado_rateios where imobilizado_id = b.id limit 1;
  insert into transferencias (fazenda_id, para_fazenda_id, data, tipo, destino, centro_custo_id, imobilizado_id, valor, valor_original, depreciacao_acumulada, dados_bem, observacoes)
    values (b.fazenda_id, nullif(p->>'para_fazenda_id','')::uuid, v_data, 'bem', 'imobilizado', v_centro, b.id,
            (v_val->>'contabil')::numeric, b.valor_aquisicao, (v_val->>'depreciacao')::numeric, v_val::jsonb, nullif(trim(p->>'observacoes'),''))
    returning id, numero into v_id, v_num;
  perform transferencia_docs(v_id, p);
  return json_build_object('id', v_id, 'numero', v_num, 'bem', b.numero, 'codigo', b.codigo_patrimonial, 'valores', v_val);
end $$;

do $m$
declare d text; n text;
begin
  d := replace(pg_get_functiondef('public.transferir_estoque(jsonb)'::regprocedure), chr(13), '');
  if position('transferencia_docs' in d) = 0 then
    n := replace(d, 'update transferencias set valor = v_total where id = v_id;', 'update transferencias set valor = v_total where id = v_id;' || chr(10) || '  perform transferencia_docs(v_id, p); -- V297');
    if n = d then raise exception 'transferir_estoque: trecho nao encontrado'; end if;
    execute n;
  end if;
end $m$;

create or replace function public.excluir_transferencia(p_id uuid) returns void language plpgsql security definer set search_path to 'public' as $$
declare t transferencias%rowtype; i record; a record; v_ult int; v_criados uuid[];
begin
  select * into t from transferencias where id = p_id;
  if t.id is null or not acesso_completo(t.fazenda_id) or not acesso_completo(t.para_fazenda_id) then raise exception 'Transferência não encontrada ou sem permissão.'; end if;
  if exists (select 1 from nfe_notas x where x.id = t.nfe_nota_id and x.situacao = 'autorizada' and x.ambiente = 1) then
    raise exception 'A NF-e nº % desta transferência está autorizada: cancele a nota antes de desfazer.', t.nf_numero;
  end if;
  if t.tipo = 'estoque' then
    delete from transferencias where id = p_id;          -- os movimentos de estoque saem junto
    if t.destino = 'estoque' then
      for i in select distinct insumo_id from transferencia_itens where transferencia_id = p_id loop perform conferir_saldo_insumo(t.para_fazenda_id, i.insumo_id); end loop;
    end if;
  elsif t.tipo = 'bem' then
    raise exception 'Para devolver o bem, faça uma nova transferência dele de volta.';
  else
    if exists (select 1 from transferencia_animais ta join animais x on x.id = ta.animal_id where ta.transferencia_id = p_id and (x.fazenda_id is distinct from t.para_fazenda_id or x.situacao <> 'ativo')) then
      raise exception 'Algum animal desta transferência já foi movimentado na outra fazenda (vendido, morto ou transferido): não dá para desfazer.';
    end if;
    v_criados := array(select animal_id from transferencia_animais where transferencia_id = p_id and criado);
    if exists (select 1 from movimentacao_itens mi join movimentacoes m on m.id = mi.movimentacao_id where mi.animal_id = any (v_criados) and m.transferencia_id is distinct from p_id) then
      raise exception 'Algum animal desta transferência já tem outra movimentação na outra fazenda: não dá para desfazer.';
    end if;
    for a in select ta.* from transferencia_animais ta where ta.transferencia_id = p_id and not ta.criado loop
      if exists (select 1 from animais where fazenda_id = t.fazenda_id and numero_interno = a.numero_origem and id <> a.animal_id) then
        update fazendas set animal_ultimo = animal_ultimo + 1 where id = t.fazenda_id returning animal_ultimo into v_ult;
      else v_ult := a.numero_origem; end if;
      update animais set fazenda_id = t.fazenda_id, lote_id = coalesce(a.lote_origem_id, t.lote_origem_id), numero_interno = v_ult, sexo_diferente_lote = false where id = a.animal_id;
    end loop;
    delete from transferencias where id = p_id;          -- movimentações e estoque de gado saem junto
    delete from animais where id = any (v_criados);      -- os que só existiam pela quantidade
  end if;
end $$;

-- ===== 5. NF-e emitida pelo sistema: autorizada, entra sozinha na transferência; cancelada, sai =====
create or replace function public.nfe_na_transferencia() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_t uuid;
begin
  v_t := nullif(new.dados #>> '{conferencia,transferencia_id}', '')::uuid;
  if v_t is null then return new; end if;
  if new.situacao = 'autorizada' and (tg_op = 'INSERT' or old.situacao is distinct from 'autorizada') then
    if new.ambiente = 1 then
      update transferencias set nfe_nota_id = new.id, nf_numero = new.numero::text, nf_serie = new.serie::text, nf_chave = new.chave where id = v_t;
      update movimentacoes m set nf_numero = new.numero::text, documento = concat_ws(' · ', 'Transf. nº ' || t.numero, 'NF ' || new.numero, 'GTA ' || t.gta_numero)
        from transferencias t where t.id = v_t and m.transferencia_id = t.id;
      perform transferencia_fiscal(v_t);
    end if;
  elsif new.situacao = 'cancelada' and tg_op = 'UPDATE' and old.situacao = 'autorizada' then
    update movimentacoes m set nf_numero = null, documento = concat_ws(' · ', 'Transf. nº ' || t.numero, 'GTA ' || t.gta_numero)
      from transferencias t where t.id = v_t and t.nfe_nota_id = new.id and m.transferencia_id = t.id;
    update transferencias set nf_numero = null, nf_serie = null, nf_chave = null, nfe_nota_id = null where id = v_t and nfe_nota_id = new.id;
    perform transferencia_fiscal(v_t);
  end if;
  return new;
end $$;
drop trigger if exists nfe_na_transferencia on public.nfe_notas;
create trigger nfe_na_transferencia after insert or update of situacao on public.nfe_notas for each row execute function public.nfe_na_transferencia();

-- ===== 6. O histórico do animal é visto na fazenda onde ele está =====
create or replace function public.vejo_animal(p_animal uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from animais a where a.id = p_animal and a.fazenda_id = any (minhas_fazendas()))
$$;
do $m$
declare x record;
begin
  for x in select * from (values ('animal_pesos', 'animal_id'), ('repro_eventos', 'animal_id'), ('reproducao', 'femea_id'), ('sanidade', 'animal_id'), ('acasalamentos', 'femea_id')) v(t, c) loop
    execute format('drop policy if exists %I on public.%I', x.t || '_do_animal', x.t);
    -- só o animal que veio de outra fazenda precisa desta regra
    execute format('create policy %I on public.%I for select to authenticated using (not coalesce(fazenda_id = any ((select minhas_fazendas())::uuid[]), false) and %I is not null and public.vejo_animal(%I))', x.t || '_do_animal', x.t, x.c, x.c);
  end loop;
end $m$;

revoke all on function public.exigir_pessoa(), public.nfe_na_transferencia(), public.transferir_gado_itens(jsonb), public.bem_valores(uuid, date), public.vejo_animal(uuid), public.transferir_bem(jsonb), public.excluir_transferencia(uuid) from public, anon;
grant execute on function public.transferir_gado_itens(jsonb), public.bem_valores(uuid, date), public.vejo_animal(uuid), public.transferir_bem(jsonb), public.excluir_transferencia(uuid) to authenticated;

-- ===== 7. A parceria vai com o animal; o acerto é na fazenda da saída (decisão do dono, 23/12/2026) =====
alter table public.parcerias add column if not exists fazenda_entrada_id uuid; -- só informação: onde o gado entrou (sem chave estrangeira: duas ligações com fazendas quebram a leitura do contrato)
alter table public.parcerias drop constraint if exists parcerias_fazenda_entrada_id_fkey;
alter table public.transferencias add column if not exists parcerias jsonb;

create or replace function public.parceria_acesso(p_id uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from parcerias p where p.id = p_id and acesso_fazenda(p.fazenda_id))
      or exists (select 1 from movimentacoes m join movimentacao_itens i on i.movimentacao_id = m.id join animais a on a.id = i.animal_id
                  where m.parceria_id = p_id and m.tipo = 'entrada_parceria' and acesso_fazenda(a.fazenda_id))
$$;
revoke all on function public.parceria_acesso(uuid) from public, anon;
grant execute on function public.parceria_acesso(uuid) to authenticated;
revoke all on function public.nfe_na_transferencia(), public.exigir_pessoa() from public, anon, authenticated;
drop policy if exists parcerias_do_animal on public.parcerias;
create policy parcerias_do_animal on public.parcerias for select to authenticated using (not coalesce(fazenda_id = any ((select minhas_fazendas())::uuid[]), false) and public.parceria_acesso(id));

/** Toda a parceria já está na outra fazenda? Então ela muda junto (nº novo se o dela já existir lá). Em parte: fica, e cada fazenda acerta o gado que sai dela. */
create or replace function public.transferencia_parcerias(p_id uuid, p_para uuid) returns void language plpgsql security definer set search_path to 'public' as $$
declare x record; v_num int; v_ant jsonb := '[]';
begin
  for x in select distinct pr.id, pr.numero, pr.fazenda_id, pr.fazenda_entrada_id from transferencia_animais ta join parcerias pr on pr.id = animal_parceria(ta.animal_id) where ta.transferencia_id = p_id and pr.fazenda_id <> p_para loop
    continue when exists (select 1 from movimentacoes m join movimentacao_itens i on i.movimentacao_id = m.id join animais a on a.id = i.animal_id
      where m.parceria_id = x.id and m.tipo = 'entrada_parceria' and a.situacao = 'ativo' and a.fazenda_id <> p_para and animal_parceria(a.id) = x.id);
    v_num := x.numero;
    if exists (select 1 from parcerias where fazenda_id = p_para and numero = v_num) then select max(numero) + 1 into v_num from parcerias where fazenda_id = p_para; end if;
    update parcerias set fazenda_id = p_para, numero = v_num, fazenda_entrada_id = coalesce(fazenda_entrada_id, x.fazenda_id) where id = x.id;
    perform parceria_gerar(x.id); -- os meses em aberto do apascentamento passam para a fazenda nova
    v_ant := v_ant || jsonb_build_object('id', x.id, 'numero', x.numero, 'fazenda', x.fazenda_id, 'entrada', x.fazenda_entrada_id, 'numero_novo', v_num);
  end loop;
  if v_ant <> '[]'::jsonb then update transferencias set parcerias = v_ant where id = p_id; end if;
end $$;
revoke all on function public.transferencia_parcerias(uuid, uuid) from public, anon, authenticated;

create or replace function public.dono_do_lote(p_lote uuid) returns uuid language sql stable security definer set search_path to 'public' as $$
  select case when count(*) = count(d) and count(distinct d) = 1 then min(d::text)::uuid end from (select animal_dono(id) d from animais where lote_id = p_lote and situacao = 'ativo') z
$$;
revoke all on function public.dono_do_lote(uuid) from public, anon, authenticated;

do $m$
declare d text; n text; f text; v_onde text := ' and (fazenda_id = v_faz or exists (select 1 from movimentacao_itens mi join movimentacoes mv on mv.id = mi.movimentacao_id join animais ax on ax.id = mi.animal_id
    where mv.parceria_id = parcerias.id and mv.tipo = ''entrada_parceria'' and ax.fazenda_id = v_faz and ax.situacao = ''ativo'')); -- V297: acerto na fazenda da saída';
begin
  foreach f in array array['lancar_saida_parceria', 'acerto_final_parceria'] loop
    d := replace(pg_get_functiondef((select oid from pg_proc where proname = f and pronamespace = 'public'::regnamespace)), chr(13), '');
    if position('ax.fazenda_id = v_faz' in d) = 0 then
      n := replace(d, 'where id = nullif(p->>''parceria'', '''')::uuid and fazenda_id = v_faz;', 'where id = nullif(p->>''parceria'', '''')::uuid' || v_onde);
      if n = d then raise exception '%: trecho nao encontrado', f; end if;
      execute n;
    end if;
  end loop;
  d := replace(pg_get_functiondef((select oid from pg_proc where proname = 'custo_parceria_animais' and pronamespace = 'public'::regnamespace)), chr(13), '');
  if position('parceria_acesso' in d) = 0 then
    n := replace(d, 'not public.acesso_fazenda(v_faz)', 'not public.parceria_acesso(p_parceria)');
    n := replace(n, 'where id = any (p_animais) and fazenda_id = v_faz)', 'where id = any (p_animais) and (fazenda_id = v_faz or public.animal_parceria(id) = p_parceria))');
    if position('parceria_acesso' in n) = 0 or position('animal_parceria(id) = p_parceria' in n) = 0 then raise exception 'custo_parceria_animais: trecho nao encontrado'; end if;
    execute n;
  end if;
  d := replace(pg_get_functiondef((select oid from pg_proc where proname = 'parceria_gerar' and pronamespace = 'public'::regnamespace)), chr(13), '');
  if position('parceria_acesso' in d) = 0 then
    n := replace(d, 'not acesso_fazenda(r.fazenda_id)', 'not parceria_acesso(p_id)');
    if n = d then raise exception 'parceria_gerar: trecho nao encontrado'; end if;
    execute n;
  end if;
  d := replace(pg_get_functiondef('public.transferir_gado_itens(jsonb)'::regprocedure), chr(13), '');
  if position('transferencia_parcerias' in d) = 0 then
    n := regexp_replace(d, '\n      -- o acerto da parceria é da fazenda onde ela foi aberta\n[^\n]*\n[^\n]*Dê a saída da parceria antes[^\n]*', '');
    if n = d then raise exception 'transferir 1'; end if; d := n;
    -- a entrada fica 1 milésimo depois da saída (a ordem conta na permanência por lote)
    n := replace(d, 'insert into movimentacoes (fazenda_id, data, tipo, lote_destino_id, documento, observacoes, transferencia_id)
        values (v_para, v_data, ''transferencia_entrada'', v_ld,', 'insert into movimentacoes (created_at, fazenda_id, data, tipo, lote_destino_id, documento, observacoes, transferencia_id)
        values (now() + interval ''1 millisecond'', v_para, v_data, ''transferencia_entrada'', v_ld,');
    if n = d then raise exception 'transferir 2'; end if; d := n;
    n := replace(d, '  perform transferencia_fiscal(v_id);', '  perform transferencia_fiscal(v_id);' || chr(10) || '  perform transferencia_parcerias(v_id, v_para);');
    if n = d then raise exception 'transferir 3'; end if;
    execute n;
  end if;
  -- lote só de um parceiro: o gado sem brinco vai pela quantidade (lote misturado: próprio pela quantidade; o do parceiro, pelo nº)
  d := replace(pg_get_functiondef('public.transferir_gado_itens(jsonb)'::regprocedure), chr(13), '');
  if position('dono_do_lote' in d) = 0 then
    n := replace(d, 'and (v_lo is null or x.lote_id = v_lo) and not x.id = any (v_ids) and not x.id = any (v_todos) and animal_dono(x.id) is null',
      'and (v_lo is null or x.lote_id = v_lo) and not x.id = any (v_ids) and not x.id = any (v_todos) and animal_dono(x.id) is not distinct from dono_do_lote(v_lo)');
    if n = d then raise exception 'transferir 4'; end if;
    execute n;
  end if;
  d := replace(pg_get_functiondef('public.excluir_transferencia(uuid)'::regprocedure), chr(13), '');
  if position('t.parcerias' in d) = 0 then
    n := replace(d, '    delete from transferencias where id = p_id;          -- movimentações e estoque de gado saem junto', '    for a in select (j->>''id'')::uuid id, (j->>''numero'')::int numero, (j->>''fazenda'')::uuid fazenda, nullif(j->>''entrada'', '''')::uuid entrada from jsonb_array_elements(coalesce(t.parcerias, ''[]'')) j loop
      update parcerias set fazenda_id = a.fazenda, numero = a.numero, fazenda_entrada_id = a.entrada where id = a.id;
      perform parceria_gerar(a.id);
    end loop;
    delete from transferencias where id = p_id;          -- movimentações e estoque de gado saem junto');
    if n = d then raise exception 'excluir: trecho nao encontrado'; end if;
    execute n;
  end if;
end $m$;

select 'V297 ok | travas: ' || (select count(*) from pg_trigger where tgname = 'trg_exigir_pessoa') || ' | gado: ' || (select count(*) from public.custo_gado(current_date)) as conferencia;
