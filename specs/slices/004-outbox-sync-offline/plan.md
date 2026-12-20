# Plano — Slice 004 — Outbox offline, sync, pull e cache do catálogo

- **Spec:** [spec.md](spec.md) (aprovada em 20/12/2026, com as recomendações de D1 a D7)
- **Aprovação do plano:** aprovado em 20/12/2026, com as decisões P1 a P12 e as recomendações de O1 (a) e O2

## Abordagem

Como nos slices anteriores, a fatia é montada de trás para frente, com testes em cada etapa antes da seguinte e um commit por etapa (risco "tamanho do slice" da spec): faixa de datas do push (fecha a dívida do 003) → LWW e tombstone no push → pull (`GET /sets/changes`) e contrato → armazenamento local no app (SQLite, migrations, repositório) → motor de sync (lógica pura) → telas ("Hoje" lida do espelho, registro local-first, indicador) → cache do catálogo → sessão (D6) → documentação.

Decisões da spec aplicadas: D1 (contrato `422` atômico mantido; o app isola os itens pelo `loc` e marca "com erro", com "Descartar"), D2 ("Hoje" lê sempre o espelho local; carga efetiva só como cache do que o servidor devolveu), D3 (local-first sempre), D4 (cursor opaco `(server_updated_at, id)`, pull na abertura, no login e depois de cada push), D5 (`deleted_at` no push já neste slice), D6 (dados locais sobrevivem a "Sair" e à sessão expirada; "Sair" com pendências pede confirmação) e D7 (datas entre `2000-01-01T00:00Z` e "agora + 1 h").

**Dependências novas** (só no app, com `pnpm expo install` dentro de `apps/mobile`, ou `EXPO_OFFLINE=1 pnpm expo install …` sem acesso ao `api.expo.dev`, como no slice 003):
- `expo-sqlite` (armazenamento local, ADR-0010);
- `expo-network` (estado da rede e aviso quando ela volta; P11).

Nenhuma no backend. **Nenhuma migration do Alembic:** o LWW, o tombstone e o pull usam as colunas e o índice `(user_id, server_updated_at)` que a migration `0004` já criou.

O que muda no comportamento existente:
- "Salvar" não espera mais a API: grava no aparelho e volta a "Hoje" (D3). Uma recusa (ex.: assistência ≥ peso) aparece na série em "Hoje", não no formulário. O passo 5 do roteiro do slice 003 muda.
- "Hoje" deixa de ler direto do `GET /sets/day`: lê o SQLite, e a API só atualiza o espelho.
- `POST /sets/sync` passa a atualizar uma série existente quando o `updated_at` é maior (antes, sempre `ignored`).
- `WorkoutSet` (leitura) ganha `deleted_at`; `Profile` ganha `id` (O1).

### Backend: faixa das datas do push (D7, dívida do slice 003)

Em `gymvol/sets/rules.py`:
- `MIN_SET_DATETIME = datetime(2000, 1, 1, tzinfo=UTC)`; `MAX_FUTURE_SKEW` (1 h) continua.
- Função pura `datetime_error(field, value, now) -> str | None`: antes do mínimo → `<field>_out_of_range`; depois de `now + MAX_FUTURE_SKEW` → `<field>_in_future`.

Em `gymvol/sets/service.py` (`_validate`), aplicada a `performed_at`, `updated_at` e `deleted_at` (quando presente), com o mesmo formato de erro (`loc = ["body", "sets", i, campo]`, `type` = código). Códigos novos: `performed_at_out_of_range`, `updated_at_out_of_range`, `updated_at_in_future`, `deleted_at_out_of_range`, `deleted_at_in_future`; `performed_at_in_future` continua igual. A validação de faixa corre **antes** de qualquer escrita, então nada fora da faixa chega ao banco, e o `GET /sets/day` não volta a responder `500` por uma data gravada pelo push.

O psycopg aceitaria datas até 9999; o limite superior de 1 h já resolve o `500` por cima, e o inferior de 2000 resolve o ano < 1 (BC).

### Backend: LWW e tombstone no push (US-3.2, D5)

- `SetIn` ganha `deleted_at: AwareDatetime | None = None`. Sem `deleted_at` = série ativa (uma versão mais nova sem `deleted_at` **restaura** a série; D5).
- **Upsert** em `service.sync_sets`, um item por vez, na ordem do lote:
  ```sql
  INSERT INTO workout_sets (...) VALUES (...)
  ON CONFLICT (client_id) DO UPDATE SET
    exercise_id = excluded.exercise_id, weight_kg = excluded.weight_kg, reps = excluded.reps,
    is_warmup = excluded.is_warmup, notes = excluded.notes, performed_at = excluded.performed_at,
    updated_at = excluded.updated_at, deleted_at = excluded.deleted_at,
    server_updated_at = clock_timestamp()
  WHERE workout_sets.user_id = excluded.user_id
    AND workout_sets.updated_at < excluded.updated_at
  RETURNING id
  ```
  (montado com `insert(...).on_conflict_do_update(..., where=...)` do SQLAlchemy). Linha devolvida → `applied` (criada ou atualizada). Nenhuma linha → lê o dono: outro usuário → `409 client_id_conflict` com rollback de tudo (igual ao 003); mesmo usuário → `ignored` (versão igual ou mais antiga, ADR-0006). O `updated_at` igual é `ignored`, o que mantém a idempotência de reenvios.
