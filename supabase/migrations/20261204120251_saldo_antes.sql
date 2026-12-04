-- Saldo (receitas − despesas) de tudo antes de `dia`: o dashboard soma ao resultado do mês para levar o saldo de um
-- mês para o outro sem baixar o histórico. Security invoker (padrão): o RLS do "Lancamento" restringe ao usuário.
-- search_path vazio: nada de fora do schema qualificado é resolvido dentro da função.
create function public.saldo_antes(dia date) returns bigint
  language sql stable set search_path = ''
as $$
  select coalesce(sum(case when "tipo" = 'RECEITA' then "valorCentavos" else -"valorCentavos" end), 0)
  from public."Lancamento"
  where "data" < dia
$$;

revoke execute on function public.saldo_antes(date) from public, anon;
grant execute on function public.saldo_antes(date) to authenticated;
