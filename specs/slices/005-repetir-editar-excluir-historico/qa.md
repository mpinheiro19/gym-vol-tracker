# QA — Slice 005 — Repetir série, editar e excluir + histórico por exercício

> Escrito por um agente de QA em sessão nova ([ADR-0013](../../adr/0013-agentes-em-sessao-nova-para-spec-plan-e-qa.md)). O QA não altera código nem outros documentos do slice. Cada rodada nova é adicionada ao final; as anteriores não são apagadas.

## Rodada 1 — 21/12/2026

- **Commit avaliado:** `0ad4126` (branch `claude/modest-lamport-d6lcex`, sem PR aberto), comparado com `origin/main` (`81f29e0`)
- **Veredito:** aprovado com ressalvas. Não há bloqueantes. Os critérios do app no Android físico continuam pendentes do dono. O CI não rodou porque não há PR (achado 2). O achado 1 (menor) pode ser corrigido ou virar dívida.

### Verificações executadas

O setup mudou em relação à `main`: dependência nova em `apps/mobile/package.json` (`@react-native-community/datetimepicker` 9.2.1), plugin no `app.json` e uma nota nova de `make install` na seção "Como rodar" do README. Por isso tudo rodou num **clone limpo** da branch, com o `.env` do repositório, Node 24.11 e o Postgres 16 local do ambiente (sem Docker).

Para os testes manuais da API, o QA criou um banco próprio (`gymvol_qa005`), aplicou as migrations, rodou o seed, criou um usuário de teste com 80 kg e subiu uma API dele na porta 8767. No fim, o QA parou essa API e apagou esse banco. O banco de dev não foi tocado.

| Verificação | Comando / método | Resultado |
|---|---|---|
| Instalação | `make install` (clone limpo) | ok |
| Lint | `make lint` | ok (ruff, ruff format, eslint via `expo lint`, prettier, typecheck) |
| Testes | `make test` | ok: backend 323 passed; JS 26 suítes, 210 testes |
| Contrato | `make check-client` | ok, sem diff em `packages/api-client/` |
| Bundle Android | `EXPO_OFFLINE=1 pnpm expo export --platform android` | ok (entry `.hbc` de 2,8 MB, sem erros) |
| Migrations e seed (banco do QA) | `alembic upgrade head`, `gymvol-catalog seed` | ok (0001 → 0004, sem migration nova; 61 exercícios) |
| D5 manual, tombstone com carga inválida | barra fixa (`pull_up`) com `−20` → `applied`; o mesmo `client_id` com `updated_at` maior, `deleted_at` e `−85` → `applied` | `GET /sets/day` vazio; `GET /sets/changes` devolve `weight_kg −85`, `deleted_at` e `effective_load_kg 0.0` (sem `500`) |
| D5 manual, restauração | versão mais nova sem `deleted_at` com `−85` | `422 assistance_exceeds_body_weight` em `["body","sets",0,"weight_kg"]`; o `psql` mostra a linha sem mudança (`−85`, excluída). Com `−20` → `applied`, e a série volta ao `GET /sets/day` |
| D5 manual, outras regras | tombstone com `exercise_id` 999999; `deleted_at` em 1999; `updated_at` em 2099; `weight_kg −500` | `422 unknown_exercise`, `deleted_at_out_of_range`, `updated_at_in_future` e o `greater_than_equal` do Pydantic, cada um com o `loc` do item; nada gravado |
| D5 manual, carga externa negativa | supino com `−5`: tombstone; série normal | `applied`; `422 negative_external_load` |
| Revisão de código | diff `origin/main...HEAD` (backend `service.py`; app `db/`, `local/`, `sets/`, telas) | conforme o plan. Ver achado 1 |
| Reprodução do achado 1 | teste Jest temporário no clone (removido depois), com o motor real e uma API falsa que recusa `updated_at` mais de 1 h no futuro | o tombstone recusado fica com `sync_state = 'error'`, fora de "Hoje" e do histórico, e o `pendingSummary` fica em `{ errors: 1 }` |
| CI do commit avaliado | `gh api …/commits/0ad4126/check-runs`, `…/actions/runs?branch=…`, `…/pulls?head=…` | sem check runs, sem runs e sem PR. O workflow só roda em `push` na `main` e em `pull_request`. Ver achado 2 |

### Critérios de aceite

