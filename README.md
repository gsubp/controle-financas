# controle-financas

Banco do Controle de Finanças: migrações do Supabase (Postgres) e testes das políticas de acesso. O site fica em
[controle-financas-frontend](https://github.com/gsubp/controle-financas-frontend) e é estático: o navegador fala direto
com o Supabase, e quem garante que cada usuário só alcança os próprios lançamentos é o banco (RLS + permissões).

A v1 (API Nest + Prisma) está na tag `v1.0.1`. Design atual:
[docs/superpowers/specs/2026-12-03-supabase-estatico-design.md](docs/superpowers/specs/2026-12-03-supabase-estatico-design.md)

## Testes

Requisito: Node 22.12 (`.nvmrc`). Não precisa de banco: os testes sobem um Postgres em processo (PGlite) com um shim do
que o Supabase fornece (`auth.users`, `auth.uid()`, papéis `anon` e `authenticated`).

```bash
nvm use
npm install
npm test
```

## Migrações

```bash
npx supabase migration new <nome>                                  # cria supabase/migrations/<timestamp>_<nome>.sql
npx supabase db push --dry-run --yes --remote="$DATABASE_URL"      # mostra o que seria aplicado
npx supabase db push --yes --remote="$DATABASE_URL"                # aplica
```

Conexão (fora do git, modelo em `.env.example`): `.env.supabase` com a string de produção. Não há projeto de
desenvolvimento: toda migração passa por `npm test` (PGlite) e pelo `--dry-run` antes de ir a produção.

## Backup

Backup noturno de produção no repo **privado** [controle-financas-backup](https://github.com/gsubp/controle-financas-backup)
(o workflow roda lá; o README de lá explica como restaurar). Este repo é público: dump nunca vem para cá.
