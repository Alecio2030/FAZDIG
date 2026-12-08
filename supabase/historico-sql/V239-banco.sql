-- V239: Frota › Uso — PARTICULAR com saídas numeradas e FECHAMENTO DIÁRIO
--  * cada saída particular tem número próprio (o mesmo no retorno), data/hora do aparelho (editável) e os km dela;
--  * várias saídas e retornos no mesmo dia; o particular não impede abrir no mesmo dia as outras opções de uso do mesmo bem;
--  * motorista/operador em texto, que repete o "quem está usando" (pode alterar);
--  * combustível por km = preço médio do combustível no estoque ÷ consumo médio do veículo (km/L), no momento da saída;
--  * fechamento do dia por veículo: total de km e valor; se for cobrar -> Contas a receber, a crédito da despesa
--    de combustível do bem (ressarcimento, nunca receita); sem cobrança -> só registro.
-- Não apaga nem altera dados; pode rodar mais de uma vez.

-- ---------- colunas e tabela do fechamento ----------
alter table public.frota_usos add column if not exists motorista_nome text;
alter table public.frota_usos add column if not exists consumo_km_l numeric;
alter table public.frota_usos add column if not exists preco_litro numeric;

create table if not exists public.frota_uso_fechamentos (
  id uuid primary key default gen_random_uuid(),
  fazenda_id uuid not null references public.fazendas(id),
  numero integer,
  veiculo_id uuid not null references public.frota_veiculos(id),
  data date not null,
  saidas integer not null default 0,
  km_total numeric not null default 0,
  valor_calculado numeric not null default 0,
  valor numeric not null default 0,
  cobrar boolean not null default false,
  pessoa_id uuid references public.pessoas(id),
  avista boolean not null default false,
  conta_bancaria_id uuid references public.contas_bancarias(id),
  vencimento date,
  lancamento_id uuid,
  observacoes text,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (veiculo_id, data)
);
alter table public.frota_usos add column if not exists fechamento_id uuid references public.frota_uso_fechamentos(id) on delete set null;
alter table public.lancamentos add column if not exists frota_fechamento_id uuid;
create index if not exists frota_usos_fech on public.frota_usos (fechamento_id);

drop trigger if exists trg_numerar on public.frota_uso_fechamentos;
create trigger trg_numerar before insert on public.frota_uso_fechamentos for each row execute function public.numerar_generico();

alter table public.frota_uso_fechamentos enable row level security;
drop policy if exists frota_fech_select on public.frota_uso_fechamentos;
drop policy if exists frota_fech_all on public.frota_uso_fechamentos;
create policy frota_fech_select on public.frota_uso_fechamentos for select using (acesso_fazenda(fazenda_id));
create policy frota_fech_all on public.frota_uso_fechamentos for all using (acesso_fazenda(fazenda_id)) with check (acesso_fazenda(fazenda_id));
grant select, insert, update, delete on public.frota_uso_fechamentos to authenticated;

