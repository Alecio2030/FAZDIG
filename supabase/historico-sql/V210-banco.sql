-- Fazenda Digital V210
-- 1) Insumos: categorias Volumoso e Núcleo mineral
-- 2) Financiamentos: multa e juros de mora guardados no contrato (atualização até uma data)
-- 3) Pagar título: Débito em conta e Cartão de crédito (cadastro dos cartões e fatura)
-- Não apaga nem altera dados. Pode rodar mais de uma vez.

-- ========== 1) categorias de insumo ==========
alter table public.insumos drop constraint if exists insumos_categoria_check;
alter table public.insumos add constraint insumos_categoria_check check (categoria = any (array[
  'fertilizante', 'adubo', 'defensivo', 'semente', 'vacina', 'medicamento', 'sal_mineral', 'nucleo_mineral',
  'racao', 'volumoso', 'semen', 'peca', 'combustivel', 'outro']));

-- o núcleo mineral segue o sal mineral: mesma conta de custo (Pecuária), mesmo estoque (nutrição) e entra na baixa do cocho
do $$
declare r record; d text;
begin
  for r in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('conta_do_insumo', 'balancete_patrimonial', 'eventos_patrimonial', 'campo_pacote') loop
    d := pg_get_functiondef(r.oid);
    if d not like '%nucleo_mineral%' and d like '%sal_mineral%' then
      d := replace(d, 'i.categoria = ''sal_mineral''', 'i.categoria in (''sal_mineral'', ''nucleo_mineral'')');
      d := replace(d, '''sal_mineral'',', '''sal_mineral'', ''nucleo_mineral'',');
      execute d;
    end if;
  end loop;
end $$;

-- ========== 2) mora no financiamento ==========
alter table public.financiamentos add column if not exists multa_mora_perc numeric;
alter table public.financiamentos add column if not exists juros_mora_perc numeric;
alter table public.financiamentos add column if not exists cm_mora_codigo text;

