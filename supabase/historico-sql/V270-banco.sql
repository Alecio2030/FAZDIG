-- Fazenda Digital V270 - Senha Master
-- 1) Corrige a exclusão de compra/despesa e de financiamento do Administrativo (sem fazenda): dava "Sem permissão para excluir" até para o Produtor.
-- 2) Senha Master: alterar ou excluir o que foi lançado há mais de 2 horas só com a senha, cadastrada pelo Produtor Master e válida por 7 dias.
-- Não apaga nem altera dados. Pode rodar mais de uma vez.

begin;
set local lock_timeout = '5s'; -- se alguém estiver gravando, desiste sem mexer em nada
drop function if exists public.zz_teste_rota();

-- ---------- 1) Administrativo ----------
do $$
declare f text; d text; n text;
begin
  foreach f in array array['public.excluir_compra(uuid)', 'public.excluir_financiamento(uuid)'] loop
    d := pg_get_functiondef(f::regprocedure);
    if position('if not found or not public.acesso_completo(v_faz)' in d) = 0 then
      n := replace(d, 'if v_faz is null or not public.acesso_completo(v_faz)', 'if not found or not public.acesso_completo(v_faz)');
      if n = d then raise exception '%: trecho não encontrado (nada alterado).', f; end if;
      execute n;
    end if;
  end loop;
end $$;