-- ---------- combustível por km do veículo naquele momento ----------
-- consumo médio (km/L): abastecimentos com hodômetro; km entre o primeiro e o último ÷ litros postos depois do primeiro.
-- preço do litro: custo médio do combustível no estoque da fazenda (o do último abastecimento pelo tanque ou o do
-- cadastro do veículo); sem estoque, o preço médio dos abastecimentos em posto.
create or replace function public.frota_combustivel_km(p_veiculo uuid, p_faz uuid, p_data date default current_date)
returns json language plpgsql stable set search_path to 'public' as $$
declare v frota_veiculos%rowtype; v_km numeric; v_lit numeric; v_cons numeric; v_ins uuid; v_nome text; v_preco numeric; v_fonte text;
begin
  select * into v from frota_veiculos where id = p_veiculo;
  if not found then return null; end if;
  with a as (
    select leitura, litros, row_number() over (order by leitura, data) rn
      from frota_abastecimentos where veiculo_id = p_veiculo and leitura is not null and leitura > 0 and coalesce(litros, 0) > 0
       and data <= p_data and data >= p_data - 365)
  select max(leitura) - min(leitura), sum(litros) filter (where rn > 1) into v_km, v_lit from a;
  if coalesce(v_km, 0) > 0 and coalesce(v_lit, 0) > 0 then v_cons := round(v_km / v_lit, 2); end if;

  -- combustível do estoque: o do último abastecimento pelo tanque; senão, pelo nome do cadastro do veículo
  select insumo_id into v_ins from frota_abastecimentos
   where veiculo_id = p_veiculo and insumo_id is not null and data <= p_data order by data desc, created_at desc limit 1;
  if v_ins is null and nullif(trim(coalesce(v.combustivel, '')), '') is not null then
    select i.id into v_ins from insumos i
     where i.categoria = 'combustivel' and i.nome ilike '%' || split_part(trim(v.combustivel), ' ', 1) || '%'
     order by (select count(*) from estoque_movimentos m where m.insumo_id = i.id and m.fazenda_id = p_faz) desc limit 1;
  end if;
  if v_ins is not null then
    v_preco := custo_medio_insumo(v_ins, p_faz, p_data);
    select nome into v_nome from insumos where id = v_ins;
    v_fonte := 'estoque';
  end if;
  if v_preco is null then
    select round(sum(valor_total) / nullif(sum(litros), 0), 4) into v_preco from (
      select valor_total, litros from frota_abastecimentos where veiculo_id = p_veiculo and coalesce(valor_total, 0) > 0 and coalesce(litros, 0) > 0
       and data <= p_data order by data desc limit 5) x;
    if v_preco is not null then v_fonte := 'abastecimentos'; v_nome := coalesce(v.combustivel, v_nome); end if;
  end if;
  return json_build_object('consumo_km_l', v_cons, 'preco_litro', round(v_preco, 4), 'combustivel', v_nome, 'fonte_preco', v_fonte,
    'km_base', v_km, 'litros_base', v_lit,
    'por_km', case when v_cons > 0 and v_preco > 0 then round(v_preco / v_cons, 4) end);
end $$;
grant execute on function public.frota_combustivel_km(uuid, uuid, date) to authenticated;

-- ---------- fechamento do dia (particular) ----------
create or replace function public.frota_fechamento_desfazer(p_id uuid)
returns void language plpgsql set search_path to 'public' as $$
declare f frota_uso_fechamentos%rowtype;
begin
  select * into f from frota_uso_fechamentos where id = p_id;
  if not found then return; end if;
  if exists (select 1 from baixas b join lancamentos l on l.id = b.lancamento_id
              where l.frota_fechamento_id = p_id and b.situacao in ('pendente', 'confirmada')
                and coalesce(b.observacoes, '') not like 'Recebido na hora (fechamento particular nº%') then
    raise exception 'O fechamento nº % já tem recebimento no Contas a receber: estorne o recebimento antes de alterar.', f.numero;
  end if;
  delete from baixas where lancamento_id in (select id from lancamentos where frota_fechamento_id = p_id);
  delete from lancamentos where frota_fechamento_id = p_id;
  update frota_uso_fechamentos set lancamento_id = null where id = p_id;
end $$;

create or replace function public.fechar_particular_dia(p jsonb)
returns json language plpgsql set search_path to 'public' as $$
declare
  v_faz uuid := nullif(p->>'fazenda_id', '')::uuid;
  v_vei frota_veiculos%rowtype;
  v_data date := nullif(p->>'data', '')::date;
  v_cobrar boolean := coalesce((p->>'cobrar')::boolean, false);
  v_pessoa uuid := nullif(p->>'pessoa_id', '')::uuid;
  v_avista boolean := coalesce((p->>'avista')::boolean, false);
  v_conta uuid := nullif(p->>'conta_bancaria_id', '')::uuid;
  v_venc date := nullif(p->>'vencimento', '')::date;
  v_valor numeric := nullif(p->>'valor', '')::numeric;
  v_f frota_uso_fechamentos%rowtype; v_n int; v_km numeric; v_calc numeric; v_fora int; v_lanc uuid; v_rec text; v_desc text; v_dl date;
