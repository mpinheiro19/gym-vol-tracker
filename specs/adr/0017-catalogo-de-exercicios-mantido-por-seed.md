# ADR-0017 — Catálogo de exercícios mantido por seed

- **Status:** Aceito (decisão P7 do plan do slice 002, aprovado pelo dono em 20/12/2026)
- **Data:** 2026-12-20
- **Complementa:** [ADR-0008](0008-stack-do-backend.md), que diz que "o catálogo é mantido por seed versionado (arquivo de dados + script)", sem detalhar como. Também segue o [ADR-0001](0001-grupos-musculares-e-atribuicao-fracionada.md) e o [ADR-0002](0002-convencao-de-carga.md).

## Contexto

O catálogo de exercícios é global (PRD, RF-A1) e não é editável pelo app nem pela API no MVP. Os exercícios mudam com o uso: um exercício novo, um nome corrigido, um secundário ajustado. A partir do slice 003, as séries passam a referenciar os exercícios. Por isso, o seed precisa:
- reconhecer um exercício já gravado sem trocar o `id`;
- nunca apagar exercícios;
- ser seguro de rodar de novo, inclusive em produção (slice 009).

## Decisão

- **Os 13 grupos musculares vêm de uma migration**, com a lista literal do ADR-0001. A lista só muda por um ADR novo com migração (ADR-0001), então ela não fica no arquivo de seed.
- **Os exercícios vêm de um arquivo TOML versionado**, `backend/src/gymvol/catalog/exercises.toml`.
  - O arquivo vai dentro do pacote, então é instalado junto com a API.
  - É lido com o `tomllib` da biblioteca padrão, sem dependência nova.
  - Cada exercício tem `slug`, `name`, `load_type`, `primary`, `secondary` e `active` (opcional, padrão `true`). Chaves desconhecidas são erro.
- **O comando é `gymvol-catalog seed`**, chamado por `make seed`. Ele aceita `--file` para usar um arquivo alternativo.
- **O `slug` é a chave estável do exercício:** `snake_case`, em inglês, único e **imutável depois do primeiro seed**. O nome em português pode ser corrigido livremente.
- **O seed é atômico e idempotente:**
  - roda numa transação só, com um `pg_advisory_xact_lock`, para dois seeds simultâneos não se atropelarem;
  - valida o arquivo inteiro antes de gravar e reporta **todos** os problemas encontrados;
  - se houver qualquer erro, nada é gravado;
  - rodar de novo sem mudanças não altera nada;
  - uma mudança no arquivo atualiza o exercício e preserva o `id`.
- **O seed nunca apaga.** Um exercício do banco que não está no arquivo faz o seed falhar, com a orientação de marcá-lo com `active = false`.
- **A contribuição é derivada do papel:** `1.0` para o primário e `0.5` para os secundários (ADR-0001), gravada por linha em `exercise_muscles`.
- **O banco reforça as regras:**
  - no máximo um primário por exercício (índice único parcial); "pelo menos um" fica com o seed;
  - um músculo no máximo uma vez por exercício (PK composta);
  - `role` e `load_type` restritos aos valores válidos;
  - o primário com contribuição `1`;
  - nome único sem diferenciar maiúsculas, e `slug` único e em `snake_case`.
  - O `0.5` dos secundários **não** é fixado por `CHECK`, para que o ajuste fino da Fase 3 não exija migration de esquema.
- **A API expõe o catálogo só para leitura** (`GET /exercises`, rota protegida, ADR-0014), com os exercícios ativos e inativos: séries antigas continuam apontando para exercícios desativados.

## Alternativas consideradas

- **Grupos musculares no arquivo de seed:** deixaria a lista fixa do ADR-0001 editável sem migração.
- **JSON ou YAML:** o JSON não aceita comentários, e o YAML exigiria dependência nova. O TOML aceita comentários e já vem no Python 3.13.
- **O nome como chave:** corrigir um acento criaria um exercício novo e exigiria desativar o antigo.
- **Apagar do banco o que saiu do arquivo:** quebraria as séries que referenciam o exercício (slice 003 em diante).
- **Uma migration de dados por mudança no catálogo:** é pesada para ajustes frequentes, e o histórico de migrations viraria histórico de conteúdo.

## Consequências

- Mudar o catálogo é editar o arquivo e rodar `make seed`. Em produção, o mesmo comando roda contra o banco remoto (slice 009).
- Trocar o nome de dois exercícios entre si esbarra no índice único do nome dentro da transação. É preciso fazer a troca em duas execuções. O comando explica isso na mensagem de erro.
- **Neste slice, o seed aceita trocar o `load_type`**, porque ainda não há séries. A partir do slice 003, a troca precisa ser recusada para exercícios com séries (ADR-0002).
- Exercícios personalizados pela UI (PRD, "Depois") exigirão um ADR novo: o catálogo deixaria de ser só do seed.
