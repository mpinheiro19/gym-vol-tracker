# Plano — Slice 005 — Repetir série, editar e excluir + histórico por exercício

- **Spec:** [spec.md](spec.md) (aprovada em 21/12/2026, com a D1 na alternativa A: o "Repetir" só preenche o formulário; D2–D7 como recomendadas)
- **Aprovação do plano:** aprovado em 21/12/2026, com a O1 na opção (a) (coluna `pushed`)

## Abordagem

Como nos slices anteriores, a fatia é montada de baixo para cima, com testes em cada etapa antes da seguinte e um commit por etapa: camada de banco do app (dívida do `ROLLBACK` + migration local v2) → backend (D5) → repositório local e lógica pura (editar, excluir, repetir, pré-preenchimento, histórico) → motor de sync com os fluxos novos → dependência do seletor de data e hora → telas → documentação.

Decisões da spec aplicadas:
- **D1 (alternativa A):** "Repetir" só abre "Registrar série" preenchido com a linha. Nada é gravado antes do "Salvar".
- **D2:** o pré-preenchimento vem da última série de trabalho e, sem ela, da última de aquecimento.
- **D3:** a edição muda carga, repetições, aquecimento, nota, exercício e data e hora.
- **D4:** "Excluir" fica na edição, com confirmação, e sempre grava um tombstone.
- **D5:** o backend não aplica a regra da carga a um tombstone; a série recusada pode ser editada ou excluída.
- **D6:** o histórico fica no detalhe do exercício, com o atalho "Ver histórico" nos formulários.
- **D7:** o histórico mostra a carga como registrada, sem "kg efetivos".

**Dependência nova** (só no app, com `pnpm expo install` dentro de `apps/mobile`, ou `EXPO_OFFLINE=1 pnpm expo install …` sem acesso ao `api.expo.dev`, como nos slices 003 e 004):
- `@react-native-community/datetimepicker` (seletor nativo de data e hora do Android; D3). Faz parte do Expo Go, mas a conferência no aparelho é a primeira coisa da tarefa 5 (risco da spec).

Nenhuma no backend. **Nenhuma migration do Alembic** e **nenhuma mudança no contrato**: `packages/api-client/` não muda, e `make check-client` continua passando sem regenerar. **Uma migration local** (SQLite do app, versão 2; P2).

O que muda no comportamento existente:
- Tocar numa série de "Hoje" abre a edição; cada série (menos as recusadas) ganha "Repetir".
- "Registrar série" vem com carga e repetições da última série do exercício, quando houver.
- O "Descartar" só aparece numa série recusada que **nenhuma** versão chegou ao servidor (P3). Antes, bastava o `server_id` nulo.
- O detalhe do exercício ganha o histórico abaixo dos músculos.
- `POST /sets/sync` passa a aceitar um tombstone com carga inválida para o exercício (D5). O resto da validação não muda.

### App: camada de banco

**Dívida do `ROLLBACK` (slice 004, QA rodada 2, achado 4).** Um arquivo novo, `src/db/transaction.ts`, com `runTransaction(sql, task)`. Ele recebe as funções `begin`, `commit` e `rollback` de cada driver e roda `BEGIN` → `task` → `COMMIT`. Numa falha, tenta o `ROLLBACK` dentro de um `try/catch` que ignora o erro do próprio `ROLLBACK` e **relança o erro original**. Os dois drivers (`expoDriver.ts` e `__tests__/nodeDriver.ts`) passam a usar esse helper, e o teste cobre o código que roda no aparelho (P1). No `nodeDriver`, `BEGIN`/`COMMIT`/`ROLLBACK` passam pelo `check()`, para o `failNext('ROLLBACK')` funcionar.

**Migration local v2** (`src/db/migrations.ts`, passo novo; o passo 1 não muda):

```sql
-- Some version of this set reached the server (push applied/ignored, or read from it).
ALTER TABLE sets ADD COLUMN pushed INTEGER NOT NULL DEFAULT 0;
UPDATE sets SET pushed = 1 WHERE server_id IS NOT NULL OR sync_state = 'synced';
-- Per-exercise history and the prefill (D2, D6).
CREATE INDEX ix_sets_exercise_performed ON sets (exercise_id, performed_at);
```

- `pushed` (P3) responde ao risco "Descartar de uma série recusada com `server_id` ainda não conhecido" da spec. `LocalSet` ganha `pushed: boolean`, e o `COLUMNS` de `writeSet` passa a incluí-la.
- O índice atende ao histórico e ao pré-preenchimento (premissa "índice local por `(exercise_id, performed_at)`" e risco de desempenho).

### Backend: tombstone sem a regra da carga (D5)

Em `gymvol/sets/service.py` (`_validate`), a checagem `load_error(...)` só roda quando `item.deleted_at is None`. Continuam valendo:
- o exercício existir (`unknown_exercise`);
- os tipos e limites do Pydantic (`SetWeightKg` de −400 a 1000, `reps` ≥ 1, nota até 300);
- a faixa das três datas;
- o `duplicate_client_id`.

Comentário no código: uma série excluída não entra em métrica nenhuma (RF-D4), e a carga dela não precisa ser válida para o perfil atual. Isso permite apagar uma série cuja edição foi recusada. Uma versão mais nova **sem** `deleted_at` (restauração) passa por todas as regras, inclusive a da carga.

