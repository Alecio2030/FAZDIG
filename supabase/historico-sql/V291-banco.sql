-- Fazenda Digital V291 - Estoque: o que faltar na fazenda sai sozinho de outra. Trato do dia: parceiro paga a parte dele todo mês,
-- pelo preço da última compra ou pelo informado na dieta; a leitura de cocho do App de Campo passa a ajustar o trato.
-- Não apaga nem altera lançamentos já feitos. Pode rodar mais de uma vez.

-- ============ 1. ESTOQUE DE OUTRA FAZENDA ============
-- O consumo continua lançado na fazenda onde aconteceu. O que falta vem de outra num par de movimentos (saída lá, entrada aqui) preso ao consumo:
-- excluído o consumo, o par sai junto e o estoque volta para onde estava. A entrada é 'retorno' para não mudar o custo médio.
alter table public.estoque_movimentos add column if not exists suprimento_de uuid references public.estoque_movimentos(id) on delete cascade;
create index if not exists estoque_movimentos_suprimento on public.estoque_movimentos (suprimento_de) where suprimento_de is not null;

create or replace function public.custo_medio_outras(p_insumo uuid) returns numeric
language sql stable security definer set search_path to 'public' as $$
  select case when sum(quantidade) > 0 then round(sum(quantidade * valor_unitario) / sum(quantidade), 6) end
    from estoque_movimentos where insumo_id = p_insumo and tipo = 'entrada' and coalesce(valor_unitario, 0) > 0
$$;
-- Preço médio da fazenda; se ela não comprou, o das outras
create or replace function public.custo_medio_insumo(p_insumo uuid, p_fazenda uuid, p_data date) returns numeric
language sql stable set search_path to 'public' as $$
  select coalesce(
    (select case when sum(quantidade) > 0 then round(sum(quantidade * valor_unitario) / sum(quantidade), 6) end from estoque_movimentos
      where insumo_id = p_insumo and fazenda_id = p_fazenda and tipo = 'entrada' and coalesce(valor_unitario, 0) > 0 and data <= p_data),
    (select case when sum(quantidade) > 0 then round(sum(quantidade * valor_unitario) / sum(quantidade), 6) end from estoque_movimentos
      where insumo_id = p_insumo and fazenda_id = p_fazenda and tipo = 'entrada' and coalesce(valor_unitario, 0) > 0),
    public.custo_medio_outras(p_insumo))
$$;

-- Outras fazendas com saldo: primeiro o estoque geral (fazenda padrão), depois as do mesmo CPF/CNPJ, depois a de maior saldo
create or replace function public.estoque_outras_fazendas(p_fazenda uuid, p_insumo uuid) returns table(fazenda_id uuid, nome text, saldo numeric)
language sql stable security definer set search_path to 'public' as $$
  select f.id, btrim(regexp_replace(f.nome, '\s+', ' ', 'g')), s.v
    from fazendas f
    join lateral (select sum(case when m.tipo = 'saida' then -m.quantidade else m.quantidade end) as v from estoque_movimentos m where m.fazenda_id = f.id and m.insumo_id = p_insumo) s on s.v > 0.0005
   where f.id <> p_fazenda and f.ativa and f.tipo is distinct from 'particular'
   order by (f.id = public.fazenda_padrao()) desc nulls last,
            (f.cpf_cnpj is not distinct from (select x.cpf_cnpj from fazendas x where x.id = p_fazenda)) desc, s.v desc, f.nome
$$;
-- Quanto dá para usar: o saldo da fazenda mais o das outras
create or replace function public.saldo_uso(p_fazenda uuid, p_insumo uuid) returns numeric
language sql stable security definer set search_path to 'public' as $$
  select public.saldo_insumo(p_fazenda, p_insumo) + coalesce((select sum(o.saldo) from public.estoque_outras_fazendas(p_fazenda, p_insumo) o), 0)
$$;
-- Para as telas
create or replace function public.estoque_outras(p_fazenda uuid, p_insumos uuid[]) returns json
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not public.acesso_fazenda(p_fazenda) then raise exception 'Você não tem acesso a esta fazenda.'; end if;
  return coalesce((select json_agg(json_build_object('insumo', i.id, 'saldo', o.s, 'onde', o.onde))
    from unnest(p_insumos) i(id) cross join lateral (select sum(x.saldo) as s, string_agg(x.nome, ', ') as onde from public.estoque_outras_fazendas(p_fazenda, i.id) x) o where o.s > 0), '[]'::json);
end $$;

