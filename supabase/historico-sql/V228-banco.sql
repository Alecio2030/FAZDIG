-- V228: Despesas a classificar
--  • lançamentos desta tela vão SEMPRE para o resultado (mesmo com data anterior ao início do sistema: não viram saldo de abertura);
--  • opção "Já pago": dá a baixa na hora no caixa/banco escolhido (alterar estorna e refaz; excluir estorna e apaga).
-- Não apaga dados; pode rodar mais de uma vez.

create or replace function public.marcar_abertura()
returns trigger language plpgsql set search_path to 'public' as $$
declare v_ini date := public.inicio_sistema(); v_pl uuid := public.conta_do_tipo('saldo_abertura'); v_eh boolean;
begin
  -- V228: Despesas a classificar (recibos antigos) ficam no resultado, na conta escolhida
  if coalesce(new.origem, '') = 'foto_classificar' then
    if coalesce(new.abertura, false) and new.conta_origem_id is not null and new.conta_contabil_id is not distinct from v_pl then
      new.conta_contabil_id := new.conta_origem_id;
      new.conta_origem_id := null;
    end if;
    new.abertura := false;
    return new;
  end if;
  v_eh := v_ini is not null and new.data_emissao is not null and new.data_emissao < v_ini;
  if v_eh and new.financiamento_id is null and v_pl is not null then
    -- guarda a natureza original (adubo, energia, venda de café...) e classifica no Patrimônio Líquido
    if new.conta_contabil_id is distinct from v_pl then
      new.conta_origem_id := new.conta_contabil_id;
      new.conta_contabil_id := v_pl;
    end if;
  elsif not v_eh and tg_op = 'UPDATE' and old.abertura and new.conta_contabil_id is not distinct from v_pl then
    -- deixou de ser anterior ao início (a data mudou): volta para a conta original
    new.conta_contabil_id := new.conta_origem_id;
    new.conta_origem_id := null;
  end if;
  -- títulos de financiamento ficam na conta do financiamento; a contrapartida da dívida é que vai para o Patrimônio Líquido
  new.abertura := v_eh;
  return new;
end $$;

-- os que já entraram como saldo de abertura voltam para a conta de resultado (o gatilho acima faz a troca)
update public.lancamentos set abertura = abertura where origem = 'foto_classificar' and abertura;

/** Estorna os pagamentos feitos pela própria tela (marcados "Pago na hora (Despesas a classificar)"). */
create or replace function public.estornar_pago_classificar(p_id uuid)
returns int language plpgsql security definer set search_path to 'public' as $$
declare v_n int;
begin
  update baixas set situacao = 'estornada', motivo = 'Alterado ou excluído em Despesas a classificar', confirmado_por = auth.uid(), confirmado_em = now()
   where lancamento_id = p_id and situacao in ('pendente','confirmada') and observacoes like 'Pago na hora (Despesas a classificar)%';
  get diagnostics v_n = row_count;
  if v_n > 0 then perform public.atualizar_titulo(p_id); end if;
  return v_n;
end $$;
revoke all on function public.estornar_pago_classificar(uuid) from public, anon, authenticated;

create or replace function public.salvar_lanc_classificar(p jsonb)
returns json language plpgsql security definer set search_path to 'public' as $$
declare
  v_id uuid := nullif(p->>'id','')::uuid;
  v_faz uuid := nullif(p->>'fazenda_id','')::uuid;
  v_tipo text := coalesce(nullif(p->>'tipo',''), 'pagar');
  v_data date := coalesce(nullif(p->>'data','')::date, current_date);
  v_valor numeric := round(coalesce(nullif(p->>'valor','')::numeric, 0), 2);
  v_conta uuid := nullif(p->>'conta_contabil_id','')::uuid;
  v_desc text := coalesce(nullif(trim(p->>'descricao'),''), 'Despesa a classificar');
  v_tdoc text := nullif(upper(trim(p->>'tipo_documento')),'');
  v_pago boolean := coalesce((p->>'pago')::boolean, false);
  v_banco uuid := nullif(p->>'conta_bancaria_id','')::uuid;
  v_dpag date := coalesce(nullif(p->>'data_pagamento','')::date, v_data);
  v_c plano_contas%rowtype;
  l lancamentos%rowtype;
  v_num int; v_sit text; v_res json;
