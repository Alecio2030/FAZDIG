-- V269 · Pesos na ficha do animal: incluir, alterar (data e peso) e excluir. A média da pesagem do lote é refeita junto.
-- Pode rodar mais de uma vez. Não altera dados já gravados.

-- Soma e quantidade dos pesos individuais de uma pesagem do lote (inicial = peso de entrada de cada animal)
drop function if exists public.lote_pesagem_individual(uuid);
create function public.lote_pesagem_individual(p_pesagem uuid) returns table(pesados int, soma numeric, animais int) language sql stable security definer set search_path to 'public' as $$
  with lp as (select * from lote_pesos where id = p_pesagem),
  ids as (select array(select a.id from animais a join lp on a.lote_id = lp.lote_id
                       union select i.animal_id from movimentacao_itens i join movimentacoes m on m.id = i.movimentacao_id join lp on m.lote_origem_id = lp.lote_id where i.animal_id is not null) as v),
  lim as (select coalesce(min(o.data), 'infinity'::date) as d from lp left join lote_pesos o on o.lote_id = lp.lote_id and not o.inicial),
  -- inicial: todos os que entraram antes da 1ª pesagem (mesmo os que já saíram); demais: quem estava no lote na data
  est as (select e.animal_id, min(e.de) as de from ids, lp, lim, public.animal_estadas(ids.v) e
           where e.lote_id = lp.lote_id and case when lp.inicial then e.de < lim.d else lp.data >= e.de and (e.ate is null or lp.data <= e.ate) end group by e.animal_id)
  select count(x.kg)::int, sum(x.kg), count(*)::int from est e cross join lp cross join lim
    left join lateral (
      select h.peso_kg as kg from animal_pesos h
       where h.animal_id = e.animal_id and case when lp.inicial then h.data < lim.d else h.data = lp.data end
       order by case when lp.inicial then (h.data <= e.de) end desc nulls last, case when lp.inicial then abs(h.data - e.de) end, h.created_at desc limit 1) x on true
$$;

-- {acao: incluir | alterar | excluir, animal, id, data, peso}
create or replace function public.animal_peso(p json) returns json language plpgsql security definer set search_path to 'public' as $$
declare
  a animais%rowtype; h animal_pesos%rowtype; v_acao text := p->>'acao'; v_data date := nullif(p->>'data', '')::date; v_peso numeric := nullif(p->>'peso', '')::numeric;
  v_refaz uuid[] := '{}'; r record; x record; v_n int := 0; v_item pesagem_itens%rowtype; v_num int; v_itens int;