- Um update passa pelas **mesmas validações** da criação (já é assim: `_validate` roda antes, para o lote inteiro). O exercício pode mudar num update (a UI só faz isso no 005), e a validação de carga usa o `load_type` do exercício **novo**.
- **`server_updated_at` monotônico por usuário (risco do pull, P1):** o insert também grava `server_updated_at = clock_timestamp()` (não o `now()` do início da transação), e o `sync_sets` começa travando a linha do usuário (`SELECT … FROM users WHERE id = :id FOR UPDATE`). Com os pushes do mesmo usuário em série e o carimbo tirado depois da trava, um push confirmado depois sempre tem `server_updated_at` maior que todos os anteriores, então um pull nunca avança o cursor além de uma série ainda não confirmada. A trava é curta (um lote de até 100) e não cruza com a do seed (que trava `exercises`, não `users`).
- A docstring e a descrição da rota passam a dizer "upsert por LWW".

### Backend: pull (`GET /sets/changes`, D4)

- Rota nova no router de séries (protegida, ADR-0014; `PUBLIC_PATHS` sem mudança), `operation_id="listSetChanges"`, `responses=error_responses(401)`:
  - `since: str | None` (query) — o cursor opaco devolvido pela página anterior; ausente = desde o início. O nome segue o texto do ADR-0006 (`?since=<cursor>`); ver P4;
  - `limit: int` (query), de 1 a 500, padrão 500.
- **Resposta `SetChanges`:** `sets: list[WorkoutSet]` (formato de leitura, com o exercício embutido e a `effective_load_kg` calculada com o peso atual do perfil), `next_cursor: str | None` e `has_more: bool`.
  - `WorkoutSet` ganha `deleted_at: datetime | None` (sempre `null` no `GET /sets/day`, que continua filtrando as excluídas). Um tipo só para o espelho do app.
  - Inclui as excluídas (tombstones) e os exercícios inativos.
- **Consulta:** `WHERE user_id = :me AND (server_updated_at, id) > (:t, :id) ORDER BY server_updated_at, id LIMIT :limit + 1` (comparação de tupla, que usa o índice `(user_id, server_updated_at)`). A linha extra só decide o `has_more`.
- **Cursor:** `base64url("v1|<server_updated_at ISO em UTC com microssegundos>|<id>")` da última série da página. Sem séries na página, `next_cursor` = o `since` recebido (ou `null` sem `since`), para o app não perder a posição. Cursor que não decodifica, versão diferente de `v1`, data inválida ou `id` não inteiro → `422` com `type = "invalid_cursor"` e `loc = ["query", "since"]`. Funções puras `encode_cursor`/`decode_cursor` em `gymvol/sets/cursor.py`, com teste próprio.
- Datas na resposta sempre em UTC, como no `GET /sets/day`.

### Backend: identidade do usuário no perfil (O1)

- `Profile` ganha `id: int` (somente leitura; `ProfileUpdate` não muda). O app usa esse id para amarrar os dados locais ao usuário (D6). Se o dono escolher outra opção na O1, esta parte muda (ver lá).

### Contrato

- `make gen-client` e commit de `packages/api-client/` (`openapi.json` + `schema.d.ts`).
- `@gymvol/api-client` (`src/index.ts`) passa a exportar também `SetChanges`. `SetIn` (com `deleted_at`), `WorkoutSet` (com `deleted_at`) e `Profile` (com `id`) mudam por regeneração.
- Asserções de contrato em `test_sets_sync.py::test_contract_types` e num teste equivalente em `test_sets_changes.py` (padrão do 002 e do 003).

### App: armazenamento local (ADR-0010)

Pasta nova `src/db/`:

- **`driver.ts`** — interface mínima `SqlDriver` (`exec`, `run`, `all`, `first`, `transaction(fn)`). Duas implementações:
  - `expoDriver.ts`, sobre o `expo-sqlite` (`openDatabaseAsync('gymvol.db')`, `PRAGMA journal_mode = WAL`, `PRAGMA foreign_keys = ON`; transações com `withExclusiveTransactionAsync`, para nenhuma outra consulta entrar no meio);
  - `src/db/__tests__/nodeDriver.ts`, sobre o `node:sqlite` (`DatabaseSync(':memory:')`), **só nos testes**. Assim o SQL de verdade (migrations, consultas, transações) roda no Jest (P9).
- **`migrations.ts`** — lista ordenada de passos `{ version, statements }` e `migrate(driver)`, que lê `PRAGMA user_version`, aplica numa transação os passos maiores e grava o novo `user_version`. Chamado na abertura, antes de qualquer leitura (`DatabaseProvider`, abaixo). A versão 1 cria:
  - `sets` — espelho local: `client_id TEXT PRIMARY KEY`, `server_id INTEGER` (nulo até o primeiro pull), `exercise_id`, `exercise_name`, `load_type`, `exercise_is_active` (cópia do exercício, para "Hoje" funcionar sem o catálogo), `weight_kg REAL`, `reps`, `is_warmup`, `notes`, `performed_at`, `updated_at`, `deleted_at`, `server_updated_at` (texto ISO em UTC), `effective_load_kg REAL` (cache do servidor, nulo em séries pendentes; D2), `sync_state TEXT CHECK (sync_state IN ('synced','pending','error'))`, `error_code TEXT`; índice `(performed_at)`;
  - `outbox` — `seq INTEGER PRIMARY KEY AUTOINCREMENT` (a ordem), `client_id TEXT UNIQUE` (uma entrada por série; P6), `payload TEXT` (o `SetIn` em JSON), `updated_at` (a versão que a entrada carrega), `attempts INTEGER`, `last_error TEXT`, `rejected_code TEXT` (preenchido = fora dos lotes; D1), `created_at`;
  - `catalog` — uma linha (`id = 1`) com `exercises TEXT` (o JSON do `GET /exercises`, com os músculos) e `fetched_at` (P10);
  - `meta` — chave/valor: `owner_user_id`, `pull_cursor` (D4).
