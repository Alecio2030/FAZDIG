-- Fazenda Digital V292 - Contagem de estoque (insumos e gado), com o saldo à mostra ou às cegas; ajuste do estoque de insumos pela contagem.
-- Não apaga nem altera lançamentos já feitos. Pode rodar mais de uma vez.

create table if not exists public.contagens (
  id uuid primary key default gen_random_uuid(),
  fazenda_id uuid not null references public.fazendas(id) on delete cascade,
  numero int not null,
  tipo text not null check (tipo in ('insumos', 'gado')),
  data date not null,
  cega boolean not null default false,
  situacao text not null default 'contando' check (situacao in ('contando', 'comparando', 'encerrada')),
  observacoes text,
  encerrada_em timestamptz,
  encerrada_por uuid,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (fazenda_id, numero)
);
create table if not exists public.contagem_itens (
  id uuid primary key default gen_random_uuid(),
  fazenda_id uuid not null references public.fazendas(id) on delete cascade,
  contagem_id uuid not null references public.contagens(id) on delete cascade,
  insumo_id uuid references public.insumos(id),
  lote_id uuid references public.lotes(id),               -- gado: nulo = animais sem lote
  sexo text check (sexo in ('M', 'F')),
  contado numeric(14,3) check (contado >= 0),              -- nulo = não contado
  saldo numeric,                                           -- guardados ao encerrar
  valor_unitario numeric,
  ajustado boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists contagem_itens_c on public.contagem_itens (contagem_id);
create unique index if not exists contagem_itens_insumo on public.contagem_itens (contagem_id, insumo_id) where insumo_id is not null;
alter table public.estoque_movimentos add column if not exists contagem_id uuid references public.contagens(id);
create index if not exists estoque_movimentos_contagem on public.estoque_movimentos (contagem_id) where contagem_id is not null;
do $m$
declare t text;
begin
  foreach t in array array['contagens', 'contagem_itens'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select public.e_admin_sistema()) or fazenda_id = any ((select public.minhas_fazendas())::uuid[]))', t || '_select', t);
    execute format('drop trigger if exists zz_senha_master on public.%I', t);
    execute format('create trigger zz_senha_master before delete or update on public.%I for each row execute function public.senha_master_trava('''')', t);
  end loop;
end $m$;

-- Saldo no dia da contagem
create or replace function public.contagem_saldo(p_item uuid) returns numeric
language sql stable security definer set search_path to 'public' as $$
  select case when i.insumo_id is not null then
      (select coalesce(sum(case when m.tipo = 'saida' then -m.quantidade else m.quantidade end), 0) from estoque_movimentos m
        where m.fazenda_id = c.fazenda_id and m.insumo_id = i.insumo_id and m.data <= c.data and m.contagem_id is distinct from c.id)
    else (select count(*) from animais a where a.fazenda_id = c.fazenda_id and a.situacao = 'ativo' and a.lote_id is not distinct from i.lote_id and a.sexo = i.sexo) end
    from contagem_itens i join contagens c on c.id = i.contagem_id where i.id = p_item
$$;

create or replace function public.contagem_abrir(p json) returns uuid
language plpgsql security definer set search_path to 'public' as $$
declare v_faz uuid := (p->>'fazenda')::uuid; v_tipo text := p->>'tipo'; v_data date := coalesce(nullif(p->>'data', '')::date, current_date); v_id uuid; v_n int; v_todos boolean := coalesce((p->>'todos')::boolean, false);
  v_cats text[] := array(select json_array_elements_text(case when json_typeof(p->'categorias') = 'array' then p->'categorias' else '[]'::json end));
begin
  if v_faz is null or not public.acesso_fazenda(v_faz) then raise exception 'Você não tem acesso a esta fazenda.'; end if;
  if v_tipo is null or v_tipo not in ('insumos', 'gado') then raise exception 'Escolha o que vai contar: insumos ou gado.'; end if;
  if v_data > current_date then raise exception 'A data da contagem não pode ser futura.'; end if;
  if v_tipo = 'gado' then v_data := current_date; end if; -- o rebanho é comparado com o de hoje
  perform pg_advisory_xact_lock(hashtext('contagem' || v_faz::text));
  select coalesce(max(numero), 0) + 1 into v_n from contagens where fazenda_id = v_faz;
  insert into contagens (fazenda_id, numero, tipo, data, cega, observacoes) values (v_faz, v_n, v_tipo, v_data, coalesce((p->>'cega')::boolean, false), nullif(trim(p->>'obs'), '')) returning id into v_id;
  if v_tipo = 'insumos' then
    insert into contagem_itens (fazenda_id, contagem_id, insumo_id)
    select v_faz, v_id, i.id from insumos i
     where (cardinality(v_cats) = 0 or i.categoria = any (v_cats))
       and ((v_todos and i.ativo) or exists (select 1 from estoque_movimentos m where m.fazenda_id = v_faz and m.insumo_id = i.id));
  else
    insert into contagem_itens (fazenda_id, contagem_id, lote_id, sexo)
    select v_faz, v_id, l.id, s.sexo from lotes l cross join (values ('M'), ('F')) s(sexo)
     where l.fazenda_id = v_faz and l.situacao = 'ativo' and (l.sexo is null or l.sexo = s.sexo or exists (select 1 from animais a where a.lote_id = l.id and a.situacao = 'ativo' and a.sexo = s.sexo));
    insert into contagem_itens (fazenda_id, contagem_id, lote_id, sexo)
    select v_faz, v_id, null, s.sexo from (values ('M'), ('F')) s(sexo) where exists (select 1 from animais a where a.fazenda_id = v_faz and a.situacao = 'ativo' and a.lote_id is null);
  end if;
  if not exists (select 1 from contagem_itens where contagem_id = v_id) then
    raise exception '%', case v_tipo when 'gado' then 'Esta fazenda não tem lotes nem animais para contar.' else 'Nenhum produto com movimento nesta fazenda. Marque "Todos os produtos do cadastro".' end;
  end if;
  return v_id;
end $$;

-- Às cegas, o saldo só aparece depois de terminar a contagem
create or replace function public.contagem_ler(p_id uuid) returns json
language plpgsql stable security definer set search_path to 'public' as $$
declare c contagens%rowtype; v_ve boolean;
begin
  select * into c from contagens where id = p_id;
  if not found or not public.acesso_fazenda(c.fazenda_id) then raise exception 'Contagem não encontrada.'; end if;
  v_ve := not (c.cega and c.situacao = 'contando');
  return json_build_object('id', c.id, 'fazenda_id', c.fazenda_id, 'numero', c.numero, 'tipo', c.tipo, 'data', c.data, 'cega', c.cega, 'situacao', c.situacao, 'observacoes', c.observacoes, 've_saldo', v_ve,
    'itens', coalesce((select json_agg(json_build_object('id', x.id, 'insumo', x.insumo_id, 'nome', x.nome, 'categoria', x.categoria, 'unidade', x.unidade, 'lote', x.lote_id, 'lote_numero', x.numero, 'lote_descricao', x.descricao, 'curral', x.curral, 'sexo', x.sexo,
          'contado', x.contado, 'ajustado', x.ajustado, 'saldo', case when v_ve then x.s end, 'custo', case when v_ve then x.v end) order by x.categoria, lower(x.nome), x.numero nulls last, x.sexo desc)
        from (select i.*, n.nome, n.categoria, n.unidade, l.numero, l.descricao, a.nome as curral,
                     case when not v_ve then null when c.situacao = 'encerrada' then i.saldo else public.contagem_saldo(i.id) end as s,
                     case when not v_ve or i.insumo_id is null then null when c.situacao = 'encerrada' then i.valor_unitario else public.custo_medio_insumo(i.insumo_id, c.fazenda_id, c.data) end as v
                from contagem_itens i left join insumos n on n.id = i.insumo_id left join lotes l on l.id = i.lote_id left join areas a on a.id = l.manga_id where i.contagem_id = c.id) x), '[]'::json));
end $$;

create or replace function public.contagem_salvar(p json) returns void
language plpgsql security definer set search_path to 'public' as $$
declare c contagens%rowtype; x json;
begin
  select * into c from contagens where id = (p->>'id')::uuid for update;
  if not found or not public.acesso_fazenda(c.fazenda_id) then raise exception 'Contagem não encontrada.'; end if;
  if c.situacao = 'encerrada' then raise exception 'Esta contagem já foi encerrada. Para mudar, desfaça antes.'; end if;
  for x in select * from json_array_elements(coalesce(p->'itens', '[]'::json)) loop
    if nullif(x->>'contado', '')::numeric < 0 then raise exception 'Quantidade negativa.'; end if;
    if c.tipo = 'gado' and nullif(x->>'contado', '')::numeric <> trunc(nullif(x->>'contado', '')::numeric) then raise exception 'O gado é contado em cabeças inteiras.'; end if;
    update contagem_itens set contado = nullif(x->>'contado', '')::numeric where id = (x->>'id')::uuid and contagem_id = c.id;
  end loop;
end $$;

create or replace function public.contagem_incluir_produto(p_id uuid, p_insumo uuid) returns void
language plpgsql security definer set search_path to 'public' as $$
declare c contagens%rowtype;
begin
  select * into c from contagens where id = p_id;
  if not found or not public.acesso_fazenda(c.fazenda_id) then raise exception 'Contagem não encontrada.'; end if;
  if c.tipo <> 'insumos' or c.situacao = 'encerrada' then raise exception 'Não dá para incluir produto nesta contagem.'; end if;
  insert into contagem_itens (fazenda_id, contagem_id, insumo_id) values (c.fazenda_id, c.id, p_insumo) on conflict (contagem_id, insumo_id) where insumo_id is not null do nothing;
end $$;

create or replace function public.contagem_comparar(p_id uuid) returns void
language plpgsql security definer set search_path to 'public' as $$
declare c contagens%rowtype;
begin
  select * into c from contagens where id = p_id for update;
  if not found or not public.acesso_fazenda(c.fazenda_id) then raise exception 'Contagem não encontrada.'; end if;
  if not exists (select 1 from contagem_itens where contagem_id = c.id and contado is not null) then raise exception 'Informe pelo menos uma quantidade contada.'; end if;
  update contagens set situacao = 'comparando' where id = c.id and situacao = 'contando';
end $$;

-- Encerra. Insumos: acerta o saldo dos itens escolhidos (nulo = todos os contados); a diferença vai para o consumo. Gado: só guarda o resultado.
create or replace function public.contagem_encerrar(p json) returns json
language plpgsql security definer set search_path to 'public' as $$
declare c contagens%rowtype; r record; v_dif numeric; v_vu numeric; v_n int := 0; v_menos numeric := 0; v_mais numeric := 0; v_sem int := 0;
  v_so uuid[] := case when json_typeof(p->'itens') = 'array' then array(select json_array_elements_text(p->'itens')::uuid) end; v_zerar boolean := coalesce((p->>'zerar')::boolean, false);
begin
  select * into c from contagens where id = (p->>'id')::uuid for update;
  if not found or not public.acesso_completo(c.fazenda_id) then raise exception 'Contagem não encontrada, ou o seu acesso é só para lançar.'; end if;
  if c.situacao = 'encerrada' then raise exception 'Esta contagem já foi encerrada.'; end if;
  if c.situacao = 'contando' then raise exception 'Termine a contagem e confira as diferenças antes de encerrar.'; end if;
  if v_zerar then update contagem_itens set contado = 0 where contagem_id = c.id and contado is null; end if;
  for r in select * from contagem_itens where contagem_id = c.id loop
    update contagem_itens set saldo = public.contagem_saldo(r.id) where id = r.id returning saldo into r.saldo;
    continue when r.insumo_id is null;
    v_vu := public.custo_medio_insumo(r.insumo_id, c.fazenda_id, c.data);
    update contagem_itens set valor_unitario = v_vu where id = r.id;
    v_dif := r.contado - r.saldo;
    continue when r.contado is null or abs(v_dif) < 0.0005 or (v_so is not null and not r.id = any (v_so));
    insert into estoque_movimentos (fazenda_id, insumo_id, data, tipo, quantidade, valor_unitario, contagem_id, observacoes)
    values (c.fazenda_id, r.insumo_id, c.data, 'ajuste', v_dif, coalesce(v_vu, 0), c.id, 'Contagem nº ' || c.numero || case when v_dif < 0 then ': faltou (consumo)' else ': sobrou' end);
    update contagem_itens set ajustado = true where id = r.id;
    v_n := v_n + 1;
    if v_vu is null then v_sem := v_sem + 1; end if;
    if v_dif < 0 then v_menos := v_menos - v_dif * coalesce(v_vu, 0); else v_mais := v_mais + v_dif * coalesce(v_vu, 0); end if;
  end loop;
  update contagens set situacao = 'encerrada', encerrada_em = now(), encerrada_por = auth.uid() where id = c.id;
  return json_build_object('ajustados', v_n, 'consumo', round(v_menos, 2), 'sobra', round(v_mais, 2), 'sem_preco', v_sem);
end $$;

create or replace function public.contagem_desfazer(p_id uuid) returns void
language plpgsql security definer set search_path to 'public' as $$
declare c contagens%rowtype;
begin
  select * into c from contagens where id = p_id for update;
  if not found or not public.acesso_completo(c.fazenda_id) then raise exception 'Contagem não encontrada, ou o seu acesso é só para lançar.'; end if;
  if c.situacao <> 'encerrada' then raise exception 'Esta contagem ainda não foi encerrada.'; end if;
  delete from estoque_movimentos where contagem_id = c.id;
  update contagem_itens set ajustado = false, saldo = null, valor_unitario = null where contagem_id = c.id;
  update contagens set situacao = 'comparando', encerrada_em = null, encerrada_por = null where id = c.id;
end $$;

create or replace function public.excluir_contagem(p_id uuid) returns void
language plpgsql security definer set search_path to 'public' as $$
declare c contagens%rowtype;
begin
  select * into c from contagens where id = p_id for update;
  if not found or not public.acesso_completo(c.fazenda_id) then raise exception 'Contagem não encontrada, ou o seu acesso é só para lançar.'; end if;
  if c.situacao = 'encerrada' then raise exception 'Desfaça a contagem antes de excluir: o estoque volta ao que era.'; end if;
  delete from contagens where id = c.id;
end $$;

-- Conta do consumo sem centro de custo, pelo tipo do produto
create or replace function public.conta_consumo(p_insumo uuid, p_faz uuid) returns uuid
language sql stable security definer set search_path to 'public' as $$
  select coalesce((select x.id from plano_contas g join plano_contas x on x.codigo = g.codigo || '.' || (
      select case when k in ('fertilizante', 'adubo', 'corretivo') then '01.001' when k = 'defensivo' then case when coalesce(i.atributos->>'classe', '') ~* 'inset|fung' then '01.003' else '01.002' end when k = 'semente' then '01.004'
                  when k = 'racao' then '02.004' when k in ('silagem', 'volumoso') then '02.005' when k in ('sal_mineral', 'nucleo_mineral', 'sal', 'proteinado', 'suplemento') then '02.003'
                  when k in ('medicamento', 'vacina') then '02.008' when k in ('semen', 'embriao') then '02.009' when k = 'combustivel' then '10.010' when k = 'peca' then '10.011' else '10.099' end
        from insumos i cross join lateral (select lower(coalesce(i.categoria, '')) as k) z where i.id = p_insumo)
      where g.codigo ~ '^4\.[0-9]{2}$' and g.fazenda_id = p_faz and x.ativa order by g.codigo limit 1), public.conta_a_classificar(p_faz))
$$;
do $m$
declare d text; n text; a text;
begin
  d := pg_get_functiondef('public.movimentos_resultado(text[], date, date, text)'::regprocedure);
  if position('conta_consumo' in d) = 0 then
    a := '    select em.data, public.conta_do_tipo(''cmv_materiais'', em.fazenda_id)';
    n := replace(d, a, '    select em.data, public.conta_consumo(em.insumo_id, em.fazenda_id), round(em.quantidade * coalesce(em.valor_unitario, 0), 2),
      ''contagem'', ct.id, ''Contagem nº '' || ct.numero, ''Diferença da contagem: '' || coalesce((select i.nome from insumos i where i.id = em.insumo_id), ''''), null::text, null::text
    from estoque_movimentos em join contagens ct on ct.id = em.contagem_id
    where em.data between p_de and p_ate and coalesce(em.valor_unitario, 0) > 0
    union all
' || a);
    if n = d then raise exception 'movimentos_resultado: trecho nao encontrado'; end if;
    execute n;
  end if;
  d := pg_get_functiondef('public.eventos_patrimonial(date)'::regprocedure);
  if position('contagem_id' in d) = 0 then
    n := replace(d, 'em.suprimento_de, em.id)', 'em.suprimento_de, em.contagem_id, em.id)');
    n := replace(n, 'when em.suprimento_de is not null then ''Estoque de outra fazenda''', 'when em.suprimento_de is not null then ''Estoque de outra fazenda''' || chr(10) || '           when em.contagem_id is not null then ''Contagem de estoque''');
    if position('em.contagem_id, em.id' in n) = 0 or position('Contagem de estoque' in n) = 0 then raise exception 'eventos_patrimonial: trecho nao encontrado'; end if;
    execute n;
  end if;
  d := pg_get_functiondef('public.senha_master_rotas()'::regprocedure);
  if position('contagem_desfazer' in d) = 0 then
    n := replace(d, '"animal_peso":', '"contagem_desfazer": {"m":"tudo","t":["contagens"]},' || chr(10) || '    "animal_peso":');
    if n = d then raise exception 'senha_master_rotas: trecho nao encontrado'; end if;
    execute n;
  end if;
end $m$;

revoke all on function public.contagem_saldo(uuid) from public, anon, authenticated;
revoke all on function public.contagem_abrir(json), public.contagem_ler(uuid), public.contagem_salvar(json), public.contagem_incluir_produto(uuid, uuid), public.contagem_comparar(uuid), public.contagem_encerrar(json),
  public.contagem_desfazer(uuid), public.excluir_contagem(uuid), public.conta_consumo(uuid, uuid) from public, anon;
grant execute on function public.contagem_abrir(json), public.contagem_ler(uuid), public.contagem_salvar(json), public.contagem_incluir_produto(uuid, uuid), public.contagem_comparar(uuid), public.contagem_encerrar(json),
  public.contagem_desfazer(uuid), public.excluir_contagem(uuid), public.conta_consumo(uuid, uuid) to authenticated;

select 'V292 ok | contagens: ' || (select count(*) from public.contagens) as conferencia;