A docstring da rota `sync_sets` em `gymvol/api/sets.py` **não muda**, porque vira a `description` do OpenAPI, e o critério pede `packages/api-client/` sem mudança (P9). A explicação fica na docstring de `service.sync_sets`/`_validate`.

O `GET /sets/changes` devolve esse tombstone com `effective_load_kg` = 0 (o `effective_load_kg` já faz `max(..., 0)`), sem `500`. Fica coberto por teste.

### App: repositório local e lógica pura

**Lógica pura** (sem SQL, sem React), com testes Jest:

- `src/sets/versioning.ts`, `nextVersionAt(previous: string, now: Date): string`. Devolve, em ISO UTC, o maior entre `now` e `previous + 1 ms` (premissa da spec).
- `src/sets/prefill.ts`:
  - `formFromSet(set): SetFormValues`, para a edição: todos os campos da série; o peso vira texto com `formatKg` ("22,5", "−20"), que o `parseSignedDecimal` já lê;
  - `repeatForm(set): SetFormValues` (D1): `weight`, `reps` e `isWarmup` da linha, com `notes` vazia;
  - `prefillForm(last: LocalSet | null): { form: SetFormValues; source: string | null }` (D2): carga e repetições da série, com aquecimento desligado e nota vazia. `source` é o texto "Última: 60 kg × 8 · 18/12", com a carga como registrada (D7) e a data no fuso do aparelho. Sem série, devolve `EMPTY_SET_FORM` e `null`;
  - `isUntouched(form, prefilled)`: o formulário ainda é o vazio ou o último pré-preenchimento. Serve para decidir se "Trocar exercício" pode sobrescrever os campos (D2, "só se o dono ainda não tiver editado").
- `src/sets/performedAt.ts`:
  - `performedAtError(date, now): string | null`: no futuro → "A data e a hora não podem estar no futuro."; antes de `2000-01-01T00:00Z` → "Escolha uma data a partir de 2000.";
  - `withDate(current, picked)` / `withTime(current, picked)`: trocam só a data ou só a hora, no fuso do aparelho. O Android abre o seletor de data e o de hora separadamente.
- `src/sets/history.ts`, `groupByDay(sets, now): { key, title, data }[]`. Agrupa no dia **local do aparelho** (como "Hoje" offline, P7 do slice 004) e mantém a ordem recebida (mais recente primeiro). Títulos: "Hoje · 21/12", "Ontem · 20/12" e, nos outros dias, "sex · 18/12/2026" (P6). Também aceita a página seguinte, juntando a uma seção do mesmo dia que já esteja aberta.
- `src/sets/format.ts` ganha `formatLoggedLoad(set)`, a carga como registrada, sem "kg efetivos" (D7; reaproveita `formatSetLoad` com `effective_load_kg: null`), e `formatShortDate(date)` ("18/12").

**Repositório** (`src/local/sets.ts`, recebe o `SqlDriver`; tudo numa `driver.transaction`, como o `recordSet`):

- `editSet(driver, clientId, change, now)`, com `change = { exercise: SetExerciseCopy; input: SetFormInput; performed_at: string }`. Na transação:
  1. lê a série; inexistente ou já excluída → devolve `null`, sem gravar;
  2. `updated_at = nextVersionAt(set.updated_at, now)`;
  3. grava a linha com os campos novos, a cópia do exercício (nome, `load_type`, `is_active`), `sync_state = 'pending'`, `error_code = null` e `effective_load_kg = null`. `server_id`, `pushed` e `server_updated_at` são mantidos;
  4. chama `upsertOutbox(tx, payload)` com o `SetIn` completo (sem `deleted_at`). A outbox mantém a mesma posição, e o `upsertOutbox` já zera a recusa e as tentativas.

  Devolve a série nova.
- `deleteSet(driver, clientId, now)` (D4): igual, mas o payload leva os valores atuais da série e `deleted_at = updated_at = nextVersionAt(...)`. A linha local fica com `deleted_at` preenchido (não é apagada; premissa da spec). Vale para qualquer série não excluída: sincronizada, pendente ou recusada. Devolve `false` se a série não existe ou já está excluída.
- `discardRejected`: passa a exigir também `pushed = 0` (P3). Com `pushed = 1`, devolve `false`, e a tela oferece só o "Excluir" da edição.
- `markSynced` (`outbox.ts`): além de `sync_state = 'synced'`, grava `pushed = 1`. `fromServer` (merge) grava `pushed = 1`; o `keepLocal` do merge também grava `pushed = 1` junto do `server_id`.
- `lastSetForPrefill(db, exerciseId)` (D2), numa consulta só, com o índice novo:
  ```sql
  SELECT * FROM sets
  WHERE exercise_id = ? AND deleted_at IS NULL AND sync_state <> 'error'
  ORDER BY is_warmup, performed_at DESC, rowid DESC LIMIT 1
  ```
  `is_warmup` ascendente põe as séries de trabalho primeiro; sem nenhuma, vem a última de aquecimento. As séries recusadas ficam de fora (P4).
- `exerciseHistory(db, exerciseId, { before?, limit = 50 })` (D6): as séries não excluídas do exercício, inclusive pendentes e recusadas, por `performed_at DESC, client_id DESC`. A paginação é por chave: `before = { performed_at, client_id }` da última linha carregada, com `(performed_at, client_id) < (?, ?)` (comparação de tupla, SQLite ≥ 3.15, presente nos dois drivers). Páginas de 50 (P5).

