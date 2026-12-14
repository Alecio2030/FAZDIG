-- V262: Dados Econômicos – estoques e rebanho do Produtor (visão rápida, só para os Produtores)
--   café do armazém por espécie (sacas), valorizado pela última cotação do conilon (informada à mão > Cooabriel > outra; tipo 7);
--   outras culturas (produção em sacas, por cultura da safra); insumos em quantidade por categoria;
--   rebanho próprio (todas as fazendas, inclusive o que está em poder de terceiros; sem o gado de parceiros) por sexo e faixa.
-- Não apaga dados; pode rodar mais de uma vez.

create or replace function public.resumo_estoques()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare
  v_cot record; v_cafe jsonb; v_prod jsonb; v_ins jsonb; v_gado jsonb; v_terc int;
begin
  if public.meu_papel_acesso() not in ('sistema', 'master', 'produtor') then
    raise exception 'Os Dados Econômicos abrem só para o Produtor.';
  end if;

  -- cotação do conilon de referência (a mais nova; no mesmo dia, a informada à mão, depois a Cooabriel; tipo 7 primeiro)
  select c.preco, c.fonte, c.data, c.tipo into v_cot
    from cafe_cotacoes c
   order by c.data desc, (c.origem = 'manual') desc, (c.fonte ilike '%cooabriel%') desc, (c.tipo = '7') desc
   limit 1;

  select coalesce(jsonb_agg(jsonb_build_object('especie', x.especie, 'sacas', x.sacas,
           'preco', case when x.especie ilike '%conilon%' or x.especie ilike '%robusta%' then v_cot.preco end,
           'fonte', case when x.especie ilike '%conilon%' or x.especie ilike '%robusta%' then v_cot.fonte end,
           'data', case when x.especie ilike '%conilon%' or x.especie ilike '%robusta%' then v_cot.data end) order by x.especie), '[]')
    into v_cafe
    from (select coalesce(initcap(nullif(l.especie, '')), 'Café') as especie, round(sum(m.sacas), 2) as sacas
            from cafe_movimentos m join cafe_lotes l on l.id = m.lote_id
           group by 1 having round(sum(m.sacas), 2) <> 0) x;

  select coalesce(jsonb_agg(jsonb_build_object('cultura', x.cultura, 'sacas', x.sacas) order by x.cultura), '[]')
    into v_prod
    from (select coalesce(initcap(nullif(s.cultura, '')), 'Produção') as cultura,
                 round(sum(case when p.tipo = 'entrada' then p.sacas else -p.sacas end), 2) as sacas
            from producao_movimentos p left join safras s on s.id = p.safra_id
           where coalesce(s.cultura, '') not ilike '%caf%'
           group by 1 having round(sum(case when p.tipo = 'entrada' then p.sacas else -p.sacas end), 2) <> 0) x;

  select coalesce(jsonb_agg(jsonb_build_object('categoria', x.categoria, 'nome', x.nome, 'quantidade', x.qtd, 'unidade', x.unidade)
                            order by x.categoria, x.nome), '[]')
    into v_ins
    from (select coalesce(nullif(i.categoria, ''), 'outros') as categoria, i.nome, coalesce(i.unidade, '') as unidade,
                 round(sum(case when em.tipo = 'saida' then -em.quantidade else em.quantidade end), 3) as qtd
            from estoque_movimentos em join insumos i on i.id = em.insumo_id
           group by i.id, i.categoria, i.nome, i.unidade
          having round(sum(case when em.tipo = 'saida' then -em.quantidade else em.quantidade end), 3) > 0) x;

  -- rebanho próprio: dono 'proprio' (na fazenda) + 'remessa' (nosso, em poder de terceiros)
  select coalesce(jsonb_object_agg(r.chave, r.saldo), '{}'), coalesce(sum(r.terc), 0)
    into v_gado, v_terc
    from (select g.chave, sum(g.saldo)::int as saldo, sum(g.saldo) filter (where g.dono = 'remessa')::int as terc
            from fazendas f cross join lateral public.estoque_gado_donos(f.id, current_date) g
           where f.ativa and f.tipo = 'fazenda' and g.dono in ('proprio', 'remessa')
           group by g.chave) r;

  return jsonb_build_object('cafe', v_cafe, 'producao', v_prod, 'insumos', v_ins, 'rebanho', v_gado, 'em_terceiros', v_terc,
                            'cotacao', case when v_cot.preco is null then null else jsonb_build_object('preco', v_cot.preco, 'fonte', v_cot.fonte, 'data', v_cot.data, 'tipo', v_cot.tipo) end);
end $$;
revoke execute on function public.resumo_estoques() from public, anon;
grant execute on function public.resumo_estoques() to authenticated;

select 'V262 ok | resumo_estoques: ' || (select count(*) from pg_proc where proname = 'resumo_estoques') as conferencia;
