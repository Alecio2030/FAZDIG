-- V305 · App de Campo guiado: o aviso de animal doente (sem remédio aplicado) pode ir só com a manga,
-- quando o vaqueiro não sabe o brinco nem o lote. Não apaga nem altera dados. Pode rodar mais de uma vez.
do $$
declare d text; a text;
begin
  d := pg_get_functiondef('public.campo_enviar'::regproc);
  if position('-- V305' in d) = 0 then
    a := $x$        v_qtd := greatest(coalesce(nullif(d->>'quantidade', '')::int, 1), 1);
        if v_tipo in ('sanidade', 'morte', 'sumido', 'achado') and v_animal is null and v_lt is null then$x$;
    if position(a in d) = 0 then raise exception 'V305: não achei onde mudar em campo_enviar'; end if;
    d := replace(d, a, $x$        v_qtd := greatest(coalesce(nullif(d->>'quantidade', '')::int, 1), 1);
        -- V305: animal doente sem brinco e sem lote: vale a manga (só aviso, sem remédio)
        if v_tipo = 'sanidade' and v_animal is null and v_lt is null and jsonb_array_length(coalesce(d->'medicamentos', '[]')) = 0 then
          select v_qtd || ' cab. na manga ' || nome into v_bicho from areas where id = nullif(d->>'manga_id', '')::uuid and fazenda_id = v_faz and tipo = 'manga';
        end if;
        if v_tipo in ('sanidade', 'morte', 'sumido', 'achado') and v_animal is null and v_lt is null and v_bicho is null then$x$);
    execute d;
  end if;
end $$;

select 'V305 ok | aviso pela manga: ' || (position('-- V305' in pg_get_functiondef('public.campo_enviar'::regproc)) > 0)::text as conferencia;
