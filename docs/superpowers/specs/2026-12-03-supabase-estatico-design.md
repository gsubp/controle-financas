# Controle de Finanças só com planos grátis — design

Data: 2026-12-03 · Repositórios: `gsubp/controle-financas` (passa a ser o repo do **banco**) e
`gsubp/controle-financas-frontend` (web). Substitui a arquitetura da v1
(`docs/superpowers/specs/2026-11-24-controle-financas-design.md`) no que diz respeito a hospedagem, login e acesso a dados.
Telas aprovadas: https://claude.ai/artifact/15s8x8yUzXroth3xreTW4k

## Intenção e por quê

O usuário quer o app no ar **sem VPS e só com planos grátis** (nada pago, nem domínio). A ordem combinada para o
deploy era: Supabase → API num Worker → front num Worker → deploy pelo GitHub Actions → backup no R2 → UptimeRobot →
Sentry → PostHog → Resend. O passo 1 (projeto Supabase criado, migrações da v1 aplicadas, Data API desligada, RLS ligado
e permissões de `anon`/`authenticated` retiradas) está feito.

Um spike do passo 2 (2026-12-03) mostrou que o plano grátis dos Workers (10 ms de CPU por requisição) não comporta a v1:

| Medição (CPU, mesmo V8 do Worker) | Resultado |
|-|-|
| Bundle da API Nest + Prisma | 1,99 MB gzip — cabe nos 3 MB |
| Client Prisma novo por requisição (obrigatório no Worker: conexões não cruzam requisições) | ~27 ms |
| Rota Nest com client aberto | 6–11 ms |
| Login (scrypt) | 45–53 ms só o hash |
| Next renderizando no servidor: dashboard / lista / formulário / login | 45 / 37 / 25 / 7 ms |
| Verificar um token ES256 (formato do Supabase Auth) | 0,5 ms |

O usuário escolheu a **abordagem A**: front estático na Cloudflare falando direto com o Supabase (Auth + Postgres
protegido por RLS), aposentando a API Nest.

## Metas

- Todas as funções da v1 continuam: cadastro, login, sair, lançamentos (criar, editar, excluir, lista do mês com filtros),
  dashboard do mês (cartões, gráfico de 6 meses, despesas por categoria, últimos lançamentos), navegação entre meses,
  visual do canvas, telas em 390 px.
- Nenhum código do app roda em servidor: o site é arquivo estático; o navegador fala com o Supabase.
- Isolamento por usuário garantido **no banco** (RLS + permissões por coluna + constraints), não no cliente.
- Cabe nos planos grátis com folga para uso pessoal.

## Não-metas (desta etapa)

E-mail de confirmação e recuperação de senha (exigiriam SMTP próprio com domínio próprio, pago); migrar dados locais da
v1 (o Supabase de produção está vazio); deploy automático pelo GitHub Actions, backup no R2, UptimeRobot, Sentry,
PostHog e Resend (passos seguintes, cada um com seu design/plano); cabeçalhos CSP; modo offline.

## Anti-metas

- Um usuário lê, altera, apaga ou cria lançamento em nome de outro — por qualquer caminho, inclusive chamando a Data
  API direto com a chave pública.
- A chave secreta do Supabase (`sb_secret_...`) em qualquer arquivo do front ou no repo.
- Testes ou desenvolvimento gravando dados no Supabase de produção.
- Regressão visual ou funcional em relação à v1.
- Voltar a ter código do app rodando em Worker/servidor (o limite de CPU volta a valer).

## Restrições

- Só planos grátis: Supabase Free (2 projetos ativos, 0,5 GB de banco, 50 mil usuários/mês, pausa após 1 semana sem
  atividade no banco), Cloudflare Workers Free (arquivos estáticos não executam código no Worker: sem cobrança, sem
  limite de requisições e sem limite de CPU).
