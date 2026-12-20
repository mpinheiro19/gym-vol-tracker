# ADR-0009 — Contrato via OpenAPI e cliente TypeScript gerado

- **Status:** Aceito
- **Data:** 2026-12-20

## Contexto

O mobile, e depois a web, consomem a API Python. O draft propunha schemas Zod escritos à mão como fonte do contrato. Com o backend em Python, isso cria duas fontes de verdade que podem divergir.

## Decisão

- **Fonte de verdade:** o OpenAPI gerado pelo FastAPI ([ADR-0008](0008-stack-do-backend.md)).
- **`packages/api-client`:**
  - tipos e cliente gerados com `openapi-typescript` + `openapi-fetch`;
  - hooks de TanStack Query escritos à mão e finos, por cima do cliente.
- **CI:**
  - exporta o OpenAPI do backend e regenera o cliente;
  - **falha se houver diferença** em relação ao que está commitado.

## Alternativas consideradas

- **Zod compartilhado à mão** (draft): duplica o contrato do backend.
- **Orval** (gera hooks de TanStack Query prontos): dá menos código manual, mas a camada gerada é mais opaca. Pode substituir a escolha depois sem afetar o backend.
- **tRPC / GraphQL:** não combinam com um backend Python e REST.

## Consequências

- Uma mudança na API quebra a compilação TS do app na hora, e não em produção.
- A validação de entrada fica no backend, com Pydantic. O cliente só tem tipos, e validações de formulário no app são uma conveniência de UX.
