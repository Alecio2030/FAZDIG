-- V241: Frota › Uso particular — USO numerado com SAÍDAS numeradas dentro dele
--  * a abertura de um uso (1ª saída particular do veículo no dia) gera o nº do uso automaticamente;
--  * cada saída daquele uso é numerada (Saída 1, 2, 3...) e o retorno leva o nº da sua saída;
--  * saiu de novo no mesmo dia: abre a Saída 2 no mesmo uso (mesmo que o uso já tenha sido encerrado: ele reabre);
--  * cada saída com seu retorno tem anotados os km percorridos; o encerramento (ou o automático às 23:59) fecha o uso.
-- O uso particular é a linha de frota_uso_fechamentos (aberta já na 1ª saída); as saídas são as linhas de frota_usos.
-- Os números de uso (próprio, cedido, terceiro e particular) seguem uma sequência só por fazenda.
-- Não apaga nem altera dados; pode rodar mais de uma vez.

alter table public.frota_usos add column if not exists saida_seq integer;
alter table public.frota_uso_fechamentos add column if not exists encerrado boolean not null default false;
alter table public.frota_uso_fechamentos add column if not exists encerrado_em timestamptz;
update public.frota_uso_fechamentos set encerrado = true, encerrado_em = coalesce(encerrado_em, created_at)
 where not encerrado and lancamento_id is not null;

-- ---------- uma sequência só de nº de uso por fazenda ----------
create or replace function public.frota_proximo_numero(p_faz uuid)
returns integer language sql volatile security definer set search_path to 'public' as $$
  select greatest(coalesce((select max(numero) from frota_usos where fazenda_id = p_faz), 0),
                  coalesce((select max(numero) from frota_uso_fechamentos where fazenda_id = p_faz), 0)) + 1
$$;
create or replace function public.frota_numerar_uso()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.numero is null then
    perform pg_advisory_xact_lock(hashtext('frota_uso' || new.fazenda_id::text));
    new.numero := frota_proximo_numero(new.fazenda_id);
  end if;
  return new;
end $$;
drop trigger if exists trg_numerar on public.frota_usos;
create trigger trg_numerar before insert on public.frota_usos for each row execute function public.frota_numerar_uso();
drop trigger if exists trg_numerar on public.frota_uso_fechamentos;
create trigger trg_numerar before insert on public.frota_uso_fechamentos for each row execute function public.frota_numerar_uso();

-- ---------- o uso particular do veículo no dia (abre na 1ª saída) ----------
create or replace function public.frota_particular_uso(p_faz uuid, p_vei uuid, p_data date)
returns public.frota_uso_fechamentos language plpgsql set search_path to 'public' as $$
declare f frota_uso_fechamentos%rowtype;
begin
  select * into f from frota_uso_fechamentos where veiculo_id = p_vei and data = p_data;
  if not found then
    insert into frota_uso_fechamentos (fazenda_id, veiculo_id, data, encerrado) values (p_faz, p_vei, p_data, false) returning * into f;
  end if;
  return f;
end $$;

-- totais do uso (enquanto aberto, para mostrar)
create or replace function public.frota_particular_totais(p_id uuid)
returns void language sql set search_path to 'public' as $$
  update frota_uso_fechamentos f set
    saidas = x.n, km_total = x.km, valor_calculado = x.calc, valor = x.cobr
  from (select count(*) n, coalesce(sum(coalesce(leitura_fim - leitura_inicio, quantidade, 0)), 0) km,
               round(coalesce(sum(valor), 0), 2) calc, round(coalesce(sum(valor) filter (where ressarcir), 0), 2) cobr
          from frota_usos where fechamento_id = p_id) x
  where f.id = p_id
$$;

-- ---------- salvar_uso_frota: a saída particular entra no uso do dia, com o nº da saída ----------
do $$
declare v_def text; v_novo text;
begin
  v_def := pg_get_functiondef('public.salvar_uso_frota(jsonb)'::regprocedure);
  v_novo := v_def;
  v_novo := replace(v_novo, $a$  r jsonb; v_res json;$a$, $a$  r jsonb; v_pai frota_uso_fechamentos%rowtype; v_seq int; v_res json;$a$);
  v_novo := replace(v_novo,
$a$    insert into frota_usos (fazenda_id, tipo, inicio_em) values (v_faz, v_tipo, v_ini) returning id, numero into v_id, v_num;$a$,
$a$    if v_tipo = 'particular' then
      v_pai := frota_particular_uso(v_faz, v_vei.id, (v_ini at time zone 'America/Sao_Paulo')::date);
      insert into frota_usos (fazenda_id, tipo, inicio_em, numero, fechamento_id, saida_seq)
      values (v_faz, v_tipo, v_ini, v_pai.numero, v_pai.id, (select coalesce(max(saida_seq), 0) + 1 from frota_usos where fechamento_id = v_pai.id))
      returning id, numero into v_id, v_num;
    else
      insert into frota_usos (fazenda_id, tipo, inicio_em) values (v_faz, v_tipo, v_ini) returning id, numero into v_id, v_num;
    end if;$a$);
  v_novo := replace(v_novo,
$a$  delete from frota_uso_rateios where uso_id = v_id;$a$,
$a$  if v_tipo = 'particular' then
    v_pai := frota_particular_uso(v_faz, v_vei.id, (v_ini at time zone 'America/Sao_Paulo')::date);
    if (select fechamento_id from frota_usos where id = v_id) is distinct from v_pai.id then
      update frota_usos set fechamento_id = v_pai.id, numero = v_pai.numero,
             saida_seq = (select coalesce(max(saida_seq), 0) + 1 from frota_usos where fechamento_id = v_pai.id)
       where id = v_id;
    end if;
    v_num := v_pai.numero;
    select saida_seq into v_seq from frota_usos where id = v_id;
  elsif v_ant.tipo = 'particular' then
    v_num := frota_proximo_numero(v_faz);
    update frota_usos set numero = v_num, saida_seq = null where id = v_id;
  end if;
  delete from frota_uso_rateios where uso_id = v_id;$a$);
  v_novo := replace(v_novo, $a$'km', v_km, 'preco', v_preco,$a$, $a$'km', v_km, 'preco', v_preco, 'saida', v_seq,$a$);
  if v_novo <> v_def then execute v_novo; end if;
