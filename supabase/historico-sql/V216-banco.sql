-- Fazenda Digital V216 · acerto final da engorda pela planilha de cálculos
-- Não apaga nada; pode rodar mais de uma vez.
alter table public.parceria_acertos_finais
  add column if not exists perc_conversao numeric,
  add column if not exists carcaca_inicial numeric,
  add column if not exists tem_imposto boolean not null default false,
  add column if not exists imposto_perc numeric,
  add column if not exists imposto_total numeric,
  add column if not exists imposto_divisao text,
  add column if not exists resultado_fazenda numeric,
  add column if not exists resultado_parceiro numeric,
  add column if not exists dias int;

create or replace function public.acerto_final_parceria(p jsonb)
returns json language plpgsql security definer set search_path to 'public' as $$
declare m jsonb := p->'mov'; a jsonb := coalesce(p->'acerto', '{}'::jsonb); r parcerias%rowtype;
  v_faz uuid := (m->>'fazenda')::uuid; v_data date := coalesce((m->>'data')::date, current_date);
  v_orig uuid := nullif(m->>'lote_origem', '')::uuid; v_pes uuid := nullif(m->>'pesagem', '')::uuid;
  v_qtd int := coalesce(nullif(m->>'quantidade', '')::int, 0);
  v_set uuid[] := coalesce(array(select jsonb_array_elements_text(m->'animais')::uuid), '{}');
  v_n int; v_mov json; v_mov_id uuid; v_ac uuid; v_lanc uuid; v_rest int; v_g json;
  v_quem text := coalesce(nullif(a->>'quem_recebe_venda', ''), 'parceiro');
  v_rf numeric := round(coalesce(nullif(a->>'receber_fazenda', '')::numeric, 0), 2);
  v_rp numeric := round(coalesce(nullif(a->>'receber_parceiro', '')::numeric, 0), 2);
  v_venc date := coalesce(nullif(a->>'vencimento', '')::date, v_data);
  num text := 'FM999,999,990.00';
  v_v2 boolean := coalesce(nullif(a->>'versao_calculo', '')::int, 1) >= 2; v_quem_lanc text;
