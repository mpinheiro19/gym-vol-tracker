# QA — Slice 004 — Outbox offline, sync, pull e cache do catálogo

> Escrito por um agente de QA em sessão nova ([ADR-0013](../../adr/0013-agentes-em-sessao-nova-para-spec-plan-e-qa.md)). O QA não altera código nem outros documentos do slice. Cada rodada nova é adicionada ao final; as anteriores não são apagadas.

## Rodada 1 — 21/12/2026

- **Commit avaliado:** `eef2a8b41bdd7b06a3b986e7ee67622b3bee1eb4` (branch `slice/004-outbox-sync-offline`, PR #7)
- **Veredito:** aprovado com ressalvas. Não há bloqueantes. O achado 1 (importante) deve ser corrigido antes do fechamento ou virar dívida com a decisão do dono. Os critérios do app no Android físico continuam pendentes do dono.

### Verificações executadas

A seção "Como rodar" do README e o setup mudaram em relação à `main` (nota de `make install` para `expo-sqlite` e `expo-network`, dependências novas em `apps/mobile/package.json`). Por isso tudo rodou num **clone limpo** da branch, com `.env` e `apps/mobile/.env` copiados dos `.env.example`, Node 24 (`.nvmrc` = 24.24.0) e o Postgres 16 local do ambiente (sem Docker).

Nota do ambiente: o Postgres local estava parado e sem o papel `gymvol`. O QA iniciou o cluster existente (`pg_ctlcluster 16 main start`) e criou o papel e o banco `gymvol` (o equivalente ao `make db-up`). Nenhum banco foi apagado nem recriado.

| Verificação | Comando / método | Resultado |
|---|---|---|
| Instalação | `make install` (clone limpo) | ok |
| Migrations e seed | `make migrate`, `make seed` | ok (0001 → 0004; 61 exercícios criados) |
| Lint | `make lint` | ok (ruff, eslint, prettier, typecheck) |
| Testes | `make test` | ok: backend 309 passed; JS 19 suítes, 152 testes |
| Contrato | `make check-client` | ok (sem diff em `packages/api-client`) |
| Bundle Android | `EXPO_OFFLINE=1 pnpm expo export --platform android` | ok (entry `.hbc` de 2,7 MB, sem erros) |
| LWW manual | `curl` em `POST /sets/sync`: T, T + 1 min (carga 65), T (carga 70), T − 1 min | `applied`, `applied`, `ignored`, `ignored`; `psql` mostra 65 |
| Tombstone manual | `deleted_at` com T + 2 min → `GET /sets/day`; versão T + 1 min; versão T + 3 min sem `deleted_at` | `applied` e o dia fica vazio; `ignored`; `applied` e a série volta ao dia |
| Faixa de datas manual | `performed_at` 1999-12-31T23:59:59Z; `0001-01-01T00:00:00+01:00`; `updated_at` 9999-12-31T23:00Z e `9999-12-31T23:59:59-10:00`; `deleted_at` 0001-01-01 | `422` com `performed_at_out_of_range`, `updated_at_in_future`, `deleted_at_out_of_range` e o `loc` de cada item; nada gravado |
| Recusa de assistência | barra fixa (`dip`) com −80 e peso do perfil 80 | `422 assistance_exceeds_body_weight`, `loc = ["body","sets",0,"weight_kg"]` |
| Pull manual | `GET /sets/changes?limit=2`; `since=xyz`; `since=` vazio; sem token; token inválido | `200` com `deleted_at`, `next_cursor` e `has_more`; `422 invalid_cursor` em `["query","since"]` (2×); `401` (2×) |
| Isolamento entre usuários | segundo usuário: `GET /sets/changes`; push com o `client_id` do primeiro e `updated_at` maior | `200` vazio (`next_cursor: null`); `409 client_id_conflict`, e a linha do primeiro usuário não muda |
| Cursor forjado | `since` = base64 de `v1|<data>|99999999999999999999` | **`500`** (`bigint out of range`). Ver achado 2 |
| Transações do `expo-sqlite` | leitura do `expo-sqlite` 58.0.19 (`withExclusiveTransactionAsync`, `Transaction.createAsync`) e reprodução com `node:sqlite` (2 conexões, WAL, `BEGIN`) | cada transação abre uma conexão nova, sem `busy_timeout`; uma segunda escrita concorrente falha com `database is locked`. Ver achado 1 |
| CI do commit avaliado | `gh api …/commits/eef2a8b…/check-runs` | `backend` (run 50703012955, job `check`): success; `js` (run 50703012941, job `test`): success |

### Critérios de aceite

| Critério (spec) | Status | Evidência |
|---|---|---|
| API: LWW por `updated_at` (T + 1 min `applied` e `server_updated_at` avança; T e T − 1 min `ignored`) | ok | `test_sets_lww.py::test_newer_version_is_applied`, `test_same_or_older_version_is_ignored`; `curl` + `psql` acima |
| API: mesmo `client_id` 3× = 1 registro | ok | `test_sets_sync.py::test_same_client_id_three_times_stores_one_set`, `test_sets_lww.py::test_retry_after_lost_response_does_not_duplicate` |
| API: update validado como criação | ok | `test_update_is_validated_like_a_creation`, `test_update_checks_the_load_against_the_new_exercise` |
| API: tombstone, restauração e versão antiga depois da exclusão (D5) | ok | `test_edit_after_delete`, `test_deleted_set_can_be_created_as_a_tombstone`; manual acima |
| API: faixa de datas (D7), nada gravado, `GET /sets/day` sem `500` | ok | `test_dates_out_of_range_are_refused_and_nothing_is_written`, `test_first_accepted_instant_is_2000`, `test_deleted_at_range`, `test_set_rules.py::test_datetime_error_bounds`; manual acima (inclusive offsets que levam o instante para o ano 0 ou 10000 em UTC) |
| API: `GET /sets/changes` (tudo, excluídas, ordem estável, páginas, empate na fronteira, só o que mudou depois, isolamento por usuário) | ok | `test_sets_changes.py`; manual acima |
| API: cursor inválido → `422`; sem token → `401`; proteção de rotas sem mudar `PUBLIC_PATHS` | ok, com ressalva | `test_invalid_since`, `test_set_cursor.py`, `test_route_protection.py`; `PUBLIC_PATHS` sem mudança no diff. Um cursor forjado com `id` fora do `bigint` dá `500` (achado 2, menor) |
| API: cliente TS com rota e tipos novos; `make check-client` | ok | `SetChanges`, `deleted_at` em `SetIn`/`WorkoutSet`, `id` em `Profile`; `make check-client` sem diff; CI verde |
| App: offline, na hora (US-2.1) | pendente do dono | roteiro do handoff, passo 2 |
| App: sobrevive ao fechamento e envia sozinho (US-3.1) | pendente do dono | passo 3; lógica coberta por `engine.test.ts` |
| App: rede volta com o app aberto (RF-C2) | pendente do dono | passo 4 |
| App: sem duplicação (US-3.2) | pendente do dono | passo 5; `engine.test.ts` (resposta perdida → `ignored`; dois `run()` → um push) |
| App: indicador (US-3.3) | pendente do dono | passos 1, 2 e 7; `summary.test.ts` |
| App: item recusado (D1) | pendente do dono | passo 7; `pushResult.test.ts` e `engine.test.ts` cobrem a interpretação do `422` |
| App: carga efetiva (D2) | pendente do dono | passos 2, 3 e 8; `format.test.ts`. O app não calcula a carga efetiva (`format.ts` só formata; nulo nas pendentes) |
| App: reinstalação (pull) | pendente do dono | passo 9; `engine.test.ts` (reinstalação com exclusões) |
| App: catálogo offline | pendente do dono | passo 10; `catalogState.test.ts` |
| App: sessão (D6) | pendente do dono | passo 11; `ownerCheck.test.ts`, `summary.test.ts`. Ver achado 3 sobre o texto do aviso |
| Testes Jest (lotes, respostas, espera, merge, contagem, migrations) | ok | 19 suítes, 152 testes, SQL real no `node:sqlite` |
| Verificação no Android físico com Expo Go | pendente do dono | roteiro de 12 passos no handoff |
| `make lint`, `make test` e `make check-client` local e no CI | ok | clone limpo; CI `backend` e `js` success no `eef2a8b` |
| Integração do sync no backend (retry, lote parcial, edição depois de exclusão, reinstalação via pull) | ok | `test_sets_lww.py`, `test_sets_sync.py`, `test_sets_changes.py` |
| DoD (README, `STATUS.md` sem a dívida das datas, PRD, ADR, handoff para o 005) | pendente (fechamento) | README, PRD v1.8 e o rascunho do handoff com as instruções para o 005 estão prontos. A dívida das datas ainda consta no `STATUS.md`; o handoff diz que sai no fechamento |

### Achados

| # | Severidade | Achado | Evidência | Sugestão |
|---|---|---|---|---|
| 1 | importante | **O driver do `expo-sqlite` não serializa as escritas, ao contrário do que o código e o driver de teste assumem.** O `SqlDriver.transaction` promete "nothing else runs in the middle" (`driver.ts`), e o `expoDriver.ts` diz "Exclusive: no other query of the app can run between the statements of the task". O `withExclusiveTransactionAsync` do `expo-sqlite` 58 abre uma **conexão nova** a cada transação (`Transaction.createAsync`, `useNewConnection: true`) com um `BEGIN` comum, e nem o `expo-sqlite` nem o app definem `busy_timeout`. A documentação da própria função avisa: "the other async write queries will abort with `database is locked` error". Resultado: duas transações concorrentes, ou uma escrita fora de transação (`recordFailure`, `setMeta`, `writeCatalog`) durante uma transação, falham na hora, em vez de esperar. No app isso acontece, por exemplo, quando o `mergeServerSets` do `GET /sets/day` de "Hoje" (a cada foco) cruza com o `markSynced` ou o merge do pull do motor (logo depois de salvar, ao voltar para "Hoje"), ou quando o dono salva uma série durante um pull longo (reinstalação, páginas de 500). Não há perda de dados (cada transação é atômica e o motor tenta de novo), mas aparecem falhas espúrias: "Não foi possível salvar no aparelho." no formulário, o refresh de "Hoje" ignorado em silêncio, e o "Descartar" falhando sem aviso (`index.tsx`, `discardRejected(...).then(changed)` sem `catch`). O driver de teste (`nodeDriver.ts`) serializa as transações numa fila em JS e usa uma conexão só, então os testes não pegam o problema | `apps/mobile/src/db/expoDriver.ts:24-31`; `apps/mobile/src/db/driver.ts:17-21`; `apps/mobile/src/db/__tests__/nodeDriver.ts:21-22,57-70`; `node_modules/expo-sqlite/src/SQLiteDatabase.ts` (linhas 156-201 e 801-806); reprodução com `node:sqlite` (2 conexões no mesmo arquivo, WAL, `BEGIN`; a 2ª escrita e uma escrita na conexão principal dão `database is locked`) | Serializar todo acesso ao banco no `expoDriver` com uma fila em JS (transações e comandos avulsos na mesma fila, como o `nodeDriver` já faz para as transações), ou usar uma conexão só com `withTransactionAsync` atrás dessa fila. Alternativa mais fraca: `PRAGMA busy_timeout` em cada conexão e `BEGIN IMMEDIATE`. Ajustar o comentário do `driver.ts`/`expoDriver.ts`, fazer o driver de teste refletir a mesma semântica, com um teste de duas escritas concorrentes (por exemplo, `recordSet` durante um `mergeServerSets`), e tratar o erro do "Descartar" com um aviso |
| 2 | menor | **Cursor forjado com `id` fora do `bigint` responde `500`.** O `decode_cursor` aceita qualquer inteiro, e o Postgres falha na comparação da tupla. A spec pede `422` para cursor inválido. Só acontece com um cursor montado à mão (o app nunca altera o cursor), mas é um `500` alcançável por qualquer cliente autenticado | `backend/src/gymvol/sets/cursor.py:32-43`; `GET /sets/changes?since=djF8MjAyNi0xMi0yMVQwMDo0OToyNC43MTgxNjgrMDA6MDB8OTk5OTk5OTk5OTk5OTk5OTk5OTk5` → `500`, log `psycopg.errors.NumericValueOutOfRange: bigint out of range` | No `decode_cursor`, recusar `id` fora de `1..2**63-1` (e, se quiser, `server_updated_at` fora da faixa do Postgres) com `InvalidCursorError`; acrescentar o caso aos parâmetros de `test_set_cursor.py::test_invalid_cursors` e um teste da rota |
| 3 | menor | **O aviso do "Sair" promete enviar séries que não serão enviadas.** O `signOutWarning` soma pendentes e recusadas (`pending + errors`) e diz "N séries ainda não foram enviadas. Elas serão enviadas quando você entrar de novo." As recusadas (D1) ficam fora dos lotes e nunca são enviadas sem o "Descartar" ou a edição do 005 | `apps/mobile/src/sync/summary.ts:14-22`; `apps/mobile/src/local/outbox.ts:52-58` (`nextBatch` exclui `rejected_code`) | Separar no texto: "N séries ainda não foram enviadas… " para as pendentes e "M com erro não serão enviadas" para as recusadas (ou contar só as pendentes na promessa). Ajustar o `summary.test.ts` |

### Conformidade

- **ADRs:**
  - ADR-0004: o app não calcula a carga efetiva. Ela só vem do servidor e fica em cache; é nula nas séries pendentes (`format.ts`, `fromServer`, `recordSet`).
  - ADR-0006: o LWW por `updated_at` é igual no servidor (`ON CONFLICT … WHERE updated_at <`) e no aparelho (`mergeDecision`). O push é idempotente por `client_id`. O tombstone vai por `deleted_at`. O pull usa um cursor opaco `(server_updated_at, id)`, com `clock_timestamp()` depois da trava da linha do usuário.
  - ADR-0010: `expo-sqlite`, migrations por `PRAGMA user_version`, série e outbox na mesma transação. Ver o achado 1 sobre a concorrência entre transações.
  - ADR-0014: `GET /sets/changes` fica no router protegido, sem mudar `PUBLIC_PATHS`, e o `test_route_protection.py` cobre a rota.
  - ADR-0009: o cliente foi regenerado e o `check-client` passa.
  - As dependências novas entraram por `pnpm expo install` (`expo-sqlite` como plugin no `app.json`).
  - Nenhum ADR novo era necessário: as recomendações de D1 a D7 cabem nos ADRs existentes, como diz a spec.
- **DoD (ADR-0012):**
  - `make lint` e `make test` passam (clone limpo e CI).
  - Os critérios da API foram verificados.
  - Os critérios do app estão pendentes do dono no aparelho.
  - O handoff está em rascunho, com o roteiro do dono e as instruções para o 005.
  - Falta o fechamento: veredito final, `STATUS.md` sem a dívida das datas do push (resolvida neste slice) e o histórico de fechamentos.
- **Documentação:**
  - O README traz a seção "Modo offline", a estrutura (`src/db`, `src/local`, `src/sync`), as rotas, a nota de `make install` e o `make test-js` com Node 24.
  - O PRD v1.8 traz o critério da US-3.3 e a nota na US-2.1.
  - O `STATUS.md` está em `qa`.
  - Os desvios do plano estão registrados no handoff (portão assíncrono do motor, recomeço do cursor ilegível, recarga do seletor, `setFieldErrors` sem uso, nomes dos arquivos de teste, conferência no Expo Go adiada).
  - O `CLAUDE.md` não precisa de mudança. Se o achado 1 mudar o driver, vale atualizar a nota "Testes do app com SQL real" do handoff.

### Resposta do dev

| # | Ação | Commit / justificativa |
|---|---|---|
| 1 | Corrigido | `0e1f029`: fila única em JS (`src/db/serial.ts`) para todo acesso ao banco, comandos avulsos e transações. O `expoDriver` usa uma conexão só, com `BEGIN`/`COMMIT` dentro da fila, no lugar do `withExclusiveTransactionAsync`. O `nodeDriver` passou a ter a mesma semântica. Comentários do `driver.ts` e do `expoDriver.ts` ajustados (chamar o driver dentro de uma transação esperaria para sempre: use o `tx`). Testes novos: `serial.test.ts` (ordem e falha que não para a fila) e, em `repository.test.ts`, `recordSet` + `mergeServerSets` + `markSynced` + `setMeta` ao mesmo tempo, e um comando enfileirado durante uma transação que roda depois dela. O "Descartar" mostra "Não foi possível descartar" se falhar. `expo export --platform android` sem erros |
| 2 | Corrigido | `ddeab56`: `decode_cursor` recusa `id` fora de `1..2**63-1` com `InvalidCursorError` (`422 invalid_cursor`). Casos `0`, `-1`, `2**63` e 20 dígitos em `test_set_cursor.py::test_invalid_cursors`, o maior `bigint` aceito, e o cursor do achado em `test_sets_changes.py::test_invalid_since` |
| 3 | Corrigido | `0e1f029`: o `signOutWarning` separa as pendentes ("serão enviadas quando você entrar de novo") das recusadas ("foram recusadas pela API e continuam só no aparelho"). `summary.test.ts` ajustado |

`make lint`, `make test` (315 no backend, 156 no JS) e `make check-client` passam localmente.

## Rodada 2 — 21/12/2026

- **Commit avaliado:** `52636326c9ea1fe19119d1f06e762a2f5adad0d7` (branch `slice/004-outbox-sync-offline`, PR #7)
- **Veredito:** aprovado com ressalvas. Os três achados da rodada 1 estão corrigidos, e não há bloqueantes nem achados importantes. Fica um achado menor novo (4), que pode ser corrigido ou virar dívida. Os critérios do app no Android físico continuam pendentes do dono.

### Verificações executadas

Entre a rodada 1 (`eef2a8b`) e este commit, a seção "Como rodar" do README e o setup não mudaram (o diff só toca `apps/mobile/src`, `backend/src/gymvol/sets/cursor.py`, testes, `handoff.md` e `qa.md`). Por isso os comandos rodaram no próprio repo, com Node 24 e o Postgres 16 local já em execução.

| Verificação | Comando / método | Resultado |
|---|---|---|
| Escopo das correções | `git diff eef2a8b 5263632` | só os arquivos dos achados 1 a 3, os testes novos e os documentos do slice |
| Lint | `make lint` | ok (ruff, eslint, prettier, typecheck) |
| Testes | `make test` | ok: backend 315 passed; JS 20 suítes, 156 testes |
| Contrato | `make check-client` | ok (sem diff em `packages/api-client`) |
| Bundle Android | `EXPO_OFFLINE=1 pnpm expo export --platform android` | ok (entry `.hbc` de 2,7 MB, sem erros) |
| Cursor forjado (achado 2) | API local na porta 8765, token do usuário 1; `GET /sets/changes?since=…` com o cursor da rodada 1 (`id` de 20 dígitos), `id` = 2^63, `id` = 0 e `id` = 2^63 − 1 | `422 invalid_cursor` em `["query","since"]` nos três primeiros; `200` no maior `bigint`. Nenhum traceback no log |
| Cursor com instante nos extremos | `since` com `0001-01-01T00:00:00+01:00`, `0001-01-01T00:00:00+00:00`, `9999-12-31T23:59:59-10:00` e `9999-12-31T23:59:59+00:00` | `200` em todos, sem `500` |
| Fila única do banco (achado 1) | leitura de `src/db/serial.ts`, `expoDriver.ts`, `nodeDriver.ts`, `driver.ts` e de todas as chamadas a `transaction(` no app (`engine.ts`, `migrations.ts`, `local/sets.ts`) | uma conexão só; comandos avulsos e transações na mesma fila; uma tarefa que falha não para a fila. Nenhum corpo de transação chama o driver de fora (só o `tx`), então não há espera infinita. O `DatabaseProvider` abre o banco uma vez por processo e nada mais abre outra conexão. Testes novos em `serial.test.ts` e `repository.test.ts` (`concurrent writes`) |
| "Descartar" com falha | `apps/mobile/src/app/index.tsx` | a falha mostra "Não foi possível descartar" |
| Aviso do "Sair" (achado 3) | `summary.ts` e `summary.test.ts` | pendentes e recusadas aparecem separadas; a promessa de envio vale só para as pendentes |
| CI do commit avaliado | `gh api …/commits/5263632…/check-runs` e `…/actions/runs/<id>` | `backend` (run 50703856614, job `check`): success; `js` (run 50703856586, job `test`): success |

### Critérios de aceite

Os critérios da API e dos testes seguem como na rodada 1 (ok), reconfirmados por `make test`, `make check-client` e CI. A única mudança na API é a do cursor, reconfirmada à mão acima. Os critérios do app no aparelho seguem pendentes do dono: a camada de banco mudou nesta rodada e ainda não passou pelo roteiro do handoff no Android.

| Critério (spec) | Status | Evidência |
|---|---|---|
| API: LWW, idempotência, update validado, tombstone, faixa de datas, `GET /sets/changes` | ok | `test_sets_lww.py`, `test_sets_sync.py`, `test_sets_changes.py`, `test_set_rules.py` (315 passed); verificações manuais da rodada 1 (o código dessas rotas não mudou) |
| API: cursor inválido → `422`; sem token → `401`; proteção de rotas sem mudar `PUBLIC_PATHS` | ok | `test_set_cursor.py::test_invalid_cursors` (com `0`, `-1`, `2**63` e 20 dígitos), `test_largest_bigint_id_is_accepted`, `test_sets_changes.py::test_invalid_since`; manual acima. O `500` da rodada 1 sumiu |
| API: cliente TS; `make check-client` | ok | sem diff; CI verde |
| App: offline, sobrevive ao fechamento, rede volta, sem duplicação, indicador, item recusado, carga efetiva, reinstalação, catálogo offline | pendente do dono | roteiro de 12 passos do handoff; lógica coberta pelos testes Jest. O driver real do `expo-sqlite` não roda no Jest: só o roteiro no aparelho exercita a fila nova com o banco real |
| App: sessão (D6) | pendente do dono | passo 11 (texto atualizado no handoff); `summary.test.ts` cobre o aviso com pendentes e recusadas |
| Testes Jest (lotes, respostas, espera, merge, contagem, migrations, concorrência) | ok | 20 suítes, 156 testes, SQL real no `node:sqlite` |
| Verificação no Android físico com Expo Go | pendente do dono | roteiro de 12 passos no handoff |
| `make lint`, `make test` e `make check-client` local e no CI | ok | acima; CI `backend` e `js` success no `5263632` |
| DoD (README, `STATUS.md` sem a dívida das datas, PRD, ADR, handoff para o 005) | pendente (fechamento) | igual à rodada 1. A dívida das datas do push ainda consta no `STATUS.md` |

### Reverificação dos achados da rodada 1

| # | Status | Evidência |
|---|---|---|
| 1 | corrigido | `expoDriver.ts` usa uma conexão e `BEGIN`/`COMMIT`/`ROLLBACK` dentro da fila de `serial.ts`, sem o `withExclusiveTransactionAsync`; o `nodeDriver` tem a mesma semântica (fila para comandos e transações). Os comentários de `driver.ts` e `expoDriver.ts` descrevem o comportamento real. Testes de concorrência novos passam. O "Descartar" avisa a falha |
| 2 | corrigido | `decode_cursor` recusa `id` fora de `1..2**63-1`; testes de unidade e de rota; manual acima |
| 3 | corrigido | `signOutWarning` separa pendentes e recusadas; `summary.test.ts` e o passo 11 do handoff atualizados |

### Achados

| # | Severidade | Achado | Evidência | Sugestão |
|---|---|---|---|---|
| 4 | menor | **Um `ROLLBACK` que falha esconde o erro original da transação.** No `expoDriver`, o `catch` faz `await db.execAsync('ROLLBACK')` e depois `throw err`. Se o `ROLLBACK` falhar (por exemplo, quando o SQLite já desfez a transação sozinho, num disco cheio ou erro de E/S, e responde "cannot rollback - no transaction is active"), a promessa rejeita com o erro do `ROLLBACK`, e o erro real se perde. Não há perda de dados nem trava da fila (a tarefa termina e a fila segue). O efeito é só no diagnóstico, num caso raro. O `nodeDriver` tem o mesmo padrão | `apps/mobile/src/db/expoDriver.ts:44-46`; `apps/mobile/src/db/__tests__/nodeDriver.ts:68-70` | Envolver o `ROLLBACK` num `try/catch` que ignora a falha dele e relança o `err` original (ou só fazer o `ROLLBACK` quando `db.isInTransactionAsync()` for verdadeiro). Pode virar dívida |

### Conformidade

- **ADRs:**
  - ADR-0010: o banco local continua no `expo-sqlite`, com WAL e migrations por `PRAGMA user_version`. A troca do `withExclusiveTransactionAsync` por uma conexão com fila em JS é detalhe de implementação, não decisão de arquitetura, e está registrada nos desvios do handoff. Nenhum ADR novo é necessário.
  - ADR-0006: o cursor continua opaco; a validação nova do `id` só recusa cursores que o endpoint nunca emite.
  - ADR-0004, ADR-0009 e ADR-0014: sem mudança desde a rodada 1 (cliente sem diff, `PUBLIC_PATHS` intocado, carga efetiva só do servidor).
- **DoD (ADR-0012):**
  - `make lint` e `make test` passam (local e CI).
  - Os critérios da API estão verificados; os do app, pendentes do dono no aparelho.
  - Falta o fechamento: roteiro do dono, `STATUS.md` (sem a dívida das datas do push, com o histórico) e o handoff final.
- **Documentação:**
  - O handoff traz o driver novo (uma conexão, fila única), o desvio do plano, a nota sobre usar só o `tx` dentro de uma transação, as contagens de testes atualizadas e o passo 11 com o texto novo do aviso.
  - README e `CLAUDE.md` não precisam de mudança nesta rodada.

### Resposta do dev

| # | Ação | Commit / justificativa |
|---|---|---|
| 4 | Dívida técnica | Só afeta o diagnóstico (sem perda de dados, a fila não trava). Registrado no `STATUS.md` e no handoff, para corrigir junto da próxima mudança na camada de banco (slice 005): `ROLLBACK` num `try/catch` que relança o erro original, nos dois drivers. Sem mudança de código nesta rodada, então não há rodada 3 (`CLAUDE.md`) |

**Verificação do dono (21/12/2026):** o dono seguiu o roteiro de 12 passos do handoff num Android físico com Expo Go, depois das correções da rodada 1, e informou que passou. Os critérios do app marcados como "pendente do dono" passam a "ok (verificado pelo dono)".
