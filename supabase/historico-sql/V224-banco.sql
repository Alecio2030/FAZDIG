-- V224: validade e observações no cadastro do insumo; reforço em horas.
alter table public.insumos add column if not exists validade date;
alter table public.insumos add column if not exists observacoes text;
alter table public.insumos add column if not exists reforco_horas integer;
alter table public.insumos drop constraint if exists insumos_reforco_horas_check;
alter table public.insumos add constraint insumos_reforco_horas_check check (reforco_horas > 0 and reforco_horas <= 720);

alter table public.sanidade_reforcos add column if not exists horas integer;
alter table public.sanidade_reforcos alter column dias drop not null;
alter table public.sanidade_reforcos drop constraint if exists sanidade_reforcos_horas_check;
alter table public.sanidade_reforcos add constraint sanidade_reforcos_horas_check check (horas > 0 and horas <= 720);
alter table public.sanidade_reforcos drop constraint if exists sanidade_reforcos_prazo_check;
alter table public.sanidade_reforcos add constraint sanidade_reforcos_prazo_check check (dias is not null or horas is not null);

CREATE OR REPLACE FUNCTION public.lancar_sanidade(p json)
 RETURNS json
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_faz uuid := (p->>'fazenda')::uuid;
  v_data date := coalesce((p->>'data')::date, current_date);
  v_lote uuid := nullif(p->>'lote', '')::uuid;
  v_animal uuid := nullif(p->>'animal', '')::uuid;
  v_cab int := nullif(p->>'cabecas', '')::int;
  v_id uuid; v_item uuid; v_unid text; m json; r json; v_ord int := 0; v_rord int; v_h int; v_dias int; v_horas int; v_baixas int := 0; v_ref int := 0;
begin
  if v_data > current_date then raise exception 'A data não pode ser futura.'; end if;
  if (p->>'tipo') not in ('vacina','vermifugo','tratamento','outro') then raise exception 'Tipo inválido.'; end if;
  if v_lote is null and v_animal is null then raise exception 'Escolha o lote ou o animal.'; end if;
  if v_animal is not null then
    if not exists (select 1 from animais where id = v_animal and fazenda_id = v_faz) then raise exception 'Animal não encontrado nesta fazenda.'; end if;
    v_lote := null; v_cab := 1;
  else
    if not exists (select 1 from lotes where id = v_lote and fazenda_id = v_faz) then raise exception 'Lote não encontrado nesta fazenda.'; end if;
    if v_cab is null or v_cab < 1 then raise exception 'Informe quantas cabeças foram tratadas.'; end if;
  end if;
  if json_array_length(coalesce(p->'medicamentos', '[]')) = 0 then raise exception 'Informe pelo menos um medicamento.'; end if;
  if json_array_length(p->'medicamentos') > 4 then raise exception 'No máximo 4 medicamentos por aplicação.'; end if;

  insert into sanidade (fazenda_id, data, tipo, lote_id, animal_id, quantidade_animais, diagnostico, responsavel, observacoes, peso_medio_kg)
    values (v_faz, v_data, p->>'tipo', v_lote, v_animal, v_cab, nullif(trim(p->>'diagnostico'), ''),
            nullif(trim(p->>'responsavel'), ''), nullif(trim(p->>'obs'), ''), nullif(p->>'peso_medio', '')::numeric)
    returning id into v_id;

  for m in select * from json_array_elements(p->'medicamentos') loop
    v_ord := v_ord + 1;
    select coalesce(unidade_dose, unidade) into v_unid from insumos where id = (m->>'insumo')::uuid;
    if not found then raise exception 'Medicamento % não encontrado.', v_ord; end if;
    if coalesce((m->>'dose')::numeric, 0) <= 0 then raise exception 'Informe a dose do medicamento %.', v_ord; end if;
    if exists (select 1 from insumos where id = (m->>'insumo')::uuid
               and (dose_recomendada is null or (dose_por = 'kg' and dose_cada_kg is null))) then
      raise exception 'O produto % está sem dose recomendada no cadastro. Informe a dose recomendada antes de aplicar.',
        (select nome from insumos where id = (m->>'insumo')::uuid);
    end if;

    insert into sanidade_itens (fazenda_id, sanidade_id, ordem, insumo_id, dose, unidade, baixou)
      values (v_faz, v_id, v_ord, (m->>'insumo')::uuid, (m->>'dose')::numeric, v_unid, coalesce((m->>'baixar')::boolean, false))
      returning id into v_item;

    if coalesce((m->>'baixar')::boolean, false) then
      insert into estoque_movimentos (fazenda_id, insumo_id, data, tipo, quantidade, sanidade_id, sanidade_item_id, observacoes)
        values (v_faz, (m->>'insumo')::uuid, v_data, 'saida',
                dose_para_estoque((m->>'insumo')::uuid, (m->>'dose')::numeric * v_cab), v_id, v_item, 'Aplicação (sanidade)');
      v_baixas := v_baixas + 1;
    end if;

    -- V224: o prazo de cada reforço pode ser em dias ou em horas (a data prevista conta as horas somadas)
    v_rord := 0; v_h := 0;
    for r in select * from json_array_elements(coalesce(m->'reforcos', '[]')) loop
      v_rord := v_rord + 1;
      v_horas := nullif(r->>'horas', '')::int;
      v_dias := case when v_horas is null then nullif(r->>'dias', '')::int end;
      if coalesce(v_horas, v_dias, 0) < 1 then raise exception 'Informe o prazo do %º reforço do medicamento %.', v_rord, v_ord; end if;
      if coalesce((r->>'dose')::numeric, 0) <= 0 then raise exception 'Informe a dose do %º reforço do medicamento %.', v_rord, v_ord; end if;
      v_h := v_h + coalesce(v_horas, v_dias * 24);
      insert into sanidade_reforcos (fazenda_id, item_id, ordem, dias, horas, data_prevista, dose)
        values (v_faz, v_item, v_rord, v_dias, v_horas, v_data + (v_h / 24), (r->>'dose')::numeric);
      v_ref := v_ref + 1;
    end loop;
  end loop;

  return json_build_object('id', v_id, 'cabecas', v_cab, 'medicamentos', v_ord, 'reforcos', v_ref, 'baixas', v_baixas);