O `recordSet` não muda; o "Repetir" passa por ele, porque é o "Salvar" do formulário de registro.

### App: motor de sync

O motor não muda: edição e exclusão são versões novas na outbox, que o slice 004 já envia, confirma e mescla. Mudam os testes e o servidor falso:
- `src/sync/__tests__/fakeServer.ts` aplica a D5: a regra da carga não vale para um item com `deleted_at`.

### App: telas

**Componentes compartilhados** (saem de `sets/new.tsx` para reuso na edição):
- `src/components/ExercisePicker.tsx`: o seletor de exercícios de hoje (só ativos, recarrega ao abrir).
- `src/components/SetFields.tsx`: os campos de carga (com "±" no peso corporal), repetições, aquecimento e nota, com os erros por campo.
- `exerciseCopy(exercise: Exercise): SetExerciseCopy` em `src/local/types.ts` (ou `src/sets/prefill.ts`). As telas passam a trabalhar com a cópia, e não com o `Exercise` do catálogo. Assim a edição e o "Repetir" funcionam com um exercício desativado ou fora do cache.

**"Registrar série" (`src/app/sets/new.tsx`)**:
- **Pré-preenchimento (D2):** ao escolher o exercício, lê `lastSetForPrefill` e, se `isUntouched(form, prefilled)`, aplica `prefillForm`. Abaixo do nome do exercício aparece a linha "Última: …". Depois de "Trocar exercício", os valores vêm do exercício novo só se o dono não editou os campos. Se editou, os campos ficam, e a linha "Última: …" mostra a do exercício novo.
- **Repetir (D1):** a rota aceita o parâmetro `repeat=<client_id>` (`router.push({ pathname: '/sets/new', params: { repeat } })`). Com ele, a tela lê a série do espelho e abre direto no formulário, sem o seletor. O formulário vem com a cópia do exercício da linha e `repeatForm(set)`, e mostra a dica "Valores da série das 14:05. Ajuste o que quiser e toque em Salvar." no lugar da linha "Última: …". O `client_id` é novo (o da tela), e o `performed_at` é carimbado no "Salvar", como hoje. Voltar sem salvar não grava nada. Para os 2 toques do critério, o formulário não abre o teclado sozinho (sem `autoFocus`) e o "Salvar" fica visível sem rolar. Uma série que sumiu (excluída ou desconhecida) cai no fluxo normal, com o seletor.
- Atalho **"Ver histórico"** (D6), abaixo do nome do exercício: `router.push('/exercises/<id>')`. O formulário continua na pilha com os valores digitados.

**Edição (`src/app/sets/[clientId].tsx`, rota nova; ADR-0015)**: título "Editar série" no `_layout.tsx`. O Expo Router resolve `sets/new` (estático) antes de `sets/[clientId]`.
- Lê `getSet(db, clientId)`. Inexistente ou excluída → "Série não encontrada." e um botão para voltar. O caso acontece, por exemplo, quando um pull trouxe a exclusão enquanto a tela estava aberta.
- Recusada → no topo, "Não enviada · <motivo>" (`setErrorMessage`), para o dono saber o que corrigir.
- O formulário vem com `formFromSet(set)` e a cópia do exercício da série. Tem:
  - "Trocar exercício", que abre o `ExercisePicker` e mantém os campos;
  - os `SetFields`;
  - **Data e hora** (D3): dois botões, "Data: 21/12/2026" e "Hora: 14:05", que abrem o `DateTimePickerAndroid.open` (`mode: 'date'`, com `maximumDate` = hoje e `minimumDate` = 01/01/2000; depois `mode: 'time'`, `is24Hour`);
  - "Ver histórico";
  - "Salvar";
  - "Excluir", em vermelho, separado do "Salvar".
- **Salvar:** `parseSetForm` com o `load_type` da cópia atual, mais `performedAtError` (mensagem abaixo da data). Sem nenhuma mudança em relação à série lida, a tela só volta, sem gravar (P7). Com mudança, chama `editSet` → `sync.changed()` → `sync.request('saved')` → volta. Se o `editSet` devolver `null`, mostra "Esta série foi excluída." Um erro do SQLite mostra "Não foi possível salvar no aparelho." e mantém os campos.
- **Excluir:** `Alert` "Excluir série?" com "Cancelar" e "Excluir" (destrutivo) → `deleteSet` → `sync.changed()` → `sync.request('saved')` → volta.

**"Hoje" (`src/app/index.tsx`)**:
- Cada linha vira um `Pressable` que abre `/sets/<client_id>`, com `accessibilityLabel` "Editar série de <exercício>".
- Um botão "Repetir" à direita da carga, com área de toque própria (`hitSlop`), em toda linha que não esteja com `sync_state = 'error'` (D1). Ele abre `/sets/new?repeat=<client_id>`.
- Uma linha recusada mostra "Não enviada · <motivo>", e o "Descartar" só aparece com `server_id === null && !pushed` (P3). Tocar na linha abre a edição, que é como corrigir (D1 do slice 004) ou excluir (D5).
- Ordem, indicador e `GET /sets/day` a cada foco não mudam.

