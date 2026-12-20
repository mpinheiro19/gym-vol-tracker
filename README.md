# Workout Volume Tracker

App pessoal de registro de treinos de musculação que mostra **onde o treino está progredindo e onde está estagnado**, com base no princípio de *progressive overload*.

O app registra cada série pelo celular, inclusive offline, e calcula por semana:
- **séries por grupo muscular**, com atribuição fracionada para exercícios compostos;
- **tonelagem** (carga × reps) por exercício e por músculo;
- uma **tendência de 4–6 semanas** (progredindo, estável ou regredindo), que ignora semanas de deload.

## Status

**Fase 0 — Fundação técnica.** Ainda não há código. O próximo passo é o slice 000 (walking skeleton).
O estado detalhado, o mapa de slices e as dívidas técnicas estão em [`specs/STATUS.md`](specs/STATUS.md).

## Stack

| Parte | Tecnologia | Status |
|---|---|---|
| Backend | Python, FastAPI, SQLAlchemy 2, Alembic, PostgreSQL ([ADR-0008](specs/adr/0008-stack-do-backend.md)) | planejado |
| Mobile (Android) | Expo / React Native, expo-sqlite para o modo offline ([ADR-0010](specs/adr/0010-armazenamento-local-no-mobile.md)) | planejado |
| Contrato | OpenAPI → cliente TypeScript gerado ([ADR-0009](specs/adr/0009-contrato-openapi-e-cliente-gerado.md)) | planejado |
| Web | Dashboard (Fase 2, stack a definir) | futuro |
| Infra | A definir no SPIKE-01 | em aberto |

## Estrutura do repositório

Planejada em [ADR-0007](specs/adr/0007-estrutura-do-repositorio.md):

```text
backend/            # API Python (uv)
apps/mobile/        # App Expo
apps/web/           # Fase 2
packages/api-client # Cliente TS gerado do OpenAPI
specs/              # PRD, ADRs, status e slices
```

## Como rodar

Disponível a partir do slice 000.

## Documentação

- [PRD](specs/prd/prd_workout_volume_tracker.md): produto, regras de negócio, roadmap e backlog
- [ADRs](specs/adr/README.md): decisões de arquitetura e de produto
- [Status](specs/STATUS.md): estado atual da implementação

## Como o desenvolvimento funciona

O desenvolvimento acontece em **slices verticais** ([ADR-0012](specs/adr/0012-processo-de-desenvolvimento-por-slices.md)).
- Cada slice tem uma `spec.md`, um `plan.md` e um `handoff.md` em `specs/slices/`.
- Ao fechar um slice, o `STATUS.md` e este README são atualizados, para que o próximo slice parta do estado real do projeto.
