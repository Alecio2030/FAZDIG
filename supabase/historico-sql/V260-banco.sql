-- V260: Período de apuração do resultado
--   produtor.apuracao_encerramento: data do encerramento (cadastrada com o Produtor Master); repete todo ano no mesmo dia e mês.
--   O resultado é calculado das operações (movimentos_resultado); ao encerrar, o Produtor Master "fotografa" as contas 3 e 4
--   do período (apuracao_saldos) e as operações com data até o fim do período ficam travadas. Só o Produtor Master reabre
--   (o último encerrado). No balancete, o PL separa "Resultados de períodos encerrados" e "Resultado do período em aberto".
-- Não apaga dados; pode rodar mais de uma vez.

alter table public.produtor add column if not exists apuracao_encerramento date;

create table if not exists public.apuracao_periodos (
  fim date primary key,
  inicio date,
  receitas numeric not null default 0,
  custos numeric not null default 0,
  resultado numeric not null default 0,
  encerrado_em timestamptz,
  encerrado_por text,
  reaberto_em timestamptz,
  reaberto_por text
);
create table if not exists public.apuracao_saldos (
  fim date not null references public.apuracao_periodos (fim) on delete cascade,
  conta_codigo text not null,
  valor numeric not null,
  primary key (fim, conta_codigo)
);
alter table public.apuracao_periodos enable row level security;
alter table public.apuracao_saldos enable row level security;
drop policy if exists apuracao_periodos_ver on public.apuracao_periodos;
create policy apuracao_periodos_ver on public.apuracao_periodos for select to authenticated using (public.e_dono() or public.e_admin_sistema());
drop policy if exists apuracao_saldos_ver on public.apuracao_saldos;
create policy apuracao_saldos_ver on public.apuracao_saldos for select to authenticated using (public.e_dono() or public.e_admin_sistema());

-- fim do período de apuração que contém a data (aniversário da data de encerramento)
create or replace function public.apuracao_fim_de(p_data date)
returns date language plpgsql stable security definer set search_path to 'public' as $$
declare a date := (select apuracao_encerramento from produtor order by created_at limit 1); c date;
begin
  if a is null or p_data is null then return null; end if;
  c := (a + make_interval(years => (extract(year from p_data) - extract(year from a))::int))::date;
  if c < p_data then c := (a + make_interval(years => (extract(year from p_data) - extract(year from a))::int + 1))::date; end if;
  return c;
end $$;

-- último dia travado (fim do último período encerrado)
create or replace function public.apuracao_trava()
returns date language sql stable security definer set search_path to 'public' as $$
  select max(fim) from apuracao_periodos where encerrado_em is not null;
$$;

-- lista dos períodos: do início do sistema até o período em aberto
create or replace function public.apuracao_periodos_lista()
returns table (inicio date, fim date, situacao text, receitas numeric, custos numeric, resultado numeric, encerrado_em timestamptz, encerrado_por text)
language plpgsql stable security definer set search_path to 'public' as $$
declare
  v_atual date := public.apuracao_fim_de(current_date);
  v_prim date := public.apuracao_fim_de(coalesce(public.inicio_sistema(), (select min(data_emissao) from lancamentos), current_date));
  f date; i date; r record;
begin
  if not (public.e_dono() or public.e_admin_sistema()) then raise exception 'Só o Produtor ou o Administrador vê os períodos de apuração.'; end if;
  if v_atual is null then return; end if;
  f := least(v_prim, coalesce((select min(p.fim) from apuracao_periodos p), v_prim));
  while f <= v_atual loop
    i := case when f = least(v_prim, coalesce((select min(p.fim) from apuracao_periodos p), v_prim)) then public.inicio_sistema()
              else (f - interval '1 year')::date + 1 end;
    select * into r from apuracao_periodos p where p.fim = f and p.encerrado_em is not null;
    if found then
      inicio := i; fim := f; situacao := 'encerrado'; receitas := r.receitas; custos := r.custos; resultado := r.resultado;
      encerrado_em := r.encerrado_em; encerrado_por := r.encerrado_por;
    else
      select coalesce(sum(m.valor) filter (where m.conta_codigo like '3.%'), 0), coalesce(sum(m.valor) filter (where m.conta_codigo like '4.%'), 0)
        into receitas, custos
        from public.movimentos_resultado(array['3', '4'], coalesce(i, '1900-01-01'), f) m;
      inicio := i; fim := f; situacao := case when f < current_date then 'a_encerrar' else 'aberto' end;
      resultado := receitas - custos; encerrado_em := null; encerrado_por := null;
    end if;
    return next;
    f := (f + interval '1 year')::date;
  end loop;