begin
  if v_faz is null or not acesso_fazenda(v_faz) then raise exception 'Você não tem acesso a esta fazenda.'; end if;
  select * into r from parcerias where id = nullif(p->>'parceria', '')::uuid and fazenda_id = v_faz;
  if not found then raise exception 'Parceria não encontrada nesta fazenda.'; end if;
  if r.situacao <> 'aberta' then raise exception 'A parceria nº % já foi encerrada.', r.numero; end if;
  if r.modalidade <> 'rendimento' then raise exception 'O acerto final pelo rendimento de carcaça é da parceria de engorda.'; end if;
  if v_data < r.data_entrada then raise exception 'O acerto não pode ser antes da entrada da parceria (%).', to_char(r.data_entrada, 'DD/MM/YYYY'); end if;
  if v_orig is null then raise exception 'Escolha o lote.'; end if;
  if coalesce(nullif(a->>'peso_carcaca', '')::numeric, 0) <= 0 then raise exception 'Informe o peso total de carcaça.'; end if;
  if coalesce(nullif(a->>'valor_arroba', '')::numeric, 0) <= 0 then raise exception 'Informe o valor da arroba.'; end if;
  if v_quem not in ('fazenda', 'parceiro') then raise exception 'Informe quem recebe o valor da venda do gado.'; end if;

  -- os animais que saem (mesma regra da saída da parceria)
  if array_length(v_set, 1) is null and v_pes is not null then
    v_set := array(select an.id from pesagem_itens i join animais an on an.lote_id = v_orig and an.situacao = 'ativo' and upper(an.brinco) = upper(i.brinco)
                    where i.pesagem_id = v_pes and i.quantidade = 1 and i.brinco is not null);
    if coalesce(array_length(v_set, 1), 0) <> (select sum(quantidade) from pesagem_itens where pesagem_id = v_pes) then v_set := '{}'; end if;
  end if;
  if array_length(v_set, 1) is null then
    if v_qtd < 1 then raise exception 'Informe a quantidade de cabeças ou escolha os animais.'; end if;
    v_set := array(select id from animais where lote_id = v_orig and situacao = 'ativo' order by (brinco is null) desc, numero_interno desc limit v_qtd);
    if coalesce(array_length(v_set, 1), 0) < v_qtd then raise exception 'O lote só tem % cabeças no rebanho.', coalesce(array_length(v_set, 1), 0); end if;
  end if;
  v_n := array_length(v_set, 1);
  if v_n > parceria_cab_em(r.id, v_data) then
    raise exception 'A parceria nº % tem % cabeças em aberto, e a saída é de %.', r.numero, parceria_cab_em(r.id, v_data), v_n;
  end if;

  v_mov := lancar_movimentacao((m || jsonb_build_object('tipo', 'saida_parceria', 'animais', to_jsonb(v_set), 'quantidade', 0))::json);
  v_mov_id := (v_mov->>'id')::uuid;
  update movimentacoes set parceria_id = r.id where id = v_mov_id;

  insert into parceria_acertos_finais (fazenda_id, parceria_id, mov_saida_id, data, cabecas, peso_bruto_inicial, barriga_kg_cab, barriga_total,
    peso_liquido_inicial, peso_bruto_final, peso_carcaca, rendimento_carcaca, perc_fazenda, perc_parceiro, rendimento_fazenda, rendimento_parceiro,
    capital_final_parceiro, valor_arroba, valor_kg_carcaca, total_apurado, custo_dieta, perc_dieta_fazenda, perc_dieta_parceiro, dieta_fazenda,
    dieta_parceiro, dieta_paga_por, imposto_fazenda, imposto_parceiro, valor_liquido, investimento_parceiro, receber_fazenda, receber_parceiro,
    quem_recebe_venda, vencimento, perc_conversao, carcaca_inicial, tem_imposto, imposto_perc, imposto_total, imposto_divisao,
    resultado_fazenda, resultado_parceiro, dias)
  values (v_faz, r.id, v_mov_id, v_data, v_n,
    nullif(a->>'peso_bruto_inicial', '')::numeric, nullif(a->>'barriga_kg_cab', '')::numeric, nullif(a->>'barriga_total', '')::numeric,
    nullif(a->>'peso_liquido_inicial', '')::numeric, nullif(a->>'peso_bruto_final', '')::numeric, nullif(a->>'peso_carcaca', '')::numeric,
    nullif(a->>'rendimento_carcaca', '')::numeric, nullif(a->>'perc_fazenda', '')::numeric, nullif(a->>'perc_parceiro', '')::numeric,
    nullif(a->>'rendimento_fazenda', '')::numeric, nullif(a->>'rendimento_parceiro', '')::numeric, nullif(a->>'capital_final_parceiro', '')::numeric,
    nullif(a->>'valor_arroba', '')::numeric, nullif(a->>'valor_kg_carcaca', '')::numeric, nullif(a->>'total_apurado', '')::numeric,
    nullif(a->>'custo_dieta', '')::numeric, nullif(a->>'perc_dieta_fazenda', '')::numeric, nullif(a->>'perc_dieta_parceiro', '')::numeric,
    nullif(a->>'dieta_fazenda', '')::numeric, nullif(a->>'dieta_parceiro', '')::numeric, nullif(a->>'dieta_paga_por', ''),
    nullif(a->>'imposto_fazenda', '')::numeric, nullif(a->>'imposto_parceiro', '')::numeric, nullif(a->>'valor_liquido', '')::numeric,
    nullif(a->>'investimento_parceiro', '')::numeric, v_rf, v_rp, v_quem, v_venc,
    nullif(a->>'perc_conversao', '')::numeric, nullif(a->>'carcaca_inicial', '')::numeric, coalesce((a->>'tem_imposto')::boolean, false),
    nullif(a->>'imposto_perc', '')::numeric, nullif(a->>'imposto_total', '')::numeric, nullif(a->>'imposto_divisao', ''),
    nullif(a->>'resultado_fazenda', '')::numeric, nullif(a->>'resultado_parceiro', '')::numeric, nullif(a->>'dias', '')::int)
  returning id into v_ac;

  -- V216: na folha nova (versao_calculo 2), receber_fazenda / receber_parceiro já são o acerto do dinheiro (quem paga a quem),
  -- qualquer que seja quem recebeu a venda; na folha antiga, continua pela parte de quem não recebeu a venda.
  if v_v2 then
    if v_rf > 0 then v_quem_lanc := 'receber'; elsif v_rp > 0 then v_quem_lanc := 'pagar'; end if;
  elsif v_quem = 'parceiro' and v_rf > 0 then v_quem_lanc := 'receber';
  elsif v_quem = 'fazenda' and v_rp > 0 then v_quem_lanc := 'pagar';
  end if;
  if v_quem_lanc = 'receber' then
    insert into lancamentos (fazenda_id, tipo, pessoa_id, descricao, conta_contabil_id, valor, data_emissao, data_vencimento, vencimento_original,
      situacao, parcela, total_parcelas, parceria_id, created_by)
    values (v_faz, 'receber', r.pessoa_id, 'Parceria nº ' || r.numero || ' – acerto final da engorda (' || v_n || ' cab.)',
      conta_do_tipo('parceria_rendimento', v_faz), v_rf, v_data, v_venc, v_venc, 'aberto', 1, 1, r.id, auth.uid())
    returning id into v_lanc;
  elsif v_quem_lanc = 'pagar' then
    insert into lancamentos (fazenda_id, tipo, pessoa_id, descricao, valor, data_emissao, data_vencimento, vencimento_original,
      situacao, parcela, total_parcelas, parceria_id, created_by)
    values (v_faz, 'pagar', r.pessoa_id, 'Parceria nº ' || r.numero || ' – acerto final da engorda: a pagar ao parceiro (' || v_n || ' cab.)',
      v_rp, v_data, v_venc, v_venc, 'aberto', 1, 1, r.id, auth.uid())
    returning id into v_lanc;
  end if;
  update parceria_acertos_finais set lancamento_id = v_lanc where id = v_ac;

  v_rest := parceria_cab_em(r.id, v_data);
  if v_rest <= 0 then update parcerias set situacao = 'encerrada', data_saida = v_data where id = r.id; end if;
  v_g := parceria_gerar(r.id);

  return json_build_object('id', v_mov_id, 'cabecas', v_n, 'parceria', r.numero, 'restam', greatest(v_rest, 0),
    'receber_fazenda', v_rf, 'receber_parceiro', v_rp, 'quem', v_quem, 'lancado', v_lanc is not null);
end $$;
grant execute on function public.acerto_final_parceria(jsonb) to authenticated;

notify pgrst, 'reload schema';

select 'V216 ok | acertos finais: ' || (select count(*) from public.parceria_acertos_finais) as conferencia;
