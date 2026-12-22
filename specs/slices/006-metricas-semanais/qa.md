# QA — Slice 006 — Métricas semanais + visão "Semana"

> Escrito por um agente de QA em sessão nova ([ADR-0013](../../adr/0013-agentes-em-sessao-nova-para-spec-plan-e-qa.md)). O QA não altera código nem outros documentos do slice. Cada rodada nova é adicionada ao final; as anteriores não são apagadas.

## Rodada 1 — 22/12/2026

- **Commit avaliado:** `8997709` (branch `slice/006-metricas-semanais`, sem PR aberto), comparado com `origin/main` (`6a2dbe6`)
- **Veredito:** aprovado com ressalvas. Não há bloqueantes nem defeitos de código encontrados. Faltam a verificação do dono no Android físico e o CI, que não rodou porque não há PR (achado 1). Os achados 2 e 3 são só de documentação.

### Verificações executadas

O setup mudou em relação à `main` (dependência nova, `@tanstack/react-query`, e a nota do `make install` em "Como rodar"). Por isso tudo rodou num **clone limpo** da branch, com um Postgres 17.12 próprio do QA (outro projeto do Compose, porta 5433) e Node 24.24. No fim, o QA removeu esse container, o volume e as duas APIs que subiu. O container e o banco de dev não foram parados nem recriados.

| Verificação | Comando / método | Resultado |
|---|---|---|
| Instalação e banco | `make install`, `make db-up`, `make migrate`, `make seed` (clone limpo) | ok (0001 → 0004, sem migration nova; 61 exercícios) |
| Lint | `make lint` | ok, no clone e no repositório |
| Testes | `make test` | ok, no clone e no repositório: backend 345 passed; JS 30 suítes, 241 testes. No repositório, os testes usaram o banco `_test` do container de dev |
| Contrato | `make check-client` | ok, sem diff |
| Bundle Android | `EXPO_OFFLINE=1 pnpm expo export --platform android` | ok (`.hbc` de 3 MB, sem erros) |
| API: exemplo base | API do QA na porta 8767, séries enviadas pelo `POST /sets/sync`, `GET /metrics/week?date=2026-12-18` | todos os números da tabela da spec, por músculo e por exercício |
| API: recálculo | excluir uma série de supino; restaurar; mudar a data de outra para domingo 13/12 às 23h30 | peito 3 → 2 → 3 séries; depois, 2 na semana de 14/12 e 1 (600 kg) na de 07/12, com tríceps e deltoide em 0,5 |
| API: perfil | peso 80 → 85; fuso `UTC`; fuso `America/Buenos_Aires` | barra fixa 720 → 760 kg, com as mesmas séries; em `UTC`, a série de domingo 23h30 passa para a semana de 14/12; o fuso antigo responde `200` |
| API: datas | 15 valores de `date`, em `UTC`, `America/Sao_Paulo` e `Pacific/Kiritimati` | `200` de `0001-01-08` a `9999-12-26`; `422` nas bordas do calendário e nos valores malformados, inclusive vazio e data com hora; nenhum `500` |
| API: acesso | sem token | `401` |
| Banco indisponível | segunda API na porta 8766, com banco inalcançável | `/metrics/week` → `500`; `/health` segue respondendo. O app trata o `500` como falha de atualização (`weekQuery.test.ts`) |
| Módulos do app com a API real | teste Jest temporário no clone (removido): `tokenUserId`, `refreshWeek`, SQLite e formatos com um token real; depois, "reabrir" com a API fora do ar | `sub` lido; números iguais aos da API; ao reabrir sem API, os mesmos dados e o erro registrado |
| Força dos testes do backend | 6 mutações no clone: limite de "+168 h", sem o filtro de aquecimento, sem o de excluídas, sem o piso em zero, sem o filtro de usuário, `<=` no fim da semana | todas detectadas por `test_metrics_week.py` |
| Força dos testes do app | 3 mutações em `weekQuery.ts`: sem cancelar, sem invalidar, sem checar o `signal` | todas detectadas por `weekQuery.test.ts` |
| Revisão de código | diff `main...HEAD` completo | conforme a spec e o plan |
| CI do commit avaliado | `gh api` (check runs, runs e PRs da branch) | 0 check runs, 0 runs, 0 PRs. Ver achado 1 |

### Critérios de aceite

