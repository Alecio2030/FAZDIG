-- V257: a foto da GTA entra em toda venda de gado (várias GTAs por venda, uma NF); antes (V256) só em venda com NF já informada.
-- Não apaga nem altera dados; pode rodar mais de uma vez.

/** Grava a lista de GTAs da venda (substitui a anterior). p_gtas: [{numero, serie, uf, quantidades:{M13: 10, ...}}]. */
create or replace function public.salvar_gtas_venda(p_venda uuid, p_gtas jsonb)
returns json language plpgsql security definer set search_path = public as $$
declare v record; g jsonb; i int := 0; v_num text; v_chaves jsonb; v_q jsonb; v_tot int; v_vistos text[] := '{}'; v_k text;
begin
  select id, fazenda_id, tipo, numero into v from vendas where id = p_venda;
  if not found or not public.acesso_fazenda(v.fazenda_id) then raise exception 'Venda não encontrada.'; end if;
  if v.tipo <> 'animais' then raise exception 'A GTA é só da venda de gado.'; end if;
  if exists (select 1 from nfe_notas n where n.situacao = 'autorizada' and n.ambiente = 1
               and (n.venda_id = p_venda or n.id in (select nota_id from nfe_nota_vendas where venda_id = p_venda))) then
    raise exception 'A venda nº % já tem NF-e autorizada: as GTAs dela não mudam mais.', v.numero;
  end if;
  v_chaves := public.venda_chaves_gado(p_venda);
  delete from venda_gtas where venda_id = p_venda;
  for g in select * from jsonb_array_elements(coalesce(p_gtas, '[]'::jsonb)) loop
    i := i + 1;
    v_num := nullif(upper(regexp_replace(coalesce(g->>'numero', ''), '[^0-9A-Za-z-]', '', 'g')), '');
    if v_num is null then raise exception 'GTA %: informe o número.', i; end if;
    v_k := v_num || '|' || upper(coalesce(trim(g->>'serie'), '')) || '|' || upper(coalesce(trim(g->>'uf'), ''));
    if v_k = any (v_vistos) then raise exception 'A GTA nº % está repetida na venda.', v_num; end if;
    v_vistos := v_vistos || v_k;
    select coalesce(jsonb_object_agg(key, (value #>> '{}')::int), '{}') into v_q
      from jsonb_each(coalesce(g->'quantidades', '{}'::jsonb)) where coalesce((value #>> '{}')::numeric, 0) > 0;
    -- uma GTA só, sem quantidades: leva todo o gado da venda
    if v_q = '{}'::jsonb and jsonb_array_length(p_gtas) = 1 then v_q := coalesce(v_chaves, '{}'); end if;
    select coalesce(sum((value #>> '{}')::int), 0) into v_tot from jsonb_each(v_q);
    if v_tot <= 0 then raise exception 'GTA nº %: informe quantos animais vão nela, por sexo e idade.', v_num; end if;
    insert into venda_gtas (venda_id, fazenda_id, ordem, numero, serie, uf, quantidades, arquivo)
    values (p_venda, v.fazenda_id, i, v_num, nullif(upper(trim(g->>'serie')), ''), nullif(upper(trim(g->>'uf')), ''), v_q, nullif(trim(g->>'arquivo'), ''));
  end loop;
  -- a 1ª GTA continua nos campos da venda (estoque de gado, consultas e telas antigas)
  update vendas s set gta_numero = g1.numero, gta_serie = g1.serie, gta_uf = coalesce(g1.uf, s.gta_uf)
    from (select numero, serie, uf from venda_gtas where venda_id = p_venda order by ordem limit 1) g1 where s.id = p_venda;
  if i = 0 then update vendas set gta_numero = null, gta_serie = null where id = p_venda; end if;
  return json_build_object('gtas', i, 'diferenca', case when i > 0 then public.gtas_conferencia(array[p_venda]) end);
end $$;

-- GTA emitida (Mais › GTA) ligada a uma venda: tem de ser para o comprador da venda e a fazenda dele, e entra na lista
create or replace function public.gta_na_venda()
returns trigger language plpgsql security definer set search_path = public as $$
declare m text[]; v record; v_num text; v_serie text; v_uf text; v_doc text; v_cod text;
begin
  if new.venda_id is not null and new.situacao = 'emitida' and new.numero is not null then
    select s.id, s.fazenda_id, s.numero, regexp_replace(coalesce(p.cpf_cnpj, ''), '\D', '', 'g') doc,
           regexp_replace(coalesce(f.inscricao_sanitaria, ''), '\D', '', 'g') cod
      into v from vendas s left join pessoas p on p.id = s.pessoa_id left join pessoas_faturamento f on f.id = s.pessoa_faturamento_id
     where s.id = new.venda_id;
    v_doc := regexp_replace(coalesce(new.destino->>'doc', ''), '\D', '', 'g');
    v_cod := regexp_replace(coalesce(new.destino->>'codigo', ''), '\D', '', 'g');
    if v_doc <> '' and v.doc <> '' and v_doc <> v.doc then
      raise exception 'A GTA % é para outro CPF/CNPJ: na venda nº % (e na NF dela) só entram GTAs para o comprador da venda.', new.numero, v.numero;
    end if;
    if v_cod <> '' and v.cod <> '' and v_cod <> v.cod then
      raise exception 'A GTA % é para outra fazenda (Código do Estabelecimento diferente): na venda nº % só entram GTAs para a fazenda do comprador da venda.', new.numero, v.numero;
    end if;
    m := regexp_match(upper(trim(new.numero)), '^([A-Z]{2})\s*([0-9]+)\s*([A-Z0-9]*)$');
    if m is not null then v_uf := m[1]; v_num := m[2]; v_serie := nullif(m[3], '');
    else v_num := upper(regexp_replace(new.numero, '[^0-9A-Za-z-]', '', 'g')); end if;
    if not exists (select 1 from venda_gtas where venda_id = new.venda_id and numero = v_num) then
      insert into venda_gtas (venda_id, fazenda_id, ordem, numero, serie, uf, quantidades, arquivo)
      values (new.venda_id, v.fazenda_id, coalesce((select max(ordem) from venda_gtas where venda_id = new.venda_id), 0) + 1,
              v_num, v_serie, v_uf, coalesce(new.quantidades, '{}'::jsonb), new.arquivo);
    end if;
    update vendas set gta_numero = v_num, gta_serie = v_serie, gta_uf = coalesce(v_uf, gta_uf)
     where id = new.venda_id and nullif(trim(gta_numero), '') is null;
  end if;
  new.updated_at := now();
  return new;
end $$;

select 'V257 ok | GTAs com foto: ' || (select count(*) from public.venda_gtas where arquivo is not null) as conferencia;
