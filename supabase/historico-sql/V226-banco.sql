-- V226: Mais › Despesas a classificar (lançamento por foto de documento não fiscal: recibo, Pix, boleto, anotação).
-- Cada lançamento é um título de Contas a pagar ou a receber, com a conta de resultado escolhida
-- (ou a "Outros a Classificar" 999 da fazenda). Não apaga nem altera dados; pode rodar mais de uma vez.

alter table public.lancamentos add column if not exists tipo_documento text;
alter table public.lancamentos add column if not exists origem text;
do $$ begin
  alter table public.lancamentos add constraint lancamentos_tipo_documento_chk check (tipo_documento is null or tipo_documento in ('NF','RC','PX','BL','OD'));
exception when duplicate_object then null; end $$;
create index if not exists lancamentos_origem_idx on public.lancamentos (origem) where origem is not null;

/** Conta "Outros a Classificar" (999) da unidade: fazenda → 4.NN.01.999 / 3.NN.01.999; Administrativo → 4.50.10.999 / 3.50.10.999. */
create or replace function public.conta_a_classificar(p_fazenda uuid, p_tipo text)
returns uuid language sql stable set search_path to 'public' as $$
  select c.id from plano_contas c
  where c.analitica and c.ativa and c.codigo like '%.999'
    and c.codigo like (case when p_tipo = 'receber' then '3.%' else '4.%' end)
    and ((p_fazenda is null and c.fazenda_id is null and c.adm) or c.fazenda_id = p_fazenda)
  order by case when p_fazenda is null then (split_part(c.codigo, '.', 3) <> '10')::int else (split_part(c.codigo, '.', 3) <> '01')::int end, c.codigo
  limit 1
$$;

/** Grava (inclui ou altera) um lançamento de Despesas a classificar: um título de uma parcela, vencimento = data. */
create or replace function public.salvar_lanc_classificar(p jsonb)
returns json language plpgsql set search_path to 'public' as $$
declare
  v_id uuid := nullif(p->>'id','')::uuid;
  v_faz uuid := nullif(p->>'fazenda_id','')::uuid;
  v_tipo text := coalesce(nullif(p->>'tipo',''), 'pagar');
  v_data date := coalesce(nullif(p->>'data','')::date, current_date);
  v_valor numeric := round(coalesce(nullif(p->>'valor','')::numeric, 0), 2);
  v_conta uuid := nullif(p->>'conta_contabil_id','')::uuid;
  v_desc text := coalesce(nullif(trim(p->>'descricao'),''), 'Despesa a classificar');
  v_tdoc text := nullif(upper(trim(p->>'tipo_documento')),'');
  v_c plano_contas%rowtype;
  l lancamentos%rowtype;
  v_num int;
begin
  if v_tipo not in ('pagar','receber') then raise exception 'Diga se é a pagar ou a receber.'; end if;
  if not acesso_fazenda(v_faz) then raise exception 'Sem acesso a esta fazenda.'; end if;
  if v_valor <= 0 then raise exception 'Informe o valor.'; end if;
  if v_data > current_date then raise exception 'A data não pode ser futura.'; end if;
  if v_tdoc is not null and v_tdoc not in ('NF','RC','PX','BL','OD') then raise exception 'Tipo do documento: NF, RC, PX, BL ou OD.'; end if;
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
    insert into lancamentos (fazenda_id, tipo, pessoa_id, descricao, documento, tipo_documento, origem, conta_contabil_id, valor, data_emissao,
      data_vencimento, vencimento_original, situacao, parcela, total_parcelas, arquivo_documento, observacoes, created_by)
    values (v_faz, v_tipo, nullif(p->>'pessoa_id','')::uuid, v_desc, nullif(trim(p->>'documento'),''), v_tdoc, 'foto_classificar', v_conta, v_valor, v_data,
      v_data, v_data, 'aberto', 1, 1, nullif(p->>'arquivo_documento',''), nullif(trim(p->>'observacoes'),''), auth.uid())
    returning id, numero into v_id, v_num;
  else
    select * into l from lancamentos where id = v_id;
    if not found then raise exception 'Lançamento não encontrado.'; end if;
    if coalesce(l.origem,'') <> 'foto_classificar' then raise exception 'Este título não é de Despesas a classificar: altere em Contas a pagar ou a receber.'; end if;
    if exists (select 1 from baixas where lancamento_id = v_id and situacao in ('pendente','confirmada')) then
      raise exception 'Este lançamento já tem pagamento/recebimento: estorne a baixa antes de alterar.';
    end if;
    -- trocou a pagar ↔ a receber: ganha o próximo número da outra lista (o número é por tipo)
    if l.tipo <> v_tipo then
      perform pg_advisory_xact_lock(hashtext('lancamentos-grupo-' || v_tipo));
      select coalesce(max(numero), 0) + 1 into v_num from lancamentos where tipo = v_tipo;
    else
      v_num := l.numero;
    end if;
    update lancamentos set fazenda_id = v_faz, tipo = v_tipo, numero = v_num, pessoa_id = nullif(p->>'pessoa_id','')::uuid, descricao = v_desc,
      documento = nullif(trim(p->>'documento'),''), tipo_documento = v_tdoc, conta_contabil_id = v_conta, valor = v_valor,
      data_emissao = v_data, data_vencimento = v_data, vencimento_original = v_data,
      arquivo_documento = coalesce(nullif(p->>'arquivo_documento',''), arquivo_documento), observacoes = nullif(trim(p->>'observacoes'),'')
    where id = v_id;
  end if;
  -- V227: devolve a conta que ficou gravada (data anterior ao início do sistema vai para o saldo de abertura, no PL)
  select c.* into v_c from lancamentos x join plano_contas c on c.id = x.conta_contabil_id where x.id = v_id;
  return json_build_object('id', v_id, 'numero', v_num, 'conta', v_c.codigo || ' ' || v_c.nome, 'a_classificar', v_c.codigo like '%.999',
    'abertura', (select abertura from lancamentos where id = v_id), 'inicio', public.inicio_sistema());
end $$;

grant execute on function public.conta_a_classificar(uuid, text) to authenticated;
grant execute on function public.salvar_lanc_classificar(jsonb) to authenticated;

select 'V226/V227 ok | lancamentos.tipo_documento/origem, conta_a_classificar, salvar_lanc_classificar' as conferencia;