begin
  if auth.uid() is null then raise exception 'Entre no app.'; end if;
  if v_tipo not in ('pagar','receber') then raise exception 'Diga se é a pagar ou a receber.'; end if;
  if not acesso_fazenda(v_faz) then raise exception 'Sem acesso a esta fazenda.'; end if;
  if v_valor <= 0 then raise exception 'Informe o valor.'; end if;
  if v_data > current_date then raise exception 'A data não pode ser futura.'; end if;
  if v_tdoc is not null and v_tdoc not in ('NF','RC','PX','BL','OD') then raise exception 'Tipo do documento: NF, RC, PX, BL ou OD.'; end if;
  if v_pago then
    if v_banco is null then raise exception 'Já pago: escolha o caixa ou o banco %.', case when v_tipo = 'receber' then 'em que o dinheiro entrou' else 'de onde saiu o dinheiro' end; end if;
    if v_dpag > current_date then raise exception 'A data do pagamento não pode ser futura.'; end if;
  end if;
  if v_conta is null then
    v_conta := conta_a_classificar(v_faz, v_tipo);
    if v_conta is null then raise exception 'Esta unidade não tem a conta "Outros a Classificar" (999) no plano de contas.'; end if;
  end if;
  select * into v_c from plano_contas where id = v_conta;
  if not found or not v_c.analitica then raise exception 'Escolha uma conta analítica (grau 4) do plano.'; end if;
  if v_tipo = 'pagar' and v_c.codigo not like '4.%' then raise exception 'A pagar vai numa conta de custo ou despesa (grupo 4).'; end if;
  if v_tipo = 'receber' and v_c.codigo not like '3.%' then raise exception 'A receber vai numa conta de receita (grupo 3).'; end if;
  if v_c.fazenda_id is distinct from v_faz then raise exception 'A conta % não é desta unidade: escolha uma conta do plano da própria fazenda.', v_c.codigo; end if;

  if v_id is null then
    insert into lancamentos (fazenda_id, tipo, pessoa_id, descricao, documento, tipo_documento, origem, conta_contabil_id, conta_bancaria_id, valor, data_emissao,
      data_vencimento, vencimento_original, situacao, parcela, total_parcelas, arquivo_documento, observacoes, created_by)
    values (v_faz, v_tipo, nullif(p->>'pessoa_id','')::uuid, v_desc, nullif(trim(p->>'documento'),''), v_tdoc, 'foto_classificar', v_conta, v_banco, v_valor, v_data,
      v_data, v_data, 'aberto', 1, 1, nullif(p->>'arquivo_documento',''), nullif(trim(p->>'observacoes'),''), auth.uid())
    returning id, numero into v_id, v_num;
  else
    select * into l from lancamentos where id = v_id;
    if not found then raise exception 'Lançamento não encontrado.'; end if;
    if coalesce(l.origem,'') <> 'foto_classificar' then raise exception 'Este título não é de Despesas a classificar: altere em Contas a pagar ou a receber.'; end if;
    if not acesso_fazenda(l.fazenda_id) then raise exception 'Sem acesso a este lançamento.'; end if;
    if exists (select 1 from baixas where lancamento_id = v_id and situacao in ('pendente','confirmada')
               and coalesce(observacoes,'') not like 'Pago na hora (Despesas a classificar)%') then
      raise exception 'Este lançamento já foi pago/recebido pelo Financeiro: estorne a baixa em Contas a pagar/receber antes de alterar.';
    end if;
    -- o pagamento feito aqui é estornado e refeito abaixo (se continuar "Já pago")
    perform estornar_pago_classificar(v_id);
    if l.tipo <> v_tipo then
      perform pg_advisory_xact_lock(hashtext('lancamentos-grupo-' || v_tipo));
      select coalesce(max(numero), 0) + 1 into v_num from lancamentos where tipo = v_tipo;
    else
      v_num := l.numero;
    end if;
    update lancamentos set fazenda_id = v_faz, tipo = v_tipo, numero = v_num, pessoa_id = nullif(p->>'pessoa_id','')::uuid, descricao = v_desc,
      documento = nullif(trim(p->>'documento'),''), tipo_documento = v_tdoc, conta_contabil_id = v_conta, conta_bancaria_id = v_banco, valor = v_valor,
      data_emissao = v_data, data_vencimento = v_data, vencimento_original = v_data,
      arquivo_documento = coalesce(nullif(p->>'arquivo_documento',''), arquivo_documento), observacoes = nullif(trim(p->>'observacoes'),'')
    where id = v_id;
  end if;

  if v_pago then
    v_res := public.baixar_titulo(jsonb_build_object('lancamento_id', v_id, 'valor_principal', v_valor, 'data', v_dpag, 'conta_bancaria_id', v_banco,
      'observacoes', 'Pago na hora (Despesas a classificar)'));
    v_sit := v_res->>'situacao';
  end if;

  select c.* into v_c from lancamentos x join plano_contas c on c.id = x.conta_contabil_id where x.id = v_id;
  return json_build_object('id', v_id, 'numero', v_num, 'conta', v_c.codigo || ' ' || v_c.nome, 'a_classificar', v_c.codigo like '%.999',
    'abertura', (select abertura from lancamentos where id = v_id), 'inicio', public.inicio_sistema(), 'pago', v_pago, 'baixa', v_sit);
end $$;
grant execute on function public.salvar_lanc_classificar(jsonb) to authenticated;

/** Excluir um lançamento de Despesas a classificar: estorna o pagamento feito aqui e apaga. */
create or replace function public.excluir_lanc_classificar(p_id uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
declare l lancamentos%rowtype;
begin
  select * into l from lancamentos where id = p_id;
  if not found or coalesce(l.origem,'') <> 'foto_classificar' then raise exception 'Lançamento não encontrado.'; end if;
  if auth.uid() is null or not acesso_completo(l.fazenda_id) then raise exception 'Só acesso completo exclui lançamento.'; end if;
  if exists (select 1 from baixas where lancamento_id = p_id and situacao in ('pendente','confirmada')
             and coalesce(observacoes,'') not like 'Pago na hora (Despesas a classificar)%') then
    raise exception 'Este lançamento já foi pago/recebido pelo Financeiro: estorne a baixa em Contas a pagar/receber antes de excluir.';
  end if;
  perform estornar_pago_classificar(p_id);
  delete from baixas where lancamento_id = p_id and situacao = 'estornada' and observacoes like 'Pago na hora (Despesas a classificar)%';
  delete from lancamentos where id = p_id;
end $$;
grant execute on function public.excluir_lanc_classificar(uuid) to authenticated;

select 'V228 ok' as conferencia,
  (select count(*) from public.lancamentos where origem = 'foto_classificar' and abertura) as ainda_em_abertura;
