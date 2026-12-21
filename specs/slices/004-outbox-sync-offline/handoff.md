# Handoff — Slice 004 — Outbox offline, sync, pull e cache do catálogo

- **Concluído em:** 21/12/2026, depois de 2 rodadas de QA ([qa.md](qa.md)), "aprovado com ressalvas" e sem bloqueantes
- **Commits/PR:** [#7](https://github.com/mpinheiro19/gym-vol-tracker/pull/7) (branch `slice/004-outbox-sync-offline`)

## Entregue

- **Backend, faixa de datas (D7, dívida do slice 003):** `gymvol/sets/rules.py` ganha `MIN_SET_DATETIME` (`2000-01-01T00:00Z`) e `datetime_error`. `performed_at`, `updated_at` e `deleted_at` fora de `[2000-01-01, agora + 1 h]` → `422` com `<campo>_out_of_range` ou `<campo>_in_future`, `loc = ["body", "sets", i, campo]`, lote atômico, nada gravado. O `performed_at_in_future` do 003 continua com o mesmo código.
- **Backend, LWW e tombstone (US-3.2, D5):**
  - `SetIn` ganha `deleted_at` opcional.
  - O push faz `INSERT … ON CONFLICT (client_id) DO UPDATE … WHERE user_id igual AND updated_at menor`, item por item. A linha escrita é `applied`; um `updated_at` igual ou menor é `ignored`, e o reenvio continua idempotente. Um `client_id` de outro usuário continua `409`, com rollback de tudo.
  - Um update passa pelas mesmas validações da criação, com o `load_type` do exercício novo.
  - Uma versão mais nova com `deleted_at` exclui a série; uma mais nova sem `deleted_at` a restaura.
  - `server_updated_at = clock_timestamp()` no insert e em todo update aplicado, com a linha do usuário travada (`FOR UPDATE`) no início do push (P1). Assim o `server_updated_at` só cresce para cada usuário, e o pull não passa por cima de uma série ainda não confirmada. Sem migration nova.
- **Backend, pull (D4):** `GET /sets/changes?since=&limit=` (`listSetChanges`, protegida; `PUBLIC_PATHS` sem mudança):
  - `limit` de 1 a 500, padrão 500;
  - ordem `(server_updated_at, id)`, inclusive excluídas (com `deleted_at`) e exercícios inativos;
  - resposta `{ sets, next_cursor, has_more }` no formato `WorkoutSet` (com `effective_load_kg` do peso atual do perfil);
  - cursor opaco `base64url("v1|<server_updated_at UTC com µs>|<id>")` em `gymvol/sets/cursor.py`. Sem mudanças, `next_cursor` = o `since` recebido (e `null` só sem séries). Cursor ilegível → `422 invalid_cursor` em `["query", "since"]`.
- **Backend, perfil (O1):** `Profile` ganha `id` (somente leitura).
- **Contrato:** cliente regenerado. `WorkoutSet` ganha `deleted_at` (sempre `null` no `GET /sets/day`), `SetIn` ganha `deleted_at`, `Profile` ganha `id`; `@gymvol/api-client` exporta `SetChanges`.
- **App, banco local (ADR-0010):** `expo-sqlite` e `expo-network` instalados com `pnpm expo install` (o `expo-sqlite` entrou como plugin no `app.json`).
  - `src/db/`: interface `SqlDriver` (`exec`, `run`, `all`, `first`, `transaction`), driver do `expo-sqlite` (WAL, `foreign_keys`, uma conexão só) e `DatabaseProvider`, acima do `SessionProvider` (os dados sobrevivem à sessão). Todo acesso ao banco, comandos avulsos e transações, passa por uma fila em JS (`src/db/serial.ts`; QA rodada 1, achado 1). Migrations por `PRAGMA user_version`; a versão 1 cria `sets` (espelho local), `outbox`, `catalog` e `meta`.
  - Nos testes, um driver sobre o `node:sqlite` (`src/db/__tests__/nodeDriver.ts`) roda o SQL de verdade no Jest (P9). Precisa do Node 24 (`.nvmrc`, CI).
- **App, repositório local (`src/local/`):** `recordSet` grava a série (`pending`) e a entrada da outbox numa transação; `upsertOutbox` (uma entrada por série, mesma posição; P6); `nextBatch` (até 100, sem as recusadas); `markSynced` (só tira da fila a versão enviada); `markRejected`; `recordFailure`; `discardRejected`; `mergeServerSets` (página e cursor na mesma transação); `daySets`; `pendingSummary`; `readCatalog`/`writeCatalog`; `getMeta`/`setMeta`. Todas as datas guardadas em ISO UTC com milissegundos.
- **App, motor de sync (`src/sync/`, lógica pura):**
  - `pushResult.ts`: `applied`/`ignored` → sincronizada; `422` → recusa os itens do `loc` com o primeiro código, e o resto do lote volta na hora (D1); `409` → reenvio item por item, e o item com `409` vira `client_id_conflict`; `401` → para; falha → nova tentativa.
  - `backoff.ts`: 2 s, 4 s, 8 s… até 5 min. Zera com sucesso, rede voltando, primeiro plano e toque no indicador.
  - `merge.ts`: LWW no aparelho (inserir, substituir ou manter a versão local pendente mais nova).
  - `engine.ts`: um ciclo por vez (um gatilho durante o ciclo pede outro no fim), push em lotes e depois o pull até `has_more = false`. Um cursor que o servidor não lê recomeça o pull do zero uma vez.
  - `summary.ts`: texto do indicador e aviso do "Sair". `ownerCheck.ts`: dono dos dados do aparelho.
- **App, telas:**
  - `SyncProvider`: motor ligado à sessão; gatilhos na abertura e no login, no `AppState` `active`, no `expo-network` (só a passagem de offline para online; "não sei" nunca bloqueia), depois de salvar e no toque no indicador.
  - "Hoje" lê sempre o espelho, pelo dia do aparelho (P7). A cada foco, com rede, o `GET /sets/day` atualiza o espelho e as cargas efetivas. Indicador "N pendentes" / "Tudo sincronizado" / "· N com erro", tocável. A série pendente mostra "Pendente" e a carga sem a efetiva (D2). A recusada mostra "Não enviada · <motivo>" e "Descartar", com confirmação.
  - "Registrar série" grava local e volta na hora (D3). Erro do SQLite → "Não foi possível salvar no aparelho.", com os campos mantidos.
  - Catálogo: o cache aparece primeiro, e a API atualiza quando há rede. Offline com cache não mostra erro; sem cache e sem rede, a mensagem e "Tentar novamente" de antes.
  - Sessão (D6): o `id` do perfil é conferido com `meta.owner_user_id` antes do primeiro ciclo de cada login. Dados de outro usuário → nada é enviado nem baixado, e "Hoje" mostra o aviso. "Sair" com pendências pede confirmação com a contagem; nada local é apagado.
- **Documentos:** PRD v1.8 (critério da US-3.3, nota na US-2.1), README (modo offline, estrutura, rotas), `STATUS.md`.
- **Testes:** 315 no backend (57 novos) e 156 no JS (71 novos).

## Critérios de aceite

Verificados pelo dev e reverificados pelo QA nas rodadas 1 e 2:

**API**
- [x] **LWW (US-3.2):** `test_sets_lww.py::test_newer_version_is_applied` (carga nova, mesmo `id`, `server_updated_at` maior) e `test_same_or_older_version_is_ignored` (T e T−1 min, nada muda). Manual com `curl`: `applied`, `applied` com 1 min a mais e carga 65, `ignored` no reenvio; `psql` mostra 65.
- [x] **3 envios = 1 registro:** `test_sets_sync.py::test_same_client_id_three_times_stores_one_set` e `test_sets_lww.py::test_retry_after_lost_response_does_not_duplicate`.
- [x] **Update validado:** `test_update_is_validated_like_a_creation` (carga negativa, exercício inexistente) e `test_update_checks_the_load_against_the_new_exercise`.
- [x] **Exclusão (D5):** `test_edit_after_delete` (some do dia; versão antiga `ignored`; versão mais nova restaura), `test_deleted_set_can_be_created_as_a_tombstone`. Manual: `deleted_at` → `applied`, dia vazio, versão antiga → `ignored`.
- [x] **Faixa de datas (D7):** `test_dates_out_of_range_are_refused_and_nothing_is_written` (5 casos, `loc` e `type`, nada gravado, `GET /sets/day` responde `200`), `test_first_accepted_instant_is_2000`, `test_deleted_at_range`, `test_set_rules.py::test_datetime_error_bounds` (fronteiras ao microssegundo e ao segundo). Manual: `1999-12-31T23:00Z` → `422 performed_at_out_of_range`; `updated_at` +2 h → `422 updated_at_in_future`; `GET /sets/day` → `200`.
- [x] **Pull:** `test_sets_changes.py`: tudo do usuário e nada de outro, excluídas e inativas incluídas; páginas de 2 com empate forçado de `server_updated_at` sem perda nem repetição; com o cursor, só o que mudou depois (inclusive uma série alterada por LWW); sem mudanças, o cursor se mantém; reinstalação reconstrói o estado do banco. Manual: `GET /sets/changes` e depois com o `next_cursor` → vazio.
- [x] **Cursor inválido e `401`:** `test_invalid_since`, `test_limit_bounds`, `test_requires_a_token`, `test_set_cursor.py` (10 entradas inválidas), asserção explícita em `test_route_protection.py`. Manual: `since=xyz` → `422 invalid_cursor`; sem token → `401`.
- [x] **Contrato:** `make check-client` passa; `test_sets_changes.py::test_contract_types`.
- [x] **Integração do sync no backend (ADR-0006):** retry (`test_retry_after_lost_response_does_not_duplicate`), lote parcial (`test_batch_without_the_refused_item_is_applied`), edição depois de exclusão e reinstalação via pull, acima; `409` num update sem efeito colateral (`test_update_with_another_users_client_id_is_a_conflict`); `server_updated_at` crescente entre pushes.

**App**
- [x] **Testes Jest** (lógica pura e SQL real sobre `node:sqlite`):
  - `migrations.test.ts`: esquema v1, reaplicação sem efeito, `CHECK` do `sync_state`, passo com erro desfeito;
  - `repository.test.ts`: transação do `recordSet` (falha na outbox não deixa a série sozinha), posição e limpeza do `upsertOutbox`, lotes de 100 + 1, recusadas fora do lote, `markSynced` com versão nova no meio, `discardRejected`, `mergeServerSets` com cursor atômico, `daySets`, `pendingSummary`, catálogo;
  - `pushResult.test.ts`, `backoff.test.ts`, `merge.test.ts`, `summary.test.ts`, `ownerCheck.test.ts`;
  - `engine.test.ts`, com uma API falsa que aplica as regras do backend: 3 offline → 1 lote quando a rede volta; 150 → 100 + 50 na ordem; item recusado no meio não trava os outros nem os seguintes; `409` isolado; sem rede, nada sai da fila e a espera cresce; resposta perdida depois de aplicada → `ignored` sem duplicar; dois `run()` simultâneos → um push; `401` para sem agendar; pull em várias páginas grava o cursor; reinstalação traz o histórico com exclusões; cursor ilegível recomeça; motor bloqueado não chama a API; checagem do dono sem resposta tenta de novo;
  - `format.test.ts` (carga sem efetiva) e `setErrors.test.ts` (códigos novos).
- [x] **Bundle Android:** `pnpm expo export --platform android` sem erros (pega imports que o Jest não exercita).
- [x] **No Android físico (Expo Go): verificado pelo dono em 21/12/2026.** O dono seguiu o roteiro de 12 passos abaixo, depois das correções da rodada 1 de QA (inclusive o driver novo do `expo-sqlite`), e informou que passou. A conferência do `expo-sqlite` e do `expo-network` no Expo Go, que o plan pedia na tarefa 4, ficou coberta por esse roteiro (passos 1 e 4).
- [x] **CI verde:** `backend` e `js` com `success` no PR #7, no commit `5263632`, o último com mudança de código (registrado pelo QA na rodada 2). Os commits seguintes são só de documentação.

### Roteiro de verificação do dono (Expo Go), executado em 21/12/2026

Antes: `make install` (o app ganhou `expo-sqlite` e `expo-network`) e reiniciar o `make mobile`; `make seed`, com a API rodando (`make api`) e o peso do perfil em 80 kg. "Modo avião" pode ser trocado por "parar a API" quando o Expo Go precisa da rede para servir o bundle. Os passos indicam onde isso muda o resultado.

1. Entrar → "Hoje" mostra "Tudo sincronizado" abaixo de "Registrar série". Registrar uma série → volta na hora; o indicador passa por "1 pendente" e vira "Tudo sincronizado".
2. **Offline, na hora (US-2.1):** modo avião (ou API parada) → registrar uma série → aparece na hora, marcada "Pendente", com o indicador em "1 pendente". Numa barra fixa, `−20` aparece como "−20 kg × N", sem "kg efetivos" (D2).
3. **Sobrevive ao fechamento (US-3.1):** com 5 séries offline, remover o app dos recentes, desligar o modo avião (ou subir a API) e reabrir → sem tocar em nada, "Tudo sincronizado". Conferir no `psql` ou no `GET /sets/day`. A barra fixa passa a mostrar "· 60 kg efetivos".
4. **Rede volta com o app aberto (RF-C2):** com pendências e o app em "Hoje", desligar o modo avião → as séries são enviadas em alguns segundos, sem toque. Com "API parada", o envio vem pela espera crescente (2 s, 4 s, 8 s…) ou pelo toque no indicador; anotar qual caminho foi usado.
5. **Sem duplicação (US-3.2):** API parada, registrar 3 séries, tocar no indicador várias vezes, subir a API → `SELECT client_id, count(*) FROM workout_sets GROUP BY 1 HAVING count(*) > 1;` vazio, e exatamente 3 linhas novas.
6. **Fechar logo depois de salvar:** registrar uma série e remover o app dos recentes imediatamente → ao reabrir, ela está em "Hoje" (pendente ou já sincronizada).
7. **Item recusado (D1):** offline, barra fixa com `−80` (assistência ≥ peso) e mais 2 séries válidas → com rede, as 2 sincronizam. A de `−80` fica "Não enviada · A assistência precisa ser menor que o seu peso do perfil.", e o indicador mostra "1 com erro". Registrar mais uma série → sincroniza normalmente. "Descartar" (com confirmação) → a série some, e o indicador volta a "Tudo sincronizado".
8. **Carga efetiva depois de mudar o perfil:** mudar o peso para 75 kg → voltar a "Hoje" com rede → as barras fixas mostram os valores novos. Voltar a 80 kg.
9. **Reinstalação (pull):** limpar os dados do Expo Go (Configurações do Android → Apps → Expo Go → Armazenamento → Limpar dados), abrir o projeto e entrar → "Hoje" mostra as séries do dia. Modo avião e reabrir → as séries continuam lá.
10. **Catálogo offline:** depois do passo 1, modo avião e reabrir → "Registrar série" abre o seletor com a busca, e "Exercícios" mostra a lista e o detalhe. O caso "sem cache e sem rede" é difícil de provocar no aparelho, porque o login já precisa da API e o app baixa o catálogo logo depois dele. Ele está coberto pelo `catalogState.test.ts`, e a mensagem e o "Tentar novamente" são os mesmos do slice 002.
11. **Sessão (D6):** com 2 pendências (API parada), "Perfil" → "Sair" → o aviso "2 séries ainda não foram enviadas…" (uma série recusada aparece à parte: "… foi recusada pela API e continua só no aparelho"); confirmar → login. Subir a API e entrar com o mesmo usuário → enviadas. Sessão expirada (`ACCESS_TOKEN_TTL_MINUTES=1` e `make set-password`, como no slice 001) com pendências → volta ao login; entrar de novo → enviadas, nada perdido.
12. Rodar o passo 2 do roteiro do slice 003 (registro online comum) para confirmar que nada regrediu. O passo 5 do roteiro do 003 mudou: a recusa da assistência agora aparece em "Hoje" (passo 7 acima), não no formulário.

## Desvios do plano

- **Portão do motor assíncrono:** o plan previa um `isEnabled()` síncrono e a checagem do dono no `SyncProvider`. Como a checagem precisa do `GET /profile`, o motor recebe um `gate()` assíncrono, chamado antes de cada ciclo, que devolve `open`, `blocked` ou `unreachable`. Sem resposta da API, o resultado é `unreachable`, e o ciclo tenta de novo pela espera crescente. Assim um app aberto offline, com o dono ainda não conferido nesta sessão, envia sozinho quando a API volta, sem depender do toque.
- **Cursor ilegível no pull:** não estava no plan. O motor zera o cursor e recomeça o pull do zero uma vez (o merge é LWW, então repetir séries não faz mal). Cobre um cursor de uma versão antiga do servidor.
- **Seletor de exercícios:** passa a recarregar o catálogo toda vez que abre (antes, só sem dados ou com erro). Com cache, a lista fica na tela e a atualização é silenciosa.
- **`setFieldErrors`:** o plan dizia que o formulário continuaria a usá-lo na validação local. O formulário só usa o `parseSetForm`, então o `setFieldErrors` ficou sem uso no app. Mantido, com os testes, para uma tela que volte a mostrar erros da API por campo.
- **Arquivos de teste:** os testes de LWW e tombstone do backend ficaram em `test_sets_lww.py` (novo), e não em `test_sets_sync.py`. Os do repositório local ficaram num arquivo só (`repository.test.ts`), com fixtures em `src/local/__tests__/fixtures.ts`. O motor é testado com uma API falsa (`src/sync/__tests__/fakeServer.ts`).
- **Driver do `expo-sqlite`:** o plan previa o `withExclusiveTransactionAsync`. Ele abre uma conexão nova por transação, e uma escrita concorrente falha com `database is locked` (QA rodada 1, achado 1). O driver passou a usar uma conexão só, com todo acesso numa fila em JS.
- **Conferência no Expo Go na tarefa 4:** não feita neste ambiente (sem aparelho). Ficou para o roteiro do dono; o `expo export --platform android` passou.

## Dívidas técnicas criadas

- Um `ROLLBACK` que falha (o SQLite já desfez a transação sozinho, por exemplo com disco cheio) esconde o erro original da transação, em `src/db/expoDriver.ts` e no `nodeDriver.ts` (QA rodada 2, achado 4). Só afeta o diagnóstico. Corrigir com um `try/catch` no `ROLLBACK` que relança o erro original.
- A dívida da faixa de datas do push (slice 003) foi resolvida e saiu do `STATUS.md`.

## Para o próximo slice

- **Editar e excluir (005):** use a mesma transação do `recordSet`. Crie uma função que, numa `driver.transaction`, atualiza a linha de `sets` (novos campos, `updated_at` = agora, `sync_state = 'pending'`, `effective_load_kg = null`, `deleted_at` para excluir) e chama `upsertOutbox(tx, payload)` com o payload completo da série. A outbox mantém uma entrada por série: uma edição depois de outra substitui o payload na mesma posição. O backend já aplica a versão mais nova e trata o `deleted_at` (inclusive restaurar com uma versão mais nova sem ele). Depois, `sync.changed()` e `sync.request('saved')`.
- **"Hoje"** lê `daySets(db, ...localDayBounds(new Date()))` e recarrega quando o `version` do `useSync()` muda. Toda escrita local fora do motor deve chamar `sync.changed()`.
- **Última série de um exercício (repetir, histórico):** está no SQLite, em `sets`, por `exercise_id` e `performed_at`, sem as excluídas: `SELECT * FROM sets WHERE exercise_id = ? AND deleted_at IS NULL ORDER BY performed_at DESC LIMIT 1`. O espelho tem o histórico inteiro depois do primeiro pull.
- **Carga efetiva:** só o servidor calcula. No aparelho é cache (`effective_load_kg`), nulo nas séries pendentes. Nunca calcule no app (ADR-0004).
- **Série recusada com `server_id`** (uma edição recusada, no 005): o "Descartar" de hoje só vale para séries que nunca chegaram ao servidor (`discardRejected` recusa as outras). O 005 precisa decidir o que oferecer nesse caso, por exemplo "Desfazer edição" com um pull da versão do servidor.
- **Testes do app com SQL real:** `createTestDriver()` de `src/db/__tests__/nodeDriver.ts` + `migrate(db)`. `db.failNext('<trecho do SQL>')` força um erro para testar rollback. Precisa do Node 24. Os dois drivers enfileiram todo acesso: dentro de `driver.transaction(async (tx) => …)`, use só o `tx`, porque chamar o `driver` ali esperaria para sempre.
- **Datas:** tudo que entra no SQLite passa por `isoUtc` (ou `normalizePayload`), para as datas compararem como texto.

## Checklist do DoD (ADR-0012 + ADR-0013)

- [x] QA aprovado, sem bloqueantes abertos ([qa.md](qa.md)): 2 rodadas, "aprovado com ressalvas"
- [x] Critérios de aceite verificados (os do app, pelo dono num Android físico)
- [x] Testes e lint passando (local + CI)
- [x] `specs/STATUS.md` atualizado
- [x] `README.md` atualizado
- [x] ADRs novos para decisões de arquitetura: nenhum necessário (P12 do plan)
- [x] PRD atualizado (v1.8)
