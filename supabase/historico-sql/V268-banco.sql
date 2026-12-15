-- V268 · GMD do lote de confinamento pelos dias reais de cada animal (entradas em datas diferentes). Só leitura. Pode rodar mais de uma vez.
-- GMD = soma dos kg ganhos ÷ soma dos dias de cada animal. Conta quem estava no lote na data e tem peso nela.
--   gmd: desde a pesagem anterior de cada animal · gmd_inicio: desde o peso de entrada dele no lote
create or replace function public.lote_gmd(p_lote uuid)
  returns table(data date, animais int, ganho numeric, dias int, gmd numeric, animais_inicio int, gmd_inicio numeric)
  language sql stable security definer set search_path to 'public' as $$
  with l as (select id from lotes where id = p_lote and finalidade = 'confinamento' and public.acesso_fazenda(fazenda_id)),
  ids as (select array(select a.id from animais a join l on a.lote_id = l.id
                       union select i.animal_id from movimentacao_itens i join movimentacoes m on m.id = i.movimentacao_id join l on l.id in (m.lote_origem_id, m.lote_destino_id) where i.animal_id is not null) as v),
  est as materialized (select e.animal_id, e.de, coalesce(e.ate, 'infinity'::date) as ate from ids, public.animal_estadas(ids.v) e where e.lote_id = p_lote),
  pes as materialized (select distinct on (p.animal_id, p.data) p.animal_id, p.data, p.peso_kg from animal_pesos p, ids where p.animal_id = any (ids.v) order by p.animal_id, p.data, p.created_at desc),
  -- peso de entrada: o último até o dia em que entrou; se não houver, o primeiro depois
  ini as (select e.*, x.data as d0, x.peso_kg as k0 from est e
           cross join lateral (select p.data, p.peso_kg from pes p where p.animal_id = e.animal_id and p.data <= e.ate
                                order by (p.data <= e.de) desc, case when p.data <= e.de then e.de - p.data else p.data - e.de end limit 1) x),
  ds as (select distinct lp.data from lote_pesos lp, l where lp.lote_id = l.id and not lp.inicial
         union select pg.data from pesagens pg, l where pg.lote_id = l.id),
  par as (select ds.data, p.peso_kg as k, i.k0, i.d0, a.k as ka, a.d as da
            from ds join ini i on ds.data between i.de and i.ate and ds.data > i.d0
            join pes p on p.animal_id = i.animal_id and p.data = ds.data
            cross join lateral (select q.peso_kg as k, q.data as d from pes q where q.animal_id = i.animal_id and q.data < ds.data and q.data >= i.d0 order by q.data desc limit 1) a)
  select par.data, count(*)::int, sum(k - ka), sum(par.data - da)::int, round(sum(k - ka) / sum(par.data - da), 3), count(*)::int, round(sum(k - k0) / sum(par.data - d0), 3)
    from par group by par.data order by par.data
$$;
revoke execute on function public.lote_gmd(uuid) from public, anon, authenticated;
grant execute on function public.lote_gmd(uuid) to authenticated, service_role;
notify pgrst, 'reload schema';
select 'V268 ok | ' || count(*) as conferencia from pg_proc where pronamespace = 'public'::regnamespace and proname = 'lote_gmd';