begin
  if v_acao is null or v_acao not in ('incluir', 'alterar', 'excluir') then raise exception 'Ação inválida.'; end if;
  if v_acao <> 'incluir' then
    select * into h from animal_pesos where id = (p->>'id')::uuid for update;
    if not found then raise exception 'Este peso não existe mais. Abra o animal de novo.'; end if;
    if h.pesagem_item_id is not null then
      -- peso que veio da aba Pesagem: muda na própria pesagem (a data é da pesagem inteira)
      select * into v_item from pesagem_itens where id = h.pesagem_item_id;
      select numero, (select count(*) from pesagem_itens where pesagem_id = v_item.pesagem_id) into v_num, v_itens from pesagens where id = v_item.pesagem_id;
      if exists (select 1 from movimentacoes where pesagem_id = v_item.pesagem_id) or exists (select 1 from vendas where pesagem_id = v_item.pesagem_id) or exists (select 1 from venda_itens where pesagem_id = v_item.pesagem_id) then
        raise exception 'A Pesagem nº % foi usada numa movimentação ou venda: não dá para mudar por aqui.', v_num;
      end if;
      if v_acao = 'alterar' and v_data is distinct from h.data and v_itens > 1 then
        raise exception 'A data é da Pesagem nº % inteira (% pesados). Para mudar só a deste animal, exclua este peso e inclua outro com a data certa.', v_num, v_itens;
      end if;
      if v_acao = 'excluir' and v_itens = 1 then raise exception 'É o único peso da Pesagem nº %: exclua a pesagem em Pecuário › Pesagem.', v_num; end if;
    end if;
  end if;
  select * into a from animais where id = case when v_acao = 'incluir' then (p->>'animal')::uuid else h.animal_id end for update;
  if not found or not public.acesso_fazenda(a.fazenda_id) then raise exception 'Animal não encontrado.'; end if;
  if v_acao <> 'excluir' then
    if v_data is null then raise exception 'Informe a data da pesagem.'; end if;
    if v_data > current_date then raise exception 'A data não pode ser futura.'; end if;
    if v_peso is null or v_peso <= 0 or v_peso > 2000 then raise exception 'Informe um peso de 1 a 2.000 kg.'; end if;
    if a.data_nascimento is not null and not coalesce(a.nascimento_aproximado, false) and v_data < a.data_nascimento then raise exception 'A data é anterior ao nascimento do animal.'; end if;
    if exists (select 1 from animal_pesos where animal_id = a.id and data = v_data and id is distinct from h.id) then
      raise exception 'O animal já tem peso em %: altere aquele.', to_char(v_data, 'DD/MM/YYYY');
    end if;
  end if;

  -- pesagens dos lotes por onde passou que hoje são a média dos pesos individuais (as lançadas só pelo total não são tocadas)
  for r in select lp.id, lp.peso_medio from lote_pesos lp where lp.lote_id in (select lote_id from public.animal_estadas(array[a.id])) loop
    select * into x from public.lote_pesagem_individual(r.id);
    if x.pesados > 0 and (x.pesados = x.animais or abs(round(x.soma / x.pesados, 2) - r.peso_medio) <= 0.01) then v_refaz := v_refaz || r.id; end if;
  end loop;

  if v_acao = 'incluir' then
    insert into animal_pesos (fazenda_id, animal_id, data, peso_kg, origem) values (a.fazenda_id, a.id, v_data, v_peso, 'cadastro');
  elsif v_acao = 'alterar' and h.pesagem_item_id is not null then
    if v_data is distinct from h.data then update pesagens set data = v_data where id = v_item.pesagem_id; end if;
    update pesagem_itens set peso_bruto_kg = v_peso where id = v_item.id;
  elsif v_acao = 'excluir' and h.pesagem_item_id is not null then
    delete from pesagem_itens where id = v_item.id; -- o histórico do animal sai junto
    if not exists (select 1 from animal_pesos where animal_id = a.id) then update animais set peso_atual_kg = null, peso_atual_data = null where id = a.id; end if;
  elsif v_acao = 'alterar' then
    update animal_pesos set data = v_data, peso_kg = v_peso where id = h.id;
  else
    delete from animal_pesos where id = h.id;
    if not exists (select 1 from animal_pesos where animal_id = a.id) then update animais set peso_atual_kg = null, peso_atual_data = null where id = a.id; end if;
  end if;

  for r in select * from lote_pesos where id = any (v_refaz) loop
    select * into x from public.lote_pesagem_individual(r.id);
    if x.pesados > 0 and round(x.soma / x.pesados, 2) is distinct from r.peso_medio then
      update lote_pesos set cabecas = x.animais, peso_medio = round(x.soma / x.pesados, 2), peso_total = case when x.pesados = x.animais then x.soma else round(x.soma / x.pesados * x.animais, 2) end where id = r.id;
      if r.inicial then update lotes l set peso_inicial_medio = lp.peso_medio, peso_inicial_total = lp.peso_total from lote_pesos lp where lp.id = r.id and l.id = r.lote_id; end if;
      v_n := v_n + 1;
    end if;
  end loop;
  return (select json_build_object('lotes', v_n, 'peso', peso_atual_kg, 'data', peso_atual_data) from animais where id = a.id);
end $$;

revoke execute on function public.lote_pesagem_individual(uuid), public.animal_peso(json) from public, anon, authenticated;
grant execute on function public.animal_peso(json) to authenticated, service_role;
notify pgrst, 'reload schema';
select 'V269 ok | ' || count(*) as conferencia from pg_proc where pronamespace = 'public'::regnamespace and proname in ('animal_peso', 'lote_pesagem_individual');
