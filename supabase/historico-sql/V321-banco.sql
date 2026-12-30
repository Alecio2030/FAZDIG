-- V321 – Contas a pagar/receber: o fornecedor (ou cliente) informado numa parcela completa as outras parcelas do mesmo
-- lançamento que estão sem nome. Nunca troca um nome já preenchido.
-- Não apaga nem altera dados. Pode rodar mais de uma vez.
do $$
declare d text := pg_get_functiondef('public.salvar_titulo'::regproc); a text;
begin
  if position('-- V321' in d) = 0 then
    a := $x$return json_build_object('ids', array[v_id], 'numero', l.numero);$x$;
    if position(a in d) = 0 then raise exception 'V321: não achei o fim da alteração'; end if;
    d := replace(d, a, $x$-- V321: as parcelas gravadas juntas têm o mesmo created_at
    if public.titulo_avulso(l) and l.total_parcelas > 1 then
      update lancamentos irma set pessoa_id = t.pessoa_id from lancamentos t
       where t.id = v_id and t.pessoa_id is not null and irma.id <> t.id and irma.pessoa_id is null and irma.created_at = t.created_at
         and irma.tipo = t.tipo and irma.situacao <> 'cancelado' and public.titulo_avulso(irma);
      get diagnostics v_n = row_count;
    end if;
    return json_build_object('ids', array[v_id], 'numero', l.numero, 'completadas', v_n);$x$);
    execute d;
  end if;
end $$;

select 'V321 ok | fornecedor completa as parcelas: ' || (position('-- V321' in pg_get_functiondef('public.salvar_titulo'::regproc)) > 0)::text as conferencia;