create or replace function public.trg_estoque_suprir() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare v_falta numeric; v_q numeric; o record; v_nome text;
begin
  if tg_op = 'UPDATE' then
    if new.valor_unitario is distinct from old.valor_unitario then update estoque_movimentos set valor_unitario = new.valor_unitario where suprimento_de = new.id; end if;
    return null;
  end if;
  select btrim(regexp_replace(nome, '\s+', ' ', 'g')) into v_nome from fazendas where id = new.fazenda_id;
  perform pg_advisory_xact_lock(hashtext('estoque' || new.insumo_id::text));
  if new.tipo = 'saida' then
    v_falta := least(new.quantidade, -public.saldo_insumo(new.fazenda_id, new.insumo_id)); -- o saldo já desconta esta saída
    if v_falta <= 0.0005 then return null; end if;
    for o in select * from public.estoque_outras_fazendas(new.fazenda_id, new.insumo_id) loop
      v_q := round(least(v_falta, o.saldo), 3);
      continue when v_q <= 0;
      insert into estoque_movimentos (fazenda_id, insumo_id, data, tipo, quantidade, valor_unitario, observacoes, suprimento_de) values
        (o.fazenda_id, new.insumo_id, new.data, 'saida', v_q, new.valor_unitario, 'Usado em: ' || v_nome || coalesce(' – ' || new.observacoes, ''), new.id),
        (new.fazenda_id, new.insumo_id, new.data, 'retorno', v_q, new.valor_unitario, 'Veio do estoque de: ' || o.nome, new.id);
      v_falta := v_falta - v_q;
      exit when v_falta <= 0.0005;
    end loop;
  else -- sobra da atividade: volta para a fazenda de onde veio
    v_falta := new.quantidade;
    for o in
      select m.fazenda_id, btrim(regexp_replace(f.nome, '\s+', ' ', 'g')) as nome,
             sum(case when m.tipo = 'saida' then m.quantidade else -m.quantidade end) as saldo
        from estoque_movimentos m join estoque_movimentos c on c.id = m.suprimento_de join fazendas f on f.id = m.fazenda_id
       where c.atividade_id = new.atividade_id and m.insumo_id = new.insumo_id and m.fazenda_id <> new.fazenda_id
       group by m.fazenda_id, f.nome having sum(case when m.tipo = 'saida' then m.quantidade else -m.quantidade end) > 0.0005 loop
      v_q := round(least(v_falta, o.saldo), 3);
      continue when v_q <= 0;
      insert into estoque_movimentos (fazenda_id, insumo_id, data, tipo, quantidade, valor_unitario, observacoes, suprimento_de) values
        (new.fazenda_id, new.insumo_id, new.data, 'saida', v_q, new.valor_unitario, 'Sobra devolvida ao estoque de: ' || o.nome, new.id),
        (o.fazenda_id, new.insumo_id, new.data, 'retorno', v_q, new.valor_unitario, 'Sobra devolvida por: ' || v_nome, new.id);
      v_falta := v_falta - v_q;
      exit when v_falta <= 0.0005;
    end loop;
  end if;
  return null;
end $$;
-- Só consumo (sanidade, trato, lavoura, frota, sal no cocho). Venda e transferência continuam só com o estoque da própria fazenda.
drop trigger if exists trg_estoque_suprir on public.estoque_movimentos;
create trigger trg_estoque_suprir after insert on public.estoque_movimentos for each row
  when (new.suprimento_de is null and ((new.tipo = 'retorno' and new.atividade_id is not null)
     or (new.tipo = 'saida' and new.venda_id is null and new.transferencia_id is null
         and coalesce(new.sanidade_id, new.fornecimento_id, new.atividade_id, new.frota_abastecimento_id, new.frota_manutencao_id, new.frota_uso_id, new.campo_registro_id) is not null)))
  execute function public.trg_estoque_suprir();
drop trigger if exists trg_estoque_suprir_valor on public.estoque_movimentos;
create trigger trg_estoque_suprir_valor after update of valor_unitario on public.estoque_movimentos for each row
  when (new.suprimento_de is null and new.tipo in ('saida', 'retorno')) execute function public.trg_estoque_suprir();

-- ============ 2. TRATO: PREÇO, PROPRIEDADE E COBRANÇA ============
-- Preço da última compra: da própria fazenda; senão, de qualquer uma; sem compra, o valor da última entrada
create or replace function public.preco_ultima_compra(p_insumo uuid, p_fazenda uuid, p_data date) returns numeric
language sql stable security definer set search_path to 'public' as $$
  select m.valor_unitario from estoque_movimentos m
   where m.insumo_id = p_insumo and m.tipo = 'entrada' and coalesce(m.valor_unitario, 0) > 0 and m.transferencia_id is null
   order by (m.data <= p_data) desc, (m.compra_id is not null) desc, (m.fazenda_id = p_fazenda) desc, m.data desc, m.created_at desc limit 1