**Detalhe do exercício com histórico (`src/app/exercises/[id].tsx`)** (D6):
- A tela vira uma `SectionList`. O cabeçalho (`ListHeaderComponent`) traz o que existe hoje (nome, tipo de carga, músculos, "Exercício desativado."), e as seções são os dias de `groupByDay`.
- Os dados vêm de `exerciseHistory` (primeira página na montagem; `onEndReached` carrega a próxima). A lista recarrega a cada foco e quando o `version` do `useSync()` muda (edição, exclusão, push, pull), relendo o mesmo número de linhas já carregadas.
- Cada linha mostra o horário, `formatLoggedLoad` (D7), "Aquecimento", a nota, "Pendente" ou "Não enviada · <motivo>". Tocar nela abre `/sets/<client_id>`.
- Sem séries: "Nenhuma série registrada neste exercício." abaixo do cabeçalho.
- Exercício fora do catálogo em cache (ex.: desativado e sem cache, ou detalhe aberto offline antes do primeiro catálogo): o cabeçalho mostra só o nome da série mais recente (ou "Exercício"), e o histórico aparece mesmo assim. O carregamento e o erro do catálogo só afetam o cabeçalho, sem esconder o histórico.

**`src/app/_layout.tsx`:** registra `sets/[clientId]` ("Editar série").

### Documentação

- **PRD (v1.9):**
  - critério da US-2.2 detalhado conforme a D1 aprovada ("Repetir" preenche o formulário com a série; 2 toques a partir de "Hoje" para uma série igual; nada é salvo sem "Salvar");
  - RF-B2 com a regra da D2;
  - nota na US-2.4: as métricas recalculadas são verificadas no slice 006 (RF-D4); aqui, a série some da UI e chega ao backend com `deleted_at`;
  - RF-B4: histórico por exercício entregue no 005;
  - linha no histórico.
- **README:** o que o app faz agora (repetir, pré-preenchimento, editar data e hora, excluir, histórico no detalhe do exercício), a dependência nova (rodar `make install` e reiniciar o `make mobile`), o "Descartar" com a regra nova e a estrutura (`src/components/`, `src/sets/` com os arquivos novos, rota `sets/[clientId]`).
- **`STATUS.md`:** status do slice a cada etapa; a dívida do `ROLLBACK` sai da tabela no fechamento.
- **ADR:** nenhum novo (P10).
- **`handoff.md`:** rascunho antes do QA, com o roteiro do dono e as instruções para o 006. Elas cobrem:
  - as séries excluídas ficam no espelho como tombstone e os aquecimentos com `is_warmup`; as métricas são só do backend (RF-D4);
  - o histórico mostra a carga como registrada e não depende da carga efetiva;
  - o cache `effective_load_kg` só é renovado para o dia corrente;
  - o `pushed` existe.

## Tarefas

1. [x] **App — camada de banco:** `src/db/transaction.ts` com o `ROLLBACK` protegido, usado pelos dois drivers. Teste em `src/db/__tests__/transaction.test.ts` (ou em `serial.test.ts`):
   - `failNext('ROLLBACK')` com uma tarefa que lança `original` → a promessa rejeita com `original`;
   - a fila segue para o próximo comando.

   Migration v2 (`pushed` + índice) e testes em `migrations.test.ts`:
   - banco vazio → versão 2;
   - um banco na versão 1 com séries `synced`, `pending` (com e sem `server_id`) e `error` → `pushed` preenchido certo;
   - reaplicar não muda nada.

   `LocalSet.pushed` e o `COLUMNS` de `writeSet`; `markSynced` e o merge gravando `pushed`. Os testes do 004 continuam passando. Commit.
2. [x] **Backend — D5:** `_validate` sem a regra da carga para tombstones; docstring do serviço. Testes em `test_sets_lww.py` (lista em "Testes"). `make check-client` sem diferença. Commit.
3. [x] **App — lógica pura e repositório:**
   - `versioning.ts`, `prefill.ts`, `performedAt.ts`, `history.ts` e `formatLoggedLoad`/`formatShortDate`, com testes;
   - `editSet`, `deleteSet`, `lastSetForPrefill`, `exerciseHistory` e a regra nova do `discardRejected`, com testes sobre o `node:sqlite` (lista em "Testes").

   Commit.
4. [x] **App — motor:** `fakeServer.ts` com a D5; testes novos do motor (lista em "Testes"). Commit.
5. [x] **App — dependência:** `pnpm expo install @react-native-community/datetimepicker` dentro de `apps/mobile`. Conferir que o `pnpm expo export --platform android` passa. **Conferência no Expo Go** com um botão de teste no formulário de edição (a primeira versão da tela da tarefa 6): o seletor de data e o de hora abrem e devolvem o valor. A conferência é do dono (o ambiente do dev não tem aparelho). Ver o risco "Seletor de data e hora no Expo Go" para o que fazer se não funcionar. Commit junto com a tarefa 6, se não houver o que conferir à parte.
6. [x] **App — telas:** `ExercisePicker` e `SetFields` extraídos (sem mudança visível no registro); `new.tsx` com o pré-preenchimento, o `repeat` e "Ver histórico"; `sets/[clientId].tsx`; "Hoje" com o toque na linha, o "Repetir" e o "Descartar" novo; detalhe do exercício com o histórico; `_layout.tsx`. `pnpm expo export --platform android` sem erros. Commit (ou um por tela, se ficar grande).
7. [ ] **Documentação e entrega ao QA:** PRD v1.9, README, rascunho do `handoff.md` com o roteiro. `make lint`, `make test` e `make check-client` passando. Roteiro executado pelo dev até onde o ambiente permitir (backend com `curl`; o app pelo `expo export`). Status `qa` no `STATUS.md`. Commit.

