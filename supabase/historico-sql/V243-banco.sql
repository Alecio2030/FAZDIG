-- V243: Frota › Uso particular — o USO é aberto por um responsável, com a cobrança definida na abertura
--  * o mesmo veículo pode ter mais de um uso particular no mesmo dia (cada um com o seu responsável);
--  * na abertura: responsável (quem está usando), se vai cobrar, quem paga, forma (só o combustível ou valor por km) e prazo;
--  * as saídas entram no uso escolhido (Saída 1, 2, 3... com o retorno do mesmo nº);
--  * fechamento do uso: km rodados, média de consumo (km/L), preço médio do litro no estoque, custo por km,
--    litros gastos e valor total (com valor por km informado, não calcula litros nem busca o preço do litro);
--  * cobrando: um título no Contas a receber para quem paga, a crédito da despesa de combustível do bem;
--  * sem encerrar, fecha sozinho às 23:59 e lança a cobrança combinada na abertura.
-- Não apaga dados; pode rodar mais de uma vez.

alter table public.frota_uso_fechamentos drop constraint if exists frota_uso_fechamentos_veiculo_id_data_key;
alter table public.frota_uso_fechamentos add column if not exists responsavel text;
alter table public.frota_uso_fechamentos add column if not exists cobranca text not null default 'combustivel';
alter table public.frota_uso_fechamentos add column if not exists preco_km numeric;
alter table public.frota_uso_fechamentos add column if not exists consumo_km_l numeric;
alter table public.frota_uso_fechamentos add column if not exists preco_litro numeric;
alter table public.frota_uso_fechamentos add column if not exists litros numeric;
alter table public.frota_uso_fechamentos add column if not exists prazo_dias integer;
create index if not exists frota_uso_fechamentos_veiculo_data on public.frota_uso_fechamentos (veiculo_id, data);

-- ---------- o uso da saída: o escolhido, o da própria saída (alteração) ou um novo; grava a cobrança combinada ----------
create or replace function public.frota_particular_pai(p jsonb, p_faz uuid, p_vei uuid, p_data date, p_atual uuid)
returns public.frota_uso_fechamentos language plpgsql set search_path to 'public' as $$
declare f frota_uso_fechamentos%rowtype; v_id uuid := coalesce(nullif(p->>'fechamento_id', '')::uuid, p_atual);
        v_cobrar boolean := coalesce((p->>'ressarcir')::boolean, false);
        v_cob text := case when nullif(p->>'cobranca', '') = 'km' then 'km' else 'combustivel' end;
begin
  if v_id is not null then
    select * into f from frota_uso_fechamentos where id = v_id;
    if not found then raise exception 'Uso particular não encontrado.'; end if;
    if f.veiculo_id is distinct from p_vei or f.fazenda_id is distinct from p_faz then
      raise exception 'O uso nº % é de outro veículo. Pule a escolha para abrir um uso novo.', f.numero;
    end if;
  else
    insert into frota_uso_fechamentos (fazenda_id, veiculo_id, data, encerrado) values (p_faz, p_vei, p_data, false) returning * into f;
  end if;
  update frota_uso_fechamentos set
    responsavel = coalesce(nullif(trim(coalesce(p->>'quem_usa', '')), ''), responsavel),
    cobrar = v_cobrar,
    pessoa_id = case when v_cobrar then nullif(p->>'pessoa_id', '')::uuid end,
    cobranca = v_cob,
    preco_km = case when v_cob = 'km' then nullif(p->>'preco', '')::numeric end,
    prazo_dias = case when v_cobrar then coalesce(nullif(p->>'prazo_dias', '')::int, 30) end
  where id = f.id returning * into f;
  return f;
end $$;

-- ---------- fechamento do uso ----------
create or replace function public.fechar_particular_uso(p jsonb)
returns json language plpgsql set search_path to 'public' as $$
declare
  f frota_uso_fechamentos%rowtype; v_vei frota_veiculos%rowtype;
  v_auto boolean := coalesce((p->>'automatico')::boolean, false);
  v_avista boolean := coalesce((p->>'avista')::boolean, false);
  v_conta uuid := nullif(p->>'conta_bancaria_id', '')::uuid;
  v_venc date := nullif(p->>'vencimento', '')::date;
  v_cobrar boolean; v_pessoa uuid; v_cob text; v_pkm numeric; v_prazo int;
  v_cons numeric; v_plit numeric; v_ck json; v_n int; v_km numeric; v_fora int; v_lit numeric; v_porkm numeric; v_valor numeric;
  v_lanc uuid; v_rec text; v_dl date; v_vt date; v_desc text;