| Critério (spec) | Status | Evidência |
|---|---|---|
| API: tombstone com `−85` sobre barra fixa com `−20` (perfil 80) `applied` e fora do `GET /sets/day`; sem `deleted_at` → `422`, nada gravado; `exercise_id` inexistente e datas fora da faixa → `422` (D5) | ok | `test_sets_lww.py`: `test_tombstone_with_an_invalid_load_is_applied`, `test_the_same_version_without_deleted_at_is_refused`, `test_tombstone_keeps_the_other_rules`, `test_restore_after_an_invalid_tombstone_checks_the_load`, `test_mixed_batch_with_an_invalid_tombstone`, `test_tombstone_with_a_negative_external_load_is_applied`; teste manual com `curl` + `psql` acima |
| API: testes de LWW, tombstone e pull do 004 passando; `make check-client` sem mudança | ok | 323 testes passando; `packages/api-client/` fora do diff; `make check-client` sem diff |
| App: Repetir (US-2.2), só preenche, 2 toques, ≤ 10 s | pendente do dono | passo 2 do roteiro. Código: `index.tsx` abre `/sets/new?repeat=<client_id>`, sem "Repetir" nas recusadas; `new.tsx` só grava no "Salvar"; `repeatForm` coberto em `prefill.test.ts` |
| App: Repetir offline | pendente do dono | passo 3; o caminho é o `recordSet` do slice 004 |
| App: pré-preenchimento (RF-B2, D2) | pendente do dono | passo 4; `lastSetForPrefill` (`edits.test.ts`: trabalho antes do aquecimento, só aquecimentos, sem excluídas e recusadas, empate, outro exercício); `prefillForm`/`isUntouched` em `prefill.test.ts` |
| App: editar | pendente do dono | passo 5; `editSet` (`edits.test.ts`), mesmo `client_id`, `pending`, carga efetiva nula |
| App: editar data e hora (D3), futuro bloqueado | pendente do dono | passos 1 e 6; `performedAt.test.ts`; `DateTimePickerAndroid` com `maximumDate`/`minimumDate`; o bundle Android compila com a dependência |
| App: trocar o exercício na edição | pendente do dono | passo 7; `edits.test.ts` (cópia do exercício e `exercise_id` do payload) |
| App: excluir (US-2.4), com confirmação | pendente do dono | passo 9; `deleteSet` em `edits.test.ts`; `Alert` com "Cancelar"/"Excluir" em `sets/[clientId].tsx` |
| App: excluir offline; excluída antes do envio vira uma linha só | pendente do dono | passo 10; `engine.test.ts` (`deleted before its first push…`) |
| App: editar antes do sync → uma linha só | pendente do dono | passo 11; `engine.test.ts` (`edited twice before the sync…`) |
| App: corrigir uma série recusada | pendente do dono | passo 12; `engine.test.ts` (`a refused set fixed by an edit syncs…`) |
| App: edição recusada de série já sincronizada (D5), sem "Descartar" | pendente do dono | passo 8; `engine.test.ts` (`a refused edit of a synced set cannot be discarded, but can be deleted`); `index.tsx` mostra "Descartar" só com `server_id === null && !pushed` |
| App: histórico (RF-B4), ordem, dias, D7, marcações, offline, vazio, desativado | pendente do dono | passos 13 e 14; `exerciseHistory` (`edits.test.ts`, inclusive páginas com empate), `history.test.ts`, `format.test.ts` (sem "kg efetivos") |
| App: reinstalação | pendente do dono | passo 15; `engine.test.ts` do 004 (reinstalação com exclusões) |
| Testes Jest: transação com a outbox, mesma posição, recusa limpa, `updated_at` crescente, cópia do Repetir, pré-preenchimento, histórico, `ROLLBACK` | ok | `edits.test.ts` (`failNext('INSERT INTO outbox')`, `seq` mantido, `rejected_code` limpo), `versioning.test.ts`, `prefill.test.ts`, `history.test.ts`, `transaction.test.ts` (o erro original volta e a fila continua), `migrations.test.ts` (v2 a partir de um banco v1 com dados) |
| Merge do pull e do `GET /sets/day` mantém a edição e a exclusão locais pendentes | ok | `engine.test.ts` (`a pull with an older server version keeps the pending edit and delete`, com `mergeServerSets` sem cursor) |
| Verificação do dono num Android físico com o roteiro do handoff | pendente do dono | roteiro de 16 passos no handoff |
| `make lint`, `make test` e `make check-client` local e no CI | ok local; CI pendente | clone limpo ok; nenhum run de CI para o `0ad4126` (achado 2) |
| DoD (README, `STATUS.md` sem a dívida do `ROLLBACK`, PRD, ADR, handoff para o 006) | pendente (fechamento) | README, PRD v1.9 e o rascunho do handoff com as instruções para o 006 estão prontos. A dívida do `ROLLBACK` ainda consta no `STATUS.md`; o handoff diz que sai no fechamento |

### Achados