## Arquivos afetados

**Backend**
- `backend/src/gymvol/sets/service.py`: `_validate` (D5) e a docstring.
- `backend/tests/test_sets_lww.py`: testes da D5.

**Contrato**
- Nenhum. `packages/api-client/` não muda.

**App** (`apps/mobile/`)
- `package.json` e `pnpm-lock.yaml` (raiz): `@react-native-community/datetimepicker`. `app.json` muda só se o `expo install` acrescentar um plugin (o Expo Go não precisa).
- `src/db/transaction.ts` (novo), `expoDriver.ts`, `migrations.ts`; `src/db/__tests__/nodeDriver.ts`, `migrations.test.ts` e o teste do `ROLLBACK`.
- `src/local/types.ts` (`pushed`, `exerciseCopy`), `sets.ts` (`editSet`, `deleteSet`, `lastSetForPrefill`, `exerciseHistory`, `discardRejected`, `pushed` no merge), `outbox.ts` (`markSynced`); `src/local/__tests__/repository.test.ts` (ou um `edits.test.ts` novo) e `fixtures.ts`.
- `src/sets/versioning.ts`, `prefill.ts`, `performedAt.ts`, `history.ts` (novos), `format.ts`; os testes em `src/sets/__tests__/`.
- `src/sync/__tests__/fakeServer.ts`, `engine.test.ts`.
- `src/components/ExercisePicker.tsx`, `SetFields.tsx` (novos).
- `src/app/sets/new.tsx`, `src/app/sets/[clientId].tsx` (novo), `src/app/index.tsx`, `src/app/exercises/[id].tsx`, `src/app/_layout.tsx`.

**Documentos**
- `README.md`, `specs/prd/prd_workout_volume_tracker.md`, `specs/STATUS.md`, `specs/slices/005-repetir-editar-excluir-historico/handoff.md` (novo).

## Testes

Rodar com `make test` (o backend precisa do Postgres: `make db-up`), `make lint` e `make check-client`. Arquivos isolados: `uv run --project backend pytest backend/tests/test_sets_lww.py` e `pnpm --filter mobile test -- src/local/__tests__/repository.test.ts`. Os testes do app com SQL precisam do Node 24.

**Backend (pytest, banco `<db>_test`)**, em `test_sets_lww.py`:
- **Tombstone com carga inválida (critério da D5):** perfil com 80 kg, barra fixa sincronizada com `−20`; um tombstone com `updated_at` maior, `deleted_at` e `weight_kg` `−85` → `applied`. A série sai do `GET /sets/day`, e o `GET /sets/changes` a devolve com `deleted_at` e `effective_load_kg` = 0 (sem `500`).
- **A mesma versão sem `deleted_at`** → `422 assistance_exceeds_body_weight` em `["body","sets",0,"weight_kg"]`, e nada gravado (a série continua com `−20`).
- **Tombstone externo com carga negativa** (supino com `−5`) → `applied`.
- **Tombstone com `exercise_id` inexistente** → `422 unknown_exercise`. Tombstone com `deleted_at` ou `updated_at` fora da faixa → `422` com o código da D7 do 004. Nada gravado em nenhum dos casos.
- **Restaurar com carga inválida:** depois do tombstone de `−85`, uma versão mais nova sem `deleted_at` e com `−85` → `422`; com `−20` → `applied`, e a série volta ao dia.
- **Lote misto:** um tombstone com `−85` e uma série nova válida no mesmo lote → os dois `applied`.
- Os testes de LWW, tombstone e pull do 004 continuam como estão.

**App (Jest, `jest-expo/node`)**
- **`ROLLBACK`:** falha no `ROLLBACK` relança o erro original; a fila continua.
- **`migrations.test.ts`:** versão 2, `pushed` preenchido a partir da v1, índice criado, reaplicação sem efeito.
- **`versioning.test.ts`:**
  - `now` maior que o anterior → `now`;
  - `now` igual ou menor (relógio atrasado) → anterior + 1 ms;
  - sempre ISO UTC com milissegundos.
- **`prefill.test.ts`:**
  - `formFromSet` (externa com decimais, sobrecarga negativa com "−", nota nula → vazia);
  - `repeatForm`: copia carga, repetições e aquecimento, e a nota fica vazia (D1);
  - `prefillForm`: com série → valores e "Última: 60 kg × 8 · 18/12"; peso corporal → "Última: −20 kg × 6 · 18/12"; sem série → vazio e `null`; aquecimento sempre desligado;
  - `isUntouched`: vazio, igual ao pré-preenchido e editado.