$$;
create or replace function public.preco_kg_ultima(p_alimento uuid, p_fazenda uuid) returns numeric
language sql stable security definer set search_path to 'public' as $$
  select round(public.preco_ultima_compra(a.insumo_id, p_fazenda, current_date) * public.kg_para_estoque(a.insumo_id, 1), 4) from alimentos a where a.id = p_alimento and a.insumo_id is not null
$$;
create or replace function public.conta_trato(p_insumo uuid, p_centro uuid, p_faz uuid) returns uuid
language sql stable security definer set search_path to 'public' as $$
  select coalesce((select c.id from plano_contas c where c.id = public.conta_do_insumo(p_insumo, p_centro) and c.codigo not like '%.999'),
    (select x.id from plano_contas g join plano_contas x on x.codigo = g.codigo || '.02.' || coalesce((
        select case when lower(coalesce(i.categoria, '')) in ('silagem', 'volumoso') then '005'
                    when lower(coalesce(i.categoria, '')) in ('sal_mineral', 'nucleo_mineral', 'sal', 'proteinado', 'suplemento') then '003' end from insumos i where i.id = p_insumo), '004')
      where g.codigo ~ '^4\.[0-9]{2}$' and g.fazenda_id = p_faz and x.ativa order by g.codigo limit 1),
    public.conta_a_classificar(p_faz))
$$;
do $m$
declare d text := pg_get_functiondef('public.movimentos_resultado(text[], date, date, text)'::regprocedure); n text;
begin
  if position('conta_trato' in d) = 0 then
    n := replace(d, E'coalesce(public.conta_do_insumo(em.insumo_id, cl.id), public.conta_a_classificar(em.fazenda_id)),\n      -round(em.quantidade * coalesce(em.valor_unitario, 0), 2),',
                    E'public.conta_trato(em.insumo_id, cl.id, em.fazenda_id),\n      -round(em.quantidade * coalesce(em.valor_unitario, 0), 2),');
    if n = d then raise exception 'movimentos_resultado: trecho nao encontrado'; end if;
    execute n;
  end if;
  d := pg_get_functiondef('public.eventos_patrimonial(date)'::regprocedure);
  if position('suprimento_de' in d) = 0 then
    n := replace(d, 'em.transferencia_id, em.id)', 'em.transferencia_id, em.suprimento_de, em.id)');
    n := replace(n, 'when em.transferencia_id is not null then ''Transferência''', 'when em.transferencia_id is not null then ''Transferência''' || chr(10) || '           when em.suprimento_de is not null then ''Estoque de outra fazenda''');
    if position('suprimento_de' in n) = 0 then raise exception 'eventos_patrimonial: trecho nao encontrado'; end if;
    execute n;
  end if;
end $m$;

