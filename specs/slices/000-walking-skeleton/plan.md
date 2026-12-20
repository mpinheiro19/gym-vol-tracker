# Plano — Slice 000 — Walking skeleton

- **Spec:** [spec.md](spec.md)
- **Aprovação do plano:** aprovado em 20/12/2026 (com Node 24 LTS no lugar do 22)

## Abordagem

A cadeia é montada de trás para frente, e cada elo é verificado antes do próximo: Postgres no compose → API com `/health` testada contra o banco real → `openapi.json` exportado → cliente TS gerado → tela Expo que consome o cliente → CI que repete tudo isso e barra cliente desatualizado.

Escolhas que não estão nos ADRs nem na spec, com o tradeoff:

- **O contrato fica commitado em dois arquivos:** `packages/api-client/openapi.json` e `packages/api-client/src/schema.d.ts`. A checagem do CI é "exportar + gerar + `git diff --exit-code`" (ADR-0009). Commitar o `openapi.json` custa um arquivo a mais, mas deixa a mudança de contrato visível no diff do PR, separada do TS gerado.
- **Exportar o OpenAPI não precisa de banco.** A engine do SQLAlchemy é criada sem conectar (o SQLAlchemy só conecta no primeiro uso), e o export chama `app.openapi()`. Assim o job JS do CI precisa só de uv, sem o service do Postgres.
- **O `/health` declara as respostas `200` e `503` com o mesmo modelo** (`HealthResponse`, com `Literal`s). O cliente gerado tipa o corpo do `503`, e o app mostra "degradado" em vez de um erro genérico.
- **O teste do `503` usa um banco inalcançável, não um mock.** A dependência `get_engine` é sobrescrita por uma engine apontando para `127.0.0.1:1`, com `connect_timeout=1`. O caso `200` usa o Postgres real. Isso cumpre "pytest contra Postgres real" sem parar o container no meio da suíte.
- **O pacote `api-client` não tem build.** O `package.json` aponta para `src/index.ts`, e o Metro e o `tsc` do app consomem o TS direto. Para um consumidor só, um passo de build seria configuração sem ganho. Quando a web entrar, isso pode ser revisto.
- **Layout do backend:** layout `src/` com o pacote `gymvol` (`backend/src/gymvol/`). O pytest importa o pacote instalado, e não o diretório corrente, o que evita imports que funcionam por acaso.
- **Configuração:** `pydantic-settings` lê variáveis de ambiente e o `.env` da raiz do repo (caminho resolvido a partir do arquivo, não do cwd). Os defaults batem com o compose, então `make api` funciona mesmo sem `.env`.
- **App Expo:** template `blank-typescript` do SDK 58, rodando no **Expo Go** (sem dev build e sem `expo prebuild`). O Expo Go aceita HTTP em claro, o que basta para o `http://10.0.2.2:8000` local. O APK de verdade fica no slice 009.
- **Variáveis do Expo:** o Expo CLI só carrega o `.env` da pasta do app. Por isso existem dois exemplos: `.env.example` na raiz (backend e compose) e `apps/mobile/.env.example` (`EXPO_PUBLIC_API_URL`).

## Versões fixadas

Verificadas em 20/12/2026 (`npm view`, PyPI, Docker Hub, python.org, nodejs.org e GitHub Releases). As versões exatas das dependências transitivas ficam no `uv.lock` e no `pnpm-lock.yaml`. As diretas usam o range abaixo.

