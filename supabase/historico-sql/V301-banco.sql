-- V301 – App de Campo › Pesagem: o pacote do celular leva o peso inicial de cada animal (para o GMD na hora, sem sinal).
-- Animal em confinamento: 1º peso desde que entrou no confinamento (mesma regra de confinamento_animais).
-- Os outros: o 1º peso guardado. Não apaga nem altera dados. Pode rodar mais de uma vez.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.campo_pacote'::regproc);
  if position('peso_ini_data' in d) = 0 then
    d := replace(d, $x$'peso', an.peso_atual_kg, 'peso_data', an.peso_atual_data,$x$,
                    $x$'peso', an.peso_atual_kg, 'peso_data', an.peso_atual_data, 'peso_ini', pi.peso_kg, 'peso_ini_data', pi.data,$x$);
    d := replace(d, $x$from animais an left join racas r on r.id = an.raca_id left join ferros fe on fe.id = an.ferro_id
$x$, $x$from animais an left join racas r on r.id = an.raca_id left join ferros fe on fe.id = an.ferro_id
       left join lotes la on la.id = an.lote_id
       left join (select e.animal_id, min(e.de) as desde -- V301
                    from animal_estadas(array(select x.id from animais x where x.fazenda_id = p_fazenda and x.situacao = 'ativo')) e
                    join lotes le on le.id = e.lote_id and le.finalidade = 'confinamento' group by e.animal_id) cf
              on cf.animal_id = an.id and la.finalidade = 'confinamento'
       left join lateral (select ap.data, ap.peso_kg from animal_pesos ap where ap.animal_id = an.id
                           order by (ap.data >= coalesce(cf.desde, '-infinity'::date)) desc,
                                    case when ap.data >= coalesce(cf.desde, '-infinity'::date) then ap.data end, ap.data desc limit 1) pi on true
$x$);
    if position('peso_ini_data' in d) = 0 or position('-- V301' in d) = 0 then raise exception 'V301: não achei onde pôr o peso inicial em campo_pacote'; end if;
    execute d;
  end if;
end $$;

select 'V301 ok | pacote com peso inicial: ' || (position('peso_ini_data' in pg_get_functiondef('public.campo_pacote'::regproc)) > 0)::text as conferencia;