-- ---------- 2) Tabelas (sem nenhum acesso direto: só pelas funções abaixo) ----------
create table if not exists public.senha_master (
  id uuid primary key default gen_random_uuid(),
  senha_hash text not null,
  valida_ate timestamptz not null,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create table if not exists public.senha_master_usos (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  certa boolean not null,
  libera_ate timestamptz,
  motivo text,
  created_at timestamptz not null default now()
);
create index if not exists senha_master_usos_user on public.senha_master_usos (user_id, created_at desc);
alter table public.senha_master enable row level security;
alter table public.senha_master_usos enable row level security;
revoke all on public.senha_master, public.senha_master_usos from public, anon, authenticated;

-- a senha (mesmo embaralhada) não vai para a cópia de segurança
do $$
declare d text := pg_get_functiondef('public.copia_seguranca_interna(boolean)'::regprocedure); n text;
begin
  if position('senha_master' in d) = 0 then
    n := replace(d, $x$tablename <> 'copias_seguranca'$x$, $x$tablename not in ('copias_seguranca', 'senha_master', 'senha_master_usos')$x$);
    if n = d then raise exception 'copia_seguranca_interna: trecho não encontrado (nada alterado).'; end if;
    execute n;
  end if;
end $$;

-- ---------- Cadastro: só o Produtor Master ----------
create or replace function public.senha_master_cadastrar(p_senha text)
returns json language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare v_ate timestamptz := now() + interval '7 days'; v_hash text;
begin
  if public.meu_papel_acesso() is distinct from 'master' then raise exception 'Só o Produtor Master cadastra a Senha Master.'; end if;
  if length(coalesce(p_senha, '')) < 6 then raise exception 'A Senha Master precisa ter pelo menos 6 caracteres.'; end if;
  if octet_length(p_senha) > 72 then raise exception 'A Senha Master pode ter até 72 caracteres.'; end if;
  select senha_hash into v_hash from senha_master order by created_at desc limit 1;
  if v_hash is not null and crypt(p_senha, v_hash) = v_hash then raise exception 'Esta é a Senha Master atual. Escolha outra.'; end if;
  insert into senha_master (senha_hash, valida_ate, created_by) values (crypt(p_senha, gen_salt('bf', 8)), v_ate, auth.uid());
  delete from senha_master_usos where not certa; -- senha nova: zera as tentativas erradas
  return json_build_object('valida_ate', v_ate);
end $$;

-- ---------- Situação (para a tela) ----------
create or replace function public.senha_master_situacao()
returns json language plpgsql stable security definer set search_path to 'public' as $$
declare s senha_master%rowtype;
begin
  if auth.uid() is null or not public.e_usuario() then raise exception 'Entre no sistema.'; end if;
  select * into s from senha_master order by created_at desc limit 1;
  return json_build_object('cadastrada', s.id is not null, 'valida', coalesce(s.valida_ate > now(), false), 'valida_ate', s.valida_ate,
                           'posso_cadastrar', public.meu_papel_acesso() = 'master');
end $$;

-- ---------- Conferência: senha certa libera esta gravação (20 segundos, só para quem digitou) ----------
create or replace function public.senha_master_liberar(p_senha text, p_motivo text default null)
returns json language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare s senha_master%rowtype; v_erros int; v_certa boolean;
begin
  if auth.uid() is null or not public.e_usuario() then raise exception 'Entre no sistema.'; end if;
  perform pg_advisory_xact_lock(hashtext('senha_master' || auth.uid()::text)); -- uma tentativa de cada vez
  select * into s from senha_master order by created_at desc limit 1;
  if s.id is null then return json_build_object('ok', false, 'motivo', 'A Senha Master ainda não foi cadastrada.'); end if;
  if s.valida_ate <= now() then return json_build_object('ok', false, 'motivo', 'A Senha Master venceu: o Produtor Master precisa cadastrar outra.'); end if;
  select count(*) into v_erros from senha_master_usos where user_id = auth.uid() and not certa and created_at > now() - interval '15 minutes';
  if v_erros >= 5 then return json_build_object('ok', false, 'motivo', 'Muitas tentativas erradas. Aguarde 15 minutos e tente de novo.'); end if;
  v_certa := crypt(coalesce(p_senha, ''), s.senha_hash) = s.senha_hash;
  -- não usa raise no erro: a tentativa errada precisa ficar gravada
  insert into senha_master_usos (user_id, certa, libera_ate, motivo) values (auth.uid(), v_certa, case when v_certa then now() + interval '20 seconds' end, left(p_motivo, 300));
  if not v_certa then return json_build_object('ok', false, 'motivo', 'Senha Master incorreta.'); end if;
  return json_build_object('ok', true);
end $$;

-- ---------- Operações do app que ALTERAM um lançamento, e a tabela do lançamento ----------
-- m = 'tudo' (salvar o lançamento já é alterar) ou 'dif' (só quando um dado já preenchido muda). As funções excluir_* valem todas, sem estar aqui.
create or replace function public.senha_master_rotas()
returns jsonb language sql immutable set search_path to 'public' as $$
  select '{
    "salvar_compra": {"m":"tudo","t":["compras"]},
    "salvar_despesa": {"m":"tudo","t":["compras"]},
    "salvar_titulo": {"m":"tudo","t":["lancamentos"]},
    "salvar_lanc_classificar": {"m":"tudo","t":["lancamentos"]},
    "salvar_financiamento": {"m":"tudo","t":["financiamentos"]},
    "ajustar_parcela_financiamento": {"m":"tudo","t":["lancamentos","financiamentos"]},
    "recalcular_parcelas_financiamento": {"m":"tudo","t":["lancamentos","financiamentos"]},
    "definir_fazenda_financiamento": {"m":"dif","t":["financiamentos"]},
    "encerrar_recorrencia": {"m":"tudo","t":["recorrencias"]},
    "estornar_baixa": {"m":"tudo","t":["baixas"]},
    "estornar_pagamentos": {"m":"tudo","t":["baixas"]},
    "salvar_imobilizado": {"m":"tudo","t":["imobilizados"]},
    "alterar_conta": {"m":"dif","t":["plano_contas"]},
    "salvar_tipo_lancamento": {"m":"dif","t":["tipos_lancamento"]},
    "salvar_estoque_inicial": {"m":"tudo","t":["estoque_movimentos"]},
    "salvar_gtas_venda": {"m":"tudo","t":["venda_gtas"]},
    "informar_gta_venda": {"m":"tudo","t":["venda_gtas"]},
    "salvar_atividade": {"m":"tudo","t":["atividades_agricolas"]},
    "salvar_colheita": {"m":"tudo","t":["pc_lotes"]},
    "salvar_secagem": {"m":"tudo","t":["cafe_secagens"]},
    "salvar_pilagem": {"m":"tudo","t":["cafe_pilagens"]},
    "salvar_entrada_cafe": {"m":"tudo","t":["cafe_lotes"]},
    "salvar_contrato_cafe": {"m":"dif","t":["cafe_contratos"]},
    "salvar_abastecimento": {"m":"tudo","t":["frota_abastecimentos"]},
    "salvar_abastecimento_rateio": {"m":"tudo","t":["frota_abastecimentos"]},
    "salvar_manutencao": {"m":"tudo","t":["frota_manutencoes"]},
    "salvar_frete": {"m":"tudo","t":["frota_fretes"]},
    "salvar_uso_frota": {"m":"tudo","t":["frota_usos"]},
    "salvar_dieta": {"m":"tudo","t":["dietas"]},
    "corrigir_fornecimento": {"m":"tudo","t":["fornecimentos"]},
    "desfazer_reforco": {"m":"tudo","t":["estoque_movimentos"]},
    "animal_peso": {"m":"tudo","t":["animal_pesos","pesagem_itens"]},
    "lote_alterar_data_pesagem": {"m":"tudo","t":["lote_pesos"]},
    "confinamento_alterar_entrada": {"m":"tudo","t":["movimentacoes","movimentacao_itens"]},
    "movimentacao_documentos": {"m":"dif","t":["movimentacoes"]},
    "parceria_alterar_prevista": {"m":"dif","t":["parcerias"]}
  }'::jsonb $$;