- **`DatabaseProvider.tsx`** — abre o banco e roda as migrations uma vez por processo, acima do `SessionProvider` (os dados sobrevivem à sessão; D6). Enquanto abre, o indicador de carregamento do layout; se a abertura falhar, uma mensagem legível (sem "Tentar novamente": é um defeito, não rede).

Pasta nova `src/local/` (repositório, só SQL, recebe um `SqlDriver`):

- `recordSet(driver, set)` — **numa transação**: insere a série em `sets` como `pending` e a entrada na `outbox` (ADR-0010; risco "perda entre a gravação local e a outbox").
- `upsertOutbox(driver, payload)` — troca o payload e o `updated_at` de uma entrada existente (mesma posição, `attempts = 0`, `rejected_code = null`) ou cria uma nova. É o ponto de entrada do slice 005 (edição e tombstone).
- `nextBatch(driver, max = 100)` — entradas sem `rejected_code`, por `seq`.
- `markSynced(driver, entries)` — **numa transação**: apaga da outbox só as entradas cujo `updated_at` ainda é o enviado (se o dono editou durante o envio, a versão nova fica na fila; P6) e marca a série como `synced`.
- `markRejected(driver, client_id, updated_at, code)` / `recordFailure(driver, seqs, message)` (incrementa `attempts`).
- `discardRejected(driver, client_id)` — apaga a série e a entrada numa transação ("Descartar", D1). Só para `sync_state = 'error'` sem `server_id`: a série nunca chegou ao servidor.
- `mergeServerSets(driver, sets, cursor?)` — aplica uma página do pull (ou do `GET /sets/day`) com as regras de `src/sync/merge.ts` e, se vier, grava o cursor, **na mesma transação** (uma página aplicada e o cursor andam juntos).
- `daySets(driver, start, end)`, `pendingSummary(driver)` (`{ pending, errors }`), `readCatalog`/`writeCatalog`, `getMeta`/`setMeta`, `hasLocalData`.

### App: motor de sync (lógica pura)

Pasta nova `src/sync/`, sem React e sem `expo-*`, testada com Jest:

- **`pushResult.ts`** — `interpretPush(batch, outcome)` devolve o que fazer com cada entrada:
  - `200`: `applied` e `ignored` → `synced` (as duas significam "o servidor tem esta versão ou uma mais nova");
  - `422`: os índices de `loc[2]` com `loc[0..1] = ["body","sets"]` → `rejected` com o `type` do primeiro erro daquele item; os demais itens do lote voltam para a fila **sem** contar tentativa e são reenviados na hora (D1). Um `422` sem índice de item (não deveria acontecer) → falha comum, com espera;
  - `409 client_id_conflict` → `bisect`: o motor reenvia o lote item por item; o item que recebe `409` vira `rejected` com `client_id_conflict` (premissa da spec);
  - `401` (depois do refresh do `authFetch`) → `stop`: para o ciclo e não mexe em nada (D6);
  - erro de rede, timeout, `5xx` e resposta não JSON → `retry`.
- **`backoff.ts`** — `nextDelay(failures)`: 2 s, 4 s, 8 s… até 5 min; zera com sucesso e com os gatilhos "rede voltou", "primeiro plano" e toque no indicador (premissa da spec).
- **`merge.ts`** — `mergeDecision(local | null, server)` (LWW também no aparelho, D4):
  - sem local → inserir como `synced`;
  - local `synced` → substituir pelos dados do servidor (inclui a `effective_load_kg` nova);
  - local `pending`/`error` com `updated_at` local **maior** → manter o local, só copiando `server_id`;
  - local `pending`/`error` com `updated_at` local **menor ou igual** → o servidor vence: substituir, marcar `synced` e apagar a entrada da outbox (o servidor ignoraria a versão local);
  - `deleted_at` do servidor é gravado como veio (tombstone; "Hoje" o filtra).
- **`engine.ts`** — `createSyncEngine({ store, api, clock, sleep })` com `run(reason)`:
  - **um ciclo por vez** (trava em memória; um gatilho durante um ciclo marca "rodar de novo no fim");
  - ciclo: enquanto houver lote → push → aplica o `interpretPush`; depois de um push sem falha (ou sem nada a enviar), pull em páginas até `has_more = false`;
  - em `retry`: agenda o próximo ciclo pelo `backoff`; em `stop`: não agenda;
  - expõe `subscribe(listener)` para as telas recarregarem o resumo e a lista quando o espelho muda;
  - só roda quando há sessão e o dono do aparelho confere (P8).
- **`summary.ts`** — texto do indicador: `"1 pendente"`, `"N pendentes"`, `"Tudo sincronizado"`, e `"· M com erro"` quando houver (US-3.3).
- **`api.ts`** — adaptador fino entre o motor e o `client` gerado (`syncSets`, `listSetChanges`), que traduz `{ data, error, response }` e exceções para o `outcome` do `interpretPush`. Em teste, um falso.

### App: telas e provedores

- **`SyncProvider.tsx`** (`src/sync/`), dentro da área logada (abaixo do `SessionProvider`, junto do `CatalogProvider`): cria o motor com o `client` da sessão e o driver, e liga os gatilhos:
  - montagem (abertura do app e login);
  - `AppState` voltando a `active`;
  - `expo-network` (`addNetworkStateListener`): `isInternetReachable` de `false` para `true`;
  - `sync.request()` chamado pela tela depois de gravar;
  - toque no indicador.

  Expõe `{ summary, request() }` via `useSync()`.