end $$;

-- ---------- encerrar marca o uso como encerrado ----------
do $$
declare v_def text; v_novo text;
begin
  v_def := pg_get_functiondef('public.fechar_particular_dia(jsonb)'::regprocedure);
  v_novo := replace(v_def, $a$    automatico = v_auto,$a$, $a$    automatico = v_auto, encerrado = true, encerrado_em = now(),$a$);
  if v_novo <> v_def then execute v_novo; end if;
end $$;

-- reabrir: desfaz o lançamento e deixa o uso aberto (as saídas continuam nele)
create or replace function public.reabrir_particular_dia(p_id uuid)
returns void language plpgsql set search_path to 'public' as $$
declare f frota_uso_fechamentos%rowtype;
begin
  select * into f from frota_uso_fechamentos where id = p_id;
  if not found or not acesso_fazenda(f.fazenda_id) then raise exception 'Uso não encontrado.'; end if;
  perform frota_fechamento_desfazer(p_id);
  update frota_uso_fechamentos set encerrado = false, encerrado_em = null, automatico = false where id = p_id;
  perform frota_particular_totais(p_id);
end $$;
grant execute on function public.reabrir_particular_dia(uuid) to authenticated;

-- mexeu numa saída: uso sem saídas some; saída fora reabre o uso; uso encerrado se refaz; aberto só atualiza os totais
create or replace function public.frota_particular_refazer(p_veiculo uuid, p_data date)
returns text language plpgsql set search_path to 'public' as $$
declare f frota_uso_fechamentos%rowtype;
begin
  if p_veiculo is null or p_data is null then return null; end if;
  select * into f from frota_uso_fechamentos where veiculo_id = p_veiculo and data = p_data;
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
    perform fechar_particular_dia(jsonb_build_object('fazenda_id', f.fazenda_id, 'veiculo_id', p_veiculo, 'data', p_data,
      'avista', f.avista, 'conta_bancaria_id', f.conta_bancaria_id, 'vencimento', f.vencimento, 'observacoes', f.observacoes, 'automatico', f.automatico));
    return 'refeito';
  end if;
  perform frota_particular_totais(f.id);
  return null;
end $$;

-- automático às 23:59: encerra os usos abertos com todas as saídas já retornadas
create or replace function public.frota_fechar_particulares_pendentes()
returns integer language plpgsql security definer set search_path to 'public' as $$
declare x record; v_n int := 0;
begin
  for x in
    select f.fazenda_id, f.veiculo_id, f.data from frota_uso_fechamentos f
     where not f.encerrado and f.data <= (now() at time zone 'America/Sao_Paulo')::date
       and exists (select 1 from frota_usos u where u.fechamento_id = f.id)
       and not exists (select 1 from frota_usos u where u.fechamento_id = f.id and u.fim_em is null)
  loop
    begin
      perform fechar_particular_dia(jsonb_build_object('fazenda_id', x.fazenda_id, 'veiculo_id', x.veiculo_id, 'data', x.data, 'automatico', true));
      v_n := v_n + 1;
    exception when others then
      raise warning 'Fechamento automático do particular (veículo %, dia %): %', x.veiculo_id, x.data, sqlerrm;
    end;
  end loop;
  return v_n;
end $$;
revoke execute on function public.frota_fechar_particulares_pendentes() from public, anon, authenticated;

select 'V241 ok' as conferencia,
  position('v_pai := frota_particular_uso' in pg_get_functiondef('public.salvar_uso_frota(jsonb)'::regprocedure)) > 0 as saida_no_uso,
  position('encerrado = true' in pg_get_functiondef('public.fechar_particular_dia(jsonb)'::regprocedure)) > 0 as encerrar,
  (select count(*) from pg_trigger where tgname = 'trg_numerar' and tgfoid = 'public.frota_numerar_uso()'::regprocedure) as numeracao_unica_2;
