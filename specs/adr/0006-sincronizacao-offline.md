# ADR-0006 — Sincronização offline

- **Status:** Aceito
- **Data:** 2026-12-20

## Contexto

O registro acontece na academia, normalmente online mas com quedas ocasionais de conexão. Não pode haver perda nem duplicação de séries. Não existe edição colaborativa simultânea: há um usuário só, e a web entra na Fase 2.

## Decisão

- **Identidade:** toda série recebe um `client_id` (UUID v4) gerado no dispositivo, que é `UNIQUE` no banco. Os campos de controle são:
  - `updated_at`, o relógio do cliente;
  - `deleted_at`;
  - `server_updated_at`, atribuído pelo servidor.
- **Outbox local:**
  - toda criação, edição ou exclusão é gravada primeiro no armazenamento local ([ADR-0010](0010-armazenamento-local-no-mobile.md)) e entra na fila;
  - online, a fila é esvaziada logo em seguida;
  - offline, ela é reenviada quando a rede volta ou o app abre.
- **Push:**
  - `POST /sets/sync` recebe um lote de séries;
  - ele faz upsert por `client_id` e é idempotente, então reenviar o mesmo payload não tem efeito;
  - a resposta lista, por `client_id`, se o item foi aplicado ou ignorado (versão mais antiga).
- **Conflito:** Last-Write-Wins por `updated_at`. Um payload com `updated_at` menor ou igual ao armazenado é ignorado.
- **Exclusão:**
  - é sempre *soft delete* (`deleted_at`), para propagar como tombstone;
  - não existe exclusão física no fluxo normal.
- **Pull:**
  - `GET /sets/changes?since=<cursor>` devolve as séries com `server_updated_at` maior que o cursor;
  - serve para reinstalação ou troca de aparelho no MVP, e para consistência com a web na Fase 2.

## Alternativas consideradas

- **Só online:** é a mais simples, mas perde séries na academia e quebra a hipótese H1.
- **Motor de sync completo** (CRDT, WatermelonDB sync, PowerSync): é excessivo para um usuário sem edição concorrente.
- **ID gerado pelo servidor:** obriga a mapear IDs temporários e dificulta a idempotência.

## Consequências

- O LWW depende do relógio do celular. Um relógio muito errado pode fazer uma edição perder para uma versão mais antiga. O risco é aceito para um usuário só, e o `server_updated_at` fica para auditoria.
- Tombstones se acumulam. Uma limpeza periódica de tombstones antigos pode ser feita depois, se necessário.
- O sync precisa de testes de integração com retry, lote parcial, edição depois de exclusão e reinstalação via pull.