end $$;
revoke execute on function public.apuracao_periodos_lista() from public, anon;
grant execute on function public.apuracao_periodos_lista() to authenticated;

-- data do encerramento: só o Master do sistema ou o Produtor Master; não muda com período encerrado
create or replace function public.salvar_apuracao_encerramento(p_data date)
returns json language plpgsql security definer set search_path to 'public' as $$
declare v_eu text := public.meu_papel_acesso();
begin
  if v_eu not in ('sistema', 'master') then raise exception 'Só o Produtor Master define o período de apuração.'; end if;
  if p_data is null then raise exception 'Informe a data do encerramento do período.'; end if;
  if exists (select 1 from apuracao_periodos where encerrado_em is not null)
     and (select apuracao_encerramento from produtor order by created_at limit 1) is distinct from p_data
     and exists (select 1 from apuracao_periodos p where p.encerrado_em is not null
                  and to_char(p.fim, 'MMDD') <> to_char(p_data, 'MMDD')) then
    raise exception 'Já há período encerrado com outra data. Reabra os períodos encerrados antes de mudar o dia do encerramento.';
  end if;
  update produtor set apuracao_encerramento = p_data where id = (select id from produtor order by created_at limit 1);
  return json_build_object('encerramento', p_data, 'periodo_atual', public.apuracao_fim_de(current_date));
end $$;
revoke execute on function public.salvar_apuracao_encerramento(date) from public, anon;
grant execute on function public.salvar_apuracao_encerramento(date) to authenticated;

-- encerrar: fotografa as contas 3 e 4 do período e trava as operações até o fim dele
create or replace function public.encerrar_periodo(p_fim date)
returns json language plpgsql security definer set search_path to 'public' as $$
declare
  v_eu text := public.meu_papel_acesso();
  v_ini date; v_rec numeric; v_cus numeric; v_quem text;
  v_prim date := public.apuracao_fim_de(coalesce(public.inicio_sistema(), (select min(data_emissao) from lancamentos), current_date));
begin
  if v_eu not in ('sistema', 'master') then raise exception 'Só o Produtor Master encerra o período de apuração.'; end if;
  if p_fim is null or public.apuracao_fim_de(p_fim) is distinct from p_fim then raise exception 'Esta data não é o fim de um período de apuração.'; end if;
  if p_fim >= current_date then raise exception 'O período só pode ser encerrado depois do último dia dele.'; end if;
  if exists (select 1 from apuracao_periodos where fim = p_fim and encerrado_em is not null) then raise exception 'Este período já está encerrado.'; end if;
  if p_fim > v_prim and not exists (select 1 from apuracao_periodos where fim = (p_fim - interval '1 year')::date and encerrado_em is not null) then
    raise exception 'Encerre antes o período anterior.';
  end if;
  v_ini := case when p_fim <= v_prim then null else (p_fim - interval '1 year')::date + 1 end;
  select lower(email) into v_quem from auth.users where id = auth.uid();

  insert into apuracao_periodos (fim, inicio) values (p_fim, coalesce(v_ini, public.inicio_sistema()))
    on conflict (fim) do update set inicio = excluded.inicio;
  delete from apuracao_saldos where fim = p_fim;
  insert into apuracao_saldos (fim, conta_codigo, valor)
    select p_fim, m.conta_codigo, round(sum(m.valor), 2)
      from public.movimentos_resultado(array['3', '4'], coalesce(v_ini, '1900-01-01'), p_fim) m
     group by m.conta_codigo having round(sum(m.valor), 2) <> 0;
  select coalesce(sum(valor) filter (where conta_codigo like '3.%'), 0), coalesce(sum(valor) filter (where conta_codigo like '4.%'), 0)
    into v_rec, v_cus from apuracao_saldos where fim = p_fim;
  update apuracao_periodos set receitas = v_rec, custos = v_cus, resultado = v_rec - v_cus,
         encerrado_em = now(), encerrado_por = v_quem
   where fim = p_fim;
  return json_build_object('fim', p_fim, 'receitas', v_rec, 'custos', v_cus, 'resultado', v_rec - v_cus);
