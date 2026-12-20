# Handoff — Slice 000 — Walking skeleton

- **Concluído em:** 20/12/2026, depois de 3 rodadas de QA ([qa.md](qa.md)) aplicadas de forma retroativa pelo ADR-0013.
- **Commits/PR:** [#1](https://github.com/mpinheiro19/gym-vol-tracker/pull/1) (branch `slice/000-walking-skeleton`)

## Entregue

- **Postgres 17.12** no `docker-compose.yml` (porta configurável via `POSTGRES_PORT`), com healthcheck.
- **Backend** (`backend/`, pacote `gymvol`, layout `src/`):
  - `GET /health`: `200 {"status":"ok","database":"ok"}` ou `503 {"status":"degraded","database":"unavailable"}`;
  - configuração por pydantic-settings, lendo o `.env` da raiz;
  - engine lazy, que não conecta ao ser criada;
  - Alembic com migration baseline `0001` vazia;
  - script `gymvol-export-openapi`.
- **Contrato:** `packages/api-client` com `openapi.json` e `src/schema.d.ts` gerados e commitados. `createApiClient(baseUrl)` usa o `openapi-fetch`, e há o tipo `HealthResponse`.
- **Mobile:** `apps/mobile` (Expo SDK 58, `blank-typescript`) com uma tela que chama `/health` pelo cliente gerado. Os estados são `loading`, `ok`, `degraded` e `error`, com timeout de 5 s e botão "Tentar novamente".
- **Ferramentas:** `Makefile` na raiz (`install`, `db-up`, `db-down`, `migrate`, `api`, `mobile`, `gen-client`, `check-client`, `lint`, `test`, `format`).
- **CI:**
  - `.github/workflows/backend.yml`: ruff e pytest contra o service Postgres;
  - `.github/workflows/js.yml`: typecheck, `expo lint`, prettier e `make check-client`.

## Critérios de aceite

- [x] **Clone limpo + README → `200`:** verificado seguindo só o README num clone novo (`make install`, `db-up`, `migrate`, `lint`, `test`, `check-client`, `api` e `curl`). A única adaptação foi a porta 5433 no `.env`, para não colidir com o Postgres de dev já rodando.
- [x] **Postgres parado → `503`:** verificado com `make db-down`, com resposta em ~0,01 s, e voltou a `200` com `make db-up`. Também está coberto por `test_health_degraded_when_database_unreachable`.
- [x] **App no Android mostra "API: ok · Banco: ok" e um erro legível com a API parada:** verificado pelo dono em 20/12/2026 num **aparelho Android físico com Expo Go** (mesma rede Wi-Fi, `EXPO_PUBLIC_API_URL=http://<IP-da-LAN>:8000`), em vez do emulador, que não está instalado na máquina de desenvolvimento. Os três estados apareceram corretamente: ok, degraded (com `make db-down`) e erro com a API parada. Antes disso, o `expo export --platform android` já tinha gerado o bundle sem erros.
- [x] **CI falha com cliente desatualizado:** o [PR #2](https://github.com/mpinheiro19/gym-vol-tracker/pull/2) (descartável, fechado sem merge) adicionou um campo ao `HealthResponse` sem regenerar o cliente. O job `js` falhou só na etapa "Generated API client is up to date", com o diff do `openapi.json` e do `schema.d.ts` ([run 50580079128](https://github.com/mpinheiro19/gym-vol-tracker/actions/runs/50580079128)). Os testes do backend também falharam, porque comparam o corpo exato do `/health`.
- [x] **`make lint` e `make test` no CI:** jobs `backend/test` ([run 50580075216](https://github.com/mpinheiro19/gym-vol-tracker/actions/runs/50580075216)) e `js/check` ([run 50580075060](https://github.com/mpinheiro19/gym-vol-tracker/actions/runs/50580075060)) verdes no PR #1.
- [x] **pytest contra Postgres real cobrindo `/health`:** 4 testes (`200`, `503`, migrations up/down e export sem banco).
- [x] **DoD do ADR-0012:** README, `CLAUDE.md` (comandos), `STATUS.md` e este handoff.

## Desvios do plano

- **Os testes usam um banco separado (`<db>_test`)**, criado automaticamente pelo `conftest.py`. O plano rodava os testes no banco de `DATABASE_URL`, mas o `test_migrations` faz `downgrade base`, o que apagaria dados locais a partir do slice 001.
- **`httpx2` no lugar de `httpx`** como dependência de teste. O Starlette depreciou o `httpx` para o `TestClient` e emitia um aviso.
- **Node 24.24.0 no lugar do 22**, decidido na aprovação do plano. Spec e plan atualizados.
- **Template de migration do Alembic** (`script.py.mako`) modernizado para passar no ruff (`collections.abc`, `X | Y`). `F401` é ignorado em `alembic/versions/`, porque o template sempre importa `op` e `sa`.
- **`[tool.ruff] src = ["src"]`**, para o isort reconhecer `gymvol` como first-party.
- **Arquivos extras do template do Expo:**
  - o `AGENTS.md` **foi mantido**: é orientação do Expo sobre versões e comandos;
  - o `.claude/settings.json` (que ativaria o plugin `expo@claude-plugins-official`) e o `LICENSE` (MIT da Expo) **foram removidos**.
- **`astral-sh/setup-uv@v10.4.2`** em vez de `@v10`: o projeto não publica a tag de versão principal. A primeira execução do CI falhou por isso. Fixe sempre a versão completa dessa action.
- **`pnpm.peerDependencyRules`** no `package.json` da raiz permite `typescript@6` para o `openapi-typescript`, que declara `^5`. A geração funciona com a 6.
- **Mitigação do Metro (`node-linker=hoisted`):** **não foi necessária**. O bundle Android resolve o workspace com o linker isolado padrão do pnpm.

## Dívidas técnicas criadas

Também registradas no `specs/STATUS.md`:

- **O JS não tem framework de testes.** A lógica pura do app (`toHealthState`) só foi validada por typecheck e scripts ad hoc com respostas HTTP reais (ver `qa.md`). Adicionar até o slice 004.
- **Um `2xx` com corpo não-JSON aparece como erro de rede, não como erro HTTP** (QA rodada 3, achado 1). Corrigir junto com o framework de testes.
- **`openapi-typescript` com `typescript@6` fora do range de peer declarado.** Revisar quando sair uma versão do `openapi-typescript` que declare suporte à 6.

## Para o próximo slice

- **`/health` é público.** O ADR-0011 exige token em todas as rotas, exceto login e refresh. O slice 001 precisa decidir, por um novo ADR, se o `/health` é uma exceção explícita.
- **Banco de testes:** use as fixtures `test_engine` / `db_client` do `conftest.py`. Endpoints com banco devem receber a engine por `Depends(get_engine)`, para o override funcionar.
- **Migrations:** `cd backend && uv run alembic revision --autogenerate -m "..."`. Os modelos precisam herdar de `gymvol.db.Base`, e o módulo deles precisa ser importado no `alembic/env.py` para o autogenerate enxergá-los.
- **Contrato:** depois de mudar a API, rode `make gen-client` e commite `packages/api-client/`. Use `operation_id` explícito nas rotas para estabilizar os nomes no cliente.
- **Mobile:**
  - dependências com `pnpm expo install` dentro de `apps/mobile`;
  - ainda não há navegação. O `AGENTS.md` do Expo recomenda o Expo Router (`src/app/`), mas isso ainda não foi decidido; fica para o primeiro slice com mais de uma tela;
  - o TanStack Query ainda não foi adicionado. Entra quando houver dados para cachear (ADR-0010).
- **Fluxo de dev no Android:** o dono usa um **celular físico com Expo Go**, não o emulador (a máquina tem 5,6 GB de RAM, apertado para emulador). O `apps/mobile/.env` aponta para o IP da máquina na LAN. Se o `ufw` estiver ativo, as portas 8000 (API) e 8081 (Metro) precisam estar liberadas para a rede local. Se o IP mudar, atualize o `.env` e reinicie o `make mobile`.
- **Ambiente:** pnpm via `corepack enable` (no Linux sem sudo: `corepack enable --install-directory ~/.local/bin`). O uv precisa ser ≥ 0.14.

## Checklist do DoD (ADR-0012 + ADR-0013)

- [x] QA aprovado, sem bloqueantes abertos ([qa.md](qa.md)). Foram 3 rodadas, e a última aprovou com ressalvas. _Aplicação retroativa: o ADR-0013 foi adotado depois da implementação deste slice._
- [x] Critérios de aceite verificados
- [x] Testes e lint passando (local + CI)
- [x] `specs/STATUS.md` atualizado
- [x] `README.md` atualizado
- [x] ADRs novos para decisões de arquitetura: nenhuma decisão de arquitetura nova (as decisões locais estão listadas acima)
- [x] PRD atualizado: requisitos não mudaram