- E-mail do Supabase Auth sem SMTP próprio: só envia para membros da equipe do projeto, 2 por hora.
- Next 16 em exportação estática não suporta: rotas dinâmicas sem `generateStaticParams`, `cookies()`, `proxy.ts`,
  Server Actions, otimização de imagem padrão.
- Desde 2026-10-30, tabelas do `public` não ficam acessíveis pela Data API sem `GRANT` explícito.
- Sem Docker na máquina do usuário. Node 22.12 (`.nvmrc`). Git flow como na v1.

## Abordagens consideradas

| | Abordagem | Troca | Decisão |
|-|-|-|-|
| A | Front estático (Cloudflare) + Supabase Auth + Postgres com RLS acessado pelo navegador | Reescreve login e acesso a dados do front; o navegador passa a falar com o banco (protegido por RLS); zero CPU de servidor | **Escolhida pelo usuário** |
| B | Manter Nest + Next como estão num host Node grátis (fora dos Workers) | Nenhuma reescrita; instância grátis "dorme" e demora a acordar; foge do "site num Worker" pedido | Descartada |
| — | Workers pago (CPU maior) | Resolveria a v1 como está | Fora: o usuário não aceita nada pago |

## Arquitetura

```
Navegador ── arquivos estáticos ──► Cloudflare (Workers static assets, sem código no Worker)
    │
    └─ supabase-js (chave publishable + JWT do usuário) ──► Supabase
                                                            ├─ Auth (e-mail e senha)
                                                            └─ Data API (PostgREST) ──► Postgres: "Lancamento" com RLS
```

A segurança passa a estar inteira no banco: a chave publishable é pública por definição; quem não está logado não tem
permissão nenhuma; quem está logado só alcança as próprias linhas.

## Banco — repositório `controle-financas`

O repo deixa de ser a API. O código Nest, o Prisma e os testes e2e da v1 saem (a tag `v1.0.1` e o histórico preservam a
v1). O repo passa a conter as migrações SQL, os testes das políticas e, nos passos seguintes, o backup.

### Migrações

- Ferramenta: **Supabase CLI** (versão fixada, via `npx`), migrações em `supabase/migrations/*.sql`, aplicadas com
  `supabase db push --yes --remote="<url>"` (o construtor confirma que funciona sem Docker; se não funcionar, aplica os
  arquivos em ordem com `psql` e registra o que fez). A CLI controla o que já foi aplicado em
  `supabase_migrations.schema_migrations`.
- **Migração base** (primeira do novo esquema) remove os objetos da v1 e cria o novo. **Pré-condição, checada antes de
  aplicar em produção:** `select count(*) from "Usuario"` e `from "Lancamento"` = 0 no projeto de produção. Se houver
  linhas, parar e perguntar.

### Esquema (exato)

```sql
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
```

Decisões embutidas (do construtor/assistente, não do usuário):
- Nomes de tabela e colunas da v1 mantidos (camelCase entre aspas) para o front não precisar de mapeamento.
- A tabela `Usuario` deixa de existir: a conta é o `auth.users` do Supabase; o **nome** vai em `user_metadata.nome`
  (gravado no cadastro).
- `atualizadoEm` sai (nada o lia). `usuarioId` só pode vir do token (`default auth.uid()` + insert/update sem essa
  coluna nas permissões): não há como gravar em nome de outro nem mover um lançamento.
- As regras de validação da v1 (valor, data 1900–2099, descrição, categoria por tipo) viram `CHECK` no banco — a fonte
  de verdade. O front valida antes de enviar para dar mensagens boas; o banco é a garantia.
- A Data API, desligada no passo 1, é **religada** pelo usuário no painel (expondo só `public`), porque o navegador
  passa a usá-la. A proteção é o `revoke`/`grant` + RLS acima.

### Testes das políticas (sem Docker)