-- ---------- A trava ----------
-- Só age no que a pessoa pediu pela tela: rotinas automáticas, funções na nuvem e efeitos de outros lançamentos
-- (pagar um título, vender o gado, mudar de lote...) não são alteração e passam livres.
-- Argumentos do gatilho: 1º colunas que o sistema preenche sozinho (não contam); 2º "tabela.coluna" do registro pai, quando a data é a dele.
create or replace function public.senha_master_trava()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare
  v_rota text := ltrim(coalesce(current_setting('request.path', true), ''), '/');
  v_modo text; v_regra jsonb; v_old jsonb; v_new jsonb; v_quando timestamptz; v_mudou boolean := false; k text; v_ate timestamptz;
  v_livres text[] := string_to_array(coalesce(tg_argv[0], ''), ',');
begin
  if v_rota = '' or auth.uid() is null then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;

  if v_rota like 'rpc/excluir\_%' then
    if tg_op = 'DELETE' then v_modo := 'tudo'; end if;
  elsif v_rota like 'rpc/%' then
    v_regra := public.senha_master_rotas() -> substr(v_rota, 5);
    if v_regra is not null and (v_regra -> 't') ? tg_table_name then v_modo := v_regra ->> 'm'; end if;
  elsif v_rota = tg_table_name then
    v_modo := 'dif';
  end if;
  if v_modo is null then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;

  v_old := to_jsonb(old);
  -- feito há menos de 2 horas: livre
  if tg_nargs > 1 then
    execute format('select created_at from public.%I where id = $1', split_part(tg_argv[1], '.', 1))
      into v_quando using (v_old ->> split_part(tg_argv[1], '.', 2))::uuid;
  else
    v_quando := (v_old ->> 'created_at')::timestamptz;
  end if;
  if v_quando > now() - interval '2 hours' then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;

  if tg_op = 'UPDATE' then
    -- completar o que ficou em aberto não é alterar
    if (tg_table_name = 'compras' and v_old ->> 'situacao' = 'a_completar')
       or (tg_table_name = 'insumos' and v_old ->> 'cadastro_completo' = 'false')
       or (tg_table_name = 'lancamentos' and v_old ->> 'previsto' = 'true')
       or (tg_table_name = 'frota_usos' and v_old ->> 'fim_em' is null)
       or (tg_table_name = 'frota_fretes' and v_old ->> 'data_chegada' is null)
       or (tg_table_name = 'cafe_secagens' and v_old ->> 'data_saida' is null)
       or (tg_table_name = 'fornecimentos' and v_old ->> 'situacao' = 'automatico') then
      return new;
    end if;
    if v_modo = 'dif' then
      v_new := to_jsonb(new);
      for k in select jsonb_object_keys(v_old) loop
        if k <> 'updated_at' and k <> all (v_livres)
           and v_old -> k not in ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)
           and v_old -> k is distinct from v_new -> k then
          v_mudou := true;
          exit;
        end if;
      end loop;
      if not v_mudou then return new; end if;
    end if;
  end if;

  select valida_ate into v_ate from senha_master order by created_at desc limit 1;
  if v_ate is null then -- enquanto o Produtor Master não cadastrar a primeira senha, a trava não vale
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;
  if v_ate <= now() then
    raise exception 'A Senha Master venceu em %: para alterar ou excluir o que foi feito há mais de 2 horas, o Produtor Master precisa cadastrar outra em Mais › Usuários e acessos.', to_char(v_ate at time zone 'America/Sao_Paulo', 'DD/MM/YYYY "às" HH24:MI')
      using hint = 'SENHA_MASTER_VENCIDA';
  end if;
  if exists (select 1 from senha_master_usos where user_id = auth.uid() and certa and libera_ate > now()) then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;
  raise exception 'Feito há mais de 2 horas: para alterar ou excluir é preciso a Senha Master. Nada foi alterado.' using hint = 'SENHA_MASTER';
