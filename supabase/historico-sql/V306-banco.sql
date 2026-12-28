-- V306 · As letras da fazenda na frente do nº da compra ("Compra nº FG 125") nos relatórios (balancete, razão, custo da
-- formação, custo do gado, exportação) e nos avisos de documento repetido. Só muda o texto mostrado.
-- Não apaga nem altera dados. Pode rodar mais de uma vez.
create or replace function public.compra_nome(p_numero int) returns text
language sql stable security definer set search_path to 'public' as $f$
  select coalesce((select f.sigla || ' ' from compras c join fazendas f on f.id = c.fazenda_id where c.numero = p_numero limit 1), '') || p_numero;
$f$;
revoke all on function public.compra_nome(int) from public, anon;
grant execute on function public.compra_nome(int) to authenticated;

do $$
declare r record; d text; n text;
begin
  for r in
    select p.oid, p.proname from pg_proc p join pg_namespace s on s.oid = p.pronamespace
     where s.nspname = 'public' and p.prokind = 'f'
       and p.proname in ('movimentos_resultado', 'eventos_patrimonial', 'custo_formacao', 'exportar_contabilidade', 'custo_gado',
                         'dup_compra', 'dup_titulo', 'trava_doc_compra', 'trava_doc_titulo', 'registrar_nota_compra', 'salvar_despesa')
  loop
    d := pg_get_functiondef(r.oid);
    if d ~ 'fz306|compra_nome\(' then continue; end if;
    -- relatórios: a compra achada pelo id
    n := regexp_replace(d, '\(select numero(::text)? from compras where id = (\w+)\.compra_id\)',
      '(select coalesce(fz306.sigla || '' '', '''') || cp306.numero from compras cp306 left join fazendas fz306 on fz306.id = cp306.fazenda_id where cp306.id = \2.compra_id)', 'g');
    -- a própria compra (custo do gado e alerta de lançamento em dobro)
    n := regexp_replace(n, '(''(?:na c|C)ompra nº '' \|\| )c\.numero',
      '\1coalesce((select fz306.sigla || '' '' from fazendas fz306 where fz306.id = c.fazenda_id), '''') || c.numero', 'g');
    -- mensagens de recusa
    n := regexp_replace(n, '(raise exception ''[^'']*compra nº %[^'']*''[^;]*?)\m(v_num|v_outro)\M', '\1public.compra_nome(\2)', 'g');
    if n = d then raise exception 'V306: não achei onde mudar em %', r.proname; end if;
    execute n;
  end loop;
end $$;

select 'V306 ok | funções com as letras da fazenda: ' || count(*) || ' de 11' as conferencia
  from pg_proc p join pg_namespace s on s.oid = p.pronamespace
 where s.nspname = 'public' and p.prokind = 'f' and p.proname <> 'compra_nome' and pg_get_functiondef(p.oid) ~ 'fz306|compra_nome\(';