end $$;
revoke execute on function public.encerrar_periodo(date) from public, anon;
grant execute on function public.encerrar_periodo(date) to authenticated;

-- reabrir: só o último encerrado; fica registrado quem reabriu
create or replace function public.reabrir_periodo(p_fim date)
returns json language plpgsql security definer set search_path to 'public' as $$
declare v_eu text := public.meu_papel_acesso(); v_quem text;
begin
  if v_eu not in ('sistema', 'master') then raise exception 'Só o Produtor Master reabre o período de apuração.'; end if;
  if p_fim is distinct from public.apuracao_trava() then raise exception 'Só o último período encerrado pode ser reaberto.'; end if;
  select lower(email) into v_quem from auth.users where id = auth.uid();
  delete from apuracao_saldos where fim = p_fim;
  update apuracao_periodos set encerrado_em = null, reaberto_em = now(), reaberto_por = v_quem where fim = p_fim;
  return json_build_object('fim', p_fim, 'situacao', 'reaberto');
end $$;
revoke execute on function public.reabrir_periodo(date) from public, anon;
grant execute on function public.reabrir_periodo(date) to authenticated;

-- trava: operações com data até o fim do último período encerrado não entram, não mudam (no que mexe no resultado) e não saem
-- argumentos do gatilho: 1º = coluna da data; os demais = colunas que mexem no resultado
create or replace function public.trava_periodo()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare
  v_trava date := public.apuracao_trava();
  v_col text := tg_argv[0];
  v_old jsonb; v_new jsonb; d_old date; d_new date; i int; mudou boolean := false;
begin
  if v_trava is null then return coalesce(new, old); end if;
  if tg_op <> 'INSERT' then v_old := to_jsonb(old); d_old := (v_old ->> v_col)::date; end if;
  if tg_op <> 'DELETE' then v_new := to_jsonb(new); d_new := (v_new ->> v_col)::date; end if;
  if tg_op = 'INSERT' then
    mudou := d_new <= v_trava;
  elsif tg_op = 'DELETE' then
    mudou := d_old <= v_trava;
  elsif coalesce(d_old <= v_trava, false) or coalesce(d_new <= v_trava, false) then
    mudou := d_old is distinct from d_new;
    for i in 1 .. tg_nargs - 1 loop
      exit when mudou;
      if tg_argv[i] = 'situacao' and tg_table_name = 'lancamentos' then
        mudou := (v_old ->> 'situacao' = 'cancelado') is distinct from (v_new ->> 'situacao' = 'cancelado');
      else
        mudou := (v_old -> tg_argv[i]) is distinct from (v_new -> tg_argv[i]);
      end if;
    end loop;
  end if;
  if mudou then
    raise exception 'Período de apuração encerrado em %: o que tem data até esse dia não pode ser lançado, alterado nem excluído. Se for preciso, o Produtor Master reabre o período.', to_char(v_trava, 'DD/MM/YYYY');
  end if;
  return coalesce(new, old);
end $$;

