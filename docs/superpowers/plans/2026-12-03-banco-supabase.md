# Banco no Supabase — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transformar o repo `controle-financas` no repo do banco: migração SQL do esquema com RLS, testes das políticas e aplicação nos projetos Supabase de desenvolvimento e produção.

**Architecture:** A API Nest sai. Migrações SQL em `supabase/migrations/` aplicadas com o Supabase CLI (`db push --remote`). As políticas são testadas num Postgres em processo (PGlite) com um shim do que o Supabase fornece (`auth.users`, `auth.uid()`, papéis `anon`/`authenticated`).

**Tech Stack:** Node 22.12, Supabase CLI 3.5.0, PGlite 0.6.1, Vitest 5.

**Spec:** `docs/superpowers/specs/2026-12-03-supabase-estatico-design.md` (este repo). Este plano vem antes do plano do front
(`controle-financas-frontend/docs/superpowers/plans/2026-12-03-front-estatico.md`), que precisa do projeto dev pronto.

## Global Constraints

- `nvm use` (Node 22.12.0) antes de qualquer `npm`/`npx`.
- Versões fixadas com `--save-exact`: `supabase@3.5.0`, `@electric-sql/pglite@0.6.1`; `vitest@^5.1.1`. Nenhuma outra dependência.
- Esquema, permissões e políticas **exatamente** como a seção "Esquema (exato)" da spec. Arquivo SQL em UTF-8 (NFC): as
  categorias com acento precisam bater byte a byte com o front.
- Nada de `.env*` no git (só `.env.example`). Conexões: produção em `.env.supabase`; desenvolvimento em `.env.supabase-dev`
  (os dois com `DATABASE_URL=`).
- Nunca rodar comando destrutivo contra produção além da migração base, e só depois da pré-condição da Task 2.
- Git flow: feature → PR para `develop` (`gh pr create`, corpo em português: O que foi feito / Por quê / Como testar) →
  revisão → merge `gh pr merge --merge --delete-branch`. Commits `tipo: descrição` com
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

- Chamada direta à Data API com a chave publishable, sem login (papel `anon`): nenhuma leitura ou escrita (Task 1).
- `update`/`delete` com filtro por id de outro usuário: 0 linhas afetadas, dados intactos (Task 1).
- Corpo com `usuarioId` explícito (próprio ou de outro): recusado por permissão de coluna (Task 1).
- Produção com dados nas tabelas da v1: a migração base apaga tudo — parar antes (Task 2, pré-condição).
- Categoria com acento enviada pelo front (`'Saúde'`, `'Alimentação'`, `'Salário'`, `'Educação'`) aceita pelo `CHECK` (Task 1).

---

### Task 1: Esquema, migração e testes das políticas (feature `banco-supabase`)

**Files:**
- Delete: `src/`, `test/`, `prisma/`, `prisma.config.ts`, `nest-cli.json`, `tsconfig.json`, `tsconfig.build.json`,
  `vitest.config.e2e.ts`, `.oxlintrc.json`
- Create: `supabase/config.toml` (via `supabase init`), `supabase/migrations/20261203120000_inicial.sql`,
  `test/supabase-shim.sql`, `test/banco.ts`, `test/politicas.test.ts`
- Modify: `package.json`, `vitest.config.ts`, `.env.example`, `README.md`, `CLAUDE.md`

**Interfaces:**
- Produces (só para os testes): `criarBanco(): Promise<PGlite>` — PGlite novo com o shim e todas as migrações de
  `supabase/migrations` aplicadas em ordem de nome; `comoUsuario<T>(db: PGlite, sub: string | null, sql: string,
  params?: unknown[]): Promise<T[]>` — roda numa transação com `set local role authenticated` e
  `request.jwt.claims = {"sub": sub}` (com `sub = null`: `set local role anon`, sem claims);
  `criarUsuario(db: PGlite): Promise<string>` — insere em `auth.users` e devolve o uuid.

- [ ] **Step 1:** `git flow feature start banco-supabase`. Apagar os arquivos da lista Delete. `package.json`: manter
  `name`, `private`, `type: module`; scripts só `"test": "vitest run"`; devDependencies exatamente as das Global
  Constraints (`npm i -D --save-exact supabase@3.5.0 @electric-sql/pglite@0.6.1` e `vitest@^5.1.1`).
  `npx supabase init` (aceitar padrões; se perguntar sobre VS Code/IntelliJ, responder não). `vitest.config.ts`:
  `include: ['test/**/*.test.ts']`. Commit `chore: remove a API Nest e prepara o repo do banco`.

- [ ] **Step 2: Shim** — `test/supabase-shim.sql`: `create schema auth`; `auth.users (id uuid primary key)`;
  `auth.uid()` = `nullif(current_setting('request.jwt.claims', true)::json ->> 'sub', '')::uuid` (`language sql stable`);
  papéis `anon` e `authenticated` (`nologin`); `grant usage on schema public, auth` e `execute on auth.uid()` para os dois.

