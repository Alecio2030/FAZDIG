-- Fazenda Digital V289 - Parceria: completar ou alterar as condições depois de lançada.
-- Não apaga nem altera dados ao rodar. Pode rodar mais de uma vez.
create or replace function public.parceria_alterar_condicoes(p json) returns json
language plpgsql security definer set search_path to 'public' as $$
declare
  r parcerias%rowtype; v_prev date := nullif(p->>'data_prevista', '')::date; v_preco numeric := nullif(p->>'preco_cab_mes', '')::numeric;
  v_pf numeric := nullif(p->>'perc_fazenda', '')::numeric; v_pp numeric := nullif(p->>'perc_parceiro', '')::numeric;
  v_df numeric := nullif(p->>'perc_dieta_fazenda', '')::numeric; v_dp numeric := nullif(p->>'perc_dieta_parceiro', '')::numeric;
  v_imp boolean := nullif(p->>'tem_imposto', '')::boolean; v_ip numeric := nullif(p->>'imposto_perc', '')::numeric; v_g json; v_refaz boolean;
begin
  select * into r from parcerias where id = (p->>'id')::uuid for update;
  if not found or not public.acesso_fazenda(r.fazenda_id) then raise exception 'Parceria não encontrada.'; end if;
  if r.situacao <> 'aberta' then raise exception 'Esta parceria já foi encerrada: as condições não mudam mais.'; end if;
  if v_prev is not null and v_prev <= r.data_entrada then raise exception 'A data do acerto final precisa ser depois da entrada (%).', to_char(r.data_entrada, 'DD/MM/YYYY'); end if;
  if (v_df is null) <> (v_dp is null) or abs(coalesce(v_df + v_dp, 100) - 100) > 0.001 then raise exception 'Dieta e medicamentos: os %% da fazenda e do parceiro precisam somar 100%%.'; end if;
  if r.modalidade = 'apascentamento' then
    if v_prev is null then raise exception 'Informe a data do acerto final (o contas a receber vai até ela).'; end if;
    if coalesce(v_preco, 0) <= 0 then raise exception 'Informe o R$ por cabeça por mês.'; end if;
    v_pf := null; v_pp := null; v_imp := null; v_ip := null;
  else
    if v_pf is null or v_pp is null or abs(v_pf + v_pp - 100) > 0.001 then raise exception 'Ganho de peso: os %% da fazenda e do parceiro precisam somar 100%%.'; end if;
    if v_imp and coalesce(v_ip, 0) <= 0 then raise exception 'Informe o %% do imposto sobre o valor total apurado.'; end if;
    if not coalesce(v_imp, false) then v_ip := null; end if;
    v_preco := null;
  end if;
  v_refaz := r.modalidade = 'apascentamento' and (v_prev is distinct from r.data_prevista or v_preco is distinct from r.preco_cab_mes);
  update parcerias set data_prevista = v_prev, preco_cab_mes = v_preco, perc_fazenda = v_pf, perc_parceiro = v_pp, perc_dieta_fazenda = v_df, perc_dieta_parceiro = v_dp,
    custos_pagos_por = nullif(p->>'custos_pagos_por', ''), tem_imposto = v_imp, imposto_perc = v_ip where id = r.id;
  -- só os meses em aberto são refeitos; os que já têm recebimento ficam como estão
  if v_refaz then v_g := public.parceria_gerar(r.id); end if;
  return json_build_object('refez', v_refaz, 'titulos', (v_g->>'titulos')::int, 'total', (v_g->>'total')::numeric);
end $$;
revoke all on function public.parceria_alterar_condicoes(json) from public, anon;
grant execute on function public.parceria_alterar_condicoes(json) to authenticated;

-- Senha Master: completar o que estava em branco é livre; mudar o que já estava preenchido há mais de 2 horas pede a senha
do $m$
declare d text := pg_get_functiondef('public.senha_master_rotas()'::regprocedure); n text;
begin
  if position('parceria_alterar_condicoes' in d) = 0 then
    n := replace(d, '"parceria_alterar_prevista":', '"parceria_alterar_condicoes": {"m":"dif","t":["parcerias"]},' || chr(10) || '    "parceria_alterar_prevista":');
    if n = d then raise exception 'senha_master_rotas: trecho nao encontrado'; end if;
    execute n;
  end if;
end $m$;

select 'V289 ok | parcerias abertas: ' || count(*) as conferencia from public.parcerias where situacao = 'aberta';