begin
  if v_faz is null or not acesso_fazenda(v_faz) then raise exception 'Sem acesso a esta fazenda.'; end if;
  select * into v_vei from frota_veiculos where id = nullif(p->>'veiculo_id', '')::uuid;
  if not found then raise exception 'Escolha o veículo.'; end if;
  if v_data is null then raise exception 'Informe o dia do fechamento.'; end if;

  select min(numero) into v_fora from frota_usos
   where tipo = 'particular' and veiculo_id = v_vei.id and fazenda_id = v_faz and fim_em is null
     and (inicio_em at time zone 'America/Sao_Paulo')::date = v_data;
  if v_fora is not null then raise exception 'A saída nº % de % ainda não retornou. Dê o retorno antes de fechar o dia.', v_fora, v_vei.nome; end if;

  select count(*), coalesce(sum(coalesce(leitura_fim - leitura_inicio, quantidade, 0)), 0), coalesce(sum(valor), 0)
    into v_n, v_km, v_calc
    from frota_usos where tipo = 'particular' and veiculo_id = v_vei.id and fazenda_id = v_faz
     and (inicio_em at time zone 'America/Sao_Paulo')::date = v_data;
  if v_n = 0 then raise exception 'Não há saída particular de % em %.', v_vei.nome, to_char(v_data, 'DD/MM/YYYY'); end if;
  v_valor := round(coalesce(v_valor, v_calc), 2);

  select * into v_f from frota_uso_fechamentos where veiculo_id = v_vei.id and data = v_data;
  if found then
    perform frota_fechamento_desfazer(v_f.id);
  else
    insert into frota_uso_fechamentos (fazenda_id, veiculo_id, data) values (v_faz, v_vei.id, v_data) returning * into v_f;
  end if;

  if v_cobrar and v_valor > 0 then
    if v_pessoa is null then raise exception 'Informe quem vai pagar (ressarcir).'; end if;
    if v_avista and v_conta is null then raise exception 'Escolha o caixa ou o banco onde entrou o dinheiro.'; end if;
    if not v_avista and v_venc is null then raise exception 'Informe o prazo (vencimento).'; end if;
    if not v_avista and v_venc < v_data then raise exception 'O vencimento é antes do dia do uso.'; end if;
  end if;

  update frota_uso_fechamentos set fazenda_id = v_faz, saidas = v_n, km_total = v_km, valor_calculado = round(v_calc, 2), valor = v_valor,
    cobrar = v_cobrar, pessoa_id = case when v_cobrar then v_pessoa end, avista = v_cobrar and v_avista,
    conta_bancaria_id = case when v_cobrar and v_avista then v_conta end, vencimento = case when v_cobrar and not v_avista then v_venc end,
    observacoes = nullif(trim(coalesce(p->>'observacoes', '')), '')
  where id = v_f.id;
  update frota_usos set fechamento_id = v_f.id
   where tipo = 'particular' and veiculo_id = v_vei.id and fazenda_id = v_faz and (inicio_em at time zone 'America/Sao_Paulo')::date = v_data;

  if v_cobrar and v_valor > 0 then
    -- ressarcimento: a crédito da despesa de combustível do bem (não é receita)
    v_dl := least(v_data, current_date);
    v_desc := 'Uso particular · ' || v_vei.nome || ' · ' || to_char(v_data, 'DD/MM/YYYY') || ' · fechamento nº ' || v_f.numero
              || ' (' || qtd_br(v_km) || ' km · ressarcimento de combustível)';
    insert into lancamentos (fazenda_id, tipo, pessoa_id, descricao, conta_contabil_id, centro_custo_id, conta_bancaria_id, valor, data_emissao, data_vencimento,
                             situacao, parcela, total_parcelas, frota_fechamento_id, created_by)
    values (v_faz, 'receber', v_pessoa, v_desc, conta_do_tipo(frota_chave_despesa(coalesce(v_vei.uso, 'agricultura'), true), v_faz),
            case when v_vei.fazenda_id = v_faz then v_vei.centro_custo_id end,
            case when v_avista then v_conta end, v_valor, v_dl, case when v_avista then v_dl else v_venc end, 'aberto', 1, 1, v_f.id, auth.uid())
    returning id into v_lanc;
    if v_avista then
      v_rec := (baixar_titulo(jsonb_build_object('lancamento_id', v_lanc, 'valor_principal', v_valor, 'data', v_dl, 'conta_bancaria_id', v_conta,
                                                 'observacoes', 'Recebido na hora (fechamento particular nº ' || v_f.numero || ')'))->>'situacao');
    end if;
    update frota_uso_fechamentos set lancamento_id = v_lanc where id = v_f.id;
  end if;

  return json_build_object('id', v_f.id, 'numero', v_f.numero, 'saidas', v_n, 'km', v_km, 'valor', v_valor,
                           'lancado', case when v_cobrar and v_valor > 0 then 'receber' end, 'recebido', v_rec);