- [ ] **Step 3: Testes (falhando)** — `test/politicas.test.ts`, um `criarBanco()` por `describe`, usuários A e B via
  `criarUsuario`. `L` = `{tipo:'DESPESA', descricao:'Supermercado', categoria:'Alimentação', valorCentavos:41230, data:'2026-11-23'}`.
  - `anon`: `select`, `insert`, `update`, `delete` em `"Lancamento"` → rejeitam com `permission denied`.
  - A insere `L` sem `usuarioId` → `select "usuarioId"` devolve o id de A.
  - A insere com `"usuarioId"` = B, e também = A → `permission denied` nos dois.
  - B: `select` não vê a linha de A; `update ... set "valorCentavos" = 1 where id = <de A>` e `delete ... where id = <de A>`
    → 0 linhas (`returning id` vazio); A ainda lê `valorCentavos` = 41230.
  - A: `update set "usuarioId" = <B>` → `permission denied`; `update set "valorCentavos" = 50000` → 1 linha, valor 50000.
  - Constraints → erro citando o nome: `categoria_do_tipo` (RECEITA + Moradia), `valor_faixa` (0 e 2000000001),
    `data_faixa` (`0026-11-23`), `descricao_tamanho` (`'   '`).
  - Acentos: insert com cada categoria acentuada (`Salário`/RECEITA, `Alimentação`, `Saúde`, `Educação`/DESPESA) → ok.
  - `delete from auth.users where id = <A>` (como superusuário) → `select count(*) from "Lancamento"` não tem mais as de A.

- [ ] **Step 4:** `npm test` → FAIL (migração ainda não existe / tabela inexistente).

- [ ] **Step 5: Migração** — `supabase/migrations/20261203120000_inicial.sql` com o SQL **exato** da spec ("Esquema
  (exato)"), incluindo os `drop ... if exists` iniciais. `test/banco.ts` conforme Interfaces.

- [ ] **Step 6:** `npm test` → todos PASS. Commit `feat: esquema do Supabase com RLS e testes das políticas`.

- [ ] **Step 7: Docs** — `.env.example` = `DATABASE_URL=postgresql://postgres.<ref>:<senha>@aws-<n>-sa-east-1.pooler.supabase.com:5432/postgres`.
  `README.md` e `CLAUDE.md` reescritos para o repo do banco: o que contém, `nvm use`, `npm test` (PGlite, sem banco
  local), como criar migração (`npx supabase migration new <nome>`), como aplicar
  (`npx supabase db push --dry-run --remote="$URL"` e depois sem `--dry-run`, com `--yes`), onde ficam as conexões
  (`.env.supabase`, `.env.supabase-dev`), regra de nunca aplicar em produção sem passar antes pelo dev, git flow.
  Commit `docs: README e CLAUDE.md do repo do banco`; PR `[FEATURE] - Banco no Supabase com RLS`.

---

### Task 2: Aplicar no Supabase dev e em produção

Pré-requisitos do usuário (sem eles, parar e pedir):
- projeto `controle-financas-dev` criado (região São Paulo) e `.env.supabase-dev` com a URL (session pooler ou conexão direta);
- **nos dois projetos**, no painel: Authentication → Confirm email **desligado**, senha mínima **8**; Data API **ligada**
  com o schema `public` exposto (o front precisa dela; a proteção é o RLS desta migração).

- [ ] **Step 1: Dev** — com `URL` do `.env.supabase-dev`: `npx supabase db push --dry-run --yes --remote="$URL"` mostra
  só `20261203120000_inicial`; depois sem `--dry-run`. Se a CLI exigir Docker ou login, aplicar com
  `psql "$URL" -v ON_ERROR_STOP=1 -f supabase/migrations/20261203120000_inicial.sql` e registrar o desvio.

- [ ] **Step 2: Conferir dev (só leitura)** — via `psql`:
  - `pg_tables`: só `Lancamento` em `public`, `rowsecurity = true`;
  - `pg_policies`: as 4 políticas `lancamento_*`;
  - `information_schema.role_table_grants` para `anon`: nenhuma linha; para `authenticated`: `SELECT` e `DELETE`;
  - `information_schema.column_privileges` para `authenticated`: `INSERT` e `UPDATE` só em
    `tipo, descricao, categoria, valorCentavos, data`.

- [ ] **Step 3: Pré-condição de produção** — com o `.env.supabase`: `select count(*) from "Usuario"` e
  `select count(*) from "Lancamento"` (tabelas da v1). **Qualquer valor diferente de 0: parar e perguntar ao usuário.**

- [ ] **Step 4: Produção** — mesmo procedimento dos Steps 1 e 2 com a URL do `.env.supabase`.

- [ ] **Step 5:** Registrar no PR da Task 1 (comentário) o resultado das conferências de dev e produção; merge do PR.

---

### Task 3: Release 2.0.0

Versão maior: a API HTTP deixa de existir.

- [ ] **Step 1:** `git checkout develop && git pull && git flow release start 2.0.0`;
  `npm version 2.0.0 --no-git-tag-version`; commit `chore: versão 2.0.0`; `npm test` verde.
- [ ] **Step 2:** fechar com a skill `fechar-hotfix` (`--type release --name 2.0.0`): `plan` → `finish` → `push`.
  Conferir a tag `v2.0.0` no GitHub.