| Item | Versão | Onde fica fixada | Observação |
|---|---|---|---|
| Python | 3.13.18 | `backend/.python-version` (`3.13`), `requires-python = ">=3.13,<3.14"` | A spec pede 3.13. A 3.14.11 existe, mas não foi adotada. |
| uv | 0.14.0 | `astral-sh/setup-uv` no CI, `[tool.uv] required-version = ">=0.14"` | O uv local está em 0.8.15 e precisa de `uv self update`. |
| fastapi | 0.168.3 | `pyproject.toml` (`>=0.168.3`) | |
| uvicorn[standard] | 0.58.0 | idem | servidor de dev com `--reload` |
| pydantic | 2.14.4 | transitiva da FastAPI | |
| pydantic-settings | 2.16.4 | `pyproject.toml` | |
| sqlalchemy | 2.1.10 | `pyproject.toml` | |
| psycopg[binary] | 3.3.10 | `pyproject.toml` | |
| alembic | 1.20.1 | `pyproject.toml` | |
| ruff | 0.17.8 | grupo `dev` | |
| pytest | 9.2.0 | grupo `dev` | |
| httpx | 0.29.0 | grupo `dev` | exigida pelo `TestClient` |
| PostgreSQL | 17.12 | imagem `postgres:17.12` no compose e no service do CI | A 18 existe; a spec pede 17. |
| Node | 24.24.0 (LTS) | `.nvmrc`, `engines.node` (`>=24.3 <25`) | Escolhido na aprovação no lugar do 22, que sai de suporte em 30/04/2027. |
| pnpm | 10.34.10 | `packageManager` no `package.json` da raiz | A spec pede pnpm 10. O pnpm 12.30.1 é o `latest`. |
| Expo SDK | 58 (`expo ~58.1.4`) | `apps/mobile/package.json` | template `expo-template-blank-typescript@58.0.40` |
| react-native | 0.88.2 | idem | versão do SDK 58 (`bundledNativeModules.json`), não a `latest` (0.89.1) |
| react | 19.3.0 | idem | versão do SDK 58 |
| expo-status-bar | ~58.0.6 | idem | |
| typescript | ~6.0.3 | `apps/mobile` e `packages/api-client` | O `latest` é o 7.1.2, mas o template do SDK 58 usa o 6.0 e o `typescript-eslint` aceita `<6.1.0`. |
| @types/react | ~19.3.0 | idem | |
| eslint | 9.39.5 | `apps/mobile` | O `latest` é o 10.17.0, mas `eslint-plugin-react` e `eslint-plugin-import` (via `eslint-config-expo`) só aceitam até o 9. |
| eslint-config-expo | ~58.0.4 | `apps/mobile` | instalado por `expo lint` / `expo install` |
| prettier | 3.10.3 | raiz | |
| openapi-typescript | 7.13.0 | `packages/api-client` (dev) | |
| openapi-fetch | 0.17.0 | `packages/api-client` | |
| actions/checkout | v7 (7.0.1) | workflows | |
| actions/setup-node | v7 (7.2.0) | workflows | |
| astral-sh/setup-uv | v10.4.2 | workflows | O projeto não publica a tag `v10`; use a versão completa. |
| pnpm/action-setup | v6 (6.1.1) | workflows | lê o `packageManager` |

Regra para a implementação: instalar as dependências do app com `pnpm expo install <pkg>`, que respeita o SDK, e não com `pnpm add` puro. Se `expo install` escolher uma versão diferente da tabela, vale a do `expo install`, registrada no handoff.

## Tarefas

1. [ ] **Pré-requisitos e higiene da raiz**
   - `.nvmrc` (`24.24.0`), `package.json` da raiz (`private`, `packageManager: pnpm@10.34.10`, `engines`, scripts `lint`, `typecheck`, `format`, `format:check`, `gen-client`), `pnpm-workspace.yaml` (`apps/*`, `packages/*`).
   - `.prettierrc` mínimo e `.prettierignore` (`backend/`, `specs/`, `*.md`, `pnpm-lock.yaml`, `packages/api-client/src/schema.d.ts`, `packages/api-client/openapi.json`).
   - `.gitignore`: adicionar `node_modules/`, `.expo/`, `apps/mobile/android/`, `apps/mobile/ios/`, `*.tsbuildinfo` e `apps/mobile/.env`. **Ancorar** as regras `lib/` e `lib64/` do template Python (hoje elas ignoram qualquer pasta `lib/` do repo, inclusive no JS) a `/backend/`.
2. [ ] **Postgres local**
   - `docker-compose.yml` com o serviço `db` (`postgres:17.12`), volume nomeado, porta `${POSTGRES_PORT:-5432}` e healthcheck com `pg_isready`.
   - `.env.example` na raiz com `POSTGRES_USER/PASSWORD/DB/PORT` e `DATABASE_URL=postgresql+psycopg://gymvol:gymvol@localhost:5432/gymvol`.
3. [ ] **Projeto uv do backend**
   - `uv init --package` em `backend/` (pacote `gymvol`), `.python-version`, dependências e grupo `dev` da tabela.
   - `[tool.ruff]` (`target-version = "py313"`, `line-length = 100`, regras `E`, `F`, `I`, `UP`, `B`, `SIM`) e `[tool.pytest.ini_options]` (`testpaths = ["tests"]`).
   - Commitar o `uv.lock`.