end $function$;

-- V224: estoque inicial com validade e lote de fabricação
CREATE OR REPLACE FUNCTION public.salvar_estoque_inicial(p jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_id uuid := nullif(p->>'id', '')::uuid;
  v_faz uuid := nullif(p->>'fazenda_id', '')::uuid;
  v_ins uuid := nullif(p->>'insumo_id', '')::uuid;
  v_q numeric := nullif(p->>'quantidade', '')::numeric;
  v_vu numeric := coalesce(nullif(p->>'valor_unitario', '')::numeric, 0);
  v_data date := coalesce(nullif(p->>'data', '')::date, current_date);
  v_val date := nullif(p->>'validade', '')::date;
  v_lote text := nullif(trim(p->>'lote_fabricacao'), '');
  m estoque_movimentos%rowtype;
begin
  if v_faz is null then raise exception 'Escolha a fazenda (o estoque é por fazenda).'; end if;
  if v_ins is null then raise exception 'Escolha o produto.'; end if;
  if not public.acesso_completo(v_faz) then raise exception 'Só quem tem acesso completo à fazenda lança o estoque inicial.'; end if;
  if v_q is null or v_q <= 0 then raise exception 'Informe a quantidade (maior que zero).'; end if;
  if v_vu < 0 then raise exception 'Valor unitário inválido.'; end if;

  if v_id is not null then
    select * into m from estoque_movimentos where id = v_id;
    if not found then raise exception 'Lançamento de estoque não encontrado.'; end if;
    if not public.mov_estoque_inicial(m) then
      raise exception 'Esta entrada veio de compra ou de outro lançamento: altere por lá.';
    end if;
    update estoque_movimentos set fazenda_id = v_faz, insumo_id = v_ins, data = v_data, quantidade = v_q, valor_unitario = v_vu,
           observacoes = nullif(trim(p->>'observacoes'), ''), validade = v_val, lote_fabricacao = v_lote
     where id = v_id;
    perform public.conferir_saldo_insumo(m.fazenda_id, m.insumo_id);
  else
    insert into estoque_movimentos (fazenda_id, insumo_id, data, tipo, quantidade, valor_unitario, observacoes, validade, lote_fabricacao, created_by)
    values (v_faz, v_ins, v_data, 'entrada', v_q, v_vu, coalesce(nullif(trim(p->>'observacoes'), ''), 'Estoque inicial'), v_val, v_lote, auth.uid())
    returning id into v_id;
  end if;
  perform public.conferir_saldo_insumo(v_faz, v_ins);
  return v_id;
end $function$;