do $$
declare t record;
begin
  for t in select * from (values
    ('lancamentos', 'data_emissao', array['valor', 'conta_contabil_id', 'fazenda_id', 'tipo', 'centro_custo_id', 'situacao', 'abertura']),
    ('baixas', 'data', array['valor_pago', 'juros', 'multa', 'desconto', 'situacao']),
    ('estoque_movimentos', 'data', array['quantidade', 'valor_unitario', 'insumo_id', 'tipo', 'fazenda_id', 'centro_custo_id']),
    ('compras', 'data', array['fazenda_id']),
    ('vendas', 'data', array['fazenda_id']),
    ('atividades_agricolas', 'data', array['fazenda_id']),
    ('frota_abastecimentos', 'data', array['fazenda_id']),
    ('frota_manutencoes', 'data', array['fazenda_id']),
    ('sanidade', 'data', array['fazenda_id']),
    ('fornecimentos', 'data', array['fazenda_id']),
    ('transferencias', 'data', array[]::text[])
  ) as x(tabela, coluna, campos) loop
    if to_regclass('public.' || t.tabela) is not null then
      execute format('drop trigger if exists trg_trava_periodo on public.%I', t.tabela);
      execute format('create trigger trg_trava_periodo before insert or update or delete on public.%I for each row execute function public.trava_periodo(%s)',
                     t.tabela, (select string_agg(quote_literal(c), ', ') from unnest(array[t.coluna] || t.campos) c));
    end if;
  end loop;
end $$;

-- o início do sistema não muda para dentro de período encerrado
create or replace function public.trava_inicio_sistema()
returns trigger language plpgsql as $$
declare v_trava date := public.apuracao_trava();
begin
  if v_trava is not null and new.data_inicio is distinct from old.data_inicio
     and (coalesce(old.data_inicio, '1900-01-01') <= v_trava or coalesce(new.data_inicio, '1900-01-01') <= v_trava) then
    raise exception 'Há período de apuração encerrado (até %). Reabra o período antes de mudar o início do sistema.', to_char(v_trava, 'DD/MM/YYYY');
  end if;
  return new;
end $$;
drop trigger if exists trg_trava_inicio_sistema on public.produtor;
create trigger trg_trava_inicio_sistema before update on public.produtor for each row execute function public.trava_inicio_sistema();

-- balancete patrimonial: o resultado acumulado do PL separado em períodos encerrados e período em aberto
do $$
declare
  d text := pg_get_functiondef('public.balancete_patrimonial'::regproc);
  antigo text := $a$    select '2.3.90.001', -coalesce(sum(case when m.conta_codigo like '3.%' then m.valor else -m.valor end), 0)
    from public.movimentos_resultado(array['3', '4'], '1900-01-01', p_ate) m
$a$;
  novo text := $n$    select '2.3.90.001', -coalesce((select sum(ap.resultado) from public.apuracao_periodos ap where ap.encerrado_em is not null and ap.fim <= p_ate), 0)
    union all
    select '2.3.90.002', -coalesce(sum(case when m.conta_codigo like '3.%' then m.valor else -m.valor end), 0)
      + coalesce((select sum(ap.resultado) from public.apuracao_periodos ap where ap.encerrado_em is not null and ap.fim <= p_ate), 0)
    from public.movimentos_resultado(array['3', '4'], '1900-01-01', p_ate) m
$n$;
begin
  if position('2.3.90.002' in d) = 0 then
    if position(antigo in d) = 0 then raise exception 'V260: trecho do resultado acumulado não encontrado no balancete_patrimonial.'; end if;
    d := replace(d, antigo, novo);
    d := replace(d, $x$union all select '2.3.90.001', 'Resultado das atividades (desde o início do sistema)'$x$,
                    $x$union all select '2.3.90.001', 'Resultados de períodos encerrados'
    union all select '2.3.90.002', 'Resultado do período em aberto'$x$);
    execute d;
  end if;
end $$;

select 'V260 ok | encerramento: ' || coalesce(to_char((select apuracao_encerramento from produtor order by created_at limit 1), 'DD/MM/YYYY'), '(a definir pelo Produtor Master)')
       || ' | travas: ' || (select count(*) from pg_trigger where tgname = 'trg_trava_periodo') as conferencia;