4. [ ] **Configuração e engine**
   - `gymvol/config.py`: `Settings` (pydantic-settings) com `database_url` e `db_connect_timeout_s` (default 2), além de `get_settings()` com cache.
   - `gymvol/db.py`: `create_engine(..., pool_pre_ping=True, connect_args={"connect_timeout": ...})`, a dependência `get_engine()` e o `Base` (`DeclarativeBase`, vazio) para o Alembic.
5. [ ] **`GET /health`**
   - `gymvol/api/health.py`: `HealthResponse` com `status: Literal["ok", "degraded"]` e `database: Literal["ok", "unavailable"]`.
   - O handler roda `SELECT 1`. Se der certo, responde `200 {"status":"ok","database":"ok"}`. Se der `OperationalError` (ou outro `SQLAlchemyError`), responde `503 {"status":"degraded","database":"unavailable"}` e loga o erro, sem stack trace na resposta.
   - `responses={503: {"model": HealthResponse}}` e um `operation_id="getHealth"` fixo, para estabilizar os nomes no cliente gerado.
   - `gymvol/main.py`: `app = FastAPI(title="Gym Vol Tracker API", version="0.0.0")` e o router incluído.
6. [ ] **Alembic**
   - `alembic init` em `backend/alembic/`. O `env.py` lê a URL de `get_settings()` e usa `target_metadata = Base.metadata`.
   - Migration baseline vazia (`revision = "0001"`, `down_revision = None`).
   - `file_template` com data no `alembic.ini`.
7. [ ] **Export do OpenAPI**
   - `gymvol/openapi_export.py` com `main()` registrado em `[project.scripts]` como `gymvol-export-openapi`. Ele escreve `json.dumps(app.openapi(), indent=2, ensure_ascii=False) + "\n"` no caminho recebido como argumento.
   - Não pode abrir conexão com o banco. O teste da tarefa 8 garante isso.
8. [ ] **Testes do backend** (`backend/tests/`)
   - `conftest.py`: `TestClient` da app e uma fixture que pula com mensagem clara se o Postgres de `DATABASE_URL` não responder. Exceção: no CI (`CI=true`), a fixture falha em vez de pular.
   - `test_health.py`: o caso `200` contra o Postgres real, e o caso `503` com `app.dependency_overrides[get_engine]` apontando para uma engine em `127.0.0.1:1` (com asserção de que responde em menos de 3 s).
   - `test_migrations.py`: `alembic upgrade head` e depois `downgrade base` contra o Postgres real, pela API `alembic.command`.
   - `test_openapi_export.py`: o export roda com `DATABASE_URL` apontando para um host inalcançável e gera JSON com `/health` e as respostas `200` e `503`.
9. [ ] **`packages/api-client`**
   - `package.json` (`name: "@gymvol/api-client"`, `private`, `main`/`types: src/index.ts`, scripts `generate` e `typecheck`) e `tsconfig.json` estrito.
   - `generate`: `openapi-typescript openapi.json -o src/schema.d.ts`.
   - `src/index.ts`: reexporta os tipos (`paths`, `components`), `HealthResponse = components["schemas"]["HealthResponse"]` e `createApiClient(baseUrl: string)`, que encapsula `createClient<paths>({ baseUrl })` do `openapi-fetch`.
   - Commitar o `openapi.json` e o `schema.d.ts` gerados.
10. [ ] **`apps/mobile`**
    - `pnpm create expo-app apps/mobile --template blank-typescript@sdk-58`, então limpar o lockfile/`node_modules` locais que o template criar e instalar pelo workspace.
    - Dependência `"@gymvol/api-client": "workspace:*"`.
    - `src/config.ts`: lê `process.env.EXPO_PUBLIC_API_URL` e falha com uma mensagem legível na tela se estiver vazia.
    - `src/useHealth.ts`: chama `client.GET("/health")` com `AbortController` (timeout de 5 s) e devolve um estado discriminado: `loading | ok | degraded | error`. O `503` vira `degraded` com o corpo tipado; falha de rede ou timeout vira `error` com a URL tentada.
    - `App.tsx`: mostra "Carregando…", "API: ok · Banco: ok", "API: degraded · Banco: unavailable" ou "Erro: não foi possível conectar à API em <url>", além de um botão "Tentar novamente".
    - `expo lint` (gera o `eslint.config.js` com `eslint-config-expo`) e o script `typecheck` (`tsc --noEmit`).
    - `apps/mobile/.env.example` com `EXPO_PUBLIC_API_URL=http://10.0.2.2:8000` e um comentário sobre o IP da LAN para aparelho físico.
    - Se o Metro não resolver o `api-client` ou as dependências com o linker isolado do pnpm, aplicar a mitigação da spec (`node-linker=hoisted` no `.npmrc`) e registrar no handoff.