begin
  select * into f from frota_uso_fechamentos where id = nullif(p->>'id', '')::uuid;
  if not found then raise exception 'Uso particular não encontrado.'; end if;
  if not (acesso_fazenda(f.fazenda_id) or (auth.uid() is null and current_user in ('postgres', 'supabase_admin'))) then
    raise exception 'Sem acesso a esta fazenda.';
  end if;
  select * into v_vei from frota_veiculos where id = f.veiculo_id;

  select min(saida_seq) into v_fora from frota_usos where fechamento_id = f.id and fim_em is null;
  if v_fora is not null then raise exception 'A Saída % do uso nº % ainda não retornou. Dê o retorno antes de encerrar.', v_fora, f.numero; end if;
  select count(*), coalesce(sum(coalesce(leitura_fim - leitura_inicio, quantidade, 0)), 0) into v_n, v_km
    from frota_usos where fechamento_id = f.id;
  if v_n = 0 then raise exception 'O uso nº % não tem saída.', f.numero; end if;

  -- cobrança: a da abertura, ou a que vier na tela do fechamento
  v_cobrar := coalesce((p->>'cobrar')::boolean, f.cobrar, false);
  v_pessoa := case when p ? 'pessoa_id' then nullif(p->>'pessoa_id', '')::uuid else f.pessoa_id end;
  v_cob := coalesce(nullif(p->>'cobranca', ''), f.cobranca, 'combustivel');
  v_pkm := case when p ? 'preco_km' then nullif(p->>'preco_km', '')::numeric else f.preco_km end;
  v_prazo := coalesce(nullif(p->>'prazo_dias', '')::int, f.prazo_dias, 30);
  if v_cobrar and v_pessoa is null then
    if v_auto then v_cobrar := false; else raise exception 'Informe quem vai pagar.'; end if;
  end if;

  if v_cob = 'km' and coalesce(v_pkm, 0) > 0 then
    -- valor por km informado: não calcula litros nem busca o preço do litro
    v_cons := null; v_plit := null; v_lit := null; v_porkm := v_pkm;
  else
    v_cob := 'combustivel';
    v_ck := frota_combustivel_km(f.veiculo_id, f.fazenda_id, f.data);
    v_cons := coalesce(nullif(p->>'consumo_km_l', '')::numeric, (v_ck->>'consumo_km_l')::numeric);
    v_plit := coalesce(nullif(p->>'preco_litro', '')::numeric, (v_ck->>'preco_litro')::numeric);
    if coalesce(v_cons, 0) <= 0 or coalesce(v_plit, 0) <= 0 then
      if v_auto then v_cons := null; v_plit := null;
      else raise exception 'Informe a média de consumo (km por litro) e o valor do litro do combustível.'; end if;
    end if;
    v_lit := case when v_cons > 0 then round(v_km / v_cons, 2) end;
    v_porkm := case when v_cons > 0 and v_plit > 0 then round(v_plit / v_cons, 4) end;
  end if;
  v_valor := round(coalesce(v_km * v_porkm, 0), 2);
  if v_cobrar and v_valor <= 0 then
    if v_auto then v_cobrar := false; else raise exception 'O valor do uso ficou zerado: confira os km, a média de consumo e o valor do litro.'; end if;
  end if;
  if v_cobrar and v_avista and v_conta is null then raise exception 'Escolha o caixa ou o banco onde entrou o dinheiro.'; end if;
  if v_cobrar and not v_avista and v_venc is not null and v_venc < f.data then raise exception 'O vencimento é antes do dia do uso.'; end if;

  perform frota_fechamento_desfazer(f.id);
  update frota_uso_fechamentos set saidas = v_n, km_total = v_km, consumo_km_l = v_cons, preco_litro = v_plit, litros = v_lit,
    cobranca = v_cob, preco_km = case when v_cob = 'km' then v_pkm end,
    valor_calculado = v_valor, valor = case when v_cobrar then v_valor else 0 end,
    cobrar = v_cobrar, pessoa_id = case when v_cobrar then v_pessoa end, prazo_dias = case when v_cobrar then v_prazo end,
    avista = v_cobrar and v_avista, conta_bancaria_id = case when v_cobrar and v_avista then v_conta end,
    vencimento = case when v_cobrar and not v_avista then coalesce(v_venc, f.data + v_prazo) end,
    automatico = v_auto, encerrado = true, encerrado_em = now(),
    observacoes = case when p ? 'observacoes' then nullif(trim(coalesce(p->>'observacoes', '')), '') else observacoes end
  where id = f.id;

  if v_cobrar then
    v_dl := least(f.data, (now() at time zone 'America/Sao_Paulo')::date);
    v_vt := case when v_avista then v_dl else coalesce(v_venc, f.data + v_prazo) end;
    v_desc := 'Uso particular nº ' || f.numero || ' · ' || v_vei.nome || ' · ' || to_char(f.data, 'DD/MM/YYYY')
              || coalesce(' · ' || f.responsavel, '') || ' · ' || qtd_br(v_km) || ' km'
              || case when v_cob = 'km' then ' (valor por km)' else ' (ressarcimento de combustível)' end;
    insert into lancamentos (fazenda_id, tipo, pessoa_id, descricao, conta_contabil_id, centro_custo_id, conta_bancaria_id, valor, data_emissao, data_vencimento,
                             situacao, parcela, total_parcelas, frota_fechamento_id, created_by)
    values (f.fazenda_id, 'receber', v_pessoa, v_desc, conta_do_tipo(frota_chave_despesa(coalesce(v_vei.uso, 'agricultura'), true), f.fazenda_id),
            case when v_vei.fazenda_id = f.fazenda_id then v_vei.centro_custo_id end,
            case when v_avista then v_conta end, v_valor, v_dl, v_vt, 'aberto', 1, 1, f.id, auth.uid())
    returning id into v_lanc;
    if v_avista then
      v_rec := (baixar_titulo(jsonb_build_object('lancamento_id', v_lanc, 'valor_principal', v_valor, 'data', v_dl, 'conta_bancaria_id', v_conta,
                                                 'observacoes', 'Recebido na hora (fechamento particular nº ' || f.numero || ')'))->>'situacao');
    end if;
    update frota_uso_fechamentos set lancamento_id = v_lanc where id = f.id;
  end if;

  return json_build_object('id', f.id, 'numero', f.numero, 'saidas', v_n, 'km', v_km, 'litros', v_lit, 'consumo', v_cons, 'preco_litro', v_plit,
                           'por_km', v_porkm, 'valor', v_valor, 'cobrado', case when v_cobrar then v_valor else 0 end,
                           'titulos', case when v_cobrar then 1 else 0 end, 'lancado', case when v_cobrar then 'receber' end, 'recebido', v_rec);
