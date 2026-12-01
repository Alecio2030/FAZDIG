-- V213 · Parcerias: tipo Engorda/Apascentamento, % da dieta e medicamentos, identificação individual
-- e o ACERTO FINAL da engorda pelo rendimento de carcaça.
-- Precisa da V212 rodada antes. Não apaga nem altera dados existentes; pode rodar mais de uma vez.

alter table public.parcerias add column if not exists perc_dieta_fazenda numeric check (perc_dieta_fazenda is null or perc_dieta_fazenda between 0 and 100);
alter table public.parcerias add column if not exists perc_dieta_parceiro numeric check (perc_dieta_parceiro is null or perc_dieta_parceiro between 0 and 100);
alter table public.parcerias add column if not exists identificacao_individual boolean not null default false;

create table if not exists public.parceria_acertos_finais (
  id uuid primary key default gen_random_uuid(),
  fazenda_id uuid not null references public.fazendas(id) on delete cascade,
  parceria_id uuid not null references public.parcerias(id) on delete cascade,
  mov_saida_id uuid,
  data date not null,
  cabecas integer not null,
  peso_bruto_inicial numeric,
  barriga_kg_cab numeric,
  barriga_total numeric,
  peso_liquido_inicial numeric,
  peso_bruto_final numeric,
  peso_carcaca numeric,
  rendimento_carcaca numeric,
  perc_fazenda numeric,
  perc_parceiro numeric,
  rendimento_fazenda numeric,
  rendimento_parceiro numeric,
  capital_final_parceiro numeric,
  valor_arroba numeric,
  valor_kg_carcaca numeric,
  total_apurado numeric,
  custo_dieta numeric,
  perc_dieta_fazenda numeric,
  perc_dieta_parceiro numeric,
  dieta_fazenda numeric,
  dieta_parceiro numeric,
  dieta_paga_por text check (dieta_paga_por in ('fazenda', 'parceiro')),
  imposto_fazenda numeric,
  imposto_parceiro numeric,
  valor_liquido numeric,
  investimento_parceiro numeric,
  receber_fazenda numeric,
  receber_parceiro numeric,
  quem_recebe_venda text check (quem_recebe_venda in ('fazenda', 'parceiro')),
  vencimento date,
  lancamento_id uuid,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists parceria_acertos_finais_parceria on public.parceria_acertos_finais (parceria_id);
alter table public.parceria_acertos_finais enable row level security;
drop policy if exists paf_select on public.parceria_acertos_finais;
create policy paf_select on public.parceria_acertos_finais for select using (acesso_fazenda(fazenda_id));
drop policy if exists paf_insert on public.parceria_acertos_finais;
create policy paf_insert on public.parceria_acertos_finais for insert with check (acesso_fazenda(fazenda_id));
drop policy if exists paf_delete on public.parceria_acertos_finais;
create policy paf_delete on public.parceria_acertos_finais for delete using (acesso_completo(fazenda_id));

-- Acerto final da parceria de ENGORDA: tira os animais (saída da parceria), grava o acerto e lança
-- o contas a receber (a parte da fazenda, quando o parceiro recebe a venda) ou o contas a pagar
-- (a parte do parceiro, quando a fazenda recebe a venda).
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
    quem_recebe_venda, vencimento)
  values (v_faz, r.id, v_mov_id, v_data, v_n,
    nullif(a->>'peso_bruto_inicial', '')::numeric, nullif(a->>'barriga_kg_cab', '')::numeric, nullif(a->>'barriga_total', '')::numeric,
    nullif(a->>'peso_liquido_inicial', '')::numeric, nullif(a->>'peso_bruto_final', '')::numeric, nullif(a->>'peso_carcaca', '')::numeric,
    nullif(a->>'rendimento_carcaca', '')::numeric, nullif(a->>'perc_fazenda', '')::numeric, nullif(a->>'perc_parceiro', '')::numeric,
    nullif(a->>'rendimento_fazenda', '')::numeric, nullif(a->>'rendimento_parceiro', '')::numeric, nullif(a->>'capital_final_parceiro', '')::numeric,
    nullif(a->>'valor_arroba', '')::numeric, nullif(a->>'valor_kg_carcaca', '')::numeric, nullif(a->>'total_apurado', '')::numeric,
    nullif(a->>'custo_dieta', '')::numeric, nullif(a->>'perc_dieta_fazenda', '')::numeric, nullif(a->>'perc_dieta_parceiro', '')::numeric,
    nullif(a->>'dieta_fazenda', '')::numeric, nullif(a->>'dieta_parceiro', '')::numeric, nullif(a->>'dieta_paga_por', ''),
    nullif(a->>'imposto_fazenda', '')::numeric, nullif(a->>'imposto_parceiro', '')::numeric, nullif(a->>'valor_liquido', '')::numeric,
    nullif(a->>'investimento_parceiro', '')::numeric, v_rf, v_rp, v_quem, v_venc)
  returning id into v_ac;

  if v_quem = 'parceiro' and v_rf > 0 then
    insert into lancamentos (fazenda_id, tipo, pessoa_id, descricao, conta_contabil_id, valor, data_emissao, data_vencimento, vencimento_original,
      situacao, parcela, total_parcelas, parceria_id, created_by)
    values (v_faz, 'receber', r.pessoa_id, 'Parceria nº ' || r.numero || ' – acerto final da engorda (' || v_n || ' cab.)',
      conta_do_tipo('parceria_rendimento', v_faz), v_rf, v_data, v_venc, v_venc, 'aberto', 1, 1, r.id, auth.uid())
    returning id into v_lanc;
  elsif v_quem = 'fazenda' and v_rp > 0 then
    insert into lancamentos (fazenda_id, tipo, pessoa_id, descricao, valor, data_emissao, data_vencimento, vencimento_original,
      situacao, parcela, total_parcelas, parceria_id, created_by)
    values (v_faz, 'pagar', r.pessoa_id, 'Parceria nº ' || r.numero || ' – acerto final da engorda: parte do parceiro (' || v_n || ' cab.)',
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

select 'V213 ok | parcerias: ' || (select count(*) from public.parcerias)
    || ' | acertos finais: ' || (select count(*) from public.parceria_acertos_finais) as conferencia;
