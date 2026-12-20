# ADR-0008 — Stack do backend

- **Status:** Aceito
- **Data:** 2026-12-20

## Contexto

O backend em Python já foi decidido. O que ele precisa:
- uma API REST pequena: sync, catálogo, perfil, deload e métricas;
- agregações SQL no PostgreSQL;
- um contrato OpenAPI para gerar o cliente TS ([ADR-0009](0009-contrato-openapi-e-cliente-gerado.md));
- testes confiáveis das regras de métrica.

## Decisão

| Camada | Escolha |
|---|---|
| Framework HTTP | FastAPI |
| Validação / schemas | Pydantic v2 |
| ORM / SQL | SQLAlchemy 2.x (Core para as agregações, ORM para CRUD) |
| Driver | psycopg 3 |
| Migrations | Alembic |
| Banco | PostgreSQL 16+ |
| Pacotes e ambiente | uv |
| Lint / format | ruff |
| Testes | pytest, contra um Postgres real (container), sem SQLite |

As agregações de métricas são escritas em SQL, como no PRD (seção 10), e não em pandas ou Python iterativo.

## Alternativas consideradas

- **Django + DRF:** o admin pronto ajudaria a manter o catálogo, mas o OpenAPI é menos nativo, e o framework é mais pesado para uma API pequena.
- **Litestar:** é tecnicamente equivalente, mas tem um ecossistema menor.
- **Testes com SQLite:** `date_trunc`, `AT TIME ZONE` e funções de janela não se comportam igual ao Postgres.

## Consequências

- O OpenAPI é gerado automaticamente a partir dos modelos Pydantic.
- Sem admin pronto, o catálogo é mantido por seed versionado (arquivo de dados + script), o que basta para um usuário só.