- **"Hoje" (`src/app/index.tsx`)** passa a ler do espelho (`daySets` do dia **local do aparelho**; P7), recarregando quando o motor avisa e a cada foco. A cada foco, com rede, também chama `GET /sets/day` e passa a resposta pelo `mergeServerSets` (sem cursor), o que atualiza a carga efetiva das séries do dia depois de uma mudança de peso no perfil (D2). Falha de rede nessa chamada não mostra erro: a lista local já está na tela.
  - Indicador no topo (abaixo de "Registrar série"): o texto do `summary`; tocável, dispara `request()`.
  - Cada linha: como no 003; série `pending` mostra "Pendente" e a carga sem a carga efetiva (D2); série `error` mostra "Não enviada" com a mensagem em português e um botão "Descartar" (com confirmação).
  - "Nenhuma série hoje." continua; o erro com "Tentar novamente" sai (não há mais leitura que falhe por rede).
- **`src/sets/format.ts`** — `formatSetLoad` aceita `effective_load_kg` nulo: peso corporal sem carga efetiva vira `"−20 kg × 6"` (sem o "· N kg efetivos").
- **`src/sets/setErrors.ts`** — mensagens novas para os códigos da D7 (`performed_at_out_of_range`, `updated_at_in_future` etc.: "O relógio do aparelho parece errado…") e `client_id_conflict`; nova `setErrorMessage(code)` usada pela linha "Não enviada". O `setFieldErrors` continua para o formulário, que agora só o usa na validação local.
- **"Registrar série" (`src/app/sets/new.tsx`)** — "Salvar": valida localmente como no 003 → monta o `SetIn` com `client_id` (o da tela), `performed_at` e `updated_at` = agora (carimbados na gravação local; premissa da spec) → `recordSet` com a cópia do exercício → `sync.request()` → volta a "Hoje". Sai o envio direto, o estado "Salvando…" com rede, o `clearPerformedAt` e a mensagem de conexão. Um erro do SQLite mostra "Não foi possível salvar no aparelho." e mantém os campos.

### App: catálogo offline

`CatalogProvider` passa a:
- ler o cache (`readCatalog`) na montagem e mostrar a lista na hora, com status `loaded` se houver cache;
- buscar o `GET /exercises` na montagem e ao abrir o seletor (como hoje), com rede; sucesso → `writeCatalog` (substitui inteiro; premissa da spec) e atualiza o estado; falha com cache → mantém o cache, sem erro na tela; falha sem cache → a mensagem legível e "Tentar novamente" de hoje.
- O `key` ligado à sessão continua (o estado em memória recomeça no login), mas o cache em disco sobrevive.

O detalhe do exercício (`exercises/[id].tsx`) e a busca sem acentos já leem do `useCatalog()`, então funcionam offline sem mudança.

### App: sessão com dados locais (D6)

- **Dono dos dados locais (P8):** depois de entrar (e na primeira abertura com sessão, se `owner_user_id` ainda for nulo), o `SyncProvider` lê `GET /profile` e compara o `id` com o `owner_user_id` do `meta`:
  - nulo → grava o `id` e libera o motor;
  - igual → libera o motor;
  - diferente e `hasLocalData` → motor bloqueado e "Hoje" mostra só o aviso "Este aparelho tem séries de outro usuário. Elas não serão enviadas nem misturadas." (fora do escopo do MVP resolver além disso; D6);
  - diferente sem dados locais → grava o novo `id`.
  - Offline, sem `owner_user_id` ainda conhecido (atualização a partir do 003 aberta sem rede): o registro funciona; o motor espera a identificação, que acontece no primeiro contato com a API.
- **"Sair" (`profile.tsx`):** com `pending + errors > 0`, um `Alert` "N séries ainda não foram enviadas. Elas serão enviadas quando você entrar de novo." com "Cancelar" e "Sair". Os dados locais não são apagados.
- **Sessão expirada durante um sync:** o `authFetch` já leva ao login; o motor recebe `401` → `stop`; nada é apagado; o próximo login dispara um ciclo.

### Documentação

- **README:** funcionamento offline (o que fica no aparelho, quando sincroniza, o indicador, "Descartar"), dependências novas do app, `make install` antes de testar, estrutura (`src/db/`, `src/local/`, `src/sync/`) e a rota nova na tabela da API, se houver.
- **PRD (v1.8):** critério de aceite da US-3.3 (o da spec); nota no critério da US-2.1 ("mesmo offline" entregue no 004); linha no histórico.
- **`STATUS.md`:** a dívida das datas do push sai da tabela no fechamento.
- **ADR:** nenhum novo (ver P12).
- **`handoff.md`:** rascunho antes do QA, com o roteiro do dono e as instruções para o slice 005 (`upsertOutbox` para edição e tombstone; "Hoje" lê `daySets`; a última série de cada exercício sai de `sets` por `exercise_id` e `performed_at`).

## Tarefas