end $$;

-- ---------- Onde a trava vale (o nome começa com zz para rodar depois dos outros gatilhos) ----------
do $$
declare r record; v_args text;
begin
  for r in select * from (values
    -- financeiro
    ('compras', 'conta_contabil_id', null), ('vendas', '', null), ('lancamentos', 'conta_bancaria_id,forma_pagamento,pix_copia_cola,codigo_barras,linha_digitavel,conta_contabil_id', null),
    ('baixas', '', null), ('financiamentos', '', null), ('recorrencias', '', null), ('imobilizados', 'consumo_l_hora,preco_litro,manutencao_hora', null),
    ('contas_bancarias', '', null), ('centros_custo', '', null), ('plano_contas', '', null), ('tipos_lancamento', '', null), ('extratos_bancarios', '', null),
    ('estoque_movimentos', '', null), ('transferencias', '', null), ('venda_gtas', '', null), ('gtas', '', null), ('nfe_operacoes', '', null),
    -- cadastros
    ('pessoas', 'rgn_ultimo', null), ('pessoas_faturamento', '', null), ('insumos', '', null), ('insumo_deps', '', 'insumos.insumo_id'), ('produtos_producao', '', null),
    ('fazendas', 'logo,animal_ultimo,latitude,longitude,local_clima', null), ('produtor', 'logo', null), ('documentos_comprador', '', null), ('racas', '', null), ('ferros', '', null), ('capins', '', null),
    ('areas', 'satelite_em,vedada_desde', null), ('manga_estruturas', '', null), ('manga_manejos', '', null), ('laudos_insumo', '', null),
    -- pecuária
    ('animais', 'lote_id,peso_atual_kg,peso_atual_data,escore,escore_data', null), ('animal_deps', '', 'animais.animal_id'), ('animal_pesos', '', null), ('lotes', 'controle_individual', null), ('lote_pesos', 'pesagem_id', null),
    ('pesagens', '', null), ('pesagem_itens', '', null), ('movimentacoes', 'documento', null), ('movimentacao_itens', '', null), ('parcerias', '', null), ('estoque_fiscal_lanc', '', null),
    ('sanidade', '', null), ('dietas', '', null), ('alimentos', '', null), ('alimento_receita', '', null), ('fornecimentos', '', null), ('repro_eventos', '', null), ('repro_iatf', 'etapas', null),
    -- agrícola
    ('atividades_agricolas', '', null), ('safras', 'situacao,encerrada_em', null), ('safra_talhoes', '', 'safras.safra_id'), ('talhao_analises', 'parecer,parecer_em', null), ('talhao_podas', '', null),
    ('monitoramentos', 'situacao,data_controle', null), ('chuvas', '', null), ('adubacao_planos', '', null), ('pc_lotes', '', null), ('colheita_fechamentos', '', null), ('colheita_vales', '', null),
    ('cafe_secagens', '', null), ('cafe_pilagens', '', null), ('cafe_lotes', '', null), ('cafe_movimentos', '', null), ('cafe_contratos', 'situacao', null),
    -- frota
    ('frota_veiculos', '', null), ('frota_planos', 'ordem', null), ('frota_leituras', '', null), ('frota_abastecimentos', '', null), ('frota_manutencoes', '', null), ('frota_fretes', '', null), ('frota_usos', '', null)
  ) as v(tabela, livres, pai) loop
    v_args := quote_literal(r.livres) || coalesce(', ' || quote_literal(r.pai), '');
    execute format('drop trigger if exists zz_senha_master on public.%I', r.tabela);
    execute format('create trigger zz_senha_master before update or delete on public.%I for each row execute function public.senha_master_trava(%s)', r.tabela, v_args);
  end loop;
end $$;

revoke execute on function public.senha_master_cadastrar(text), public.senha_master_situacao(), public.senha_master_liberar(text, text), public.senha_master_rotas(), public.senha_master_trava() from public, anon, authenticated;
grant execute on function public.senha_master_cadastrar(text), public.senha_master_situacao(), public.senha_master_liberar(text, text) to authenticated;
notify pgrst, 'reload schema';
commit;
select 'V270 ok | ' || count(*) || ' tabelas com a trava' as conferencia from pg_trigger where tgname = 'zz_senha_master';
