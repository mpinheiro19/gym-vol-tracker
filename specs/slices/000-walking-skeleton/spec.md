# Slice 000 — Walking skeleton

- **Status:** qa (implementação concluída em 20/12/2026; QA retroativo pelo ADR-0013)
- **Aprovação da spec:** aprovada em 20/12/2026
- **Histórias do PRD:** Fase 0, Fundação técnica (seção 13)
- **Depende de:** ADR-0007, ADR-0008, ADR-0009, ADR-0010, ADR-0012

## Objetivo

Provar a cadeia completa com a menor funcionalidade possível: o app Expo no Android chama a API FastAPI pelo cliente TS gerado do OpenAPI, e a API verifica o PostgreSQL. Tudo isso roda localmente a partir de um clone limpo, com CI verde. Este slice também estreia o processo: o primeiro README de verdade, o `STATUS.md` atualizado e o primeiro `handoff.md`.

## Contexto herdado

Nenhum, é o primeiro slice. Decisões que se aplicam a ele:
- monorepo com pnpm workspaces e sem Turborepo; `backend/` como projeto uv separado (ADR-0007);
- FastAPI + SQLAlchemy 2 + Alembic + psycopg 3, ruff e pytest contra Postgres real (ADR-0008);
- cliente gerado com `openapi-typescript` + `openapi-fetch`, e o CI falha se o cliente gerado estiver desatualizado (ADR-0009);
- a infra ainda não foi decidida (SPIKE-01), então nada de deploy neste slice.

## Escopo

- **Raiz:**
  - `pnpm-workspace.yaml` e `package.json` da raiz;
  - `Makefile` com os comandos comuns (`db-up`, `api`, `mobile`, `gen-client`, `test`, `lint`);
  - `docker-compose.yml` com o PostgreSQL;
  - `.env.example`.
- **`backend/`:**
  - projeto uv com FastAPI;
  - `GET /health`, que responde com o estado da API e do banco;
  - configuração por variáveis de ambiente;
  - engine do SQLAlchemy;
  - Alembic inicializado com uma migration baseline vazia;
  - script que exporta o `openapi.json`;
  - ruff e pytest.
- **`packages/api-client/`:** tipos e cliente gerados a partir do `openapi.json` e um script de geração.
- **`apps/mobile/`:**
  - app Expo em TypeScript com uma tela que chama `/health` pelo `api-client`;
  - a tela mostra o estado da API e do banco, além de "carregando" e "erro";
  - a URL da API vem de `EXPO_PUBLIC_API_URL`.
- **CI (GitHub Actions):**
  - job de backend: ruff e pytest, com o Postgres como service;
  - job JS: install, typecheck, lint e checagem de que o cliente gerado está atualizado.
- **Documentação:**
  - README com a seção "Como rodar" verificada;
  - seção "Comandos" do `CLAUDE.md` preenchida;
  - `STATUS.md` e `handoff.md` no fechamento.

## Fora de escopo

- Tabelas de domínio, auth, perfil e catálogo (slices 001 em diante).
- `expo-sqlite` e outbox (slice 004).
- Dockerfile da API, deploy, backup e build do APK (SPIKE-01 e slice 009).
- Web, Turborepo e TanStack Query (só entram quando houver dados para cachear).
- Testes de UI no mobile. Neste slice, typecheck e lint bastam.

## Critérios de aceite

- [x] Dado um clone limpo e os pré-requisitos do README, quando sigo "Como rodar", então a API sobe e `GET /health` responde `200` com `{"status": "ok", "database": "ok"}`.
- [x] Dado o Postgres parado, quando chamo `GET /health`, então a resposta é `503` com `{"status": "degraded", "database": "unavailable"}`.
- [x] Dado o app rodando no emulador Android com a API no ar, então a tela mostra "API: ok · Banco: ok". Com a API parada, mostra um estado de erro legível, sem crash. _(Verificado num aparelho Android físico com Expo Go, em vez do emulador; ver o handoff.)_
- [x] Quando altero um schema de resposta da API e não regenero o cliente, então o CI falha na checagem do cliente gerado.
- [x] `make lint` e `make test` passam localmente e no CI.
- [x] O `pytest` roda contra o Postgres real e cobre os dois casos do `/health`.
- [x] DoD do ADR-0012 cumprido: README, `CLAUDE.md` (comandos), `STATUS.md` e `handoff.md`.

## Decisões e premissas do slice

- **Versões:** Python 3.13, Node 24 LTS, pnpm 10, PostgreSQL 17 e a última versão estável do Expo SDK no momento da implementação. As versões exatas são fixadas no `plan.md`. _(Alterado de Node 22 para 24 na aprovação do plano, em 20/12/2026: o Node 22 sai de suporte em 30/04/2027.)_
- **Lint e formatação no JS:** `eslint` com a configuração do Expo (`expo lint`) + `prettier`. Os ADRs não especificam isso; é uma decisão local.
- **Execução local:** a API roda direto no host (`uv run`, com hot reload) e só o Postgres roda no compose. Containerizar a API fica para quando a infra for decidida.
- **URL da API no Android:**
  - no emulador, o host é `10.0.2.2`;
  - em aparelho físico, é o IP da máquina na rede local.

  O README documenta os dois casos.

## Riscos

- **Expo + pnpm em monorepo** (resolução de dependências do Metro): mitigar com a configuração de monorepo recomendada pelo Expo. Se não bastar, usar `node-linker=hoisted` no `.npmrc` e registrar no handoff.
- **Divergência de ambiente entre CI e local** (versões de Python, Node e Postgres): fixar as versões em `.python-version`, `.nvmrc` / `packageManager` e na imagem do compose e do service do CI.
