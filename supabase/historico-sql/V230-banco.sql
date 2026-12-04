-- V230: Frota › Uso — a cobrança (bem cedido e uso particular) é RESSARCIMENTO de despesas.
-- O custo do bem continua entrando normal pelas compras de combustível, peças e serviços de mecânica;
-- o que for cobrado vai a crédito dessas mesmas contas (combustível e manutenção), não como receita.
-- As contas de receita criadas na V229 (Receita de Locação de Máquinas e Veículos e Recuperação de Custos da Frota),
-- que não chegaram a ser usadas, ficam inativas. Não apaga dados; pode rodar mais de uma vez.

update public.plano_contas set ativa = false
 where ativa and nome in ('Receita de Locação de Máquinas e Veículos', 'Recuperação de Custos da Frota (Uso Particular)')
   and not exists (select 1 from public.lancamentos l where l.conta_contabil_id = plano_contas.id);
update public.tipos_lancamento set ativo = false where chave in ('receita_locacao', 'recupera_frota') and ativo;

-- V230: a cobrança do bem cedido e do uso particular é RESSARCIMENTO de despesas: vai a crédito das próprias contas
-- de despesa do bem (combustível e manutenção, pelo uso e pelo centro de custo do veículo), e não como receita.
-- "Só o combustível": tudo na conta de combustível. Nas outras formas: dividido pela proporção combustível × manutenção
-- dos últimos 12 meses do bem (sem histórico de manutenção, tudo no combustível). Um título a receber por conta.
create or replace function public.frota_uso_ressarcir(p_uso uuid, p_faz uuid, p_vei uuid, p_cob text, p_valor numeric, p_pessoa uuid, p_desc text,
                                                       p_data date, p_venc date, p_avista boolean, p_conta uuid, p_obs text)
returns json language plpgsql set search_path to 'public' as $$
declare v frota_veiculos%rowtype; c json; fc numeric; fm numeric; v_comb numeric; v_man numeric; v_l uuid; v_prim uuid; v_rec text; v_centro uuid; x record;
begin
  select * into v from frota_veiculos where id = p_vei;
  v_centro := case when v.fazenda_id = p_faz then v.centro_custo_id end;
  if p_cob = 'combustivel' then
    v_comb := p_valor;
  else
    c := frota_custo_unitario(p_vei);
    fc := coalesce((c->>'combustivel')::numeric, 0);
    fm := coalesce((c->>'manutencao')::numeric, 0);
    v_comb := case when fc + fm > 0 then round(p_valor * fc / (fc + fm), 2) else p_valor end;
  end if;
  v_man := p_valor - v_comb;
  for x in select * from (values (true, v_comb, ' (ressarcimento de combustível)'), (false, v_man, ' (ressarcimento de manutenção)')) t(comb, val, txt) where val > 0 loop
    insert into lancamentos (fazenda_id, tipo, pessoa_id, descricao, conta_contabil_id, centro_custo_id, conta_bancaria_id, valor, data_emissao, data_vencimento,
                             situacao, parcela, total_parcelas, frota_uso_id, created_by)
    values (p_faz, 'receber', p_pessoa, p_desc || x.txt, conta_do_tipo(frota_chave_despesa(coalesce(v.uso, 'agricultura'), x.comb)), v_centro,
            case when p_avista then p_conta end, x.val, p_data, case when p_avista then p_data else p_venc end, 'aberto', 1, 1, p_uso, auth.uid())
    returning id into v_l;
    v_prim := coalesce(v_prim, v_l);
    if p_avista then
      v_rec := (baixar_titulo(jsonb_build_object('lancamento_id', v_l, 'valor_principal', x.val, 'data', p_data, 'conta_bancaria_id', p_conta, 'observacoes', p_obs))->>'situacao');
    end if;
  end loop;
  return json_build_object('primeiro', v_prim, 'recebido', v_rec, 'combustivel', v_comb, 'manutencao', v_man);
end $$;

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
    -- V230: a cobrança é RESSARCIMENTO de despesas: vai a crédito das próprias contas (combustível e manutenção do bem)
    v_res := frota_uso_ressarcir(v_id, v_faz, v_vei.id, v_cob, v_valor, v_pessoa, v_desc, v_dfim, v_venc, v_avista, v_conta, 'Recebido na hora (uso nº ' || v_num || ')');
    update frota_usos set lancamento_id = (v_res->>'primeiro')::uuid where id = v_id;
    return json_build_object('id', v_id, 'numero', v_num, 'fechado', true, 'valor', v_valor, 'lancado', 'receber', 'recebido', v_res->>'recebido',
                             'combustivel', (v_res->>'combustivel')::numeric, 'manutencao', (v_res->>'manutencao')::numeric);
  end if;

  if v_tipo = 'particular' then
    -- não ressarcido: o custo sai das contas de despesa da fazenda (crédito em combustível e manutenção) e vai para o sócio
    -- no Particular (Patrimônio Líquido), sem dinheiro novo: os títulos são baixados no mesmo caixa, no mesmo dia.
    if nullif(p->>'socio_unidade_id', '') is null or not unidade_particular((p->>'socio_unidade_id')::uuid) then raise exception 'Escolha o Particular do sócio.'; end if;
    if nullif(p->>'socio_centro_id', '') is null then raise exception 'Escolha o sócio (centro de custo do Particular).'; end if;
    if v_conta is null then raise exception 'Escolha o caixa para o encontro de contas (entra e sai o mesmo valor no mesmo dia).'; end if;
    v_res := frota_uso_ressarcir(v_id, v_faz, v_vei.id, v_cob, v_valor, null, v_desc || ' (custo para o sócio)', v_dfim, null, true, v_conta, 'Encontro de contas (uso nº ' || v_num || ')');
    insert into lancamentos (fazenda_id, tipo, descricao, conta_contabil_id, centro_custo_id, conta_bancaria_id, valor, data_emissao, data_vencimento,
                             situacao, parcela, total_parcelas, frota_uso_id, created_by)
    values ((p->>'socio_unidade_id')::uuid, 'pagar', v_desc, conta_do_tipo('veiculo_particular'), (p->>'socio_centro_id')::uuid, v_conta, v_valor,
            v_dfim, v_dfim, 'aberto', 1, 1, v_id, auth.uid())
    returning id into v_lp;
    v_rec := (baixar_titulo(jsonb_build_object('lancamento_id', v_lp, 'valor_principal', v_valor, 'data', v_dfim, 'conta_bancaria_id', v_conta,
                                               'observacoes', 'Encontro de contas (uso nº ' || v_num || ')'))->>'situacao');
    update frota_usos set lancamento_id = (v_res->>'primeiro')::uuid, lanc_particular_id = v_lp where id = v_id;
    return json_build_object('id', v_id, 'numero', v_num, 'fechado', true, 'valor', v_valor, 'lancado', 'particular', 'recebido', v_rec,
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

select 'V230 ok' as conferencia,
  (select count(*) from public.plano_contas where ativa and nome in ('Receita de Locação de Máquinas e Veículos', 'Recuperação de Custos da Frota (Uso Particular)')) as receitas_ativas,
  (select count(*) from pg_proc where proname = 'frota_uso_ressarcir') as funcao;