end $$;
grant execute on function public.fechar_particular_dia(jsonb) to authenticated;

create or replace function public.reabrir_particular_dia(p_id uuid)
returns void language plpgsql set search_path to 'public' as $$
declare f frota_uso_fechamentos%rowtype;
begin
  select * into f from frota_uso_fechamentos where id = p_id;
  if not found or not acesso_fazenda(f.fazenda_id) then raise exception 'Fechamento não encontrado.'; end if;
  perform frota_fechamento_desfazer(p_id);
  update frota_usos set fechamento_id = null where fechamento_id = p_id;
  delete from frota_uso_fechamentos where id = p_id;
end $$;
grant execute on function public.reabrir_particular_dia(uuid) to authenticated;

-- mexeu numa saída de um dia já fechado: refaz o fechamento sozinho (com as mesmas escolhas e o valor pela soma);
-- se ficou saída fora ou não sobrou nenhuma, o dia volta a ficar aberto
create or replace function public.frota_particular_refazer(p_veiculo uuid, p_data date)
returns text language plpgsql set search_path to 'public' as $$
declare f frota_uso_fechamentos%rowtype;
begin
  if p_veiculo is null or p_data is null then return null; end if;
  select * into f from frota_uso_fechamentos where veiculo_id = p_veiculo and data = p_data;
  if not found then return null; end if;
  if exists (select 1 from frota_usos where tipo = 'particular' and veiculo_id = p_veiculo and fim_em is null
              and (inicio_em at time zone 'America/Sao_Paulo')::date = p_data)
     or not exists (select 1 from frota_usos where tipo = 'particular' and veiculo_id = p_veiculo
              and (inicio_em at time zone 'America/Sao_Paulo')::date = p_data) then
    perform reabrir_particular_dia(f.id);
    return 'reaberto';
  end if;
  perform fechar_particular_dia(jsonb_build_object('fazenda_id', f.fazenda_id, 'veiculo_id', p_veiculo, 'data', p_data, 'cobrar', f.cobrar,
    'pessoa_id', f.pessoa_id, 'avista', f.avista, 'conta_bancaria_id', f.conta_bancaria_id, 'vencimento', f.vencimento, 'observacoes', f.observacoes));
  return 'refeito';
end $$;