- **`performedAt.test.ts`:** agora aceito; 1 min no futuro recusado; `2000-01-01T00:00Z` aceito e 1 ms antes recusado; `withDate`/`withTime` mantêm a outra parte no fuso do aparelho.
- **`history.test.ts`:** agrupamento por dia local (duas séries às 23h50 e 00h10 locais caem em dias diferentes); títulos "Hoje", "Ontem" e data; ordem mantida; a página seguinte se junta à seção do mesmo dia.
- **`format.test.ts`:** `formatLoggedLoad` nunca mostra "kg efetivos"; `formatShortDate`.
- **Repositório (SQL real sobre `node:sqlite`)**, edição e exclusão:
  - **`editSet` numa série sincronizada:** a linha fica `pending`, com os campos novos e a `effective_load_kg` nula. A outbox ganha uma entrada com o payload completo, e o `updated_at` sai do `nextVersionAt`;
  - **transação:** com `failNext('INSERT INTO outbox')`, nem a série nem a outbox mudam (critério da spec);
  - **série pendente editada duas vezes:** uma entrada só, na mesma posição (`seq`), com a última versão;
  - **série recusada editada:** `rejected_code`, `attempts` e `error_code` limpos, `sync_state = 'pending'`, e a entrada volta ao `nextBatch`;
  - **trocar o exercício:** a cópia (nome, `load_type`, `is_active`) e o `exercise_id` do payload mudam;
  - **série com `updated_at` no futuro em relação ao relógio:** a versão nova é maior que a anterior;
  - `editSet`/`deleteSet` de uma série inexistente ou excluída → `null`/`false`, sem gravar.
- **Repositório, `deleteSet`:**
  - a linha fica com `deleted_at` (não é apagada) e sai do `daySets`, do `exerciseHistory` e do `lastSetForPrefill`;
  - o payload tem `deleted_at = updated_at` e os valores atuais;
  - funciona numa série sincronizada, numa pendente (a entrada é substituída) e numa recusada.
- **Repositório, `discardRejected`:** recusada com `pushed = 0` → apagada; recusada com `server_id` nulo e `pushed = 1` → `false`, nada muda.
- **Repositório, `lastSetForPrefill`:**
  - a série de trabalho mais recente, mesmo com um aquecimento depois dela;
  - só aquecimentos → o último deles;
  - ignora as excluídas e as recusadas;
  - empate de `performed_at` → a gravada por último;
  - outro exercício não interfere.
- **Repositório, `exerciseHistory`:**
  - ordem decrescente;
  - sem excluídas;
  - com pendentes e recusadas;
  - páginas de 2 com empate de `performed_at` na fronteira, sem perder nem repetir linhas;
  - só o exercício pedido.
- **Repositório, `markSynced`/merge:** gravam `pushed = 1`; o `keepLocal` grava `server_id` e `pushed`.
- **Motor (`engine.test.ts`, repositório real + `FakeServer`)**:
  - **editar antes do sync:** com o servidor fora, registrar e editar duas vezes; com o servidor de volta, sai 1 push com 1 item (a última versão), e o servidor tem uma série só;
  - **excluir uma série sincronizada:** o tombstone é enviado, e o pull traz `deleted_at`. A série continua fora do `daySets` e fica `synced`;
  - **excluir antes do primeiro envio:** o servidor recebe uma série já excluída, numa linha só;
  - **corrigir uma série recusada:** barra fixa com `−80` → recusada; editada para `−20` → `synced`, e o resumo volta a 0 erros;
  - **edição recusada de série sincronizada (D5):** editada para `−85` → recusada, com `server_id`, e o `discardRejected` devolve `false`. Depois, `deleteSet` → o tombstone é `applied`, e o pull traz `deleted_at`;
  - **merge mantém a edição local (critério da spec):** com uma edição e uma exclusão pendentes, um pull (e um `mergeServerSets` sem cursor, como o do `GET /sets/day`) com a versão anterior do servidor não sobrescreve nada, só copia o `server_id`;
  - **edição durante o push:** o `markSynced` mantém a versão nova na fila (o teste do 004 continua; um caso a mais com `deleteSet` no meio).

**O que não roda no Jest:** as telas, o seletor de data e hora e o `expo-sqlite` real. São cobertos pelo `pnpm expo export --platform android` (imports) e pelo roteiro do dono no aparelho.

## Verificação manual

Antes: `make install` (o app ganhou o `@react-native-community/datetimepicker`; reinicie o `make mobile` depois), `make db-up`, `make migrate` (sem migration nova) e `make seed`, com a API rodando (`make api`) e o peso do perfil em 80 kg. Como no 004, "modo avião" pode ser trocado por "parar a API" quando o Expo Go precisa da rede para servir o bundle.

**API (dev e QA, com `curl`)**
1. Push de uma barra fixa com `−20`; depois, o mesmo `client_id` com `updated_at` 1 min maior, `deleted_at` e `−85` → `applied`. O `GET /sets/day` não a devolve, e o `GET /sets/changes` a devolve com `deleted_at`.
2. Uma versão ainda mais nova sem `deleted_at` e com `−85` → `422 assistance_exceeds_body_weight`; com `−20` → `applied`, e a série volta ao dia.
3. Tombstone com `exercise_id` 999999 → `422 unknown_exercise`.