Rodam no Postgres local da máquina do usuário, num banco próprio (`controle_financas_rls_test`), com um **shim** que
imita o que o Supabase fornece: schema `auth` com `auth.users (id uuid primary key)`, `auth.uid()` lendo
`current_setting('request.jwt.claims', true)::json ->> 'sub'`, e os papéis `anon` e `authenticated` (nologin). O shim só
existe nos testes. Cada teste: `set local role authenticated` + `set_config('request.jwt.claims', '{"sub":"<uuid>"}', true)`.
Vitest + `pg`. Casos obrigatórios:

- `anon` não lê, não insere, não altera, não apaga (erro de permissão).
- A insere sem informar `usuarioId` → a linha fica com o id de A.
- A tenta inserir com `usuarioId` de B → erro de permissão (coluna não concedida).
- B não vê as linhas de A; `update`/`delete` de B nas linhas de A afetam 0 linhas; A ainda lê as suas intactas.
- A tenta `update "usuarioId"` → erro de permissão.
- Constraints: categoria de outro tipo, valor 0, valor 2000000001, data `0026-11-23`, descrição só com espaços → violação.
- A altera o valor do próprio lançamento → ok. Apagar o usuário em `auth.users` apaga os lançamentos dele.

### Ambientes

- **Produção:** o projeto Supabase já criado. Migrações de produção saem da máquina do usuário com a conexão do
  `.env.supabase` (deixado pelo passo 1, conexão direta via IPv6, fora do git).
- **Desenvolvimento:** um **segundo projeto Supabase grátis** (`controle-financas-dev`), criado pelo usuário, para
  `next dev` e verificação manual. O front nunca aponta para produção fora do build de produção.
- **Testes de política:** Postgres local + shim (acima).

### Configurações do Supabase Auth (feitas pelo usuário no painel, nos dois projetos)

- **Confirm email: desligado** — sem SMTP próprio os e-mails só chegariam à equipe do projeto. Igual à v1 (sem
  confirmação). Consequência aceita: alguém pode se cadastrar com um e-mail que não é dele; não há recuperação de senha.
- **Senha mínima: 8 caracteres** (igual à v1).
- **Data API ligada**, schema exposto: `public`.

## Front — repositório `controle-financas-frontend`

- `next.config.ts`: `output: 'export'`, `trailingSlash: true`, imagens sem otimização (o app não usa `next/image`).
- **Sai:** `src/proxy.ts`, `src/app/sair/route.ts`, `src/lib/api.ts`, `src/lib/sessao.ts`, as Server Actions
  (`(auth)/actions.ts`, `(app)/lancamentos/actions.ts`) e o `EstadoForm` como contrato de action.
