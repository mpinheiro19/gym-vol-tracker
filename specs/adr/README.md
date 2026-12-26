# Architecture Decision Records

Decisões de produto e de arquitetura do Workout Volume Tracker. Fonte de requisitos: [`../prd/prd_workout_volume_tracker.md`](../prd/prd_workout_volume_tracker.md).

**Status possíveis:**
- **Proposto:** recomendação aguardando aceite do dono.
- **Aceito:** decisão vigente.
- **Substituído por ADR-NNNN:** decisão trocada por outra; o arquivo fica como histórico.
- **Rejeitado:** proposta recusada; o arquivo fica como histórico.

Um ADR aceito não é editado para mudar a decisão. Para isso, cria-se um novo ADR que o substitui.

## Índice

| ADR | Título | Status |
|---|---|---|
| [0001](0001-grupos-musculares-e-atribuicao-fracionada.md) | Grupos musculares e atribuição fracionada de séries | Aceito |
| [0002](0002-convencao-de-carga.md) | Convenção de carga (halteres, unilaterais, peso corporal, assistidos) | Aceito |
| [0003](0003-perfil-do-usuario-e-peso-corporal.md) | Perfil do usuário e origem do peso corporal | Aceito |
| [0004](0004-metricas-de-volume-calculadas-no-backend.md) | Métricas de volume (séries fracionadas + tonelagem) calculadas só no backend | Aceito |
| [0005](0005-classificacao-de-tendencia-e-deload.md) | Classificação de tendência (4–6 semanas) e semanas de deload | Substituído por 0019 |
| [0006](0006-sincronizacao-offline.md) | Sincronização offline (outbox, idempotência, LWW, soft delete) | Aceito |
| [0007](0007-estrutura-do-repositorio.md) | Estrutura do repositório (monorepo) | Aceito |
| [0008](0008-stack-do-backend.md) | Stack do backend (FastAPI, SQLAlchemy, Alembic, uv) | Aceito |
| [0009](0009-contrato-openapi-e-cliente-gerado.md) | Contrato via OpenAPI e cliente TypeScript gerado | Aceito |
| [0010](0010-armazenamento-local-no-mobile.md) | Armazenamento local no mobile (expo-sqlite) | Aceito |
| [0011](0011-autenticacao-usuario-unico.md) | Autenticação para usuário único | Substituído por 0014 |
| [0012](0012-processo-de-desenvolvimento-por-slices.md) | Processo de desenvolvimento por slices verticais | Aceito (complementado por 0013) |
| [0013](0013-agentes-em-sessao-nova-para-spec-plan-e-qa.md) | Agentes em sessão nova para spec, plan e QA | Aceito |
| [0014](0014-autenticacao-e-rotas-publicas.md) | Autenticação e rotas públicas da API (substitui 0011) | Aceito |
| [0015](0015-navegacao-no-app-com-expo-router.md) | Navegação no app com Expo Router | Aceito |
| [0016](0016-decimais-como-number-no-contrato.md) | Decimais como `number` no contrato JSON | Aceito |
| [0017](0017-catalogo-de-exercicios-mantido-por-seed.md) | Catálogo de exercícios mantido por seed (complementa 0008) | Aceito |
| [0018](0018-infraestrutura-e-hospedagem.md) | Infraestrutura e hospedagem (API, Postgres e backups) | Proposto |
| [0019](0019-tendencia-com-janela-curta-e-limiar-por-usuario.md) | Tendência com janela de 2 + 2 semanas e limiar por usuário (substitui 0005) | Aceito |
| [0020](0020-requisicoes-e-gravacoes-pertencem-a-sessao.md) | Requisições e gravações pertencem à sessão que as iniciou (complementa 0006 e 0010) | Aceito |

## Pendentes

| Tema | Onde será decidido |
|---|---|
| Infraestrutura e cloud | **SPIKE-01** (PRD, seção 14). Recomendação no [ADR-0018](0018-infraestrutura-e-hospedagem.md), Proposto, aguardando o dono |
| Stack da web (React separado vs Expo for Web) | Início da Fase 2 |
| Design system e biblioteca de UI compartilhados por app e web (T9) | Início da Fase 2, junto com a stack da web |
