-- V229: Frota › Uso de veículos e máquinas
-- Uso próprio, bem cedido a terceiro, serviço de máquina de terceiro e uso particular, numa aba só.
-- Saída e retorno com data/hora e hodômetro/horímetro, checklist (tanque, avarias, foto), apontamentos por dia,
-- cobrança (só combustível, km, hora, diária ou valor fechado) e os lançamentos no fechamento:
--   cedido com cobrança      -> Contas a receber (Receita de Locação de Máquinas e Veículos)
--   particular ressarcido    -> Contas a receber de quem paga (Recuperação de Custos da Frota)
--   particular sem ressarcir -> despesa do sócio no Particular (PL) e recuperação na fazenda, encontro no mesmo caixa
--   serviço de terceiro      -> despesa (Serviços de Máquinas e Veículos de Terceiros) e Contas a pagar,
--                               descontando o diesel do tanque da fazenda entregue a ele (sai do estoque)
--   uso próprio / cedido sem cobrança -> só registra (o custo do bem já está na fazenda: não conta duas vezes)
-- Não apaga nem altera dados; pode rodar mais de uma vez.

-- ---------- contas e tipos ----------
do $$
declare v record;
begin
  for v in select * from (values
      ('3.01.10.004', 'Receita de Locação de Máquinas e Veículos'),
      ('3.01.10.005', 'Recuperação de Custos da Frota (Uso Particular)'),
      ('4.01.01.016', 'Serviços de Máquinas e Veículos de Terceiros'),
      ('4.01.02.022', 'Serviços de Máquinas e Veículos de Terceiros'),
      ('4.01.10.017', 'Serviços de Máquinas e Veículos de Terceiros')) x(cod, nome) loop
    if not exists (select 1 from public.plano_contas where codigo like left(v.cod, 8) || '%' and lower(nome) = lower(v.nome)) then
      perform public.conta_garantir(v.cod, v.nome, true);
    end if;
  end loop;
end $$;

insert into public.tipos_lancamento (chave, nome, uso, conta_id, ordem, ativo, padrao)
select 'receita_locacao', 'Locação de máquinas e veículos (bem cedido)', 'sistema', id, 50, true, false from public.plano_contas where codigo = '3.01.10.004'
on conflict (chave) do nothing;
insert into public.tipos_lancamento (chave, nome, uso, conta_id, ordem, ativo, padrao)
select 'recupera_frota', 'Recuperação de custos da frota (uso particular)', 'sistema', id, 51, true, false from public.plano_contas where codigo = '3.01.10.005'
on conflict (chave) do nothing;
insert into public.tipos_lancamento (chave, nome, uso, conta_id, ordem, ativo, padrao)
select 'servico_maquinas', 'Serviço de máquinas e veículos de terceiros', 'sistema', id, 52, true, false from public.plano_contas where codigo = '4.01.01.016'
on conflict (chave) do nothing;