1. [ ] **Backend — faixa de datas (D7):** `MIN_SET_DATETIME`, `datetime_error` e os códigos novos em `rules.py`; validação em `_validate` para `performed_at` e `updated_at`; testes em `test_set_rules.py` e `test_sets_sync.py` (`1999-12-31T23:59Z`, `0001-01-01`, `updated_at` +2 h, `9999-12-31` → `422` com o campo; nada gravado; `GET /sets/day` responde `200` depois). Commit.
2. [ ] **Backend — LWW e tombstone (D5):** `deleted_at` no `SetIn` (com a faixa da tarefa 1); upsert com `on_conflict_do_update` e `WHERE`; `clock_timestamp()` e trava da linha do usuário; testes de LWW (T+1 min aplica e avança `server_updated_at`; T e T−1 min ignoram), idempotência (3 envios), update validado (assistência num update → `422`), exclusão, restauração e edição antiga depois da exclusão, `409` sem efeito colateral num update. Commit.
3. [ ] **Backend — pull e perfil:** `cursor.py` com testes; `GET /sets/changes`; `deleted_at` no `WorkoutSet`; `id` no `Profile` (O1); `test_sets_changes.py`; asserção da rota nova em `test_route_protection.py`; `make gen-client`, export do `SetChanges` no `api-client`, `make check-client`. Commit.
4. [ ] **App — dependências e banco local:** `pnpm expo install expo-sqlite expo-network`; `src/db/` (driver, migrations, `DatabaseProvider`); driver `node:sqlite` dos testes e teste das migrations (banco vazio → versão 1; reaplicar não muda nada). **Conferir no Expo Go, logo aqui,** que o app abre com o banco e que o `expo-network` avisa a volta da rede (risco "compatibilidade com o Expo Go"). Commit.
5. [ ] **App — repositório local:** `src/local/` com testes sobre o `node:sqlite` (transação do `recordSet`, `upsertOutbox` mantendo a posição, `markSynced` preservando uma versão mais nova, `discardRejected`, `mergeServerSets` com cursor na mesma transação, `daySets` sem excluídas e na ordem, `pendingSummary`). Commit.
6. [ ] **App — motor de sync:** `pushResult`, `backoff`, `merge`, `summary`, `engine` e o adaptador `api`, com testes (lista em "Testes"). Commit.
7. [ ] **App — telas:** `SyncProvider` e gatilhos; "Hoje" lida do espelho com indicador, marcações e "Descartar"; `new.tsx` local-first; `format.ts` e `setErrors.ts`; testes Jest de `format` e `setErrors` atualizados. Commit.
8. [ ] **App — catálogo offline:** `CatalogProvider` com o cache; teste da decisão "cache / rede / erro" extraída como função pura (`catalogState.ts`). Commit.
9. [ ] **App — sessão (D6):** dono dos dados locais (`ownerCheck.ts`, puro, com teste), bloqueio com aviso, confirmação do "Sair". Commit.
10. [ ] **Documentação e fechamento para o QA:** README, PRD v1.8, rascunho do `handoff.md` com o roteiro; `make lint`, `make test`, `make check-client`; roteiro executado pelo dev até onde o ambiente permitir; status `qa` no `STATUS.md`. Commit.

## Arquivos afetados

**Backend**
- `backend/src/gymvol/sets/rules.py` — faixa de datas e códigos.
- `backend/src/gymvol/sets/service.py` — validação das datas e do `deleted_at`, upsert LWW, trava do usuário, `list_changes`.
- `backend/src/gymvol/sets/cursor.py` (novo) — cursor opaco.
- `backend/src/gymvol/api/sets.py` — `SetIn.deleted_at`, `WorkoutSet.deleted_at`, `SetChanges`, rota `GET /sets/changes`.
- `backend/src/gymvol/api/profile.py` — `Profile.id` (O1).
- `backend/tests/test_set_rules.py`, `test_sets_sync.py`, `test_sets_day.py` (o `deleted_at` nulo na resposta), `test_sets_changes.py` (novo), `test_set_cursor.py` (novo), `test_profile.py`, `test_route_protection.py`; `sets_support.py` (fábricas com `deleted_at`).

**Contrato**
- `packages/api-client/openapi.json`, `src/schema.d.ts` (gerados), `src/index.ts` (export do `SetChanges`).

**App** (`apps/mobile/`)
- `package.json` e `pnpm-lock.yaml` (raiz) — `expo-sqlite`, `expo-network`.
- `app.json` — só se o `expo-sqlite` pedir o plugin de config (o Expo Go não precisa; conferir).
- `src/db/driver.ts`, `expoDriver.ts`, `migrations.ts`, `DatabaseProvider.tsx` (novos); `src/db/__tests__/nodeDriver.ts`, `migrations.test.ts`.
- `src/local/sets.ts`, `outbox.ts`, `catalog.ts`, `meta.ts` (novos) e `src/local/__tests__/*.test.ts`.
- `src/sync/pushResult.ts`, `backoff.ts`, `merge.ts`, `summary.ts`, `engine.ts`, `api.ts`, `ownerCheck.ts`, `SyncProvider.tsx` (novos) e `src/sync/__tests__/*.test.ts`.
- `src/app/_layout.tsx` — `DatabaseProvider` e `SyncProvider`.
- `src/app/index.tsx` — "Hoje" do espelho, indicador, marcações, "Descartar", aviso de outro usuário.
- `src/app/sets/new.tsx` — local-first.
- `src/app/profile.tsx` — confirmação do "Sair".
- `src/catalog/CatalogProvider.tsx`, `src/catalog/catalogState.ts` (novo) e teste.
- `src/sets/format.ts`, `src/sets/setErrors.ts` e seus testes.
- `jest.config.js` — só se o `node:sqlite` pedir ajuste de ambiente (ver P9).

**Documentos**
- `README.md`, `specs/prd/prd_workout_volume_tracker.md`, `specs/STATUS.md`, `specs/slices/004-outbox-sync-offline/handoff.md` (novo).

## Testes

Rodar com `make test` (o backend precisa do Postgres: `make db-up`, ou um Postgres local como nos slices 002 e 003), `make lint` e `make check-client`. Arquivos isolados: `uv run --project backend pytest backend/tests/test_sets_changes.py` e `pnpm --filter mobile test -- src/sync/__tests__/engine.test.ts`.

