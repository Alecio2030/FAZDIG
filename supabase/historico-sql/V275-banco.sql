-- V275: a V273 criou um 2º vínculo (chave estrangeira) entre compras e pessoas (cartao_pessoa_id).
-- As consultas do app que trazem o fornecedor da compra (pessoa:pessoas) passaram a dar
-- "Could not embed because more than one relationship was found for 'compras' and 'pessoas'".
-- Correção: a coluna fica sem a chave estrangeira; a função compra_no_cartao só aceita cartão cadastrado
-- e o gatilho abaixo não deixa excluir um cartão com compras. Não apaga nem altera dados; pode rodar mais de uma vez.

alter table public.compras drop constraint if exists compras_cartao_pessoa_id_fkey;

create or replace function public.pessoa_cartao_em_uso() returns trigger
language plpgsql as $$
begin
  if exists (select 1 from public.compras where cartao_pessoa_id = old.id) then
    raise exception 'Este cartão tem compras lançadas: não pode ser excluído (pode ser inativado).';
  end if;
  return old;
end $$;
drop trigger if exists trg_pessoa_cartao_em_uso on public.pessoas;
create trigger trg_pessoa_cartao_em_uso before delete on public.pessoas
  for each row execute function public.pessoa_cartao_em_uso();

notify pgrst, 'reload schema';

select 'V275 ok | vínculos compras→pessoas: ' || (select count(*) from pg_constraint where conrelid = 'public.compras'::regclass and contype = 'f' and confrelid = 'public.pessoas'::regclass) as conferencia;
