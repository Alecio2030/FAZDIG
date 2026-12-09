-- V251: o convite (pessoa que ainda não criou a conta) aceita o tipo Produtor (dono) — sócio proprietário.
-- E cadastrar outro dono não troca mais o e-mail do Produtor (Grupo): só preenche se estiver vazio (corrigido em salvar_acesso, ver V250-banco.sql).
-- Não apaga nem altera dados; pode rodar mais de uma vez.

alter table public.convites_acesso drop constraint if exists convites_acesso_perfil_check;
alter table public.convites_acesso add constraint convites_acesso_perfil_check
  check (perfil = any (array['dono', 'admin', 'gerente', 'funcionario', 'escritorio', 'vaqueiro']));

select 'V251 ok' as resultado, pg_get_constraintdef(oid) as regra from pg_constraint where conname = 'convites_acesso_perfil_check';