**Backend (pytest, banco `<db>_test`)**
- `test_set_rules.py`: `datetime_error` nas fronteiras (`2000-01-01T00:00Z` aceito, 1 µs antes recusado; agora + 1 h aceito, + 1 h + 1 s recusado).
- `test_sets_sync.py`:
  - faixa de datas dos três campos, com `loc` e `type`, lote atômico, nada gravado; o `GET /sets/day` daquele dia responde `200`;
  - LWW: `applied` com `updated_at` maior (carga nova, `server_updated_at` maior que o anterior), `ignored` com igual e menor;
  - retry: o mesmo payload 3 vezes → 1 linha (`applied`, `ignored`, `ignored`) (ADR-0006);
  - lote parcial (ADR-0006, D1): um item inválido no meio → `422` com o índice certo e nada gravado; o mesmo lote sem o item → `applied` para os outros;
  - update validado: série externa vira negativa → `422`; troca para exercício inexistente → `422`;
  - edição depois de exclusão (ADR-0006): exclusão com `updated_at` T+1 → some do dia; versão T (antiga) sem `deleted_at` → `ignored`, continua excluída; versão T+2 sem `deleted_at` → `applied`, volta ao dia;
  - `client_id` de outro usuário num update → `409`, a série do outro não muda e nenhum item do lote é gravado;
  - `server_updated_at` de dois pushes seguidos é estritamente crescente.
- `test_sets_changes.py`:
  - sem `since` → todas as séries do usuário, inclusive as excluídas (com `deleted_at`) e as de exercício inativo, na ordem `(server_updated_at, id)`; séries de outro usuário nunca aparecem;
  - paginação com `limit=2`, inclusive com duas séries com o mesmo `server_updated_at` na fronteira da página (gravadas com o valor forçado no banco): nenhuma perdida nem repetida;
  - com o `next_cursor` → só as criadas ou alteradas depois; uma série alterada por LWW volta a aparecer;
  - sem mudanças → `sets` vazio, `has_more = false`, `next_cursor` igual ao `since`;
  - `since` inválido (texto qualquer, base64 de outra coisa, versão `v2`) → `422 invalid_cursor`; `limit` 0 e 501 → `422`;
  - reinstalação (ADR-0006): após gravar, editar e excluir séries, o pull desde o início reconstrói exatamente o estado do banco;
  - `test_contract_types`.
- `test_set_cursor.py`: ida e volta com microssegundos e fuso; entradas inválidas.
- `test_profile.py`: `id` na resposta.
- `test_route_protection.py`: asserção explícita de `("GET", "/sets/changes")` entre as protegidas (o teste parametrizado já a cobre automaticamente).

**App (Jest, `jest-expo/node`)**
- `src/db/__tests__/migrations.test.ts` (sobre o `node:sqlite`): esquema da versão 1 criado; `user_version = 1`; segunda execução não faz nada; `CHECK` do `sync_state`.
- `src/local/__tests__/*.test.ts` (sobre o `node:sqlite`): transação do `recordSet` (uma falha no insert da outbox não deixa a série sozinha), `upsertOutbox`, `nextBatch` na ordem e no limite de 100 (101 entradas → 100 + 1), entradas rejeitadas fora do lote, `markSynced` com versão editada no meio, `discardRejected`, `mergeServerSets` (cursor gravado junto), `daySets`, `pendingSummary`.
- `src/sync/__tests__/pushResult.test.ts`: `applied`/`ignored`; `422` com índices (inclusive vários erros no mesmo item e erros em dois itens); `422` sem índice; `409`; `401`; erro de rede, timeout, `500`, resposta não JSON.
- `src/sync/__tests__/backoff.test.ts`: sequência 2, 4, 8 s… teto de 5 min; reinício.
- `src/sync/__tests__/merge.test.ts`: as cinco regras do LWW no aparelho, inclusive tombstone vindo do servidor e local pendente com `updated_at` igual.
- `src/sync/__tests__/engine.test.ts` (repositório real sobre `node:sqlite` + API falsa + relógio e `sleep` falsos):
  - 3 séries offline → rede volta → 1 lote com as 3, todas `synced`, pull em seguida;
  - 150 entradas → lotes de 100 e 50, na ordem;
  - item recusado no meio → os outros sincronizam no mesmo ciclo, o recusado fica com erro e não entra nos lotes seguintes; série registrada depois sincroniza;
  - `409` → bisect isola o item;
  - falha de rede → nada sai da fila, `attempts` sobe, novo ciclo agendado com a espera; gatilho manual zera a espera;
  - "app morto no meio do sync" (o servidor aplicou, a resposta não chegou: a API falsa grava e lança) → no próximo ciclo o reenvio volta `ignored` e a série fica `synced`, sem duplicar;
  - dois `run()` simultâneos → um push só;
  - `401` → para, nada apagado, nada agendado;
  - pull com várias páginas grava o cursor a cada página; pull com espelho vazio traz o histórico inteiro;
  - motor bloqueado pelo dono diferente não chama a API.
- `src/sync/__tests__/summary.test.ts` e `ownerCheck.test.ts`.
- `src/sets/__tests__/format.test.ts` (carga sem efetiva) e `setErrors.test.ts` (códigos novos).
- `src/catalog/__tests__/catalogState.test.ts`: cache + falha de rede → `loaded`; sem cache + falha → `error`; sucesso substitui o cache.

**O que não roda no Jest:** o `expo-sqlite` real, o `AppState`, o `expo-network` e as telas. São cobertos pelo roteiro do dono no aparelho.

## Verificação manual