| # | Severidade | Achado | Evidência | Sugestão |
|---|---|---|---|---|
| 1 | menor | Um tombstone recusado pela API some da UI, mas fica para sempre como erro. O `deleteSet` grava `deleted_at` na linha local antes do envio. Se a API recusar o tombstone por uma regra que a D5 manteve (na prática, `updated_at_in_future` com o relógio do aparelho mais de 1 h adiantado; em teoria, também `unknown_exercise`), a série fica com `sync_state = 'error'`, mas `daySets` e `exerciseHistory` filtram `deleted_at IS NULL`. O indicador continua em "1 com erro", e nenhuma tela mostra a série para editar ou descartar. Uma entrada recusada não volta ao `nextBatch`, então corrigir o relógio não resolve. Com `pushed = 1`, nem o `discardRejected` a apagaria. Só limpar os dados do app resolve. O cenário exige relógio errado, por isso a severidade é menor. O plan aceitou o risco do relógio para a edição ("a série fica 'Não enviada' … e pode ser corrigida depois"), mas o caso da exclusão não foi tratado | `src/local/sets.ts` (`deleteSet`, `daySets`, `exerciseHistory`, `pendingSummary`); `src/local/outbox.ts` (`nextBatch` com `rejected_code IS NULL`); reprodução Jest temporária: depois do `deleteSet` e do push recusado, `{ sync_state: 'error', deleted_at: …, error_code: 'updated_at_in_future' }`, `pendingSummary` `{ pending: 0, errors: 1 }`, 0 linhas em "Hoje" e no histórico | Uma das opções: mostrar as séries recusadas mesmo com `deleted_at` (em "Hoje" ou no histórico), marcadas como "Exclusão não enviada", com a edição ou o "Descartar"; ou, no `deleteSet` de uma série recusada com `pushed = 0`, apagar como o "Descartar". Se não for corrigido agora, registrar como dívida |
| 2 | menor | O CI não rodou para o commit avaliado. Não há PR aberto, e o workflow só dispara em `push` na `main` e em `pull_request`. O critério "local e no CI" e o item "Testes e lint passando (local + CI)" do DoD ficam pendentes. O handoff já diz "CI: a conferir no PR" | `gh api` sem check runs, sem runs e sem PR para a branch; `.github/workflows/*.yml` | Abrir o PR antes do fechamento e registrar o resultado do CI no handoff. A próxima rodada de QA, se houver, confere o CI |
| 3 | menor | A tarefa 7 do `plan.md` (documentação e entrega ao QA) continua desmarcada, embora o commit `0ad4126` a tenha feito (PRD v1.9, README, rascunho do handoff, status `qa`) | `plan.md`, seção "Tarefas", item 7 `[ ]` | Marcar a tarefa no fechamento |

### Conformidade

- **ADRs:**
  - ADR-0004: o app não calcula métricas. O histórico e o "Última: …" mostram a carga como registrada (`formatLoggedLoad` força `effective_load_kg: null`). A edição zera o cache da carga efetiva até o servidor devolver o valor.
  - ADR-0002: a sobrecarga negativa só é aceita em `bodyweight`. O D5 só dispensa a regra da carga para tombstones, e a restauração volta a passar por ela (verificado com `curl`).
  - ADR-0006: a edição e a exclusão usam o mesmo `client_id` com `updated_at` crescente (`nextVersionAt`), e a exclusão é sempre tombstone.
  - ADR-0010: a migration local v2 é um passo novo; o passo 1 não foi editado.
  - ADR-0014: nenhuma rota nova; `PUBLIC_PATHS` sem mudança.
  - ADR-0015: a rota `sets/[clientId]` está registrada no `_layout.tsx`.
  - CLAUDE.md: a dependência foi instalada com `expo install` (versão do `bundledNativeModules` do SDK 58).
  - Sem ADR novo para o slice, conforme a P10 do plan. A branch também traz o relatório do SPIKE-01 e o ADR-0018 com status "Proposto". Eles não fazem parte do slice e não contrariam nenhum ADR aceito.
- **DoD (ADR-0012):**
  - ok: lint e testes locais; handoff em rascunho; status `qa` no `STATUS.md`; README e PRD atualizados.
  - pendentes para o fechamento: verificação do dono no aparelho; CI (achado 2); saída da dívida do `ROLLBACK` da tabela do `STATUS.md`; checklist do handoff.
- **Documentação:**
  - README: a nota do `make install` cita a dependência nova; há a seção "Repetir, editar, excluir e histórico", o "Descartar" com a regra nova e a estrutura com `src/components/` e `sets/[clientId]`.
  - PRD v1.9: RF-B2, RF-B3, RF-B4, US-2.2 e US-2.4.
  - `STATUS.md`: o 005 em `qa` e a linha do SPIKE-01.
  - Handoff: lista os desvios do plan (`pushed` também quando a entrada continua na fila, `isUnchanged`, o fallback fora do Android, "Exercício fora do catálogo.") e as instruções para o 006.
  - `CLAUDE.md`: sem mudança necessária.

### Resposta do dev

| # | Ação | Commit / justificativa |
|---|---|---|
| 1 | | |
| 2 | | |
| 3 | | |
