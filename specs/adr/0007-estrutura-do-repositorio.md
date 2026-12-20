# ADR-0007 — Estrutura do repositório

- **Status:** Aceito
- **Data:** 2026-12-20

## Contexto

O projeto tem um dev só e três partes: backend em Python, app Expo e, na Fase 2, a web. O draft propunha um monorepo com pnpm workspaces + Turborepo e um pacote `shared` com schemas Zod. Como o backend é em Python e as regras ficam só nele ([ADR-0004](0004-metricas-de-volume-calculadas-no-backend.md)), o pacote Zod compartilhado perde a razão de existir.

## Decisão

Um monorepo único:

```text
gym-vol-tracker/
├── backend/              # Python (uv): API, migrations, seed, testes
├── apps/
│   ├── mobile/           # Expo (React Native)
│   └── web/              # Fase 2 (stack a decidir)
├── packages/
│   └── api-client/       # Cliente TS gerado a partir do OpenAPI (ADR-0009)
├── specs/                # PRD e ADRs
└── docker-compose.yml    # Postgres + API locais
```

- **JS/TS:** pnpm workspaces. **Turborepo só quando a web entrar**: com um app JS, ele não compensa a configuração.
- **Python:** `backend/` é um projeto uv independente, fora do workspace pnpm.
- Um pipeline de CI por área, disparado por caminho alterado.

## Alternativas consideradas

- **Repos separados por app:** dão isolamento, mas obrigam a sincronizar o contrato entre repos e a cuidar de três CIs.
- **Turborepo desde o início:** é configuração antecipada sem ganho com um só app JS.
- **Pacote `shared` com Zod** (draft): duplicaria as regras do backend em TS.

## Consequências

- Mudanças de contrato (backend + cliente gerado + app) cabem num único PR.
- São duas toolchains no mesmo repo (pnpm e uv). Um `Makefile` ou script na raiz deve expor os comandos comuns.