end $$;
grant execute on function public.fechar_particular_uso(jsonb) to authenticated;

-- ---------- mexeu numa saída: refaz pelo nº do uso ----------
create or replace function public.frota_particular_refazer_id(p_id uuid)
returns text language plpgsql set search_path to 'public' as $$
declare f frota_uso_fechamentos%rowtype;
begin
  if p_id is null then return null; end if;
  select * into f from frota_uso_fechamentos where id = p_id;
  if not found then return null; end if;
  if not exists (select 1 from frota_usos where fechamento_id = f.id) then
    perform frota_fechamento_desfazer(f.id);
    delete from frota_uso_fechamentos where id = f.id;
    return 'excluido';
  end if;
  if exists (select 1 from frota_usos where fechamento_id = f.id and fim_em is null) then
    if f.encerrado then perform reabrir_particular_dia(f.id); return 'reaberto'; end if;
    perform frota_particular_totais(f.id);
    return null;
  end if;
  if f.encerrado then
    perform fechar_particular_uso(jsonb_build_object('id', f.id, 'automatico', f.automatico,
      'consumo_km_l', f.consumo_km_l, 'preco_litro', f.preco_litro, 'avista', f.avista, 'conta_bancaria_id', f.conta_bancaria_id, 'vencimento', f.vencimento));
    return 'refeito';
  end if;
  perform frota_particular_totais(f.id);
  return null;
end $$;