11. [ ] **Makefile da raiz**
    - `install` (`uv sync --project backend` + `pnpm install`), `db-up`, `db-down`, `migrate`, `api` (`uvicorn gymvol.main:app --reload --host $(API_HOST)`, com `API_HOST ?= 0.0.0.0` para permitir aparelho físico na LAN), `mobile` (`pnpm --filter mobile start`), `gen-client` (export + `generate`), `check-client` (`gen-client` + `git diff --exit-code -- packages/api-client`), `lint` (ruff check + `ruff format --check` + `pnpm lint` + `pnpm format:check` + `pnpm typecheck`), `test` (pytest), `format`.
    - Comandos com `uv run --project backend` / `pnpm`, sem depender de venv ativado.
12. [ ] **CI (GitHub Actions)**
    - `.github/workflows/backend.yml`, disparado em `push` para `main` e `pull_request` com `paths: backend/**, docker-compose.yml, .github/workflows/backend.yml`. Ele usa o service `postgres:17.12` com healthcheck, setup-uv, `uv sync --locked`, ruff check, `ruff format --check` e pytest com `DATABASE_URL` do service.
    - `.github/workflows/js.yml`, com `paths: apps/**, packages/**, backend/**, package.json, pnpm-lock.yaml, pnpm-workspace.yaml, .github/workflows/js.yml`. O `backend/**` entra porque mudar a API muda o contrato. Ele roda pnpm/action-setup, setup-node (`node-version-file: .nvmrc`, cache pnpm), `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, setup-uv + `uv sync --locked --project backend` e `make check-client`.
    - Os dois workflows usam `concurrency` por ref para cancelar execuções antigas.
13. [ ] **Verificação da falha do contrato (critério de aceite 4)**
    - Numa branch descartável, mudar o `HealthResponse` (por exemplo, adicionar um campo) sem regenerar, abrir um PR e confirmar que o job JS falha em `check-client`. Registrar o link da execução no handoff e descartar a branch.
14. [ ] **Fechamento (DoD do ADR-0012)**
    - `README.md`: status, pré-requisitos (Docker, uv ≥ 0.14, Node 24 via nvm, pnpm via `corepack enable`, Android Studio com emulador), "Como rodar" passo a passo (incluindo `10.0.2.2` vs IP da LAN), comandos e estrutura real.
    - `CLAUDE.md`: seção "Comandos" com os alvos do Makefile e como rodar um teste isolado (`uv run --project backend pytest backend/tests/test_health.py::...`).
    - `handoff.md`, `STATUS.md` (000 concluído, próximo 001) e `spec.md` (status concluído, critérios marcados).

## Arquivos afetados

Novos:
- `.nvmrc`, `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `.prettierrc`, `.prettierignore`, `.npmrc` (só se a mitigação do Metro for necessária)
- `Makefile`, `docker-compose.yml`, `.env.example`
- `backend/pyproject.toml`, `backend/uv.lock`, `backend/.python-version`, `backend/alembic.ini`, `backend/alembic/env.py`, `backend/alembic/script.py.mako`, `backend/alembic/versions/*_0001_baseline.py`
- `backend/src/gymvol/{__init__,main,config,db,openapi_export}.py`, `backend/src/gymvol/api/{__init__,health}.py`
- `backend/tests/{conftest,test_health,test_migrations,test_openapi_export}.py`
- `packages/api-client/{package.json,tsconfig.json,openapi.json}`, `packages/api-client/src/{index.ts,schema.d.ts}`
- `apps/mobile/` (template do Expo: `app.json`, `App.tsx`, `index.ts`, `package.json`, `tsconfig.json`, `eslint.config.js`, `assets/`), `apps/mobile/src/{config,useHealth}.ts`, `apps/mobile/.env.example`
- `.github/workflows/backend.yml`, `.github/workflows/js.yml`
- `specs/slices/000-walking-skeleton/handoff.md`