Antes: `make install` (o app ganhou `expo-sqlite` e `expo-network`; reinicie o `make mobile` depois), `make migrate` (sem migration nova, mas inofensivo) e `make seed`, com a API rodando (`make api`) e o peso do perfil em 80 kg. "Modo avião" pode ser trocado por "parar a API" quando o aparelho precisa da rede para o Expo Go servir o bundle; os dois casos são citados onde importam.

**API (dev e QA, com `curl`)**
1. Push com `performed_at = 1999-12-31T23:00Z` e com `updated_at` 2 h no futuro → `422` com o código e o campo; `GET /sets/day` responde `200`.
2. Push de uma série, depois o mesmo `client_id` com `updated_at` 1 min maior e outra carga → `applied`; `psql` mostra a carga nova e o `server_updated_at` maior. O mesmo envio de novo → `ignored`.
3. Push com `deleted_at` e `updated_at` maior → a série some do `GET /sets/day`; uma versão antiga sem `deleted_at` → `ignored`.
4. `GET /sets/changes` sem `since`, depois com o `next_cursor` → só as mudanças novas; `since=xyz` → `422`; sem token → `401`.

**App (dono, Android físico com Expo Go)**
1. Entrar → "Hoje" com "Tudo sincronizado". Registrar uma série → volta na hora; o indicador passa por "1 pendente" e vira "Tudo sincronizado".
2. **Offline, na hora (US-2.1):** modo avião (ou API parada) → registrar uma série → aparece na hora, marcada "Pendente", indicador "1 pendente". Numa barra fixa, `−20` aparece como "−20 kg × N", sem carga efetiva (D2).
3. **Sobrevive ao fechamento (US-3.1):** com 5 séries offline, remover o app dos recentes, desligar o modo avião (ou subir a API) e reabrir → sem tocar em nada, "Tudo sincronizado"; conferir no `psql` ou no `GET /sets/day`. A barra fixa passa a mostrar "· 60 kg efetivos".
4. **Rede volta com o app aberto (RF-C2):** com pendências e o app em "Hoje", desligar o modo avião → enviadas em alguns segundos, sem toque. (Com "API parada", o envio vem pela espera crescente ou pelo toque no indicador; anote qual caminho foi usado.)
5. **Sem duplicação (US-3.2):** API parada, registrar 3 séries, tocar no indicador várias vezes, subir a API → `SELECT client_id, count(*) FROM workout_sets GROUP BY 1 HAVING count(*) > 1;` vazio e exatamente 3 linhas novas.
6. **Fechar logo depois de salvar:** registrar uma série e remover o app dos recentes imediatamente → ao reabrir, ela está em "Hoje" (pendente ou já sincronizada).
7. **Item recusado (D1):** offline, barra fixa com `−80` (assistência ≥ peso) e mais 2 séries válidas → com rede, as 2 sincronizam; a de `−80` fica "Não enviada" com "A assistência precisa ser menor que o seu peso do perfil." e o indicador mostra "· 1 com erro". Registrar mais uma série → sincroniza normalmente. "Descartar" (com confirmação) → a série some e o indicador volta a "Tudo sincronizado".
8. **Carga efetiva depois de mudar o perfil:** mudar o peso para 75 kg → voltar a "Hoje" com rede → as barras fixas mostram os valores novos. Voltar a 80 kg.
9. **Reinstalação (pull):** apagar os dados do Expo Go (Configurações do Android → Apps → Expo Go → Armazenamento → Limpar dados), abrir o projeto e entrar → "Hoje" mostra as séries do dia; modo avião e reabrir → continuam lá.
10. **Catálogo offline:** depois do passo 1, modo avião, reabrir → "Registrar série" abre o seletor com a busca; "Exercícios" mostra a lista e o detalhe. Depois de limpar os dados (passo 9) e **antes** de entrar com rede, o seletor sem cache mostra a mensagem legível e "Tentar novamente".
11. **Sessão (D6):** com 2 pendências (API parada), "Perfil" → "Sair" → o aviso com "2 séries…"; confirmar → login; subir a API e entrar com o mesmo usuário → enviadas. Sessão expirada (`ACCESS_TOKEN_TTL_MINUTES=1` e `make set-password`, como no slice 001) com pendências → volta ao login; entrar de novo → enviadas, nada perdido.
12. Rodar o passo 2 do roteiro do slice 003 (registro online comum) para confirmar que nada regrediu.

## Riscos e mitigação

- **`node:sqlite` dentro do Jest (`jest-expo/node`):** é experimental no Node 22 (local) e estável o bastante no 24 (`.nvmrc`/CI); o ambiente do Jest pode não resolver `node:sqlite`. Mitigação: conferir na tarefa 4 antes de escrever os testes do repositório; se não funcionar, cair para um `SqlDriver` falso em memória para o motor (lógica pura continua testada) e deixar o SQL do repositório para o roteiro do dono — anotado como desvio no handoff.
- **Diferenças entre o SQLite do Node e o do `expo-sqlite`** (versão, `RETURNING`, `UPSERT`): usar só SQL de SQLite ≥ 3.35, que os dois têm, e conferir no aparelho na tarefa 4.
- **`expo-network` sem `isInternetReachable` confiável no Android** (fica `null` às vezes): tratar `null` como "não sei" e não bloquear o envio por ele; os gatilhos de abertura, primeiro plano, gravação e toque bastam para os critérios (a spec já prevê). Se o listener não funcionar no Expo Go, trocar por `@react-native-community/netinfo` (também no Expo Go), registrando o desvio.
- **Trava da linha do usuário no push:** serializa pushes do mesmo usuário (um só aparelho no MVP); a trava não cruza com a do seed. Teste de dois pushes seguidos com `server_updated_at` crescente; a concorrência real fica coberta pelo raciocínio documentado no código.
- **Relógio do servidor andando para trás** (NTP) quebraria a monotonia do `clock_timestamp()`: raro num servidor; aceito, como o relógio do aparelho no ADR-0006. O `merge` do app é idempotente, então uma série repetida num pull não faz mal.
- **Transação do SQLite interrompida no meio** (app morto): `withExclusiveTransactionAsync` desfaz tudo; teste de falha no meio do `recordSet` e passo 6 do roteiro.
- **"Hoje" por dia do aparelho vs. dia do perfil** (P7): diferem só se o fuso do aparelho for outro; o uso real é o mesmo fuso. Registrado no handoff.
- **Tamanho do slice:** commits por tarefa; o catálogo (tarefa 8) é independente e pode virar um slice à parte (O2).
- **Mudança do comportamento do 003:** roteiro novo no handoff; o teste do `setFieldErrors` continua para a validação local.