-- ---------- salvar_uso_frota: a saída entra no uso escolhido (ou num novo) ----------
do $$
declare v_def text; v_novo text;
begin
  v_def := pg_get_functiondef('public.salvar_uso_frota(jsonb)'::regprocedure);
  v_novo := v_def;
  v_novo := replace(v_novo,
$a$      v_pai := frota_particular_uso(v_faz, v_vei.id, (v_ini at time zone 'America/Sao_Paulo')::date);
      insert into frota_usos$a$,
$a$      v_pai := frota_particular_pai(p, v_faz, v_vei.id, (v_ini at time zone 'America/Sao_Paulo')::date, null);
      insert into frota_usos$a$);
  v_novo := replace(v_novo,
$a$    v_pai := frota_particular_uso(v_faz, v_vei.id, (v_ini at time zone 'America/Sao_Paulo')::date);
    if (select fechamento_id from frota_usos where id = v_id) is distinct from v_pai.id then$a$,
$a$    v_pai := frota_particular_pai(p, v_faz, v_vei.id, (v_ini at time zone 'America/Sao_Paulo')::date, (select fechamento_id from frota_usos where id = v_id));
    if (select fechamento_id from frota_usos where id = v_id) is distinct from v_pai.id then$a$);
  v_novo := replace(v_novo,
$a$  if v_dia_ant is not null and (v_tipo <> 'particular' or v_ant.veiculo_id is distinct from v_vei.id
                                or v_dia_ant <> (v_ini at time zone 'America/Sao_Paulo')::date) then
    perform frota_particular_refazer(v_ant.veiculo_id, v_dia_ant);
  end if;$a$,
$a$  if v_ant.fechamento_id is not null and v_ant.fechamento_id is distinct from (select fechamento_id from frota_usos where id = v_id) then
    perform frota_particular_refazer_id(v_ant.fechamento_id);
  end if;$a$);
  v_novo := replace(v_novo,
$a$    v_fech := frota_particular_refazer(v_vei.id, (v_ini at time zone 'America/Sao_Paulo')::date);$a$,
$a$    v_fech := frota_particular_refazer_id(v_pai.id);$a$);
  v_novo := replace(v_novo, $a$'saida', v_seq, 'dia',$a$, $a$'saida', v_seq, 'fechamento_id', v_pai.id, 'dia',$a$);
  if v_novo <> v_def then execute v_novo; end if;
end $$;

-- ---------- excluir a saída refaz o uso dela ----------
create or replace function public.excluir_uso_frota(p_id uuid)
returns void language plpgsql set search_path to 'public' as $$
declare u frota_usos%rowtype;
begin
  select * into u from frota_usos where id = p_id;
  if not found or not acesso_fazenda(u.fazenda_id) then raise exception 'Uso não encontrado.'; end if;
  perform frota_uso_desfazer(p_id);
  delete from frota_usos where id = p_id;
  if u.tipo = 'particular' then perform frota_particular_refazer_id(u.fechamento_id); end if;
end $$;

-- ---------- automático às 23:59: encerra cada uso aberto (com as saídas retornadas) e lança a cobrança da abertura ----------
create or replace function public.frota_fechar_particulares_pendentes()
returns integer language plpgsql security definer set search_path to 'public' as $$
declare x record; v_n int := 0;
begin
  for x in
    select f.id, f.veiculo_id, f.data from frota_uso_fechamentos f
     where not f.encerrado and f.data <= (now() at time zone 'America/Sao_Paulo')::date
       and exists (select 1 from frota_usos u where u.fechamento_id = f.id)
       and not exists (select 1 from frota_usos u where u.fechamento_id = f.id and u.fim_em is null)
  loop
    begin
      perform fechar_particular_uso(jsonb_build_object('id', x.id, 'automatico', true));
      v_n := v_n + 1;
    exception when others then
      raise warning 'Fechamento automático do particular (uso %, dia %): %', x.id, x.data, sqlerrm;
    end;
  end loop;
  return v_n;
end $$;
revoke execute on function public.frota_fechar_particulares_pendentes() from public, anon, authenticated;

select 'V243 ok' as conferencia,
  position('frota_particular_pai(p, v_faz' in pg_get_functiondef('public.salvar_uso_frota(jsonb)'::regprocedure)) > 0 as saida_no_uso_escolhido,
  position('frota_particular_refazer_id(v_pai.id)' in pg_get_functiondef('public.salvar_uso_frota(jsonb)'::regprocedure)) > 0 as refaz_pelo_uso,
  position('frota_particular_refazer_id(v_ant.fechamento_id)' in pg_get_functiondef('public.salvar_uso_frota(jsonb)'::regprocedure)) > 0 as refaz_uso_anterior,
  not exists (select 1 from pg_constraint where conname = 'frota_uso_fechamentos_veiculo_id_data_key') as varios_usos_no_dia;