-- ---------- tabelas ----------
create table if not exists public.frota_usos (
  id uuid primary key default gen_random_uuid(),
  fazenda_id uuid not null references public.fazendas(id),
  numero integer,
  tipo text not null check (tipo in ('proprio', 'cedido', 'terceiro', 'particular')),
  veiculo_id uuid references public.frota_veiculos(id),
  bem_terceiro text,
  placa_terceiro text,
  medidor text not null default 'km' check (medidor in ('km', 'horas', 'nenhum')),
  pessoa_id uuid references public.pessoas(id),
  motorista_id uuid references public.pessoas(id),
  quem_usa text,
  socio_unidade_id uuid references public.fazendas(id),
  socio_centro_id uuid references public.centros_custo(id),
  inicio_em timestamptz not null,
  leitura_inicio numeric,
  tanque_inicio text,
  avarias_inicio text,
  foto_inicio text,
  fim_em timestamptz,
  leitura_fim numeric,
  tanque_fim text,
  avarias_fim text,
  foto_fim text,
  descricao text,
  cobranca text not null default 'sem' check (cobranca in ('sem', 'combustivel', 'km', 'hora', 'diaria', 'fechado')),
  preco numeric,
  quantidade numeric,
  valor numeric not null default 0,
  ressarcir boolean not null default false,
  avista boolean not null default false,
  conta_bancaria_id uuid references public.contas_bancarias(id),
  vencimento date,
  diesel_insumo_id uuid references public.insumos(id),
  diesel_litros numeric,
  diesel_valor numeric not null default 0,
  lancamento_id uuid,
  compra_id uuid,
  lanc_particular_id uuid,
  observacoes text,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create index if not exists frota_usos_faz on public.frota_usos (fazenda_id, inicio_em desc);
create index if not exists frota_usos_vei on public.frota_usos (veiculo_id);

create table if not exists public.frota_uso_rateios (
  uso_id uuid not null references public.frota_usos(id) on delete cascade,
  centro_custo_id uuid not null references public.centros_custo(id),
  percentual numeric not null
);
create table if not exists public.frota_uso_apontamentos (
  id uuid primary key default gen_random_uuid(),
  uso_id uuid not null references public.frota_usos(id) on delete cascade,
  data date not null,
  hora_inicio time,
  hora_fim time,
  quantidade numeric,
  descricao text
);

alter table public.estoque_movimentos add column if not exists frota_uso_id uuid references public.frota_usos(id) on delete cascade;
alter table public.lancamentos add column if not exists frota_uso_id uuid;

drop trigger if exists trg_numerar on public.frota_usos;
create trigger trg_numerar before insert on public.frota_usos for each row execute function public.numerar_generico();

alter table public.frota_usos enable row level security;
alter table public.frota_uso_rateios enable row level security;
alter table public.frota_uso_apontamentos enable row level security;
drop policy if exists frota_usos_select on public.frota_usos;
drop policy if exists frota_usos_insert on public.frota_usos;
drop policy if exists frota_usos_update on public.frota_usos;
drop policy if exists frota_usos_delete on public.frota_usos;
create policy frota_usos_select on public.frota_usos for select using (acesso_fazenda(fazenda_id));
create policy frota_usos_insert on public.frota_usos for insert with check (acesso_fazenda(fazenda_id));
create policy frota_usos_update on public.frota_usos for update using (acesso_fazenda(fazenda_id)) with check (acesso_fazenda(fazenda_id));
create policy frota_usos_delete on public.frota_usos for delete using (acesso_fazenda(fazenda_id));
drop policy if exists frota_uso_rateios_all on public.frota_uso_rateios;
create policy frota_uso_rateios_all on public.frota_uso_rateios for all
  using (exists (select 1 from frota_usos u where u.id = uso_id and acesso_fazenda(u.fazenda_id)))
  with check (exists (select 1 from frota_usos u where u.id = uso_id and acesso_fazenda(u.fazenda_id)));
drop policy if exists frota_uso_apont_all on public.frota_uso_apontamentos;
create policy frota_uso_apont_all on public.frota_uso_apontamentos for all
  using (exists (select 1 from frota_usos u where u.id = uso_id and acesso_fazenda(u.fazenda_id)))
  with check (exists (select 1 from frota_usos u where u.id = uso_id and acesso_fazenda(u.fazenda_id)));
grant select, insert, update, delete on public.frota_usos, public.frota_uso_rateios, public.frota_uso_apontamentos to authenticated;

-- ---------- leituras: o uso entra no hodômetro/horímetro do veículo (avisos de manutenção) ----------
create or replace view public.frota_leituras_todas as
 SELECT v.id AS veiculo_id, v.fazenda_id, v.data_leitura_inicial AS data, v.leitura_inicial AS leitura, 'inicial'::text AS origem, v.id AS ref_id, NULL::uuid AS frete_id
   FROM frota_veiculos v
  WHERE v.medidor <> 'nenhum'::text AND v.leitura_inicial IS NOT NULL AND v.data_leitura_inicial IS NOT NULL
UNION ALL
 SELECT l.veiculo_id, l.fazenda_id, l.data, l.leitura, 'leitura'::text, l.id, NULL::uuid FROM frota_leituras l
UNION ALL
 SELECT a.veiculo_id, a.fazenda_id, a.data, a.leitura, 'abastecimento'::text, a.id, a.frete_id FROM frota_abastecimentos a WHERE a.leitura IS NOT NULL
UNION ALL
 SELECT m.veiculo_id, m.fazenda_id, m.data, m.leitura, 'manutencao'::text, m.id, m.frete_id FROM frota_manutencoes m WHERE m.leitura IS NOT NULL
UNION ALL
 SELECT f.veiculo_id, f.fazenda_id, f.data_saida, f.km_saida, 'frete_saida'::text, f.id, f.id FROM frota_fretes f WHERE f.km_saida IS NOT NULL
UNION ALL
 SELECT f.veiculo_id, f.fazenda_id, COALESCE(f.data_chegada, f.data_saida), f.km_chegada, 'frete_chegada'::text, f.id, f.id FROM frota_fretes f WHERE f.km_chegada IS NOT NULL
UNION ALL
 SELECT u.veiculo_id, u.fazenda_id, (u.inicio_em at time zone 'America/Sao_Paulo')::date, u.leitura_inicio, 'uso_saida'::text, u.id, u.id
   FROM frota_usos u WHERE u.veiculo_id IS NOT NULL AND u.leitura_inicio IS NOT NULL
UNION ALL
 SELECT u.veiculo_id, u.fazenda_id, (u.fim_em at time zone 'America/Sao_Paulo')::date, u.leitura_fim, 'uso_retorno'::text, u.id, u.id
   FROM frota_usos u WHERE u.veiculo_id IS NOT NULL AND u.leitura_fim IS NOT NULL AND u.fim_em IS NOT NULL;

-- ---------- custo do bem por km ou por hora (últimos 12 meses; sem histórico, o do cadastro do Imobilizado) ----------
create or replace function public.frota_custo_unitario(p_veiculo uuid)
returns json language plpgsql stable set search_path to 'public' as $$
declare v frota_veiculos%rowtype; im imobilizados%rowtype; v_rod numeric; v_dias numeric; v_comb numeric; v_man numeric;
  c_comb numeric; c_man numeric; c_dep numeric; v_anual numeric; v_ano numeric; v_fonte text := 'historico';
begin
  select * into v from frota_veiculos where id = p_veiculo;
  if not found then return null; end if;
  select * into im from imobilizados where id = v.imobilizado_id;
  select max(leitura) - min(leitura), max(data) - min(data) into v_rod, v_dias
    from frota_leituras_todas where veiculo_id = p_veiculo and data >= current_date - 365;
  select coalesce(sum(coalesce(valor_total, 0) + coalesce(arla_valor, 0)), 0) into v_comb
    from frota_abastecimentos where veiculo_id = p_veiculo and data >= current_date - 365;
  select coalesce(sum(coalesce(valor_servico, 0) + coalesce(valor_pecas, 0)), 0) into v_man
    from frota_manutencoes where veiculo_id = p_veiculo and data >= current_date - 365;
  if coalesce(v_rod, 0) > 0 then
    c_comb := case when v_comb > 0 then v_comb / v_rod end;
    c_man := case when v_man > 0 then v_man / v_rod end;
  end if;
  -- sem histórico: o que foi informado no Imobilizado (consumo L/h × preço do litro e manutenção por hora)
  if c_comb is null and coalesce(im.consumo_l_hora, 0) > 0 and coalesce(im.preco_litro, 0) > 0 and v.medidor = 'horas' then
    c_comb := im.consumo_l_hora * im.preco_litro; v_fonte := 'cadastro';
  end if;
  if c_man is null and coalesce(im.manutencao_hora, 0) > 0 and v.medidor = 'horas' then c_man := im.manutencao_hora; end if;
  -- depreciação do ano dividida pelo uso de um ano (pelo ritmo dos últimos 12 meses)
  if im.id is not null and coalesce(im.vida_util, 0) > 0 and coalesce(im.valor_aquisicao, 0) > 0 then
    v_anual := im.valor_aquisicao * (1 - coalesce(im.residual_perc, 0) / 100)
               / case when im.vida_unidade = 'meses' then im.vida_util / 12.0 else im.vida_util end;
    if coalesce(v_rod, 0) > 0 and coalesce(v_dias, 0) >= 30 then
      v_ano := v_rod / v_dias * 365;
      c_dep := v_anual / v_ano;
    end if;
  end if;
  return json_build_object('medidor', v.medidor, 'rodado', v_rod, 'dias', v_dias, 'fonte', v_fonte,
    'combustivel', round(c_comb, 4), 'manutencao', round(c_man, 4), 'depreciacao', round(c_dep, 4),
    'total', round(coalesce(c_comb, 0) + coalesce(c_man, 0) + coalesce(c_dep, 0), 4));
end $$;
grant execute on function public.frota_custo_unitario(uuid) to authenticated;

-- ---------- apagar o que o uso lançou (para refazer ou excluir) ----------
create or replace function public.frota_uso_desfazer(p_id uuid)
returns void language plpgsql set search_path to 'public' as $$
declare u frota_usos%rowtype;
begin
  select * into u from frota_usos where id = p_id;
  if not found then return; end if;
  -- título a receber (locação ou ressarcimento) já recebido pelo Financeiro: estorne antes
  if exists (select 1 from baixas b join lancamentos l on l.id = b.lancamento_id
              where l.frota_uso_id = p_id and b.situacao in ('pendente', 'confirmada')
                and coalesce(b.observacoes, '') not like 'Recebido na hora (uso nº%' and coalesce(b.observacoes, '') not like 'Encontro de contas (uso nº%') then
    raise exception 'O uso nº % já tem recebimento lançado no Contas a receber: estorne o recebimento antes de alterar.', u.numero;
  end if;
  delete from baixas where lancamento_id in (select id from lancamentos where frota_uso_id = p_id);
  delete from lancamentos where frota_uso_id = p_id;
  if u.compra_id is not null then
    update frota_usos set compra_id = null where id = p_id;
    perform frota_apagar_compra(u.compra_id);
  end if;
  delete from estoque_movimentos where frota_uso_id = p_id;
  update frota_usos set lancamento_id = null, lanc_particular_id = null where id = p_id;
end $$;

-- ---------- salvar ----------
create or replace function public.salvar_uso_frota(p jsonb)
returns json language plpgsql set search_path to 'public' as $$
declare
  v_id uuid := nullif(p->>'id', '')::uuid;
  v_faz uuid := nullif(p->>'fazenda_id', '')::uuid;
  v_tipo text := coalesce(nullif(p->>'tipo', ''), 'proprio');
  v_vei frota_veiculos%rowtype;
  v_ini timestamptz := nullif(p->>'inicio_em', '')::timestamptz;
  v_fim timestamptz := nullif(p->>'fim_em', '')::timestamptz;
  v_li numeric := nullif(p->>'leitura_inicio', '')::numeric;
  v_lf numeric := nullif(p->>'leitura_fim', '')::numeric;
  v_cob text := coalesce(nullif(p->>'cobranca', ''), 'sem');
  v_valor numeric := round(coalesce(nullif(p->>'valor', '')::numeric, 0), 2);
  v_ress boolean := coalesce((p->>'ressarcir')::boolean, false);
  v_avista boolean := coalesce((p->>'avista')::boolean, false);
  v_conta uuid := nullif(p->>'conta_bancaria_id', '')::uuid;
  v_venc date := nullif(p->>'vencimento', '')::date;
  v_pessoa uuid := nullif(p->>'pessoa_id', '')::uuid;
  v_dins uuid := nullif(p->>'diesel_insumo_id', '')::uuid;
  v_dlit numeric := nullif(p->>'diesel_litros', '')::numeric;
  v_dval numeric := 0; v_dcusto numeric;
  v_med text; v_num int; v_dfim date; v_desc text; v_lanc uuid; v_lp uuid; v_comp json; v_rec text; v_n int := 0; v_soma numeric := 0; v_unico uuid;
  r jsonb; v_bem text; v_centro uuid; v_tit numeric; v_ant frota_usos%rowtype;
begin
  if v_faz is null or not acesso_fazenda(v_faz) then raise exception 'Sem acesso a esta fazenda.'; end if;
  if v_ini is null then raise exception 'Informe a data e a hora de saída (ou de chegada da máquina do terceiro).'; end if;
  if v_fim is not null and v_fim < v_ini then raise exception 'O retorno é antes da saída.'; end if;

  if v_tipo = 'terceiro' then
    if v_pessoa is null then raise exception 'Informe o fornecedor (dono da máquina ou do veículo).'; end if;
    if nullif(trim(coalesce(p->>'bem_terceiro', '')), '') is null then raise exception 'Diga qual é a máquina ou o veículo do terceiro.'; end if;
    v_med := coalesce(nullif(p->>'medidor', ''), 'horas');
    v_bem := trim(p->>'bem_terceiro');
  else
    select * into v_vei from frota_veiculos where id = nullif(p->>'veiculo_id', '')::uuid;
    if not found then raise exception 'Escolha o veículo ou a máquina da fazenda.'; end if;
    v_med := v_vei.medidor;
    v_bem := v_vei.nome;
    if v_tipo = 'cedido' and v_pessoa is null then raise exception 'Informe para quem o bem foi cedido (cliente).'; end if;
  end if;
  if v_med <> 'nenhum' and v_li is not null and v_lf is not null and v_lf < v_li then
    raise exception 'O % de retorno é menor que o de saída.', case when v_med = 'horas' then 'horímetro' else 'hodômetro' end;
  end if;
  if v_tipo not in ('cedido', 'terceiro') then v_cob := case when v_tipo = 'particular' then v_cob else 'sem' end; end if;
  if v_tipo = 'proprio' or (v_tipo = 'cedido' and v_cob = 'sem') then v_valor := 0; end if;

  -- o mesmo bem não pode sair duas vezes
  if v_tipo <> 'terceiro' and exists (select 1 from frota_usos where veiculo_id = v_vei.id and fim_em is null and id is distinct from v_id) and v_fim is null then
    raise exception '% já está fora (há um uso sem retorno). Dê o retorno dele antes de lançar outra saída.', v_vei.nome;
  end if;

  -- rateio dos centros de custo (uso próprio e serviço de terceiro)
  for r in select * from jsonb_array_elements(coalesce(p->'rateio', '[]')) loop
    if nullif(r->>'centro_custo_id', '') is null or coalesce(nullif(r->>'percentual', '')::numeric, 0) <= 0 then raise exception 'Confira o rateio dos centros de custo.'; end if;
    if not exists (select 1 from centros_custo where id = (r->>'centro_custo_id')::uuid and fazenda_id is not distinct from v_faz) then
      raise exception 'Há centro de custo de outra fazenda no rateio.';
    end if;
    v_soma := v_soma + (r->>'percentual')::numeric; v_n := v_n + 1; v_unico := (r->>'centro_custo_id')::uuid;
  end loop;
  if v_n > 0 and abs(v_soma - 100) > 0.001 then raise exception 'O rateio entre os centros de custo precisa somar 100%% (soma atual: %).', v_soma; end if;

  if v_id is not null then
    select * into v_ant from frota_usos where id = v_id;
    if not found then raise exception 'Uso não encontrado.'; end if;
    perform frota_uso_desfazer(v_id);
  end if;
  if v_tipo <> 'terceiro' then
    perform frota_conferir_leitura(v_vei.id, (v_ini at time zone 'America/Sao_Paulo')::date, v_li, v_id);
    if v_fim is not null then perform frota_conferir_leitura(v_vei.id, (v_fim at time zone 'America/Sao_Paulo')::date, v_lf, v_id); end if;
  end if;

  if v_id is null then
    insert into frota_usos (fazenda_id, tipo, inicio_em) values (v_faz, v_tipo, v_ini) returning id, numero into v_id, v_num;
  else
    v_num := v_ant.numero;
  end if;

  update frota_usos set tipo = v_tipo,
    veiculo_id = case when v_tipo <> 'terceiro' then v_vei.id end,
    bem_terceiro = case when v_tipo = 'terceiro' then v_bem end,
    placa_terceiro = case when v_tipo = 'terceiro' then nullif(trim(coalesce(p->>'placa_terceiro', '')), '') end,
    medidor = v_med, pessoa_id = v_pessoa, motorista_id = nullif(p->>'motorista_id', '')::uuid,
    quem_usa = nullif(trim(coalesce(p->>'quem_usa', '')), ''),
    socio_unidade_id = case when v_tipo = 'particular' and not v_ress then nullif(p->>'socio_unidade_id', '')::uuid end,
    socio_centro_id = case when v_tipo = 'particular' and not v_ress then nullif(p->>'socio_centro_id', '')::uuid end,
    inicio_em = v_ini, leitura_inicio = case when v_med <> 'nenhum' then v_li end,
    tanque_inicio = nullif(p->>'tanque_inicio', ''), avarias_inicio = nullif(trim(coalesce(p->>'avarias_inicio', '')), ''), foto_inicio = nullif(p->>'foto_inicio', ''),
    fim_em = v_fim, leitura_fim = case when v_med <> 'nenhum' then v_lf end,
    tanque_fim = nullif(p->>'tanque_fim', ''), avarias_fim = nullif(trim(coalesce(p->>'avarias_fim', '')), ''), foto_fim = nullif(p->>'foto_fim', ''),
    descricao = nullif(trim(coalesce(p->>'descricao', '')), ''),
    cobranca = v_cob, preco = nullif(p->>'preco', '')::numeric, quantidade = nullif(p->>'quantidade', '')::numeric, valor = v_valor,
    ressarcir = v_ress, avista = v_avista, conta_bancaria_id = v_conta, vencimento = v_venc,
    diesel_insumo_id = case when v_tipo = 'terceiro' and coalesce(v_dlit, 0) > 0 then v_dins end,
    diesel_litros = case when v_tipo = 'terceiro' and coalesce(v_dlit, 0) > 0 then v_dlit end, diesel_valor = 0,
    observacoes = nullif(trim(coalesce(p->>'observacoes', '')), '')
  where id = v_id;

  delete from frota_uso_rateios where uso_id = v_id;
  if v_n > 0 then
    insert into frota_uso_rateios (uso_id, centro_custo_id, percentual)
      select v_id, (x->>'centro_custo_id')::uuid, sum((x->>'percentual')::numeric) from jsonb_array_elements(p->'rateio') x group by 2;
  end if;
  delete from frota_uso_apontamentos where uso_id = v_id;
  for r in select * from jsonb_array_elements(coalesce(p->'apontamentos', '[]')) loop
    if nullif(r->>'data', '') is null then raise exception 'Apontamento sem data.'; end if;
    insert into frota_uso_apontamentos (uso_id, data, hora_inicio, hora_fim, quantidade, descricao)
    values (v_id, (r->>'data')::date, nullif(r->>'hora_inicio', '')::time, nullif(r->>'hora_fim', '')::time, nullif(r->>'quantidade', '')::numeric,
            nullif(trim(coalesce(r->>'descricao', '')), ''));
  end loop;

  -- ainda fora (sem retorno): nada vai para o financeiro
  if v_fim is null or v_valor <= 0 then
    return json_build_object('id', v_id, 'numero', v_num, 'fechado', v_fim is not null, 'valor', v_valor, 'lancado', null);
  end if;

  v_dfim := least((v_fim at time zone 'America/Sao_Paulo')::date, current_date);
  v_desc := case v_tipo when 'cedido' then 'Locação' when 'terceiro' then 'Serviço de máquina/veículo de terceiro' else 'Uso particular' end
            || ' · uso nº ' || v_num || ' · ' || v_bem;
  if v_avista and v_conta is null then raise exception 'Escolha o caixa ou o banco do pagamento/recebimento na hora.'; end if;
  if not v_avista and v_venc is null and not (v_tipo = 'particular' and not v_ress) then raise exception 'Informe o prazo (vencimento).'; end if;
  if not v_avista and v_venc is not null and v_venc < (v_fim at time zone 'America/Sao_Paulo')::date then raise exception 'O vencimento é antes do retorno.'; end if;

  if v_tipo = 'cedido' or (v_tipo = 'particular' and v_ress) then
    if v_tipo = 'particular' and v_pessoa is null then raise exception 'Informe quem vai ressarcir (pagar).'; end if;
    insert into lancamentos (fazenda_id, tipo, pessoa_id, descricao, conta_contabil_id, conta_bancaria_id, valor, data_emissao, data_vencimento,
                             situacao, parcela, total_parcelas, frota_uso_id, created_by)
    values (v_faz, 'receber', v_pessoa, v_desc, conta_do_tipo(case when v_tipo = 'cedido' then 'receita_locacao' else 'recupera_frota' end),
            case when v_avista then v_conta end, v_valor, v_dfim, case when v_avista then v_dfim else v_venc end, 'aberto', 1, 1, v_id, auth.uid())
    returning id into v_lanc;
    if v_avista then
      v_rec := (baixar_titulo(jsonb_build_object('lancamento_id', v_lanc, 'valor_principal', v_valor, 'data', v_dfim, 'conta_bancaria_id', v_conta,
                                                 'observacoes', 'Recebido na hora (uso nº ' || v_num || ')'))->>'situacao');
    end if;
    update frota_usos set lancamento_id = v_lanc where id = v_id;
    return json_build_object('id', v_id, 'numero', v_num, 'fechado', true, 'valor', v_valor, 'lancado', 'receber', 'recebido', v_rec);
  end if;

  if v_tipo = 'particular' then
    -- não ressarcido: o custo sai da fazenda (recuperação) e vai para o sócio no Particular (Patrimônio Líquido), sem dinheiro novo:
    -- os dois títulos são baixados no mesmo caixa, no mesmo dia (entra e sai o mesmo valor).
    if nullif(p->>'socio_unidade_id', '') is null or not unidade_particular((p->>'socio_unidade_id')::uuid) then raise exception 'Escolha o Particular do sócio.'; end if;
    if nullif(p->>'socio_centro_id', '') is null then raise exception 'Escolha o sócio (centro de custo do Particular).'; end if;
    if v_conta is null then raise exception 'Escolha o caixa para o encontro de contas (entra e sai o mesmo valor no mesmo dia).'; end if;
    insert into lancamentos (fazenda_id, tipo, descricao, conta_contabil_id, conta_bancaria_id, valor, data_emissao, data_vencimento,
                             situacao, parcela, total_parcelas, frota_uso_id, created_by)
    values (v_faz, 'receber', v_desc || ' (custo para o sócio)', conta_do_tipo('recupera_frota'), v_conta, v_valor, v_dfim, v_dfim, 'aberto', 1, 1, v_id, auth.uid())
    returning id into v_lanc;
    insert into lancamentos (fazenda_id, tipo, descricao, conta_contabil_id, centro_custo_id, conta_bancaria_id, valor, data_emissao, data_vencimento,
                             situacao, parcela, total_parcelas, frota_uso_id, created_by)
    values ((p->>'socio_unidade_id')::uuid, 'pagar', v_desc, conta_do_tipo('veiculo_particular'), (p->>'socio_centro_id')::uuid, v_conta, v_valor,
            v_dfim, v_dfim, 'aberto', 1, 1, v_id, auth.uid())
    returning id into v_lp;
    perform baixar_titulo(jsonb_build_object('lancamento_id', v_lanc, 'valor_principal', v_valor, 'data', v_dfim, 'conta_bancaria_id', v_conta,
                                             'observacoes', 'Encontro de contas (uso nº ' || v_num || ')'));
    v_rec := (baixar_titulo(jsonb_build_object('lancamento_id', v_lp, 'valor_principal', v_valor, 'data', v_dfim, 'conta_bancaria_id', v_conta,
                                               'observacoes', 'Encontro de contas (uso nº ' || v_num || ')'))->>'situacao');
    update frota_usos set lancamento_id = v_lanc, lanc_particular_id = v_lp where id = v_id;
    return json_build_object('id', v_id, 'numero', v_num, 'fechado', true, 'valor', v_valor, 'lancado', 'particular', 'recebido', v_rec);
  end if;

  -- serviço de terceiro: despesa pelo valor do serviço; o diesel do tanque da fazenda entregue a ele sai do estoque e abate o título
  if coalesce(v_dlit, 0) > 0 then
    if v_dins is null then raise exception 'Escolha o combustível do tanque que foi entregue ao terceiro.'; end if;
    v_dcusto := custo_medio_insumo(v_dins, v_faz, v_dfim);
    if v_dcusto is null then raise exception 'O combustível do tanque ainda não tem custo (falta a compra com valor).'; end if;
    v_dval := round(v_dcusto * v_dlit, 2);
    if v_dval > v_valor then raise exception 'O diesel entregue (%) passa do valor do serviço (%).', v_dval, v_valor; end if;
    insert into estoque_movimentos (fazenda_id, insumo_id, data, tipo, quantidade, valor_unitario, observacoes, frota_uso_id)
    values (v_faz, v_dins, v_dfim, 'saida', v_dlit, v_dcusto, 'Diesel entregue ao terceiro · uso nº ' || v_num || ' · ' || v_bem, v_id);
    update frota_usos set diesel_valor = v_dval where id = v_id;
  end if;
  v_centro := case when v_n = 1 then v_unico end;
  v_tit := v_valor - v_dval;
  v_comp := frota_gravar_compra(v_faz, 'servico_maquinas', v_desc, v_pessoa, v_dfim, v_valor, false, null, coalesce(v_venc, v_dfim),
                                nullif(trim(coalesce(p->>'documento', '')), ''), v_centro);
  update frota_usos set compra_id = (v_comp->>'id')::uuid where id = v_id;
  if v_n > 1 then
    insert into compra_rateios (compra_id, centro_custo_id, percentual)
      select (v_comp->>'id')::uuid, centro_custo_id, percentual from frota_uso_rateios where uso_id = v_id;
  end if;
  select id into v_lanc from lancamentos where compra_id = (v_comp->>'id')::uuid limit 1;
  if v_tit <= 0 then
    delete from lancamentos where id = v_lanc;   -- pago todo com diesel: não fica nada a pagar
  else
    update lancamentos set valor = v_tit, descricao = v_desc || case when v_dval > 0 then ' (menos o diesel da fazenda ' || qtd_br(v_dval) || ')' else '' end
     where id = v_lanc;
    if v_avista then
      v_rec := (baixar_titulo(jsonb_build_object('lancamento_id', v_lanc, 'valor_principal', v_tit, 'data', v_dfim, 'conta_bancaria_id', v_conta,
                                                 'observacoes', 'Pago na hora (compra nº ' || (v_comp->>'numero') || ')'))->>'situacao');
      update compras set pago_na_hora = true, conta_bancaria_id = v_conta, forma_pagamento = 'avista' where id = (v_comp->>'id')::uuid;
    end if;
  end if;
  return json_build_object('id', v_id, 'numero', v_num, 'fechado', true, 'valor', v_valor, 'lancado', 'pagar', 'compra_numero', (v_comp->>'numero')::int,
                           'diesel', v_dval, 'a_pagar', greatest(v_tit, 0), 'recebido', v_rec);
end $$;
grant execute on function public.salvar_uso_frota(jsonb) to authenticated;

create or replace function public.excluir_uso_frota(p_id uuid)
returns void language plpgsql set search_path to 'public' as $$
declare u frota_usos%rowtype;
begin
  select * into u from frota_usos where id = p_id;
  if not found or not acesso_fazenda(u.fazenda_id) then raise exception 'Uso não encontrado.'; end if;
  perform frota_uso_desfazer(p_id);
  delete from frota_usos where id = p_id;
end $$;
grant execute on function public.excluir_uso_frota(uuid) to authenticated;

select 'V229 ok' as conferencia,
  (select count(*) from public.tipos_lancamento where chave in ('receita_locacao', 'recupera_frota', 'servico_maquinas')) as tipos_3,
  (select count(*) from public.plano_contas where nome = 'Serviços de Máquinas e Veículos de Terceiros') as contas_servico,
  (select count(*) from public.frota_usos) as usos;