-- Como cobrar de cada dono (sem linha: todo mês, pela parte dele nos custos da parceria; sem parceria ou %, tudo)
create table if not exists public.trato_acordos (
  id uuid primary key default gen_random_uuid(),
  fazenda_id uuid not null references public.fazendas(id) on delete cascade,
  pessoa_id uuid not null references public.pessoas(id),
  parceria_id uuid references public.parcerias(id) on delete cascade,
  modo text not null check (modo in ('mes', 'acerto', 'custo')),
  perc numeric check (perc > 0 and perc <= 100),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create unique index if not exists trato_acordos_um on public.trato_acordos (fazenda_id, pessoa_id, coalesce(parceria_id, '00000000-0000-0000-0000-000000000000'::uuid));
-- De quem era o gado em cada trato (fica guardado: a parceria encerra, o animal sai)
create table if not exists public.fornecimento_donos (
  id uuid primary key default gen_random_uuid(),
  fazenda_id uuid not null references public.fazendas(id) on delete cascade,
  fornecimento_id uuid not null references public.fornecimentos(id) on delete cascade,
  pessoa_id uuid references public.pessoas(id),           -- nulo = gado próprio
  parceria_id uuid references public.parcerias(id) on delete set null,
  cabecas int not null,
  fracao numeric not null,                                -- parte do trato (pelo peso; sem o peso de todos, por cabeça)
  modo text not null check (modo in ('mes', 'acerto', 'custo')),
  perc numeric not null default 100,
  created_at timestamptz not null default now()
);
create index if not exists fornecimento_donos_f on public.fornecimento_donos (fornecimento_id);
create index if not exists fornecimento_donos_p on public.fornecimento_donos (fazenda_id, pessoa_id) where pessoa_id is not null;
create table if not exists public.trato_cobrancas (
  id uuid primary key default gen_random_uuid(),
  fazenda_id uuid not null references public.fazendas(id) on delete cascade,
  pessoa_id uuid not null references public.pessoas(id),
  parceria_id uuid references public.parcerias(id) on delete set null,
  mes date not null,
  created_at timestamptz not null default now()
);
create unique index if not exists trato_cobrancas_um on public.trato_cobrancas (fazenda_id, pessoa_id, coalesce(parceria_id, '00000000-0000-0000-0000-000000000000'::uuid), mes);
alter table public.lancamentos add column if not exists trato_cobranca_id uuid references public.trato_cobrancas(id);
alter table public.lancamentos add column if not exists trato_parte text;
create index if not exists lancamentos_trato on public.lancamentos (trato_cobranca_id) where trato_cobranca_id is not null;
do $m$
declare t text;
begin
  foreach t in array array['trato_acordos', 'fornecimento_donos', 'trato_cobrancas'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select public.e_admin_sistema()) or fazenda_id = any ((select public.minhas_fazendas())::uuid[]))', t || '_select', t);
    execute format('drop trigger if exists zz_senha_master on public.%I', t);
    execute format('create trigger zz_senha_master before delete or update on public.%I for each row execute function public.senha_master_trava('''')', t);
  end loop;
end $m$;

create or replace function public.trato_guardar_donos(p_fornecimento uuid) returns void
language plpgsql security definer set search_path to 'public' as $$
declare f fornecimentos%rowtype;
begin
  select * into f from fornecimentos where id = p_fornecimento;
  delete from fornecimento_donos where fornecimento_id = f.id;
  insert into fornecimento_donos (fazenda_id, fornecimento_id, pessoa_id, parceria_id, cabecas, fracao, modo, perc)
  select f.fazenda_id, f.id, g.dono, g.parc, g.n, g.fr,
         case when g.dono is null then 'custo' when ac.modo is not null then ac.modo when pr.perc_dieta_parceiro = 0 then 'custo'
              when pr.custos_pagos_por = 'parceiro' then 'acerto' else 'mes' end,
         coalesce(ac.perc, nullif(pr.perc_dieta_parceiro, 0), 100)
    from (select x.dono, case when x.dono is not null then x.parc end as parc, count(*)::int as n,
                 case when bool_and(x.todos) and max(x.total) > 0 then sum(x.peso) / max(x.total) else count(*)::numeric / max(x.cab) end as fr
            from (select public.animal_dono(a.id) as dono, public.animal_parceria(a.id) as parc, w.peso,
                         count(*) over () = count(w.peso) over () as todos, sum(w.peso) over () as total, count(*) over () as cab
                    from animais a cross join lateral (select public.peso_animal_em(a.id, f.data) as peso) w
                   where a.lote_id = f.lote_id and a.situacao = 'ativo') x
           group by 1, 2) g
    left join parcerias pr on pr.id = g.parc
    left join trato_acordos ac on ac.fazenda_id = f.fazenda_id and ac.pessoa_id = g.dono and ac.parceria_id is not distinct from g.parc;
end $$;

-- O título do mês do parceiro: um só em aberto, que cresce a cada trato. O já recebido não muda: o que faltar vai em outro.
create or replace function public.trato_cobrar(p_fazenda uuid, p_pessoa uuid, p_parceria uuid, p_mes date) returns void
language plpgsql security definer set search_path to 'public' as $$
declare v_mes date := date_trunc('month', p_mes)::date; c uuid; t record; v_custo numeric; v_dif numeric; v_val numeric; v_ja numeric; v_id uuid; v_parte text; v_conta uuid; v_centro uuid; v_ins uuid; v_desc text; v_venc date;
begin
  select id into c from trato_cobrancas where fazenda_id = p_fazenda and pessoa_id = p_pessoa and parceria_id is not distinct from p_parceria and mes = v_mes for update;
  select sum(f.valor_cobrado * d.fracao * d.perc / 100) as total, sum(f.valor_custo * d.fracao * d.perc / 100) as custo, max(f.data) as ate, max(d.cabecas) as cab,
         sum(k.kg * d.fracao) as kg, count(distinct f.lote_id) as lotes, (array_agg(f.lote_id))[1] as lote, max(d.perc) as perc into t
    from fornecimento_donos d join fornecimentos f on f.id = d.fornecimento_id
    cross join lateral (select coalesce(sum(kg_servido), 0) as kg from fornecimento_itens where fornecimento_id = f.id) k
   where d.fazenda_id = p_fazenda and d.pessoa_id = p_pessoa and d.parceria_id is not distinct from p_parceria and d.modo = 'mes'
     and f.data >= v_mes and f.data < (v_mes + interval '1 month')::date and f.situacao <> 'sem_trato';
  if c is null then
    if coalesce(t.total, 0) < 0.01 then return; end if;
    insert into trato_cobrancas (fazenda_id, pessoa_id, parceria_id, mes) values (p_fazenda, p_pessoa, p_parceria, v_mes) returning id into c;
  end if;
  -- título cancelado: o usuário não quer cobrar este mês
  if exists (select 1 from lancamentos where trato_cobranca_id = c and situacao = 'cancelado') then return; end if;
  -- até o custo = ressarcimento (diminui a despesa); o que passar = venda de insumos (receita)
  v_custo := round(least(coalesce(t.total, 0), coalesce(t.custo, 0)), 2);
  v_dif := round(coalesce(t.total, 0), 2) - v_custo;
  if t.lotes = 1 then select id into v_centro from centros_custo where lote_id = t.lote limit 1; end if;
  select em.insumo_id into v_ins from estoque_movimentos em join fornecimento_donos d on d.fornecimento_id = em.fornecimento_id join fornecimentos f on f.id = d.fornecimento_id
   where d.fazenda_id = p_fazenda and d.pessoa_id = p_pessoa and f.data >= v_mes and f.data < (v_mes + interval '1 month')::date
   group by em.insumo_id order by sum(em.quantidade * coalesce(em.valor_unitario, 0)) desc limit 1;
  v_desc := 'Trato de ' || to_char(v_mes, 'MM/YYYY') || ' – ' || coalesce(t.cab, 0) || ' cab.' || coalesce(' – parceria nº ' || (select numero from parcerias where id = p_parceria), '')
            || case when t.perc < 100 then ' – ' || replace(trim(trailing '.' from trim(trailing '0' from t.perc::numeric(6,2)::text)), '.', ',') || '% do custo' else '' end;
  v_venc := greatest((v_mes + interval '1 month 9 days')::date, coalesce(t.ate, v_mes));
  foreach v_parte in array array['custo', 'diferenca'] loop
    v_val := case v_parte when 'custo' then v_custo else v_dif end;
    select coalesce(sum(l.valor), 0) into v_ja from lancamentos l where l.trato_cobranca_id = c and l.trato_parte = v_parte
       and (coalesce(l.valor_pago, 0) > 0 or exists (select 1 from baixas b where b.lancamento_id = l.id and b.situacao in ('pendente', 'confirmada')));
    v_val := v_val - v_ja;
    select l.id into v_id from lancamentos l where l.trato_cobranca_id = c and l.trato_parte = v_parte and coalesce(l.valor_pago, 0) = 0
       and not exists (select 1 from baixas b where b.lancamento_id = l.id and b.situacao in ('pendente', 'confirmada')) order by l.created_at, l.numero limit 1;
    -- recebimento estornado: volta a ser um título só
    delete from lancamentos l where l.trato_cobranca_id = c and l.trato_parte = v_parte and l.id <> v_id and coalesce(l.valor_pago, 0) = 0
       and not exists (select 1 from baixas b where b.lancamento_id = l.id and b.situacao in ('pendente', 'confirmada'));
    if v_val < 0.01 then
      if v_id is not null then delete from lancamentos where id = v_id; end if;
    else
      v_conta := case v_parte when 'custo' then public.conta_trato(v_ins, v_centro, p_fazenda) else public.conta_do_tipo('venda_materiais', p_fazenda) end;
      if v_id is null then
        insert into lancamentos (fazenda_id, tipo, pessoa_id, descricao, conta_contabil_id, centro_custo_id, valor, data_emissao, data_vencimento, vencimento_original, situacao, parcela, total_parcelas, trato_cobranca_id, trato_parte, created_by)
        values (p_fazenda, 'receber', p_pessoa, v_desc || case v_parte when 'diferenca' then ' (diferença do preço cobrado)' else '' end, v_conta, case v_parte when 'custo' then v_centro end, v_val, t.ate, v_venc, v_venc, 'aberto', 1, 1, c, v_parte, auth.uid());
      else -- o vencimento que o usuário mudou fica
        update lancamentos set valor = v_val, data_emissao = t.ate, descricao = v_desc || case v_parte when 'diferenca' then ' (diferença do preço cobrado)' else '' end, conta_contabil_id = v_conta,
               centro_custo_id = case v_parte when 'custo' then v_centro end where id = v_id;
      end if;
    end if;
  end loop;
end $$;

create or replace function public.atualizar_valores_trato(p_fornecimento uuid) returns void
language plpgsql security definer set search_path to 'public' as $$
declare v_custo numeric; v_kg numeric; v_tipo text; v_preco numeric; v_ultima numeric; f fornecimentos%rowtype; r record;
begin
  select * into f from fornecimentos where id = p_fornecimento;
  select coalesce(sum(quantidade * coalesce(valor_unitario, 0)), 0) into v_custo from estoque_movimentos where fornecimento_id = p_fornecimento and tipo = 'saida';
  -- V291: cada alimento pelo preço da última compra; sem preço no estoque, o do cadastro do alimento
  select coalesce(sum(fi.kg_servido), 0),
         coalesce(sum(fi.kg_servido * coalesce(public.preco_ultima_compra(fi.insumo_id, f.fazenda_id, f.data) * public.kg_para_estoque(fi.insumo_id, 1), a.preco_kg_mn, 0)), 0)
    into v_kg, v_ultima from fornecimento_itens fi left join alimentos a on a.id = fi.alimento_id where fi.fornecimento_id = p_fornecimento;
  select d.preco_tipo, d.preco_kg_informado into v_tipo, v_preco from dietas d where d.id = f.dieta_id;
  update fornecimentos set valor_custo = round(v_custo, 2),
         valor_cobrado = round(case when v_tipo = 'informado' and coalesce(v_preco, 0) > 0 then v_kg * v_preco else v_ultima end, 2)
   where id = p_fornecimento;
  if not exists (select 1 from fornecimento_donos where fornecimento_id = p_fornecimento) then perform public.trato_guardar_donos(p_fornecimento); end if;
  for r in select distinct pessoa_id, parceria_id from fornecimento_donos where fornecimento_id = p_fornecimento and pessoa_id is not null loop
    perform public.trato_cobrar(f.fazenda_id, r.pessoa_id, r.parceria_id, f.data);
  end loop;
end $$;

-- Mudar como se cobra: vale para o mês atual inteiro e daí em diante
create or replace function public.trato_definir_cobranca(p json) returns json
language plpgsql security definer set search_path to 'public' as $$
declare v_faz uuid := (p->>'fazenda')::uuid; v_pes uuid := (p->>'pessoa')::uuid; v_par uuid := nullif(p->>'parceria', '')::uuid; v_modo text := p->>'modo'; v_perc numeric := nullif(p->>'perc', '')::numeric; v_mes date := date_trunc('month', current_date)::date;
begin
  if v_faz is null or not public.acesso_completo(v_faz) then raise exception 'Só quem tem acesso completo muda a cobrança do trato.'; end if;
  if v_modo is null or v_modo not in ('mes', 'acerto', 'custo') then raise exception 'Informe como cobrar o trato.'; end if;
  if v_modo = 'acerto' and v_par is null then raise exception 'Só dá para deixar para o acerto final quando o gado está numa parceria.'; end if;
  if v_perc is not null and (v_perc <= 0 or v_perc > 100) then raise exception 'O percentual do parceiro fica entre 0 e 100.'; end if;
  if v_par is not null and not exists (select 1 from parcerias where id = v_par and fazenda_id = v_faz and pessoa_id = v_pes) then raise exception 'Parceria não encontrada.'; end if;
  if v_modo <> 'mes' and exists (select 1 from trato_cobrancas c join lancamentos l on l.trato_cobranca_id = c.id where c.fazenda_id = v_faz and c.pessoa_id = v_pes and c.parceria_id is not distinct from v_par and c.mes = v_mes
       and (coalesce(l.valor_pago, 0) > 0 or exists (select 1 from baixas b where b.lancamento_id = l.id and b.situacao in ('pendente', 'confirmada')))) then
    raise exception 'O trato deste mês já tem recebimento. Estorne o recebimento antes de mudar a cobrança.';
  end if;
  delete from trato_acordos where fazenda_id = v_faz and pessoa_id = v_pes and parceria_id is not distinct from v_par;
  insert into trato_acordos (fazenda_id, pessoa_id, parceria_id, modo, perc) values (v_faz, v_pes, v_par, v_modo, v_perc);
  update fornecimento_donos d set modo = v_modo, perc = coalesce(v_perc, (select nullif(perc_dieta_parceiro, 0) from parcerias where id = v_par), 100)
    from fornecimentos f where f.id = d.fornecimento_id and d.fazenda_id = v_faz and d.pessoa_id = v_pes and d.parceria_id is not distinct from v_par and f.data >= v_mes;
  perform public.trato_cobrar(v_faz, v_pes, v_par, v_mes);
  return json_build_object('ok', true);
end $$;

-- O mês de cada parceiro, para a tela
create or replace function public.trato_mes_parceiros(p_fazenda uuid, p_data date) returns json
language plpgsql stable security definer set search_path to 'public' as $$
declare v_mes date := date_trunc('month', p_data)::date;
begin
  if not public.acesso_fazenda(p_fazenda) then raise exception 'Você não tem acesso a esta fazenda.'; end if;
  return coalesce((select json_agg(json_build_object('pessoa', x.pessoa_id, 'nome', pe.nome, 'parceria', x.parceria_id, 'parceria_numero', pr.numero, 'cabecas', x.cab, 'dias', x.dias, 'kg', x.kg,
      'valor', round(x.total, 2), 'parte', round(x.parte, 2), 'modo', x.modo, 'perc', x.perc,
      'titulos', (select coalesce(json_agg(json_build_object('id', l.id, 'numero', l.numero, 'valor', l.valor, 'situacao', l.situacao, 'vencimento', l.data_vencimento) order by l.numero), '[]'::json)
                    from trato_cobrancas c join lancamentos l on l.trato_cobranca_id = c.id
                   where c.fazenda_id = p_fazenda and c.pessoa_id = x.pessoa_id and c.parceria_id is not distinct from x.parceria_id and c.mes = v_mes)) order by pe.nome)
    from (select d.pessoa_id, d.parceria_id, max(d.cabecas) as cab, count(distinct f.data) as dias, round(sum(d.fracao * (select coalesce(sum(kg_servido), 0) from fornecimento_itens where fornecimento_id = f.id)), 1) as kg,
                 sum(f.valor_cobrado * d.fracao) as total, sum(case when d.modo = 'mes' then f.valor_cobrado * d.fracao * d.perc / 100 else 0 end) as parte,
                 (array_agg(d.modo order by f.data desc))[1] as modo, (array_agg(d.perc order by f.data desc))[1] as perc
            from fornecimento_donos d join fornecimentos f on f.id = d.fornecimento_id
           where d.fazenda_id = p_fazenda and d.pessoa_id is not null and f.data >= v_mes and f.data < (v_mes + interval '1 month')::date
           group by d.pessoa_id, d.parceria_id) x
    join pessoas pe on pe.id = x.pessoa_id left join parcerias pr on pr.id = x.parceria_id), '[]'::json);
end $$;

-- O trato já cobrado por mês (ou que a fazenda resolveu não cobrar) não entra de novo no acerto final
create or replace function public.trato_ja_cobrado(p_fornecimento uuid, p_parceria uuid) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select p_parceria is not null and exists (select 1 from fornecimento_donos d join fornecimentos f on f.id = d.fornecimento_id
    where d.fornecimento_id = p_fornecimento and d.parceria_id = p_parceria and (d.modo = 'custo' or (d.modo = 'mes' and not exists (
      select 1 from trato_cobrancas c join lancamentos l on l.trato_cobranca_id = c.id and l.situacao = 'cancelado'
       where c.parceria_id = p_parceria and c.mes = date_trunc('month', f.data)::date))))
$$;
do $m$
declare d text; n text;
begin
  d := pg_get_functiondef('public.custo_por_animal_parceria(uuid[], date, date, uuid)'::regprocedure);
  if position('trato_ja_cobrado' in d) = 0 then
    n := replace(d, 'where f.lote_id in (select lote_id from lts) and f.data between p_de and p_ate', 'where f.lote_id in (select lote_id from lts) and f.data between p_de and p_ate and not public.trato_ja_cobrado(f.id, p_parceria)');
    if n = d then raise exception 'custo_por_animal_parceria: trecho nao encontrado'; end if;
    execute n;
  end if;
  d := pg_get_functiondef('public.custo_parceria_animais(uuid, date, date, uuid[])'::regprocedure);
  if position('trato_ja_cobrado' in d) = 0 then
    n := replace(d, 'from fornecimentos where lote_id = any (v_lotes) and data between p_de and p_ate', 'from fornecimentos where lote_id = any (v_lotes) and data between p_de and p_ate and not public.trato_ja_cobrado(id, p_parceria)');
    if n = d then raise exception 'custo_parceria_animais: trecho nao encontrado'; end if;
    execute n;
  end if;

  d := pg_get_functiondef('public.baixar_item_trato(uuid)'::regprocedure);
  if position('saldo_uso' in d) = 0 then
    n := replace(d, 'public.saldo_insumo(f.fazenda_id, it.insumo_id)', 'public.saldo_uso(f.fazenda_id, it.insumo_id)');
    if n = d then raise exception 'baixar_item_trato: trecho nao encontrado'; end if;
    execute n;
  end if;
  -- refazer o trato refaz também de quem é o gado; no trato corrigido à mão, a leitura vale para os dias seguintes
  d := pg_get_functiondef('public.refazer_trato_dia(uuid, date)'::regprocedure);
  if position('fornecimento_donos' in d) = 0 then
    n := replace(d, 'if f.id is null or f.situacao <> ''automatico'' then return; end if;', 'if f.id is null then return; end if;' || chr(10)
      || '  if f.situacao <> ''automatico'' then' || chr(10) || '    update fornecimentos set fator_cocho = (public.fatores_trato(p_lote, p_data, f.dieta_id)).fator_cocho where id = f.id;' || chr(10) || '    return;' || chr(10) || '  end if;');
    n := replace(n, 'delete from fornecimento_itens where fornecimento_id = f.id;', 'delete from fornecimento_itens where fornecimento_id = f.id;' || chr(10) || '  delete from fornecimento_donos where fornecimento_id = f.id;');
    if position('fornecimento_donos' in n) = 0 or position('(public.fatores_trato' in n) = 0 then raise exception 'refazer_trato_dia: trecho nao encontrado'; end if;
    execute n;
  end if;
  d := pg_get_functiondef('public.campo_pacote(uuid)'::regprocedure);
  if position('saldo_uso' in d) = 0 then
    n := replace(d, 'saldo_insumo(p_fazenda, i.id)', 'saldo_uso(p_fazenda, i.id)');
    if n = d then raise exception 'campo_pacote: trecho nao encontrado'; end if;
    execute n;
  end if;
  d := pg_get_functiondef('public.campo_aplicar(campo_registros)'::regprocedure);
  if position('campo_leitura_cocho' in d) = 0 then
    n := regexp_replace(d, '(perform gerar_fornecimentos\(c\.fazenda_id\);.*?where id = v_lote\.id;)', E'\\1\n    perform public.campo_leitura_cocho(v_lote.id, d->>''leitura'');');
    if n = d then raise exception 'campo_aplicar: trecho nao encontrado'; end if;
    execute n;
  end if;
end $m$;

-- ============ 3. LEITURA DE COCHO PELO APP DE CAMPO ============
-- O trato desse dia já foi servido: a leitura ajusta dos dias seguintes em diante
create or replace function public.campo_leitura_cocho(p_fornecimento uuid, p_leitura text) returns void
language plpgsql security definer set search_path to 'public' as $$
declare f fornecimentos%rowtype; v_nota int; x date;
begin
  v_nota := case when p_leitura ~ '^[0-4]' then left(p_leitura, 1)::int when p_leitura ilike 'limpo%' then 1 when p_leitura ilike 'pouca%' then 2 when p_leitura ilike 'muita%' or p_leitura ilike 'n_o comeu%' then 4 end;
  if v_nota is null then return; end if;
  select * into f from fornecimentos where id = p_fornecimento;
  delete from cocho_leituras where fazenda_id = f.fazenda_id and data = f.data and numero = 1 and lote_id = f.lote_id and curral_id is null;
  insert into cocho_leituras (fazenda_id, data, numero, lote_id, nota, observacoes) values (f.fazenda_id, f.data, 1, f.lote_id, v_nota, 'App de Campo');
  update fornecimentos set fator_cocho = (public.fatores_trato(f.lote_id, f.data, f.dieta_id)).fator_cocho where id = f.id;
  for x in select data from fornecimentos where lote_id = f.lote_id and data > f.data and situacao = 'automatico' order by data loop perform public.refazer_trato_dia(f.lote_id, x); end loop;
end $$;

revoke all on function public.trg_estoque_suprir(), public.trato_guardar_donos(uuid), public.trato_cobrar(uuid, uuid, uuid, date), public.trato_ja_cobrado(uuid, uuid), public.campo_leitura_cocho(uuid, text),
  public.estoque_outras_fazendas(uuid, uuid), public.saldo_uso(uuid, uuid) from public, anon, authenticated;
revoke all on function public.custo_medio_outras(uuid), public.estoque_outras(uuid, uuid[]), public.preco_ultima_compra(uuid, uuid, date), public.preco_kg_ultima(uuid, uuid), public.conta_trato(uuid, uuid, uuid),
  public.trato_definir_cobranca(json), public.trato_mes_parceiros(uuid, date) from public, anon;
grant execute on function public.custo_medio_outras(uuid), public.estoque_outras(uuid, uuid[]), public.preco_ultima_compra(uuid, uuid, date), public.preco_kg_ultima(uuid, uuid), public.conta_trato(uuid, uuid, uuid),
  public.trato_definir_cobranca(json), public.trato_mes_parceiros(uuid, date) to authenticated;

select 'V291 ok | tratos lançados: ' || (select count(*) from public.fornecimentos) || ' | parceiros com cobrança de trato: ' || (select count(distinct pessoa_id) from public.trato_cobrancas) as conferencia;
