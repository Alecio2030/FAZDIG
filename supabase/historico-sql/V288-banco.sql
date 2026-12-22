-- Fazenda Digital V288 - Parceria: nº do contrato, modelos de contrato, contrato guardado, envio com confirmação do parceiro,
-- e peso individual na entrada. Não apaga nem altera dados. Pode rodar mais de uma vez.

alter table public.parcerias add column if not exists contrato_numero text;
create unique index if not exists parcerias_contrato_unico on public.parcerias (fazenda_id, upper(btrim(contrato_numero))) where nullif(btrim(contrato_numero), '') is not null;

create table if not exists public.contrato_modelos (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (btrim(nome) <> ''),
  modalidade text not null check (modalidade in ('rendimento', 'apascentamento')),
  texto text not null,
  condicoes jsonb not null default '{}'::jsonb,
  ativo boolean not null default true,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.parceria_contratos (
  id uuid primary key default gen_random_uuid(),
  fazenda_id uuid not null references public.fazendas(id) on delete cascade,
  parceria_id uuid not null references public.parcerias(id) on delete cascade,
  modelo_id uuid references public.contrato_modelos(id) on delete set null,
  numero text not null,
  texto text not null,
  situacao text not null default 'emitido' check (situacao in ('emitido', 'enviado', 'confirmado', 'substituido')),
  token text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  enviado_em timestamptz,
  enviado_para text,
  aberto_em timestamptz,
  confirmado_em timestamptz,
  confirmado_nome text,
  confirmado_documento text,
  confirmado_telefone text,
  confirmado_ip text,
  tentativas int not null default 0,
  bloqueado_ate timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create unique index if not exists parceria_contrato_atual on public.parceria_contratos (parceria_id) where situacao <> 'substituido';

alter table public.contrato_modelos enable row level security;
alter table public.parceria_contratos enable row level security;
revoke all on public.contrato_modelos, public.parceria_contratos from public, anon, authenticated;
grant select on public.contrato_modelos, public.parceria_contratos to authenticated;
drop policy if exists contrato_modelos_select on public.contrato_modelos;
create policy contrato_modelos_select on public.contrato_modelos for select to authenticated
  using ((select public.e_admin_sistema()) or cardinality((select public.minhas_fazendas())::uuid[]) > 0);
drop policy if exists parceria_contratos_select on public.parceria_contratos;
create policy parceria_contratos_select on public.parceria_contratos for select to authenticated
  using ((select public.e_admin_sistema()) or fazenda_id = any ((select public.minhas_fazendas())::uuid[]));

-- ---------- Modelos ----------
create or replace function public.contrato_modelo_salvar(p json) returns uuid
language plpgsql security definer set search_path to 'public' as $$
declare v_id uuid := nullif(p->>'id', '')::uuid;
begin
  if not (public.e_admin_sistema() or cardinality(public.minhas_fazendas()) > 0) then raise exception 'Você não tem acesso.'; end if;
  if nullif(btrim(p->>'nome'), '') is null then raise exception 'Dê um nome ao modelo.'; end if;
  if nullif(btrim(p->>'texto'), '') is null then raise exception 'O texto do modelo está vazio.'; end if;
  if v_id is null then
    insert into contrato_modelos (nome, modalidade, texto, condicoes) values (btrim(p->>'nome'), p->>'modalidade', p->>'texto', coalesce((p->'condicoes')::jsonb, '{}'::jsonb)) returning id into v_id;
  else
    update contrato_modelos set nome = btrim(p->>'nome'), modalidade = p->>'modalidade', texto = p->>'texto', condicoes = coalesce((p->'condicoes')::jsonb, condicoes),
      ativo = coalesce((p->>'ativo')::boolean, ativo), updated_at = now() where id = v_id;
    if not found then raise exception 'Modelo não encontrado.'; end if;
  end if;
  return v_id;
end $$;

-- ---------- Nº do contrato: 001/2026, por fazenda e ano ----------
create or replace function public.contrato_proximo_numero(p_fazenda uuid) returns text
language plpgsql stable security definer set search_path to 'public' as $$
declare v_ano text := to_char(now() at time zone 'America/Sao_Paulo', 'YYYY'); v_n int;
begin
  if not public.acesso_fazenda(p_fazenda) then raise exception 'Você não tem acesso a esta fazenda.'; end if;
  select coalesce(max(split_part(contrato_numero, '/', 1)::int), 0) + 1 into v_n from parcerias
   where fazenda_id = p_fazenda and contrato_numero ~ ('^[0-9]{1,6}/' || v_ano || '$');
  return lpad(v_n::text, greatest(3, length(v_n::text)), '0') || '/' || v_ano;
end $$;

-- ---------- Guardar o contrato ----------
create or replace function public.contrato_salvar(p json) returns json
language plpgsql security definer set search_path to 'public' as $$
declare r parcerias%rowtype; c parceria_contratos%rowtype; v_num text := btrim(coalesce(p->>'numero', '')); v_id uuid;
begin
  select * into r from parcerias where id = (p->>'parceria')::uuid for update;
  if not found or not public.acesso_fazenda(r.fazenda_id) then raise exception 'Parceria não encontrada.'; end if;
  if v_num = '' then raise exception 'Informe o nº do contrato.'; end if;
  if nullif(btrim(p->>'texto'), '') is null then raise exception 'O contrato está sem texto.'; end if;
  if exists (select 1 from parcerias where fazenda_id = r.fazenda_id and id <> r.id and upper(btrim(contrato_numero)) = upper(v_num)) then
    raise exception 'O contrato nº % já é de outra parceria desta fazenda.', v_num;
  end if;
  update parcerias set contrato_numero = v_num where id = r.id and contrato_numero is distinct from v_num;
  select * into c from parceria_contratos where parceria_id = r.id and situacao <> 'substituido' for update;
  if found and c.situacao = 'emitido' then
    update parceria_contratos set numero = v_num, texto = p->>'texto', modelo_id = nullif(p->>'modelo', '')::uuid where id = c.id;
    v_id := c.id;
  else
    if found then
      -- o que já foi mandado ao parceiro não muda: vira histórico e o link antigo deixa de valer
      if not coalesce((p->>'nova_versao')::boolean, false) then raise exception 'Este contrato já foi enviado ao parceiro. Para mudar, faça uma nova versão.'; end if;
      update parceria_contratos set situacao = 'substituido' where id = c.id;
    end if;
    insert into parceria_contratos (fazenda_id, parceria_id, modelo_id, numero, texto) values (r.fazenda_id, r.id, nullif(p->>'modelo', '')::uuid, v_num, p->>'texto') returning id into v_id;
  end if;
  return json_build_object('id', v_id, 'numero', v_num);
end $$;

create or replace function public.contrato_enviar(p_id uuid, p_para text) returns void
language plpgsql security definer set search_path to 'public' as $$
declare c parceria_contratos%rowtype;
begin
  select * into c from parceria_contratos where id = p_id for update;
  if not found or not public.acesso_fazenda(c.fazenda_id) then raise exception 'Contrato não encontrado.'; end if;
  if c.situacao = 'substituido' then raise exception 'Este contrato foi substituído por outra versão.'; end if;
  if not exists (select 1 from parcerias pa join pessoas pe on pe.id = pa.pessoa_id where pa.id = c.parceria_id
                   and greatest(length(regexp_replace(coalesce(pe.celular, ''), '\D', '', 'g')), length(regexp_replace(coalesce(pe.telefone, ''), '\D', '', 'g'))) >= 8) then
    raise exception 'O parceiro está sem telefone no cadastro: ele precisa digitar o número para abrir o contrato.';
  end if;
  update parceria_contratos set situacao = case when situacao = 'emitido' then 'enviado' else situacao end, enviado_em = now(), enviado_para = nullif(btrim(p_para), '') where id = c.id;
  -- completa o e-mail do parceiro, se o cadastro estiver sem
  if p_para ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    update pessoas set email = btrim(p_para) where id = (select pessoa_id from parcerias where id = c.parceria_id) and nullif(btrim(email), '') is null;
  end if;
end $$;

-- ---------- Página do parceiro (sem login: o link dele + o telefone do cadastro) ----------
-- Confere o telefone (celular ou telefone do cadastro). 5 erros travam por 15 minutos. Devolve o erro, ou nulo se confere.
create or replace function public.contrato_confere_telefone(p_contrato uuid, p_telefone text) returns text
language plpgsql security definer set search_path to 'public' as $$
declare c parceria_contratos%rowtype; v_dig text := regexp_replace(regexp_replace(coalesce(p_telefone, ''), '\D', '', 'g'), '^(0+|55(?=\d{10,11}$))', ''); v_ok boolean;
begin
  select * into c from parceria_contratos where id = p_contrato for update;
  if c.bloqueado_ate > now() then return 'Muitas tentativas erradas. Espere 15 minutos e tente de novo.'; end if;
  if length(v_dig) not in (10, 11) then return 'Digite o telefone com o DDD.'; end if;
  -- DDD e os 8 últimos números (com ou sem o 9 na frente); cadastro sem DDD: só os 8 últimos
  select coalesce(bool_or(right(t.d, 8) = right(v_dig, 8) and (length(t.d) < 10 or left(t.d, 2) = left(v_dig, 2))), false) into v_ok
    from parcerias pa join pessoas pe on pe.id = pa.pessoa_id
    cross join lateral (select regexp_replace(regexp_replace(coalesce(x, ''), '\D', '', 'g'), '^(0+|55(?=\d{10,11}$))', '') as d from unnest(array[pe.celular, pe.telefone]) x) t
   where pa.id = c.parceria_id and length(t.d) >= 8;
  if v_ok then
    update parceria_contratos set tentativas = 0, bloqueado_ate = null where id = c.id and (tentativas > 0 or bloqueado_ate is not null);
    return null;
  end if;
  update parceria_contratos set tentativas = case when c.tentativas >= 4 then 0 else c.tentativas + 1 end, bloqueado_ate = case when c.tentativas >= 4 then now() + interval '15 minutes' end where id = c.id;
  return case when c.tentativas >= 4 then 'Muitas tentativas erradas. Espere 15 minutos e tente de novo.' else 'Este telefone não é o do cadastro do parceiro. Confira ou fale com a fazenda.' end;
end $$;

create or replace function public.contrato_publico(p_token text, p_telefone text) returns json
language plpgsql security definer set search_path to 'public' as $$
declare c parceria_contratos%rowtype; v_erro text;
begin
  if length(coalesce(p_token, '')) <> 64 then return null; end if;
  select * into c from parceria_contratos where token = p_token;
  if not found then return null; end if;
  if c.situacao = 'substituido' then return json_build_object('situacao', 'substituido'); end if;
  v_erro := contrato_confere_telefone(c.id, p_telefone);
  if v_erro is not null then return json_build_object('erro', v_erro); end if;
  if c.aberto_em is null then update parceria_contratos set aberto_em = now() where id = c.id; end if;
  return json_build_object('situacao', c.situacao, 'numero', c.numero, 'texto', c.texto, 'confirmado_em', c.confirmado_em, 'confirmado_nome', c.confirmado_nome);
end $$;

create or replace function public.contrato_confirmar(p_token text, p_telefone text, p_nome text, p_documento text) returns json
language plpgsql security definer set search_path to 'public' as $$
declare c parceria_contratos%rowtype; v_doc text := regexp_replace(coalesce(p_documento, ''), '\D', '', 'g'); v_reg text; v_ip text; v_erro text;
begin
  if length(coalesce(p_token, '')) <> 64 then return json_build_object('erro', 'Contrato não encontrado.'); end if;
  select * into c from parceria_contratos where token = p_token for update;
  if not found then return json_build_object('erro', 'Contrato não encontrado.'); end if;
  if c.situacao = 'substituido' then return json_build_object('erro', 'Este contrato foi substituído. Peça o link novo à fazenda.'); end if;
  v_erro := contrato_confere_telefone(c.id, p_telefone);
  if v_erro is not null then return json_build_object('erro', v_erro); end if;
  if c.situacao = 'confirmado' then return json_build_object('confirmado_em', c.confirmado_em, 'confirmado_nome', c.confirmado_nome); end if;
  if length(btrim(coalesce(p_nome, ''))) < 5 or length(p_nome) > 150 then return json_build_object('erro', 'Escreva o seu nome completo.'); end if;
  if length(v_doc) not in (11, 14) then return json_build_object('erro', 'Informe o CPF ou CNPJ completo.'); end if;
  select regexp_replace(coalesce(pe.cpf_cnpj, ''), '\D', '', 'g') into v_reg from parcerias pa join pessoas pe on pe.id = pa.pessoa_id where pa.id = c.parceria_id;
  if coalesce(v_reg, '') <> '' and v_reg <> v_doc then return json_build_object('erro', 'O CPF/CNPJ não confere com o do parceiro neste contrato.'); end if;
  begin
    v_ip := btrim(split_part(current_setting('request.headers', true)::json->>'x-forwarded-for', ',', 1));
  exception when others then v_ip := null;
  end;
  update parceria_contratos set situacao = 'confirmado', confirmado_em = now(), confirmado_nome = btrim(p_nome), confirmado_documento = v_doc,
    confirmado_telefone = regexp_replace(p_telefone, '\D', '', 'g'), confirmado_ip = left(v_ip, 60) where id = c.id returning * into c;
  return json_build_object('confirmado_em', c.confirmado_em, 'confirmado_nome', c.confirmado_nome);
end $$;

revoke all on function public.contrato_modelo_salvar(json), public.contrato_proximo_numero(uuid), public.contrato_salvar(json), public.contrato_enviar(uuid, text), public.contrato_confere_telefone(uuid, text), public.contrato_publico(text, text), public.contrato_confirmar(text, text, text, text) from public, anon, authenticated;
grant execute on function public.contrato_modelo_salvar(json), public.contrato_proximo_numero(uuid), public.contrato_salvar(json), public.contrato_enviar(uuid, text) to authenticated;
grant execute on function public.contrato_publico(text, text), public.contrato_confirmar(text, text, text, text) to anon, authenticated;

-- ---------- Peso de cada animal na entrada da parceria ----------
do $m$
declare d text := pg_get_functiondef('public.lancar_entrada_parceria_itens(jsonb)'::regprocedure); n text;
begin
  if position('V288' in d) = 0 then
    n := replace(d, 'v_i := v_i + 1;', $r$v_i := v_i + 1;
          -- V288: peso individual, quando informado
          if nullif(it->'pesos'->>(v_i - 1), '') is not null then
            update movimentacao_itens set peso_kg = (it->'pesos'->>(v_i - 1))::numeric where movimentacao_id = (v_mov->>'id')::uuid and animal_id = v_an;
            update animais set peso_atual_kg = (it->'pesos'->>(v_i - 1))::numeric, peso_atual_data = v_data where id = v_an;
          end if;$r$);
    if n = d then raise exception 'lancar_entrada_parceria_itens: trecho nao encontrado'; end if;
    execute n;
  end if;
end $m$;

-- ---------- Dois modelos para começar (só se ainda não houver nenhum) ----------
insert into public.contrato_modelos (nome, modalidade, texto, condicoes)
select * from (values
('Engorda em parceria', 'rendimento', $t$CONTRATO DE PARCERIA PECUÁRIA Nº [Nº DO CONTRATO]

PARCEIRO PROPRIETÁRIO DOS ANIMAIS: [PARCEIRO], CPF/CNPJ [CPF/CNPJ DO PARCEIRO], [ENDEREÇO DO PARCEIRO], chamado PARCEIRO.

PARCEIRA TRATADORA: [RAZÃO SOCIAL DA FAZENDA], CPF/CNPJ [CPF/CNPJ DA FAZENDA], Inscrição Estadual [INSCRIÇÃO DA FAZENDA], [ENDEREÇO DA FAZENDA], chamada FAZENDA.

CLÁUSULA 1 - DO OBJETO
O PARCEIRO entrega à FAZENDA, para engorda em regime de parceria, [QUANTIDADE] cabeças de gado bovino: [DESCRIÇÃO DOS ANIMAIS]. Os animais continuam sendo de propriedade do PARCEIRO.

CLÁUSULA 2 - DA IDENTIFICAÇÃO E DO PESO DE ENTRADA
Os animais entraram em [DATA DE ENTRADA], com peso bruto total de [PESO TOTAL] kg e médio de [PESO MÉDIO] kg por cabeça. Brincos: [BRINCOS]. A relação dos animais está no fim deste contrato e faz parte dele.

CLÁUSULA 3 - DO PRAZO
A parceria tem o prazo de [PRAZO], com o acerto final previsto para [DATA DO ACERTO], podendo ser antecipado ou prorrogado por acordo escrito entre as partes.

CLÁUSULA 4 - DA DIVISÃO DO GANHO DE PESO
O ganho de peso, apurado em carcaça no acerto final, será dividido em [% GANHO FAZENDA] para a FAZENDA e [% GANHO PARCEIRO] para o PARCEIRO.

CLÁUSULA 5 - DA APURAÇÃO DO GANHO
A carcaça inicial é o peso bruto de entrada, já descontada a barriga combinada na pesagem, multiplicado por 50%. O ganho é a carcaça final pesada no frigorífico menos a carcaça inicial. A arroba de carcaça tem 15 kg.

CLÁUSULA 6 - DOS CUSTOS
O custo da dieta e dos medicamentos será dividido em [% CUSTO FAZENDA] para a FAZENDA e [% CUSTO PARCEIRO] para o PARCEIRO. No dia a dia, quem paga é [QUEM PAGA OS CUSTOS], que será reembolsado da parte do outro no acerto final.

CLÁUSULA 7 - DOS IMPOSTOS
[IMPOSTO]

CLÁUSULA 8 - DAS OBRIGAÇÕES DA FAZENDA
Cuidar dos animais com zelo, dar alimentação, água e manejo adequados, cumprir as exigências sanitárias, manter os registros de pesagem, trato e medicamentos e deixar o PARCEIRO ver os animais e os registros quando quiser.

CLÁUSULA 9 - DAS OBRIGAÇÕES DO PARCEIRO
Entregar os animais com a documentação sanitária e fiscal em ordem e não retirar animais antes do prazo sem combinar com a FAZENDA.

CLÁUSULA 10 - DAS MORTES E PERDAS
A morte ou perda de animal sem culpa da FAZENDA é suportada pelo PARCEIRO. Havendo culpa ou falta de cuidado, a FAZENDA indeniza o valor do animal. A FAZENDA avisa o PARCEIRO logo que o fato acontecer.

CLÁUSULA 11 - DA RESCISÃO
O descumprimento de qualquer cláusula permite à outra parte encerrar a parceria, fazendo-se o acerto com os pesos e custos até a data da saída dos animais.

CLÁUSULA 12 - DO FORO
Este contrato segue o Código Civil e a legislação agrária. Fica eleito o foro da comarca de [CIDADE]/[UF].

[CIDADE]/[UF], [DATA DE HOJE].


_______________________________________
[PARCEIRO]
PARCEIRO


_______________________________________
[RAZÃO SOCIAL DA FAZENDA]
FAZENDA


Testemunhas:

1. ____________________________________ CPF: ____________________

2. ____________________________________ CPF: ____________________

RELAÇÃO DOS ANIMAIS
[RELAÇÃO DOS ANIMAIS]$t$, '{"prazo":"","prazoUn":"dias"}'::jsonb),
('Apascentamento', 'apascentamento', $t$CONTRATO DE APASCENTAMENTO DE GADO Nº [Nº DO CONTRATO]

PROPRIETÁRIO DOS ANIMAIS: [PARCEIRO], CPF/CNPJ [CPF/CNPJ DO PARCEIRO], [ENDEREÇO DO PARCEIRO], chamado PROPRIETÁRIO.

FAZENDA: [RAZÃO SOCIAL DA FAZENDA], CPF/CNPJ [CPF/CNPJ DA FAZENDA], Inscrição Estadual [INSCRIÇÃO DA FAZENDA], [ENDEREÇO DA FAZENDA], chamada FAZENDA.

CLÁUSULA 1 - DO OBJETO
O PROPRIETÁRIO entrega à FAZENDA, para apascentamento, [QUANTIDADE] cabeças de gado bovino: [DESCRIÇÃO DOS ANIMAIS]. Os animais continuam sendo do PROPRIETÁRIO.

CLÁUSULA 2 - DA IDENTIFICAÇÃO E DO PESO DE ENTRADA
Os animais entraram em [DATA DE ENTRADA], com peso bruto total de [PESO TOTAL] kg e médio de [PESO MÉDIO] kg por cabeça. Brincos: [BRINCOS]. A relação dos animais está no fim deste contrato e faz parte dele.

CLÁUSULA 3 - DO PRAZO
O apascentamento tem o prazo de [PRAZO], até [DATA DO ACERTO], podendo ser antecipado ou prorrogado por acordo escrito entre as partes.

CLÁUSULA 4 - DO PREÇO
O PROPRIETÁRIO paga à FAZENDA [VALOR POR CABEÇA] por cabeça por mês, com vencimento a cada mês contado da data de entrada. O mês incompleto é cobrado em proporção aos dias.

CLÁUSULA 5 - DOS CUSTOS
O custo de suplementos, dieta e medicamentos será dividido em [% CUSTO FAZENDA] para a FAZENDA e [% CUSTO PARCEIRO] para o PROPRIETÁRIO. No dia a dia, quem paga é [QUEM PAGA OS CUSTOS], que será reembolsado da parte do outro no acerto.

CLÁUSULA 6 - DAS OBRIGAÇÕES DA FAZENDA
Dar pasto, água, sal e manejo adequados, cumprir as exigências sanitárias, zelar pelas cercas e deixar o PROPRIETÁRIO ver os animais quando quiser.

CLÁUSULA 7 - DAS OBRIGAÇÕES DO PROPRIETÁRIO
Entregar os animais com a documentação sanitária e fiscal em ordem, pagar em dia e retirar os animais no fim do prazo.

CLÁUSULA 8 - DAS MORTES E PERDAS
A morte ou perda de animal sem culpa da FAZENDA é suportada pelo PROPRIETÁRIO. Havendo culpa ou falta de cuidado, a FAZENDA indeniza o valor do animal. A FAZENDA avisa o PROPRIETÁRIO logo que o fato acontecer.

CLÁUSULA 9 - DA RESCISÃO
O descumprimento de qualquer cláusula permite à outra parte encerrar o contrato, pagando-se o que for devido até a data da saída dos animais.

CLÁUSULA 10 - DO FORO
Este contrato segue o Código Civil e a legislação agrária. Fica eleito o foro da comarca de [CIDADE]/[UF].

[CIDADE]/[UF], [DATA DE HOJE].


_______________________________________
[PARCEIRO]
PROPRIETÁRIO


_______________________________________
[RAZÃO SOCIAL DA FAZENDA]
FAZENDA


Testemunhas:

1. ____________________________________ CPF: ____________________

2. ____________________________________ CPF: ____________________

RELAÇÃO DOS ANIMAIS
[RELAÇÃO DOS ANIMAIS]$t$, '{"prazo":"","prazoUn":"meses"}'::jsonb)
) v where not exists (select 1 from public.contrato_modelos);

select 'V288 ok | modelos: ' || (select count(*) from public.contrato_modelos) || ' | contratos: ' || (select count(*) from public.parceria_contratos) as conferencia;