**App (dono, Android físico com Expo Go)**
1. **Seletor de data e hora:** numa série de "Hoje", tocar na linha → "Editar série" → "Data" abre o calendário, e "Hora" abre o relógio (conferência do risco, feita primeiro).
2. **Repetir (US-2.2):** com uma série de supino `60 × 8` em "Hoje", tocar em "Repetir" → o formulário vem com supino, `60`, `8` e o aquecimento igual ao da linha, com nota vazia e a dica "Valores da série das …". Voltar sem salvar → nada novo em "Hoje". "Repetir" de novo, mudar para `10` e "Salvar" → a série `60 × 10` aparece no fim, "Pendente", e sincroniza. Sem mudar nada: "Repetir" e "Salvar" (2 toques), cronometrado em ≤ 10 s.
3. **Repetir offline:** modo avião → "Repetir" e "Salvar" → aparece "Pendente". Desligar o modo avião → sincroniza. No `psql`, `SELECT client_id, count(*) FROM workout_sets GROUP BY 1 HAVING count(*) > 1;` deve vir vazio.
4. **Pré-preenchimento (RF-B2):** com uma rosca `12 × 10` de outro dia (registrar e mudar a data na edição, passo 6), "Registrar série" → rosca → `12` e `10`, com "Última: 12 kg × 10 · <data>". Com um aquecimento `6 × 15` registrado depois, a rosca continua vindo com `12 × 10`. Um exercício nunca registrado vem vazio. "Trocar exercício" sem ter editado → os valores do exercício novo; depois de editar a carga → a carga digitada fica.
5. **Editar:** tocar numa série → mudar carga, repetições, aquecimento e nota → "Salvar" → "Hoje" mostra os valores novos, "Pendente" → sincroniza. No `psql`, a mesma linha (mesmo `client_id`, nenhuma nova) tem os valores novos. Numa barra fixa, a carga efetiva volta a aparecer depois do sync.
6. **Editar data e hora (D3):** mudar uma série para ontem às 19h → ela sai de "Hoje" e aparece no histórico do exercício em "Ontem · …", às 19:00. O `performed_at` no `psql` corresponde (em UTC). Escolher a hora de agora + 1 h no dia de hoje → a mensagem "não pode estar no futuro" bloqueia o "Salvar".
7. **Trocar o exercício:** editar uma série de supino → "Trocar exercício" → barra fixa → o campo vira "Sobrecarga (kg)" com o "±". Com `−20` → sincroniza. Editar de novo para `−85` → "Não enviada · A assistência precisa ser menor…", sem "Descartar".
8. **Edição recusada de série sincronizada (D5):** com a série do passo 7, tocar → editar para `−20` → sincroniza ("Tudo sincronizado"). Repetir o passo 7 até a recusa e, desta vez, "Excluir" → confirmar → a série some. No `psql`, `deleted_at` preenchido.
9. **Excluir (US-2.4):** numa série sincronizada, "Excluir" → "Cancelar" → nada muda. "Excluir" → confirmar → a série some de "Hoje" e do histórico. No `psql`, `deleted_at` preenchido na mesma linha, e o `GET /sets/day` não a devolve.
10. **Excluir offline:** modo avião → excluir uma série sincronizada → some → com rede, o `deleted_at` chega ao banco. Modo avião → registrar uma série e excluí-la → com rede, o banco tem uma linha só, já excluída.
11. **Editar antes do sync:** API parada → registrar uma série e editá-la duas vezes → subir a API → uma linha só, com a última versão.
12. **Corrigir uma série recusada:** offline, barra fixa com `−80` → com rede, "Não enviada", com "Descartar" disponível (nunca chegou ao servidor). Tocar → editar para `−20` → sincroniza e o indicador volta a "Tudo sincronizado".
13. **Histórico (RF-B4):** "Exercícios" → supino → abaixo dos músculos, as séries de todos os dias, da mais recente para a mais antiga, agrupadas por dia, com horário, carga como registrada (sem "kg efetivos" na barra fixa), repetições, "Aquecimento" e nota. Pendentes e recusadas aparecem marcadas; excluídas não aparecem. Em modo avião, continua igual. Um exercício sem séries mostra "Nenhuma série registrada neste exercício." Tocar numa série abre a edição. Em "Registrar série" e na edição, "Ver histórico" abre o mesmo histórico, e voltar mantém o formulário.
14. **Exercício desativado:** com uma série de um exercício marcado `active = false` no seed (`make seed`), a edição da série → "Ver histórico" abre o histórico dele, com "Exercício desativado."
15. **Reinstalação:** depois de editar e excluir séries, limpar os dados do Expo Go e entrar → "Hoje" e o histórico mostram as versões editadas, sem as excluídas.
16. **Regressão do 004:** rodar os passos 1, 2, 5 e 7 do roteiro do slice 004 (no passo 7, o "Descartar" continua para a série que nunca chegou ao servidor).

## Riscos e mitigação

