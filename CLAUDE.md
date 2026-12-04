# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Repo do **banco** do Controle de Finanças (projeto pessoal): migrações SQL do Supabase e testes das políticas. Não há
servidor de aplicação: o site ([controle-financas-frontend](https://github.com/gsubp/controle-financas-frontend)) é
estático e o navegador acessa o Supabase direto (Auth + Data API) com a chave publishable. A v1 (API Nest + Prisma) está
na tag `v1.0.1`. Design: `docs/superpowers/specs/2026-12-03-supabase-estatico-design.md`; plano:
`docs/superpowers/plans/2026-12-03-banco-supabase.md`.

## Comandos

Node **22.12** (`.nvmrc`): rode `nvm use` antes de `npm`/`npx`.

```bash
npm test                                                     # políticas, num Postgres em processo (PGlite)
npx vitest run test/politicas.test.ts -t "anon"              # um teste
npx supabase migration new <nome>
npx supabase db push --dry-run --yes --remote="$DATABASE_URL"
npx supabase db push --yes --remote="$DATABASE_URL"
```

A conexão fica fora do git: `.env.supabase` (produção) com `DATABASE_URL=`. **Não há projeto de dev** (a conta grátis
tem 2 projetos e o outro é do lista-compras): toda migração passa por `npm test` (PGlite) → `--dry-run` → produção, e
nunca com comando destrutivo sem conferir os dados. Conferência no navegador só com contas de teste `@teste.dev`,
apagadas no fim.

## Modelo de segurança (o que atravessa arquivos)

- A chave publishable é pública. A proteção é: `revoke` de tudo para `anon`; `authenticated` com `select`/`delete` na
  tabela e `insert`/`update` **só nas colunas** editáveis; RLS com `"usuarioId" = (select auth.uid())` nas quatro
  operações. `usuarioId` vem de `default auth.uid()` — nunca é enviado pelo cliente.
- Funções chamadas pela Data API (`rpc`, ex.: `saldo_antes`) são `security invoker` (o RLS vale dentro delas), com
  `set search_path = ''` e nomes qualificados; `execute` é revogado de `public` e `anon` (o Postgres dá a `public` por
  padrão) e concedido só a `authenticated`.
- As regras de validação são `CHECK` com nome (`categoria_do_tipo`, `valor_faixa`, `data_faixa`, `descricao_tamanho`);
  o front traduz esses nomes em mensagens, então renomear uma constraint quebra a mensagem lá.
- Nomes de tabela/colunas em camelCase entre aspas (herdados da v1) e categorias com acento: o front usa os mesmos
  textos; o arquivo SQL fica em UTF-8 NFC.
- Toda tabela nova em `public` precisa de `grant` explícito para a Data API enxergar (regra do Supabase desde
  2026-10-30) **e** de RLS antes de qualquer `grant`.
- `test/supabase-shim.sql` só existe nos testes; no Supabase real esses objetos já existem. `test/banco.ts` aplica o
  shim e as migrações em ordem; `comoUsuario()` imita a Data API (`set local role` + `request.jwt.claims`).

## Backup

O dump noturno de produção roda no repo privado `gsubp/controle-financas-backup` (workflow, secret e restauração
lá). Este repo é público: dump nunca vem para cá. Migração que muda o esquema não exige nada no backup.

## Versionamento

Git flow (`main` = produção, `develop` = integração, prefixos `feature/`, `bugfix/`, `release/`, `hotfix/`, tags `v*`).
Cada mudança num branch do git flow com PR para `develop` (hotfix: para `main`) via `gh`, descrição em português
(O que foi feito / Por quê / Como testar). Commits em português `tipo: descrição`. Remote via SSH.
