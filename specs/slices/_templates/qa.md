# QA — Slice NNN — <Nome>

> Escrito por um agente de QA em sessão nova ([ADR-0013](../../adr/0013-agentes-em-sessao-nova-para-spec-plan-e-qa.md)). O QA não altera código nem outros documentos do slice. Cada rodada nova é adicionada ao final; as anteriores não são apagadas.

## Rodada 1 — DD/MM/AAAA

- **Commit avaliado:** `<sha>` (branch `<branch>`)
- **Veredito:** aprovado | aprovado com ressalvas | reprovado

### Verificações executadas

| Verificação | Comando / método | Resultado |
|---|---|---|
| Lint | `make lint` | … |
| Testes | `make test` | … |

### Critérios de aceite

| Critério (spec) | Status | Evidência |
|---|---|---|
| … | ok \| falha \| pendente do dono \| ok (verificado pelo dono) | … |

### Achados

| # | Severidade | Achado | Evidência | Sugestão |
|---|---|---|---|---|
| 1 | bloqueante \| importante \| menor | … | arquivo:linha / comando | … |

### Conformidade

- **ADRs:** …
- **DoD (ADR-0012):** …
- **Documentação** (README, `CLAUDE.md`, `STATUS.md`, handoff): …

### Resposta do dev

| # | Ação | Commit / justificativa |
|---|---|---|
| 1 | corrigido \| não corrigido \| virou dívida | … |