| Critério (spec) | Status | Evidência |
|---|---|---|
| API: exemplo base (US-4.1) | ok | `test_base_example_of_the_spec`; teste manual |
| API: fronteira de semana | ok | `test_week_boundary_follows_the_profile_time_zone`; teste manual com a troca para `UTC` |
| API: virada do ano e horário de verão | ok | `test_week_across_the_new_year`, `test_weeks_with_a_dst_change`; a mutação de "+168 h" falha nos dois sentidos |
| API: séries não válidas | ok | `test_warmups_and_deleted_sets_do_not_count` |
| API: peso corporal (ADR-0002) | ok | `test_assisted_sets_never_have_negative_tonnage`, `test_effective_load_is_the_same_in_sql_and_in_python` |
| API: recálculo | ok | `test_every_kind_of_edit_is_in_the_next_read`; teste manual |
| API: perfil | ok | `test_profile_weight_changes_only_the_body_weight_tonnage`; teste manual |
| API: exercícios desativados | ok | `test_inactive_exercises_count_and_names_sort_without_accents` |
| API: sem séries | ok | `test_without_sets_the_13_muscles_come_with_zero`; teste manual |
| API: acesso | ok | `test_route_protection.py`, `test_sets_of_another_user_do_not_count`; teste manual |
| API: `number` no contrato e soma exata | ok | `test_contract_uses_plain_numbers`, `test_sums_are_exact` |
| App: visão da semana (US-5.1) | pendente do dono | passo 1 do roteiro. O bundle compila; `week.tsx` e `weekView.test.ts` conferidos |
| App: registrar e voltar | pendente do dono | passo 2. Código: busca ao focar a tela e a cada ciclo concluído (`engine.test.ts`) |
| App: excluir (US-2.4) | pendente do dono | passo 3. O lado da API está ok |
| App: mudar de semana | pendente do dono | passo 4. O lado da API está ok |
| App: peso do perfil | pendente do dono | passo 5. O lado da API está ok |
| App: offline (D5) | pendente do dono | passo 6; `weekQuery.test.ts` (reabrir offline com a data original) e o teste temporário acima. O passo também confirma o `atob` no Hermes |
| App: offline sem dados guardados | pendente do dono | passo 7; `weekQuery.test.ts` (`without a copy…`) |
| App: virada da semana offline | ok | `weekView.test.ts` (`shows only the dates of a copy from another week`) |
| App: outro usuário no aparelho | ok | `weekQuery.test.ts` (`the copy of a user is never shown to another`), `weekMetrics.test.ts` |
| `make lint`, `make test` e `make check-client`, local e no CI | ok local; CI pendente | clone limpo ok; achado 1 |
| DoD do ADR-0012/0013 | pendente (fechamento) | README, PRD v1.10, `STATUS.md` em `qa` e handoff com as instruções para o 007 estão prontos |

### Achados

| # | Severidade | Achado | Evidência | Sugestão |
|---|---|---|---|---|
| 1 | menor | O CI não rodou para o commit avaliado. Os workflows só disparam em `push` na `main` e em `pull_request`, e não há PR. O critério "localmente e no CI" fica pendente. O handoff já registra isso | `gh api` com 0 check runs, 0 runs e 0 PRs; `.github/workflows/*.yml` | Abrir o PR antes do fechamento e registrar o resultado no handoff |
| 2 | menor | A consulta de referência do PRD (seção 10) ainda usa `date_trunc('week', … AT TIME ZONE u.timezone)`, que a decisão P2 do plan rejeitou: ela falha com fusos que o perfil aceita e o PostgreSQL não conhece. O slice atualizou o PRD para a v1.10, mas não esse trecho, e o texto logo abaixo diz que a tendência (slice 007) roda em cima desse resultado. O handoff alerta para o caso; o PRD, não | `specs/prd/prd_workout_volume_tracker.md:231`; no `postgres:17.12` do projeto, `now() AT TIME ZONE 'America/Buenos_Aires'` responde `time zone "America/Buenos_Aires" not recognized` | Acrescentar uma nota na seção 10: os limites das semanas são calculados no backend (`metrics/service.py`), e a consulta é só ilustrativa |
| 3 | menor | Frase do README com o "e" repetido depois do acréscimo deste slice: "o slice 004 acrescentou …, e o slice 005 o …, e o slice 006 o …" | `README.md:100` | "o slice 004 acrescentou …, o slice 005, o …, e o slice 006, o …" |

### Conformidade

- **ADRs:**
  - ADR-0001: contribuições do catálogo, e os 13 grupos na ordem do ADR.
  - ADR-0002: carga efetiva com piso em zero, igual à do `GET /sets/day`.
  - ADR-0004: agregação em SQL no backend. O app só formata e arredonda para exibir.
  - ADR-0010: TanStack Query para os dados derivados (O1, opção a) e migration local v3 como passo novo.
  - ADR-0014: rota no router protegido; `PUBLIC_PATHS` sem mudança.
  - ADR-0015: tela `week` registrada no `_layout.tsx`, atrás da sessão.
  - ADR-0016: `number` no contrato.
  - Sem ADR novo, conforme a P5 do plan.
- **DoD (ADR-0012):**
  - ok: lint e testes locais, rascunho do handoff, status `qa`, README e PRD atualizados.
  - pendentes para o fechamento: roteiro do dono, CI, handoff final e `STATUS.md`.
- **Documentação:**
  - README: visão "Semana", rota, dependência e estrutura (achado 3).
  - `CLAUDE.md`: convenção de nome da branch de slice, e a branch a segue.
  - `STATUS.md`: slice 006 em `qa` e o 007 como próximo.
  - Handoff: a contagem de testes confere (345 e 241). Os desvios do plan listados conferem com o código.

### Resposta do dev

| # | Ação | Commit / justificativa |
|---|---|---|
| 1 | aceito, pendente | O CI roda quando o PR for aberto, o que depende do dono; o resultado entra no handoff antes do fechamento |
| 2 | corrigido | Nota na seção 10 do PRD, neste mesmo commit |
| 3 | corrigido | `README.md`, neste mesmo commit |

Só documentação, sem mudança de código: não há nova rodada de QA (`CLAUDE.md`).