Alterados:
- `.gitignore`, `README.md`, `CLAUDE.md`, `specs/STATUS.md`, `specs/slices/000-walking-skeleton/spec.md`

## Testes

- **Backend (pytest, contra o Postgres real):** `/health` `200` com o banco no ar; `/health` `503` com banco inalcançável e resposta rápida; `alembic upgrade head`/`downgrade base`; export do OpenAPI sem banco. Para rodar: `make db-up && make test`.
- **Contrato:** `make check-client` regenera o cliente e falha se houver diff. Roda no job JS do CI.
- **JS:** `pnpm typecheck` (tsc no app e no `api-client`), `pnpm lint` (`expo lint`) e `pnpm format:check` (prettier). Sem testes de UI neste slice, como diz a spec.
- **Tudo junto:** `make lint && make test`.

## Verificação manual

1. Clone limpo em outro diretório, então seguir só o README: `cp .env.example .env`, `cp apps/mobile/.env.example apps/mobile/.env`, `make install`, `make db-up`, `make migrate`, `make api`.
2. `curl -i localhost:8000/health` → `200` e `{"status":"ok","database":"ok"}`.
3. `make db-down` (ou `docker compose stop db`), então `curl -i localhost:8000/health` → `503` e `{"status":"degraded","database":"unavailable"}` em poucos segundos. Depois, `make db-up` de novo.
4. Emulador Android aberto, então `make mobile` e `a` (Expo Go) → a tela mostra "API: ok · Banco: ok".
5. Parar a API (Ctrl+C) e tocar em "Tentar novamente" → mensagem de erro com a URL, sem crash. Com a API no ar e o banco parado → "API: degraded · Banco: unavailable".
6. Opcional: aparelho físico na mesma rede, com `EXPO_PUBLIC_API_URL=http://<ip-da-lan>:8000`.
7. Push da branch e PR: os dois workflows verdes. Depois, a tarefa 13 (o contrato quebrado deixa o CI vermelho).

## Riscos e mitigação

- **Expo + pnpm em monorepo (Metro):** usar a detecção automática de monorepo do Expo (sem `metro.config.js` customizado, a menos que seja necessário). Fallback: `node-linker=hoisted` no `.npmrc`, registrado no handoff (mitigação da spec).
- **pnpm 10 bloqueia scripts de `postinstall` por padrão:** se alguma dependência precisar deles, liberar explicitamente em `pnpm.onlyBuiltDependencies` e registrar no handoff.
- **Node:** resolvido na aprovação, com o Node 24 LTS (24.24.0). O Expo SDK 58 aceita `^22.13 || ^24.3 || ^26`.
- **Divergência de ambiente entre CI e local:** versões fixadas em `.python-version`, `.nvmrc`, `packageManager`, na imagem `postgres:17.12` (compose e CI) e na versão do uv no setup-uv.
- **uv local desatualizado (0.8.15):** o README exige uv ≥ 0.14, e o `required-version` do `pyproject.toml` falha cedo com uma mensagem clara.
- **Porta 5432 ocupada no host:** `POSTGRES_PORT` é configurável no `.env`.
- **Saída do OpenAPI muda com upgrades da FastAPI:** isso é o comportamento desejado (o CI acusa). Basta rodar `make gen-client` e commitar.
- **Teste do `503` lento ou instável:** o `connect_timeout` curto na engine de teste e a porta 1 (recusa imediata) evitam esperar timeout de rede.
- **CI só é verificável com push:** os critérios "CI verde" e "CI falha com cliente desatualizado" exigem push para o GitHub (`origin`) e um PR. Isso é uma ação externa e deve ser feita com o OK do dono.

## Para o slice 001 (antecipado)

- O ADR-0011 diz que todas as rotas, exceto login e refresh, exigem token. O `/health` deste slice é público. O slice 001 precisa decidir entre manter o `/health` público (exceção explícita, por um novo ADR que complemente ou substitua o ADR-0011) ou protegê-lo. Isso é registrado no handoff.
