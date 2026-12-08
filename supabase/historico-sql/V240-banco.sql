-- V240: Frota › Uso particular — lançamento do dia aberto, cobrança na saída e fechamento automático às 23:59
--  * várias saídas e retornos (cada saída com o seu retorno) sem fechar o lançamento do dia;
--  * a cobrança vai na saída: vai cobrar? quem paga, forma (só o combustível ou valor por km) e prazo;
--  * encerrar o lançamento é opção; sem manifestação, o sistema fecha sozinho às 23:59 (horário de Brasília);
--  * no fechamento, um título no Contas a receber para cada pagador, a crédito da despesa de combustível do bem;
--  * uso próprio com particular no meio (camionete que trabalha o dia todo e faz um percurso particular):
--    os km particulares saem do km do uso próprio.
-- Não apaga nem altera dados; pode rodar mais de uma vez.

alter table public.frota_usos add column if not exists prazo_dias integer;
alter table public.frota_uso_fechamentos add column if not exists automatico boolean not null default false;

-- ---------- salvar_uso_frota: cobrança do particular na saída e km líquido do uso próprio ----------
do $$
declare v_def text; v_novo text;
begin
  v_def := pg_get_functiondef('public.salvar_uso_frota(jsonb)'::regprocedure);
  v_novo := v_def;
  -- particular: forma de cobrança (só o combustível ou valor por km) e quem paga ficam na saída
  v_novo := replace(v_novo,
$a$  if v_tipo = 'particular' then
    if v_preco is null and v_cons > 0 and v_plit > 0 then v_preco := round(v_plit / v_cons, 4); end if;
    if v_preco is null then$a$,
$a$  if v_tipo = 'particular' then
    v_cob := case when nullif(p->>'cobranca', '') = 'km' then 'km' else 'combustivel' end;
    if v_ress and v_pessoa is null then raise exception 'Informe quem vai pagar os km particulares.'; end if;
    if v_cob = 'km' then
      if coalesce(v_preco, 0) <= 0 then raise exception 'Informe o valor por km.'; end if;
    else
      v_preco := null;
    end if;
    if v_preco is null and v_cons > 0 and v_plit > 0 then v_preco := round(v_plit / v_cons, 4); end if;
    if v_preco is null then$a$);
  v_novo := replace(v_novo,
$a$    v_qtd := v_km; v_ress := false; v_pessoa := null; v_avista := false; v_conta := null; v_venc := null;$a$,
$a$    v_qtd := v_km; if not v_ress then v_pessoa := null; end if; v_avista := false; v_conta := null; v_venc := null;$a$);
  v_novo := replace(v_novo,
$a$    fechamento_id = case when v_tipo = 'particular' then fechamento_id end,$a$,
$a$    fechamento_id = case when v_tipo = 'particular' then fechamento_id end,
    prazo_dias = case when v_tipo = 'particular' and v_ress then coalesce(nullif(p->>'prazo_dias', '')::int, 30) end,$a$);
  -- uso próprio: tira os km das saídas particulares feitas no meio dele
  v_novo := replace(v_novo,
$a$  if v_dia_ant is not null and (v_tipo <> 'particular'$a$,
$a$  if v_tipo = 'proprio' and v_fim is not null and v_li is not null and v_lf is not null then
    select coalesce(sum(coalesce(leitura_fim - leitura_inicio, quantidade, 0)), 0) into v_km from frota_usos
     where tipo = 'particular' and veiculo_id = v_vei.id and inicio_em >= v_ini and fim_em is not null and fim_em <= v_fim;
    update frota_usos set quantidade = greatest(v_lf - v_li - v_km, 0) where id = v_id;
  end if;
  if v_dia_ant is not null and (v_tipo <> 'particular'$a$);
  v_novo := replace(v_novo,
$a$    return json_build_object('id', v_id, 'numero', v_num, 'fechado', v_fim is not null, 'valor', v_valor, 'lancado', null);$a$,
$a$    return json_build_object('id', v_id, 'numero', v_num, 'fechado', v_fim is not null, 'valor', v_valor, 'lancado', null,
                             'km_particular', case when v_tipo = 'proprio' then v_km end);$a$);
  if v_novo <> v_def then execute v_novo; end if;
end $$;

-- saída já gravada e não alterada (ex.: retorno do uso próprio depois de um particular no mesmo dia, com hodômetro maior):
-- não reconfere o hodômetro da saída, só o do retorno
do $$
declare v_def text; v_novo text;
begin
  v_def := pg_get_functiondef('public.salvar_uso_frota(jsonb)'::regprocedure);
  v_novo := replace(v_def,
$a$    perform frota_conferir_leitura(v_vei.id, (v_ini at time zone 'America/Sao_Paulo')::date, v_li, v_id);$a$,
$a$    if v_ant.id is null or v_ant.leitura_inicio is distinct from v_li or v_ant.inicio_em is distinct from v_ini or v_ant.veiculo_id is distinct from v_vei.id then
      perform frota_conferir_leitura(v_vei.id, (v_ini at time zone 'America/Sao_Paulo')::date, v_li, v_id);
    end if;$a$);
  if v_novo <> v_def then execute v_novo; end if;
end $$;

-- ---------- fechamento do dia: um título por pagador, pelo prazo de cada saída ----------
create or replace function public.fechar_particular_dia(p jsonb)
returns json language plpgsql set search_path to 'public' as $$
declare
  v_faz uuid := nullif(p->>'fazenda_id', '')::uuid;
  v_vei frota_veiculos%rowtype;
  v_data date := nullif(p->>'data', '')::date;
  v_avista boolean := coalesce((p->>'avista')::boolean, false);
  v_conta uuid := nullif(p->>'conta_bancaria_id', '')::uuid;
  v_venc date := nullif(p->>'vencimento', '')::date;
  v_auto boolean := coalesce((p->>'automatico')::boolean, false);
  v_f frota_uso_fechamentos%rowtype; v_n int; v_km numeric; v_calc numeric; v_cobr numeric; v_pag int; v_fora int;
  v_lanc uuid; v_prim uuid; v_rec text; v_desc text; v_dl date; v_vt date; v_tit int := 0; g record;
begin
  if v_faz is null or not (acesso_fazenda(v_faz) or (auth.uid() is null and current_user in ('postgres', 'supabase_admin'))) then
    raise exception 'Sem acesso a esta fazenda.';
  end if;
  select * into v_vei from frota_veiculos where id = nullif(p->>'veiculo_id', '')::uuid;
  if not found then raise exception 'Escolha o veículo.'; end if;
  if v_data is null then raise exception 'Informe o dia do fechamento.'; end if;

  select min(numero) into v_fora from frota_usos
   where tipo = 'particular' and veiculo_id = v_vei.id and fazenda_id = v_faz and fim_em is null
     and (inicio_em at time zone 'America/Sao_Paulo')::date = v_data;
  if v_fora is not null then raise exception 'A saída nº % de % ainda não retornou. Dê o retorno antes de encerrar o dia.', v_fora, v_vei.nome; end if;

  select count(*), coalesce(sum(coalesce(leitura_fim - leitura_inicio, quantidade, 0)), 0), coalesce(sum(valor), 0),
         coalesce(sum(valor) filter (where ressarcir), 0), count(distinct pessoa_id) filter (where ressarcir and valor > 0)
    into v_n, v_km, v_calc, v_cobr, v_pag
    from frota_usos where tipo = 'particular' and veiculo_id = v_vei.id and fazenda_id = v_faz
     and (inicio_em at time zone 'America/Sao_Paulo')::date = v_data;
  if v_n = 0 then raise exception 'Não há saída particular de % em %.', v_vei.nome, to_char(v_data, 'DD/MM/YYYY'); end if;
  if v_avista and v_cobr > 0 and v_conta is null then raise exception 'Escolha o caixa ou o banco onde entrou o dinheiro.'; end if;
  if not v_avista and v_venc is not null and v_venc < v_data then raise exception 'O vencimento é antes do dia do uso.'; end if;

  select * into v_f from frota_uso_fechamentos where veiculo_id = v_vei.id and data = v_data;
  if found then
    perform frota_fechamento_desfazer(v_f.id);
  else
    insert into frota_uso_fechamentos (fazenda_id, veiculo_id, data) values (v_faz, v_vei.id, v_data) returning * into v_f;
  end if;

  update frota_uso_fechamentos set fazenda_id = v_faz, saidas = v_n, km_total = v_km, valor_calculado = round(v_calc, 2), valor = round(v_cobr, 2),
    cobrar = v_cobr > 0,
    pessoa_id = case when v_pag = 1 then (select pessoa_id from frota_usos where tipo = 'particular' and veiculo_id = v_vei.id and fazenda_id = v_faz
                     and ressarcir and valor > 0 and (inicio_em at time zone 'America/Sao_Paulo')::date = v_data limit 1) end,
    avista = v_cobr > 0 and v_avista, conta_bancaria_id = case when v_cobr > 0 and v_avista then v_conta end,
    vencimento = case when v_cobr > 0 and not v_avista then v_venc end,
    automatico = v_auto,
    observacoes = nullif(trim(coalesce(p->>'observacoes', '')), '')
  where id = v_f.id;
  update frota_usos set fechamento_id = v_f.id
   where tipo = 'particular' and veiculo_id = v_vei.id and fazenda_id = v_faz and (inicio_em at time zone 'America/Sao_Paulo')::date = v_data;

  -- ressarcimento: a crédito da despesa de combustível do bem (não é receita); um título por pagador
  v_dl := least(v_data, (now() at time zone 'America/Sao_Paulo')::date);
  for g in
    select u.pessoa_id, round(sum(u.valor), 2) as val, sum(coalesce(u.leitura_fim - u.leitura_inicio, u.quantidade, 0)) as km,
           max(coalesce(u.prazo_dias, 30)) as prazo, string_agg(u.numero::text, ', ' order by u.numero) as nums
      from frota_usos u
     where u.tipo = 'particular' and u.veiculo_id = v_vei.id and u.fazenda_id = v_faz and u.ressarcir and u.valor > 0
       and (u.inicio_em at time zone 'America/Sao_Paulo')::date = v_data
     group by u.pessoa_id
  loop
    v_vt := case when v_avista then v_dl else coalesce(v_venc, v_data + g.prazo) end;
    v_desc := 'Uso particular · ' || v_vei.nome || ' · ' || to_char(v_data, 'DD/MM/YYYY') || ' · saída(s) nº ' || g.nums
              || ' · ' || qtd_br(g.km) || ' km (ressarcimento de combustível)';
    insert into lancamentos (fazenda_id, tipo, pessoa_id, descricao, conta_contabil_id, centro_custo_id, conta_bancaria_id, valor, data_emissao, data_vencimento,
                             situacao, parcela, total_parcelas, frota_fechamento_id, created_by)
    values (v_faz, 'receber', g.pessoa_id, v_desc, conta_do_tipo(frota_chave_despesa(coalesce(v_vei.uso, 'agricultura'), true), v_faz),
            case when v_vei.fazenda_id = v_faz then v_vei.centro_custo_id end,
            case when v_avista then v_conta end, g.val, v_dl, v_vt, 'aberto', 1, 1, v_f.id, auth.uid())
    returning id into v_lanc;
    v_prim := coalesce(v_prim, v_lanc);
    v_tit := v_tit + 1;
    if v_avista then
      v_rec := (baixar_titulo(jsonb_build_object('lancamento_id', v_lanc, 'valor_principal', g.val, 'data', v_dl, 'conta_bancaria_id', v_conta,
                                                 'observacoes', 'Recebido na hora (fechamento particular nº ' || v_f.numero || ')'))->>'situacao');
    end if;
  end loop;
  update frota_uso_fechamentos set lancamento_id = v_prim where id = v_f.id;

  return json_build_object('id', v_f.id, 'numero', v_f.numero, 'saidas', v_n, 'km', v_km, 'valor', round(v_calc, 2), 'cobrado', round(v_cobr, 2),
                           'titulos', v_tit, 'lancado', case when v_tit > 0 then 'receber' end, 'recebido', v_rec);
end $$;
grant execute on function public.fechar_particular_dia(jsonb) to authenticated;

-- refazer mantém a forma de recebimento escolhida no fechamento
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
  perform fechar_particular_dia(jsonb_build_object('fazenda_id', f.fazenda_id, 'veiculo_id', p_veiculo, 'data', p_data,
    'avista', f.avista, 'conta_bancaria_id', f.conta_bancaria_id, 'vencimento', f.vencimento, 'observacoes', f.observacoes, 'automatico', f.automatico));
  return 'refeito';
end $$;

-- ---------- fechamento automático às 23:59 (horário de Brasília) ----------
-- fecha os dias com saídas particulares já retornadas e ainda abertos; dia com saída ainda fora fica para o retorno.
create or replace function public.frota_fechar_particulares_pendentes()
returns integer language plpgsql security definer set search_path to 'public' as $$
declare x record; v_n int := 0;
begin
  for x in
    select distinct u.fazenda_id, u.veiculo_id, (u.inicio_em at time zone 'America/Sao_Paulo')::date as dia
      from frota_usos u
     where u.tipo = 'particular' and u.fechamento_id is null and u.fim_em is not null and u.veiculo_id is not null
       and (u.inicio_em at time zone 'America/Sao_Paulo')::date <= (now() at time zone 'America/Sao_Paulo')::date
       and not exists (select 1 from frota_usos o where o.tipo = 'particular' and o.veiculo_id = u.veiculo_id and o.fim_em is null
                          and (o.inicio_em at time zone 'America/Sao_Paulo')::date = (u.inicio_em at time zone 'America/Sao_Paulo')::date)
  loop
    begin
      perform fechar_particular_dia(jsonb_build_object('fazenda_id', x.fazenda_id, 'veiculo_id', x.veiculo_id, 'data', x.dia, 'automatico', true));
      v_n := v_n + 1;
    exception when others then
      raise warning 'Fechamento automático do particular (veículo %, dia %): %', x.veiculo_id, x.dia, sqlerrm;
    end;
  end loop;
  return v_n;
end $$;
revoke execute on function public.frota_fechar_particulares_pendentes() from public, anon, authenticated;

-- o pg_cron roda em UTC: 23:59 de Brasília = 02:59 UTC
select cron.schedule('frota-fechar-particular', '59 2 * * *', $c$select public.frota_fechar_particulares_pendentes()$c$);

select 'V240 ok' as conferencia,
  position('Informe quem vai pagar os km particulares' in pg_get_functiondef('public.salvar_uso_frota(jsonb)'::regprocedure)) > 0 as cobranca_na_saida,
  position('km_particular' in pg_get_functiondef('public.salvar_uso_frota(jsonb)'::regprocedure)) > 0 as proprio_liquido,
  (select count(*) from cron.job where jobname = 'frota-fechar-particular') as agendado;