## Decisões do plano

Decisões técnicas tomadas aqui, dentro das recomendações aprovadas da spec. As marcadas como **abertas** precisam do dono na aprovação do plano.

- **P1 — Monotonia do `server_updated_at` (risco do pull na spec):** `clock_timestamp()` no insert e no update aplicado, mais trava da linha do usuário (`FOR UPDATE`) no início do push. Alternativas descartadas: margem de segurança no cursor (repete séries e complica o `has_more`) e `xmin`/snapshot do Postgres (frágil e opaco).
- **P2 — Upsert num comando só** (`ON CONFLICT … DO UPDATE … WHERE`), item por item: o índice único decide, como no 003, sem `SELECT` antes.
- **P3 — Códigos da D7:** `<campo>_out_of_range` para o limite inferior e `<campo>_in_future` para o superior, nos três campos.
- **P4 — Nome do parâmetro do pull: `since`**, com o cursor opaco da D4 como valor. O ADR-0006 (Aceito) escreve `GET /sets/changes?since=<cursor>`; a D4 da spec escreveu `?cursor=`. Usar `since` cumpre os dois sem precisar de ADR novo. `limit` de 1 a 500, padrão 500 (a spec deixou o tamanho para o plan).
- **P5 — `deleted_at` no `WorkoutSet` de leitura** (um tipo só para o pull e o dia), em vez de um tipo `SetChange` separado.
- **P6 — Uma entrada de outbox por série** (`client_id UNIQUE`): uma versão nova substitui o payload na mesma posição; a entrada só sai da fila se o `updated_at` confirmado for o que ela ainda carrega. Cumpre a regra "o lote não repete `client_id`" do 003.
- **P7 — Dia de "Hoje" offline e online pelo fuso do aparelho**, só para filtrar o espelho (premissa da spec). Com rede, as séries do `GET /sets/day` (dia do perfil) entram no espelho, mas a lista mostrada é sempre o dia do aparelho. Nenhuma métrica é calculada no app.
- **P8 — Dono dos dados locais** guardado em `meta.owner_user_id`, conferido depois do login pelo `id` do perfil (O1).
- **P9 — SQL testado de verdade no Jest** com um driver `node:sqlite`, atrás da mesma interface do `expo-sqlite` (a spec pedia "uma interface com um armazenamento falso"; este caminho testa também o SQL, com o falso como plano B).
- **P10 — Catálogo em cache como um JSON único** (dezenas de itens, substituído inteiro). Sem tabelas normalizadas de exercícios e músculos: nada no app consulta o catálogo por SQL.
- **P11 — `expo-network` para a rede** (pacote do próprio Expo, versionado com o SDK 58, disponível no Expo Go), com `@react-native-community/netinfo` como plano B.
- **P12 — Sem ADR novo:** as recomendações D1–D7 cabem nos ADR-0006 e ADR-0010 (a spec já concluiu isso), e P1–P11 são detalhes de implementação desses ADRs. Se o dono escolher a opção (c) da O1 ou o netinfo vier a ser usado, também não pede ADR.

### Decisões abertas (precisam do dono)

> Aprovadas pelo dono em 20/12/2026: valem as recomendações de O1 (`id` no `GET /profile`) e O2 (catálogo neste slice).

- **O1 — Como o app sabe qual usuário é o dono dos dados locais (D6).** A D6 aprovada pede os dados "guardados com o id do usuário", mas hoje o app não conhece o id: o login devolve só os tokens, e o `GET /profile` não tem `id`.
  - **(a) Recomendação:** `GET /profile` ganha `id` (somente leitura). Uma mudança pequena e explícita no contrato; o app lê o perfil uma vez depois do login.
  - (b) Ler o `sub` do JWT no aparelho, sem mudar o contrato. Faz do formato do token um contrato implícito com o app (hoje o app trata o token como opaco e não confia no relógio para ler `exp`).
  - (c) Usar o `email` do `GET /profile`, que já existe e não é editável pela API. Sem mudança de contrato, mas usa um dado pessoal como chave e quebraria se o email passar a ser editável.
- **O2 — Cache do catálogo neste slice ou num slice à parte** (risco "tamanho do slice" da spec).
  - **Recomendação:** manter neste slice, como a tarefa 8, depois de o núcleo (outbox, sync, pull) estar pronto. É pequena (um JSON numa tabela) e é o que torna o registro offline usável de fato: sem ela, o seletor não abre em modo avião, e o critério "offline, na hora" depende de abrir o app online antes.
  - Alternativa: tirar o catálogo para um slice 004b, aprovado à parte. O 004 fica menor, mas o critério "Catálogo offline" sai daqui, e o roteiro offline do 004 precisa abrir "Registrar série" com rede antes de cada teste.