-- ========== 3) cartões de crédito ==========
create table if not exists public.cartoes_credito (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  bandeira text,
  final text,
  emissor text,
  dia_fechamento int not null check (dia_fechamento between 1 and 31),
  dia_vencimento int not null check (dia_vencimento between 1 and 31),
  conta_bancaria_id uuid references public.contas_bancarias(id) on delete set null,
  ativo boolean not null default true,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.cartoes_credito enable row level security;
drop policy if exists cartoes_select on public.cartoes_credito;
create policy cartoes_select on public.cartoes_credito for select using (e_usuario() and ve_financeiro(null));
drop policy if exists cartoes_insert on public.cartoes_credito;
create policy cartoes_insert on public.cartoes_credito for insert with check (e_usuario() and ve_financeiro(null));
drop policy if exists cartoes_update on public.cartoes_credito;
create policy cartoes_update on public.cartoes_credito for update using (e_usuario_completo()) with check (e_usuario_completo());
drop policy if exists cartoes_delete on public.cartoes_credito;
create policy cartoes_delete on public.cartoes_credito for delete using (e_usuario_completo());

alter table public.lancamentos add column if not exists forma_pagamento text;
alter table public.lancamentos add column if not exists cartao_id uuid references public.cartoes_credito(id) on delete set null;
alter table public.lancamentos add column if not exists cartao_data date;
create index if not exists lancamentos_cartao_idx on public.lancamentos (cartao_id, data_vencimento) where cartao_id is not null;

-- vencimento da fatura em que cai uma compra feita no cartão naquele dia
create or replace function public.fatura_vencimento(p_cartao uuid, p_data date)
returns date language plpgsql stable set search_path to 'public' as $$
declare c cartoes_credito%rowtype; v_fech date; v_mes date; v_ult int;
begin
  select * into c from cartoes_credito where id = p_cartao;
  if not found then return null; end if;
  -- fechamento: o dia de fechamento do mês da compra; comprou no dia do fechamento ou depois, vai para o mês seguinte
  v_mes := date_trunc('month', p_data)::date;
  v_ult := extract(day from (v_mes + interval '1 month - 1 day'))::int;
  v_fech := v_mes + (least(c.dia_fechamento, v_ult) - 1);
  if p_data >= v_fech then
    v_mes := (v_mes + interval '1 month')::date;
    v_ult := extract(day from (v_mes + interval '1 month - 1 day'))::int;
    v_fech := v_mes + (least(c.dia_fechamento, v_ult) - 1);
  end if;
  -- vence no mês do fechamento se o dia do vencimento for depois dele; senão no mês seguinte
  if c.dia_vencimento <= c.dia_fechamento then v_mes := (date_trunc('month', v_fech) + interval '1 month')::date;
  else v_mes := date_trunc('month', v_fech)::date; end if;
  v_ult := extract(day from (v_mes + interval '1 month - 1 day'))::int;
  return v_mes + (least(c.dia_vencimento, v_ult) - 1);
end $$;

-- põe o título no cartão: vai para o vencimento da fatura (o vencimento original fica guardado)
create or replace function public.titulo_no_cartao(p jsonb)
returns json language plpgsql security definer set search_path to 'public' as $$
declare l lancamentos%rowtype; v_venc date; v_data date := coalesce(nullif(p->>'data','')::date, current_date);
begin
  select * into l from lancamentos where id = (p->>'lancamento_id')::uuid;
  if not found or not acesso_completo(l.fazenda_id) then raise exception 'Título não encontrado.'; end if;
  if l.tipo <> 'pagar' then raise exception 'Só título a pagar vai para o cartão.'; end if;
  if l.situacao <> 'aberto' then raise exception 'Este título já tem pagamento: só título sem nada pago vai para o cartão.'; end if;
  if not exists (select 1 from cartoes_credito where id = (p->>'cartao_id')::uuid and ativo) then raise exception 'Escolha o cartão.'; end if;
  v_venc := fatura_vencimento((p->>'cartao_id')::uuid, v_data);
  update lancamentos set cartao_id = (p->>'cartao_id')::uuid, cartao_data = v_data, forma_pagamento = 'cartao',
    vencimento_original = coalesce(vencimento_original, data_vencimento),
    data_vencimento = greatest(v_venc, data_emissao), agendado_para = null,
    multa_perc = null, juros_mes_perc = null
  where id = l.id;
  return json_build_object('vencimento', greatest(v_venc, l.data_emissao));
end $$;

-- tira o título do cartão: volta ao vencimento original
create or replace function public.tirar_do_cartao(p_id uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
declare l lancamentos%rowtype;
begin
  select * into l from lancamentos where id = p_id;
  if not found or not acesso_completo(l.fazenda_id) then raise exception 'Título não encontrado.'; end if;
  if l.situacao <> 'aberto' then raise exception 'A fatura deste título já foi paga.'; end if;
  update lancamentos set cartao_id = null, cartao_data = null, forma_pagamento = null,
    data_vencimento = coalesce(vencimento_original, data_vencimento)
  where id = p_id;
end $$;

-- paga a fatura: dá a baixa em todos os títulos do cartão com aquele vencimento, pela conta escolhida
create or replace function public.pagar_fatura_cartao(p jsonb)
returns json language plpgsql security definer set search_path to 'public' as $$
declare r record; v_n int := 0; v_total numeric := 0;
begin
  if nullif(p->>'conta_bancaria_id','') is null then raise exception 'Escolha a conta de onde saiu o dinheiro.'; end if;
  for r in select id, valor - valor_pago as saldo from lancamentos
           where cartao_id = (p->>'cartao_id')::uuid and data_vencimento = (p->>'vencimento')::date
             and tipo = 'pagar' and situacao in ('aberto', 'parcial') and acesso_completo(fazenda_id) loop
    perform baixar_titulo(jsonb_build_object('lancamento_id', r.id, 'data', p->>'data', 'valor_principal', r.saldo,
      'conta_bancaria_id', p->>'conta_bancaria_id', 'autenticacao', coalesce(p->>'autenticacao', ''),
      'arquivo_comprovante', coalesce(p->>'arquivo_comprovante', ''), 'observacoes', 'Fatura do cartão'));
    v_n := v_n + 1; v_total := v_total + r.saldo;
  end loop;
  if v_n = 0 then raise exception 'Nenhum título em aberto nesta fatura.'; end if;
  return json_build_object('titulos', v_n, 'total', v_total);
end $$;

grant execute on function public.fatura_vencimento(uuid, date) to authenticated;
grant execute on function public.titulo_no_cartao(jsonb) to authenticated;
grant execute on function public.tirar_do_cartao(uuid) to authenticated;
grant execute on function public.pagar_fatura_cartao(jsonb) to authenticated;

select 'V210 ok | categorias: ' || (select count(*) from pg_constraint where conname = 'insumos_categoria_check' and pg_get_constraintdef(oid) like '%nucleo_mineral%')
  || ' | núcleo nas funções: ' || (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('conta_do_insumo', 'balancete_patrimonial', 'eventos_patrimonial', 'campo_pacote') and pg_get_functiondef(p.oid) like '%nucleo_mineral%')
  || ' de 4 | cartões: ' || (select count(*) from cartoes_credito) as conferencia;