- **Entra:**
  - `src/lib/supabase.ts`: um client `supabase-js` v2 com `NEXT_PUBLIC_SUPABASE_URL` e
    `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (sessão guardada pelo próprio supabase-js no navegador, renovação automática).
  - `src/lib/dados.ts`: `listarLancamentos(mes)`, `buscarLancamento(id)`, `salvarLancamento(dados, id?)`,
    `excluirLancamento(id)`, `carregarResumo(mes)`. Nenhuma função envia `usuarioId`.
  - `src/lib/resumo.ts`: a função pura `montarResumo` da API, portada com os mesmos testes (números do canvas, mês
    vazio, saldo anterior negativo, virada de ano, fora da janela), adaptada a `data`/`criadoEm` como string.
    `carregarResumo` busca os lançamentos da janela de 6 meses (`data >= dia 1 de mes-5` e `< dia 1 do mês seguinte`) e
    chama `montarResumo`.
- **Login, cadastro e sair:** `signInWithPassword`, `signUp` (com `options.data.nome`) e `signOut`. Erros do Auth
  traduzidos: credencial inválida → "E-mail ou senha inválidos"; e-mail já cadastrado → "E-mail já cadastrado"; senha
  curta → "A senha deve ter pelo menos 8 caracteres".
- **Proteção de rotas no navegador:** o layout `(app)` só renderiza com sessão; sem sessão (ou quando ela expira e não
  renova) vai para `/login`. `/login` e `/cadastro` com sessão vão para `/`. Isso é conveniência de navegação — a
  segurança é o RLS.
- **Telas:** as mesmas da v1, agora componentes de cliente que carregam os dados ao abrir e ao trocar `?mes=`, com
  estado de carregamento e mensagem de erro em português no lugar do conteúdo. A edição muda de
  `/lancamentos/[id]/editar` para **`/lancamentos/editar?id=<id>`** (exportação estática não comporta id dinâmico);
  id inexistente ou de outro usuário mostra "Lançamento não encontrado".
- **Coisas que congelariam no build estático** *(decisão do assistente)*: `hoje()` e `mesOuAtual` passam a ser
  calculados no navegador (hoje rodam no servidor e, num export estático, ficariam presos à data do build); componentes
  que usam `useSearchParams` ficam dentro de `<Suspense>`; o destaque de menu do `Cabecalho` é conferido com
  `trailingSlash: true`; `?id=` malformado também mostra "Lançamento não encontrado".
- **Limite de 1.000 linhas por requisição da Data API** *(decisão do assistente)*: `listarLancamentos` e
  `carregarResumo` paginam (`range`) até trazer tudo, para o resumo de 6 meses nunca sair cortado.
- **Erros do banco** (backstop, o formulário já valida antes): violação de `categoria_do_tipo`, `valor_faixa`,
  `data_faixa`, `descricao_tamanho` → as mesmas mensagens da v1; sem permissão → "Sessão expirada, entre de novo" e vai
  para `/login`.
- **Variáveis:** `.env.development.local` (projeto dev) e `.env.production.local` (produção), fora do git (`.env*`
  já ignorado). Só a URL e a chave publishable; a chave secreta nunca entra no front.
- **Publicação (primeiro deploy, manual):** `wrangler.jsonc` só com assets (`"assets": { "directory": "./out" }`, sem
  `main`), `npm run build` e `npx wrangler deploy` → `https://<nome>.<conta>.workers.dev`. O `wrangler login` é feito
  pelo usuário. Deploy automático fica para o passo do GitHub Actions. A conferência depois do deploy é **só de
  leitura** (páginas abrem, rotas e redirecionamentos funcionam, login errado mostra "E-mail ou senha inválidos"); o
  primeiro dado gravado em produção é o cadastro do próprio usuário *(decisão do assistente)*.

## O que continua igual

Visual e tokens, `formato.ts`, `grafico.ts` e seus testes, comportamento de filtros, `?mes=` com faixa 1900–2099,
mensagens em português, git flow, Node 22.12.

## Limites grátis depois da mudança

Cloudflare: o site é só estático (sem limite de requisições nem de CPU). Supabase Free: 0,5 GB de banco, 5 GB de
tráfego/mês, 50 mil usuários/mês — folga enorme para uso pessoal. O limite que ainda pode ser atingido primeiro é a
**pausa por inatividade** (1 semana sem atividade no banco): resolvida no passo do backup noturno, que toca o banco todo
dia; até lá, abrir o app pelo menos uma vez por semana.

## Passos manuais do usuário (painel / conta)

1. Criar o projeto Supabase `controle-financas-dev` (região São Paulo) e passar a URL de conexão (session pooler) e a
   chave publishable. Ele ocupa a segunda vaga de projeto ativo do plano grátis; se a conta já tiver outro projeto
   ativo, o Supabase recusa a criação e decidimos ali.
2. Nos dois projetos: Confirm email desligado, senha mínima 8, Data API ligada.
3. Passar a chave publishable de produção (para o `.env.production.local`).
4. `npx wrangler login` na primeira publicação.

## Deixado para quem constrói

Versões exatas (supabase-js 2.x, Supabase CLI), organização interna dos componentes e do shim de teste, texto dos
estados de carregamento e de erro, ordem dos commits, ajustes de layout que a troca para componentes de cliente exigir
sem mudar o visual.
