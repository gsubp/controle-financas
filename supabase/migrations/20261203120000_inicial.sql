-- Esquema do Controle de Finanças no Supabase (substitui as tabelas da v1, criadas pelo Prisma).
-- O navegador acessa pela Data API com a chave publishable: a proteção é RLS + permissões por coluna + constraints.

-- Trava: o drop abaixo apagaria todos os lançamentos. O `db push` nunca reaplica uma versão, mas reaplicar este arquivo
-- à mão (psql -f, migration repair) num banco com dados precisa falhar aqui. Ifs aninhados porque o select só pode ser
-- planejado se a tabela existir.
do $$
begin
  if to_regclass('public."Lancamento"') is not null then
    if exists (select 1 from "Lancamento") then
      raise exception 'Migração base: "Lancamento" já tem lançamentos; reaplicá-la apagaria todos os dados.';
    end if;
  end if;
end $$;

drop table if exists "Lancamento", "Usuario", "_prisma_migrations" cascade;
drop type if exists "TipoLancamento";

create type "TipoLancamento" as enum ('RECEITA', 'DESPESA');

create table "Lancamento" (
  "id"            uuid primary key default gen_random_uuid(),
  "usuarioId"     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  "tipo"          "TipoLancamento" not null,
  "descricao"     text not null constraint "descricao_tamanho" check (char_length(btrim("descricao")) between 1 and 120),
  "categoria"     text not null,
  "valorCentavos" integer not null constraint "valor_faixa" check ("valorCentavos" between 1 and 2000000000),
  "data"          date not null constraint "data_faixa" check ("data" between '1900-01-01' and '2099-12-31'),
  "criadoEm"      timestamptz not null default now(),
  constraint "categoria_do_tipo" check (
    ("tipo" = 'RECEITA' and "categoria" in ('Salário', 'Freelance', 'Investimentos', 'Outros')) or
    ("tipo" = 'DESPESA' and "categoria" in ('Moradia', 'Alimentação', 'Transporte', 'Saúde', 'Contas', 'Educação', 'Lazer', 'Outros'))
  )
);
create index on "Lancamento" ("usuarioId", "data");

alter table "Lancamento" enable row level security;
revoke all on "Lancamento" from anon, authenticated;
grant select, delete on "Lancamento" to authenticated;
grant insert ("tipo", "descricao", "categoria", "valorCentavos", "data") on "Lancamento" to authenticated;
grant update ("tipo", "descricao", "categoria", "valorCentavos", "data") on "Lancamento" to authenticated;

create policy "lancamento_select" on "Lancamento" for select to authenticated using ("usuarioId" = (select auth.uid()));
create policy "lancamento_insert" on "Lancamento" for insert to authenticated with check ("usuarioId" = (select auth.uid()));
create policy "lancamento_update" on "Lancamento" for update to authenticated
  using ("usuarioId" = (select auth.uid())) with check ("usuarioId" = (select auth.uid()));
create policy "lancamento_delete" on "Lancamento" for delete to authenticated using ("usuarioId" = (select auth.uid()));