- **Seletor de data e hora no Expo Go:** o `@react-native-community/datetimepicker` faz parte do Expo Go, mas não deu para conferir a documentação do SDK 58 neste ambiente. Mitigação: o `expo install` resolve a versão do SDK, e o passo 1 do roteiro é a conferência no aparelho. Se não funcionar, a D3 volta ao dono, como pede a spec. O plano B sem dependência nativa seriam campos de texto "DD/MM/AAAA" e "HH:MM", validados por funções puras.
- **Regressão do sync do 004:** a outbox, o merge e os drivers mudam. Mitigação: os testes do 004 continuam rodando sem mudança (só as fixtures ganham `pushed`), e há testes novos do motor e o passo 16 do roteiro.
- **Migration local v2 num aparelho com dados do 004:** `ALTER TABLE ... ADD COLUMN` com `DEFAULT` e um `UPDATE`, na mesma transação do passo (o `migrate` já faz isso). Teste a partir de um banco na v1 com dados. O passo 15 (limpar dados) cobre o banco novo, e o uso normal cobre o atualizado.
- **Edição perdida no LWW por relógio atrasado:** `nextVersionAt`, com teste. O risco geral do relógio continua o do ADR-0006.
- **`updated_at` anterior muito no futuro** (relógio do aparelho adiantado quando a série foi gravada): a versão nova herda o +1 ms e pode cair no `updated_at_in_future` da API. Isso só acontece se a versão anterior já estava no limite de 1 h, porque a API a teria recusado antes. A série fica "Não enviada" com a mensagem do relógio e pode ser corrigida depois. Aceito.
- **"Hoje" mais cheia, com toques por engano na linha:** o toque na linha só abre a edição, que não grava nada sem "Salvar". O "Repetir" tem área própria e também não grava sem "Salvar". Atritos de layout vão para o parking lot (Fase 2).
- **Tela de detalhe com dois estados** (catálogo e histórico): o carregamento e o erro do catálogo só afetam o cabeçalho, e o histórico vem sempre do aparelho. Coberto pelos passos 13 e 14 do roteiro.
- **Desempenho do histórico:** índice `(exercise_id, performed_at)`, paginação por chave em páginas de 50 e `SectionList` virtualizada.
- **Tamanho do slice:** um commit por tarefa; a tarefa 6 pode ser dividida por tela.

## Decisões do plano

Decisões técnicas tomadas aqui, dentro das recomendações aprovadas da spec. As marcadas como **abertas** precisam do dono na aprovação do plano.

- **P1 — `ROLLBACK` num helper comum aos dois drivers** (`src/db/transaction.ts`). Assim o teste com o `node:sqlite` exercita o mesmo código que roda no `expo-sqlite`. Alternativa descartada: só o `isInTransactionAsync()` no `expoDriver`, que não tem equivalente testável no Node.
- **P2 — Migration local v2:** a coluna `pushed` (P3) e o índice `(exercise_id, performed_at)`. São passos novos; o passo 1 não é editado (regra do `migrations.ts`).
- **P3 — "Descartar" só quando nenhuma versão chegou ao servidor** (risco da spec). Hoje a regra é `server_id IS NULL`, mas o `server_id` só chega no pull. Uma série cuja primeira versão foi aplicada e cuja edição foi recusada antes de um pull bem-sucedido seria apagada só no aparelho, e o servidor manteria a versão antiga. Com `pushed` (gravado no `markSynced` e em toda leitura do servidor), o "Descartar" exige `server_id IS NULL AND pushed = 0`. Nos outros casos, o caminho é o "Excluir" da edição, que manda um tombstone (aceito pela D5). Resta só o caso "aplicada, mas a resposta se perdeu", que o pull do mesmo ciclo resolve ao trazer o `server_id`. Ver a **O1**.
- **P4 — O pré-preenchimento ignora as séries recusadas** (`sync_state = 'error'`): os valores que a API recusou (ex.: assistência ≥ peso) não devem voltar como sugestão. As pendentes contam (são as mais recentes no uso offline).
- **P5 — Histórico em páginas de 50**, com paginação por chave `(performed_at, client_id)` (a spec deixou o tamanho para o plan). Ao recarregar (`version`), relê a quantidade já carregada.
- **P6 — Títulos dos dias no histórico:** "Hoje · 21/12", "Ontem · 20/12" e "sex · 18/12/2026", no fuso do aparelho.
- **P7 — "Salvar" sem mudança na edição não grava** uma versão nova, para não mandar à API um push que não muda nada.
- **P8 — "Repetir" pela rota de registro** (`/sets/new?repeat=<client_id>`), lendo a série do espelho, em vez de passar os valores na URL. Uma fonte só, e a cópia do exercício vem da linha (funciona com um exercício desativado ou fora do cache; premissa da spec).
- **P9 — Contrato intocado:** a explicação da D5 fica na docstring do serviço, não na da rota (que vira a `description` do OpenAPI). Assim, `make check-client` passa sem regenerar, como pede o critério.
- **P10 — Sem ADR novo:** a D5 é uma regra de validação dentro do ADR-0006, e a migration local e o seletor de data e hora são detalhes do ADR-0010 e do D3 aprovado (a spec já concluiu isso).

### Decisões abertas (resolvidas na aprovação)

- **O1 — Proteção do "Descartar" (P3).** **Decisão do dono (21/12/2026): opção (a).**
  - **(a) Recomendação:** coluna `pushed` na migration local v2, com o "Descartar" só para séries que nenhuma versão chegou ao servidor. Pouco código (uma coluna, três pontos que a gravam), testável, e fecha o risco apontado pela spec.
  - (b) Manter a regra do 004 (`server_id IS NULL`) e aceitar o risco: a janela é só entre um push aplicado e um pull bem-sucedido, e o pull do mesmo ciclo normalmente a fecha. Sem coluna nova, mas, se o dono descartar nessa janela, a versão antiga fica no servidor e volta ao aparelho no pull seguinte (sem perda, só confusa).
  - (c) Trocar o "Descartar" por "Excluir" (tombstone) em toda série recusada. Uma regra só, mas cria no servidor uma linha excluída para séries que nunca chegaram lá, e muda o comportamento verificado no 004.
