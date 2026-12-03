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

Conexões (fora do git, modelo em `.env.example`): `.env.supabase-dev` para o projeto de desenvolvimento e
`.env.supabase` para produção. Toda migração passa primeiro pelo projeto dev.

## Backup

Todo dia às 03:00 (Brasília) o workflow [Backup](.github/workflows/backup.yml) faz o dump de produção (papéis,
esquema e dados, inclusive `auth.users`), envia um `.tar.gz` para o bucket privado `controle-financas-backup` no R2 e
confere se ele restaura num Supabase local no próprio runner. O R2 apaga os arquivos com mais de 30 dias. Também roda à
mão em Actions → Backup → Run workflow. Falha = job vermelho e e-mail do GitHub.

| Onde (Settings → Secrets and variables → Actions) | Nome | Valor |
|---|---|---|
| Secret | `SUPABASE_DB_URL` | string do **Session pooler** de produção (porta 5432) — o host direto é só IPv6 |
| Secret | `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | token do R2 com Object Read & Write só nesse bucket |
| Variable | `R2_BUCKET` | `controle-financas-backup` |
| Variable | `R2_ENDPOINT` | `https://<account-id>.r2.cloudflarestorage.com` |

O dump tem e-mails, hashes de senha e lançamentos: nunca o grave neste repo (público), em artifact ou no log.
Repo público sem commits por 60 dias tem os agendamentos desligados pelo GitHub (ele avisa por e-mail antes); para
religar, Actions → Backup → Enable workflow.

### Restaurar

Num projeto Supabase novo (Postgres 17), com o `.tar.gz` baixado do R2 e extraído:

```bash
psql --single-transaction --variable ON_ERROR_STOP=1 \
  --file roles.sql --file schema.sql \
  --command 'SET session_replication_role = replica' --file data.sql \
  --dbname "<string do Session pooler do projeto novo>"
npx supabase migration repair --status applied 20261203120000 --remote="<mesma string>"   # histórico de migrações
```

Configurações do projeto (Auth: senha mínima 8 e confirmação de e-mail desligada; Data API) não vêm no dump.