-- ---------- salvar o uso ----------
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
  v_preco numeric := nullif(p->>'preco', '')::numeric;
  v_qtd numeric := nullif(p->>'quantidade', '')::numeric;
  v_cons numeric := nullif(p->>'consumo_km_l', '')::numeric;
  v_plit numeric := nullif(p->>'preco_litro', '')::numeric;
  v_dval numeric := 0; v_dcusto numeric; v_ck json; v_km numeric; v_fech text; v_dia_ant date;
  v_med text; v_num int; v_dfim date; v_desc text; v_lanc uuid; v_comp json; v_rec text; v_n int := 0; v_soma numeric := 0; v_unico uuid;
  r jsonb; v_res json; v_bem text; v_centro uuid; v_tit numeric; v_ant frota_usos%rowtype;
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
  if v_tipo not in ('cedido', 'terceiro') then v_cob := case when v_tipo = 'particular' then 'combustivel' else 'sem' end; end if;
  if v_tipo = 'proprio' or (v_tipo = 'cedido' and v_cob = 'sem') then v_valor := 0; end if;

  -- V239: o mesmo bem não sai duas vezes ao mesmo tempo, mas o particular não impede as outras opções (e vice-versa)
  if v_tipo <> 'terceiro' and v_fim is null and exists (
       select 1 from frota_usos where veiculo_id = v_vei.id and fim_em is null and id is distinct from v_id
          and (tipo = 'particular') = (v_tipo = 'particular')) then
    raise exception '% já está fora (há uma saída % sem retorno). Dê o retorno dela antes de lançar outra.', v_vei.nome,
      case when v_tipo = 'particular' then 'particular' else 'de uso' end;
  end if;

  -- V239: particular = combustível por km (consumo médio × preço médio do estoque) × km da saída; o dinheiro vai no fechamento do dia
  if v_tipo = 'particular' then
    if v_preco is null and v_cons > 0 and v_plit > 0 then v_preco := round(v_plit / v_cons, 4); end if;
    if v_preco is null then
      v_ck := frota_combustivel_km(v_vei.id, v_faz, (v_ini at time zone 'America/Sao_Paulo')::date);
      v_preco := (v_ck->>'por_km')::numeric;
      v_cons := coalesce(v_cons, (v_ck->>'consumo_km_l')::numeric);
      v_plit := coalesce(v_plit, (v_ck->>'preco_litro')::numeric);
    end if;
    v_km := case when v_med <> 'nenhum' and v_li is not null and v_lf is not null then v_lf - v_li else v_qtd end;
    v_valor := case when v_fim is not null and v_km is not null and v_preco is not null then round(v_km * v_preco, 2) else 0 end;
    v_qtd := v_km; v_ress := false; v_pessoa := null; v_avista := false; v_conta := null; v_venc := null;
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
    if v_ant.tipo = 'particular' then v_dia_ant := (v_ant.inicio_em at time zone 'America/Sao_Paulo')::date; end if;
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
    motorista_nome = nullif(trim(coalesce(p->>'motorista_nome', '')), ''),
    quem_usa = nullif(trim(coalesce(p->>'quem_usa', '')), ''),
    socio_unidade_id = null, socio_centro_id = null,
    inicio_em = v_ini, leitura_inicio = case when v_med <> 'nenhum' then v_li end,
    tanque_inicio = nullif(p->>'tanque_inicio', ''), avarias_inicio = nullif(trim(coalesce(p->>'avarias_inicio', '')), ''), foto_inicio = nullif(p->>'foto_inicio', ''),
    fim_em = v_fim, leitura_fim = case when v_med <> 'nenhum' then v_lf end,
    tanque_fim = nullif(p->>'tanque_fim', ''), avarias_fim = nullif(trim(coalesce(p->>'avarias_fim', '')), ''), foto_fim = nullif(p->>'foto_fim', ''),
    descricao = nullif(trim(coalesce(p->>'descricao', '')), ''),
    cobranca = v_cob, preco = v_preco, quantidade = v_qtd, valor = v_valor,
    consumo_km_l = case when v_tipo = 'particular' then v_cons end, preco_litro = case when v_tipo = 'particular' then v_plit end,
    ressarcir = v_ress, avista = v_avista, conta_bancaria_id = v_conta, vencimento = v_venc,
    diesel_insumo_id = case when v_tipo = 'terceiro' and coalesce(v_dlit, 0) > 0 then v_dins end,
    diesel_litros = case when v_tipo = 'terceiro' and coalesce(v_dlit, 0) > 0 then v_dlit end, diesel_valor = 0,
    fechamento_id = case when v_tipo = 'particular' then fechamento_id end,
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

  -- V239: particular não lança nada por saída; se o dia já estava fechado, o fechamento se refaz sozinho
  if v_dia_ant is not null and (v_tipo <> 'particular' or v_ant.veiculo_id is distinct from v_vei.id
                                or v_dia_ant <> (v_ini at time zone 'America/Sao_Paulo')::date) then
    perform frota_particular_refazer(v_ant.veiculo_id, v_dia_ant);
  end if;
  if v_tipo = 'particular' then
    v_fech := frota_particular_refazer(v_vei.id, (v_ini at time zone 'America/Sao_Paulo')::date);
    return json_build_object('id', v_id, 'numero', v_num, 'fechado', v_fim is not null, 'valor', v_valor, 'lancado', null,
                             'km', v_km, 'preco', v_preco, 'dia', (v_ini at time zone 'America/Sao_Paulo')::date, 'fechamento', v_fech);
  end if;

  -- ainda fora (sem retorno): nada vai para o financeiro
  if v_fim is null or v_valor <= 0 then
    return json_build_object('id', v_id, 'numero', v_num, 'fechado', v_fim is not null, 'valor', v_valor, 'lancado', null);
  end if;

  v_dfim := least((v_fim at time zone 'America/Sao_Paulo')::date, current_date);
  v_desc := case v_tipo when 'cedido' then 'Locação' else 'Serviço de máquina/veículo de terceiro' end || ' · uso nº ' || v_num || ' · ' || v_bem;
  if v_avista and v_conta is null then raise exception 'Escolha o caixa ou o banco do pagamento/recebimento na hora.'; end if;
  if not v_avista and v_venc is null then raise exception 'Informe o prazo (vencimento).'; end if;
  if not v_avista and v_venc is not null and v_venc < (v_fim at time zone 'America/Sao_Paulo')::date then raise exception 'O vencimento é antes do retorno.'; end if;

  if v_tipo = 'cedido' then
    -- V230: a cobrança é RESSARCIMENTO de despesas: vai a crédito das próprias contas (combustível e manutenção do bem)
    v_res := frota_uso_ressarcir(v_id, v_faz, v_vei.id, v_cob, v_valor, v_pessoa, v_desc, v_dfim, v_venc, v_avista, v_conta, 'Recebido na hora (uso nº ' || v_num || ')');
    update frota_usos set lancamento_id = (v_res->>'primeiro')::uuid where id = v_id;
    return json_build_object('id', v_id, 'numero', v_num, 'fechado', true, 'valor', v_valor, 'lancado', 'receber', 'recebido', v_res->>'recebido',
                             'combustivel', (v_res->>'combustivel')::numeric, 'manutencao', (v_res->>'manutencao')::numeric);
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

-- excluir uma saída particular de um dia fechado: o fechamento se refaz (ou o dia reabre se não sobrar saída)
create or replace function public.excluir_uso_frota(p_id uuid)
returns void language plpgsql set search_path to 'public' as $$
declare u frota_usos%rowtype;
begin
  select * into u from frota_usos where id = p_id;
  if not found or not acesso_fazenda(u.fazenda_id) then raise exception 'Uso não encontrado.'; end if;
  perform frota_uso_desfazer(p_id);
  delete from frota_usos where id = p_id;
  if u.tipo = 'particular' then perform frota_particular_refazer(u.veiculo_id, (u.inicio_em at time zone 'America/Sao_Paulo')::date); end if;
end $$;
grant execute on function public.excluir_uso_frota(uuid) to authenticated;

select 'V239 ok' as conferencia,
  (select count(*) from information_schema.tables where table_schema = 'public' and table_name = 'frota_uso_fechamentos') as tabela_fechamento,
  (select count(*) from pg_proc where proname in ('frota_combustivel_km', 'fechar_particular_dia', 'reabrir_particular_dia', 'frota_particular_refazer')) as funcoes_4;
