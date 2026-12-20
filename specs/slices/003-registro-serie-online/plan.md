# Plano — Slice 003 — Registro de série online

- **Spec:** [spec.md](spec.md) (aprovada em 20/12/2026, com as recomendações de D1 a D5)
- **Aprovação do plano:** aprovado em 20/12/2026, com as decisões P1 a P9

## Abordagem

Como nos slices anteriores, a fatia é montada de trás para frente, com testes em cada etapa antes da seguinte: migration (`workout_sets`) → regras puras da série (tipos, carga efetiva) → guarda do `load_type` no seed → gravação (`POST /sets/sync`) → leitura do dia (`GET /sets/day`) → contrato → lógica pura do app (formulário, formatação, erros) → telas.

Decisões da spec aplicadas: D1 (a rota de gravação já é a `POST /sets/sync` do ADR-0006, com lote), D2 (carga efetiva calculada no backend, na leitura), D3 ("Hoje" vira a tela inicial, em pilha), D4 (`performed_at` = momento de salvar, sem campo) e D5 (histórico por exercício no slice 005).

**Dependências novas:** só `expo-crypto` no app (UUID v4), instalada com `pnpm expo install expo-crypto`. Nenhuma no backend.

O que muda no comportamento existente: a tela inicial da área logada deixa de ser o perfil (que vai para `/profile`) e o seed passa a recusar troca de `load_type` em exercícios com séries.

### Backend: banco

- **Migration `0004`** (`workout_sets`), escrita à mão e conferida contra o autogenerate:
  - `id` bigint identity;
  - `client_id` `uuid` não nulo, **único** (`uq_workout_sets_client_id`);
  - `user_id` bigint não nulo, FK para `users` com `ON DELETE CASCADE` (como `refresh_tokens`; a exclusão de usuário não existe no fluxo, e o cascade evita órfãos);
  - `exercise_id` bigint não nulo, FK para `exercises` com `ON DELETE RESTRICT` (handoff do 002);
  - `weight_kg` `numeric(6,2)` não nulo (ver P3). Sem `CHECK` de sinal: depende do `load_type` e do peso do perfil, e fica na API (spec);
  - `reps` integer não nulo, `CHECK (reps >= 1)` (`ck_workout_sets_reps_positive`). O limite superior fica no Pydantic, como as faixas do perfil, para mudar sem migration;
  - `is_warmup` boolean não nulo, padrão `false`;
  - `notes` `varchar(300)` nulo, com `CHECK (char_length(notes) <= 300)` (`ck_workout_sets_notes_length`), como no PRD;
  - `performed_at` e `updated_at` timestamptz não nulos (vêm do aparelho);
  - `deleted_at` timestamptz nulo (só usado no slice 005);
  - `server_updated_at` timestamptz não nulo, padrão `now()`, atribuído pelo servidor (ADR-0006). **Sem `server_received_at`** (premissa da spec): o `server_updated_at` já cumpre a auditoria, e a seção 9 do PRD é ajustada (P8);
  - índices: `(user_id, performed_at)` para a leitura do dia e `(user_id, server_updated_at)` para o pull do slice 004 (`GET /sets/changes`), que assim não precisa de migration;
  - downgrade: remove a tabela.
- **Modelo** `WorkoutSet` em `gymvol/models.py`, com `exercise: relationship` (sem `back_populates` em `Exercise`: o catálogo não precisa navegar para as séries).
- **Fixtures:** o `TRUNCATE` do `db_engine` passa a ser `users, refresh_tokens, workout_sets, exercise_muscles, exercises` (`muscle_groups` continua fora).

### Backend: regras da série (puras)

Módulo novo `gymvol/sets/rules.py` (pacote `gymvol/sets/`), no padrão do `gymvol.profile_rules` (ADR-0016):

- `SetWeightKg`: `Decimal`, `−400 ≤ x ≤ 1000`, até 2 casas, `max_digits=6`, `number` no JSON. O `−400` é o maior peso de perfil aceito (`WeightKg` vai até 400), então a regra fina fica com a validação por `load_type`. O `1000` cobre leg press com folga.
- `Reps`: inteiro, `1 ≤ x ≤ 1000` (`strict` para recusar `10.5` em vez de truncar: o Pydantic já recusa float com fração para `int`; o teste confirma).
- `Notes`: texto com espaços das pontas removidos, até 300 caracteres; vazio vira `None`.
- `AwareDatetime` do Pydantic para `performed_at` e `updated_at`: sem fuso → `422`.
- `effective_load_kg(load_type, weight_kg, body_weight_kg) -> Decimal`: `weight_kg` para `external`; `max(body_weight_kg + weight_kg, 0)` para `bodyweight` (ADR-0002, ADR-0003). Reutilizada pelas métricas do slice 006.
- `load_error(load_type, weight_kg, body_weight_kg) -> str | None`: `external` com carga negativa → `negative_external_load`; `bodyweight` com `weight_kg <= −body_weight_kg` → `assistance_exceeds_body_weight`. Os códigos vão no campo `type` do erro `422`, para o app escolher a mensagem (ver API).
- `MAX_FUTURE_SKEW = timedelta(hours=1)` (P4).

### Backend: seed recusa troca de `load_type`

Em `gymvol/catalog/seed.py`:

- Os exercícios existentes passam a ser carregados com `FOR UPDATE` (dentro da transação que já tem o advisory lock). A gravação de séries lê os exercícios com `FOR SHARE` (ver API). Assim, um seed e uma gravação simultâneos não se cruzam: ou a série espera o seed e valida contra o `load_type` novo, ou o seed espera a série e a enxerga na contagem.
- Para cada exercício cujo `load_type` muda, conta as séries dele (inclusive as com `deleted_at`, que ainda carregam o significado antigo). Se houver, junta o erro `exercise 'pull_up': load_type cannot change from 'bodyweight' to 'external' because it has 3 logged sets (ADR-0002)` e, no fim da comparação, levanta `CatalogError` com todos os erros. Nada é gravado (a transação já é única); a CLI já termina com código `1` e escreve as linhas no `stderr`.
- Sem séries, a troca continua aceita.

### Backend: API

Router novo `gymvol/api/sets.py` (`prefix="/sets"`, `tags=["sets"]`), incluído no `protected` de `build_api_router()` (ADR-0014). `PUBLIC_PATHS` não muda.

| Rota | `operation_id` | Auth | Resposta |
|---|---|---|---|
| `POST /sets/sync` | `syncSets` | access token | `200 SyncResult` · `401` · `409` · `422` |
| `GET /sets/day?date=AAAA-MM-DD` | `listDaySets` | access token | `200 DaySets` · `401` · `422` |

**Gravação — `POST /sets/sync` (D1, ADR-0006):**

- Corpo `SetSyncRequest = {sets: list[SetIn]}` com 1 a 100 itens (`extra="forbid"`).
- `SetIn = {client_id: UUID, exercise_id: int, weight_kg: SetWeightKg, reps: Reps, is_warmup: bool = false, notes: Notes | None = null, performed_at: AwareDatetime, updated_at: AwareDatetime}`.
- Resposta `SyncResult = {results: list[{client_id, status: "applied" | "ignored"}]}`, na ordem do lote.
- Lógica (em `gymvol/sets/service.py`, `sync_sets(session, user, items)`), numa transação:
  1. validação de formato pelo Pydantic (`422` padrão do FastAPI);
  2. `client_id` repetido dentro do mesmo lote → `422` no item repetido;
  3. carrega os exercícios citados (`SELECT ... WHERE id IN (...) FOR SHARE`); para cada item: exercício inexistente → erro em `exercise_id` (`type: unknown_exercise`); exercício inativo é aceito (premissa da spec); `load_error(...)` com o peso atual do perfil → erro em `weight_kg`; `performed_at > now + MAX_FUTURE_SKEW` → erro em `performed_at` (`type: performed_at_in_future`);
  4. se houver qualquer erro, **o lote inteiro** é recusado com `422`, nada gravado (P2). Os erros saem no formato do FastAPI (`RequestValidationError`), com `loc = ["body", "sets", i, "<campo>"]`, `msg` em inglês e `type` com o código. O app já sabe ler esse formato (`profileFieldErrors`);
  5. para cada item, `INSERT ... ON CONFLICT (client_id) DO NOTHING RETURNING id` (`sqlalchemy.dialects.postgresql.insert`), com `user_id` do token e `server_updated_at = now()`. Inseriu → `applied`. Não inseriu → a série já existe: se for do mesmo usuário, `ignored` sem tocar na linha (neste slice só há criação; o update por LWW é do slice 004); se for de outro usuário, `409 client_id_conflict` e `rollback` (colisão de UUID; não deve acontecer, mas nunca sobrescreve nem revela dados de outro usuário).
- O `ON CONFLICT` torna a idempotência segura também com dois reenvios simultâneos (ex.: timeout no app e nova tentativa).
- Reenviar o mesmo payload 3 vezes → 1 linha; respostas `applied`, `ignored`, `ignored`, todas `200` (critério da spec).

**Leitura do dia — `GET /sets/day`:**

- `date` opcional; sem ele, o dia é "hoje" no fuso do perfil (`users.timezone`). O app não manda a data: o backend decide o dia (ADR-0004, premissa da spec).
- Intervalo: `[meia-noite local de date, meia-noite local de date + 1)`, montado com `zoneinfo` e convertido para UTC (funciona em dias de 23 ou 25 h). Consulta `user_id = token`, `deleted_at IS NULL`, `ORDER BY performed_at, id`, com `JOIN` no exercício (`selectinload` ou `joinedload`).
- Resposta `DaySets = {date, timezone, sets: list[WorkoutSet]}`.
- `WorkoutSet = {id, client_id, exercise: SetExercise, weight_kg, effective_load_kg, reps, is_warmup, notes, performed_at, updated_at, server_updated_at}`, com `SetExercise = {id, name, load_type, is_active}` (inclusive inativo, critério da spec). `effective_load_kg` vem de `effective_load_kg(...)` com o peso **atual** do perfil (D2, ADR-0003) e não é gravado.
- `performed_at` sai em UTC (ISO 8601 com `Z`/`+00:00`); o app converte para o horário do aparelho.

**Contrato:** `make gen-client`; no `packages/api-client/src/index.ts`, exportar `SetIn`, `SetSyncRequest`, `SyncResult`, `SyncItemResult`, `SyncStatus`, `WorkoutSet`, `SetExercise` e `DaySets`.

### Mobile

- **Navegação (D3):** a pilha do `_layout.tsx` continua. Dentro do `Stack.Protected guard={signedIn}`:
  - `src/app/index.tsx` passa a ser a tela **"Hoje"**; o perfil atual é movido, sem mudança de comportamento, para `src/app/profile.tsx` (título "Perfil");
  - o cabeçalho de "Hoje" tem dois links à direita, "Exercícios" e "Perfil" (o `ExercisesLink` atual vira um `HeaderLinks`);
  - tela nova `src/app/sets/new.tsx` ("Registrar série"), aberta pelo botão "Registrar série" de "Hoje".
- **Tela "Hoje":**
  - lê `GET /sets/day` com `useFocusEffect` (do `expo-router`), ou seja, a cada vez que a tela ganha o foco: ao abrir o app e ao voltar do registro. Assim a série nova aparece sem recarga manual;
  - título "Hoje · 20/12" a partir do `date` da resposta;
  - `FlatList` com cada série: nome do exercício, carga formatada, horário (`HH:MM` no relógio do aparelho), "Aquecimento" quando `is_warmup`, e a nota, quando existe;
  - estados: carregando (só no primeiro carregamento; nas recargas por foco a lista anterior continua visível), erro com "Tentar novamente", vazio "Nenhuma série hoje.";
  - botão "Registrar série" fixo no topo da tela, sempre visível (H1).
- **Tela "Registrar série"** (uma tela, dois passos):
  1. seletor: `ExerciseList` com `useCatalog()`, chamando `reload()` ao abrir se `status.kind` for `idle` (handoff do 002) ou `error`; mostra só os ativos (o `visibleExercises` já filtra);
  2. formulário: nome do exercício e o botão "Trocar exercício" (volta ao passo 1 sem perder o resto), carga, repetições, `Switch` "Aquecimento" (padrão desligado), nota (multilinha, `maxLength` 300 com contador) e "Salvar".
  - Rótulo e ajuda da carga pelo `load_type`: "Carga (kg)" com "Halteres e unilaterais: o peso de um lado." ou "Sobrecarga (kg)" com "0 = só o corpo · positivo = lastro · negativo = assistência.".
  - **Sinal (P5):** teclado `decimal-pad`; em `bodyweight`, um botão "±" ao lado do campo troca o sinal do texto (põe ou tira o `-` do início). O parser também aceita `-`/`−`/`+` digitados, caso o teclado tenha a tecla.
  - `client_id`: `Crypto.randomUUID()` do `expo-crypto`, gerado uma vez quando a tela monta (`useState(() => randomUUID())`) e mantido em todas as tentativas, inclusive depois de "Trocar exercício". `performed_at` é fixado no primeiro toque em "Salvar" e mantido nas novas tentativas (a série aconteceu ali); `updated_at` é o momento de cada envio.
  - Salvar: valida localmente (`parseSetForm`); com erro, mostra a mensagem junto ao campo e não envia. Senão, `client.POST('/sets/sync', { body: { sets: [item] } })`:
    - `200` (`applied` ou `ignored`) → `router.back()` para "Hoje", que recarrega pelo foco;
    - `422` → mensagens por campo (`setFieldErrors`), "Nada foi salvo.";
    - `401` → o layout já voltou ao login (como nos slices anteriores);
    - outro status ou falha de rede → `requestFailureMessage`, campos preservados, botão ativo para tentar de novo.
  - Durante o envio, "Salvar" fica desabilitado ("Salvando…"), para não haver dois envios em paralelo (o `client_id` já protegeria, mas evita confusão).
- **Lógica pura** em `src/sets/` (testes Jest):
  - `setForm.ts`:
    - `parseSignedDecimal(text)`: `22,5`/`22.5`/`-20`/`−20`/`+10` → número; vazio ou inválido → `null`. Reaproveita a regra do `parseDecimal` (`src/profileForm.ts`) acrescentando o sinal;
    - `toggleSign(text)`;
    - `parseSetForm(values, loadType)` → `{ ok: true, input }` ou `{ ok: false, errors }`, com as mesmas regras da API exceto o limite da assistência (premissa da spec): carga obrigatória, decimal com até 2 casas, `≥ 0` em `external`, dentro de `−400..1000`; repetições inteiras de 1 a 1000; nota até 300 caracteres depois do `trim`, vazia → `null`. Mensagens em português ("Informe as repetições (inteiro de 1 a 1000).", "Carga não pode ser negativa neste exercício." etc.).
  - `setErrors.ts`: `setFieldErrors(body)` lê o `422` (último item do `loc` + `type`) e devolve mensagens por campo, com `assistance_exceeds_body_weight` → "A assistência precisa ser menor que o seu peso do perfil." e `performed_at_in_future` → "O relógio do aparelho parece adiantado. Confira a hora e tente de novo.".
  - `format.ts`:
    - `formatKg(n)`: até 2 casas, sem zeros à direita, vírgula decimal (`22.5` → `22,5`);
    - `formatSetLoad(set)` (P6): externo "60 kg × 10"; peso corporal "+10 kg × 8 · 90 kg efetivos", "0 kg × 12 · 80 kg efetivos", "−20 kg × 6 · 60 kg efetivos" (sinal de menos U+2212). O número efetivo vem da API, o app só formata (ADR-0004);
    - `formatClock(date)`: `HH:MM` com os getters locais do `Date`;
    - `formatDayTitle(isoDate)`: `2026-12-20` → "Hoje · 20/12".
- Textos em português, componentes padrão do React Native (PRD, seção 14).

### Documentação

- **PRD** (linha v1.7 no histórico):
  - seção 10: `workout_sets` com `server_updated_at` e as regras (`reps ≥ 1`, `client_id` único, FK `RESTRICT`);
  - seção 9: "`updated_at` do cliente + `server_updated_at` para auditoria" no lugar do `server_received_at`;
  - RF-B4: a lista do dia entregue no 003 e o histórico por exercício no 005 (D5).
- **`STATUS.md`:** status do 003 a cada etapa (o RF-B4 no slice 005, pela D5, já foi registrado na aprovação da spec).
- **README:** tela "Hoje" como inicial, registro de série, as duas rotas novas, a regra do seed sobre `load_type`, estrutura com `gymvol/sets/` e `src/sets/`.
- **ADR:** nenhum novo, salvo decisão contrária do dono (P9). O contrato do push detalha o ADR-0006 sem mudá-lo; os detalhes vão para o handoff.

## Tarefas

Cada tarefa termina com `make lint` e os testes da área passando, e vira um ou mais commits atômicos.

1. [ ] **Abertura:** `STATUS.md` (003 `em andamento`, plan aprovado) e status da spec.
2. [ ] **Migration e modelo**
   - `WorkoutSet` em `models.py`; migration `0004` com colunas, `CHECK`, índices e FKs. Conferir com `alembic revision --autogenerate` num banco descartável.
   - `conftest.py`: `workout_sets` no `TRUNCATE`.
   - `test_migrations`: tabela nova no upgrade e fora no downgrade; restrições do banco.
3. [ ] **Regras puras:** `gymvol/sets/{__init__,rules}.py` e `test_set_rules.py` (sem banco).
4. [ ] **Guarda do seed:** `FOR UPDATE` nos exercícios, recusa da troca de `load_type` com séries, testes em `test_catalog_seed.py`.
5. [ ] **Gravação:** `gymvol/sets/service.py` (`sync_sets`), `POST /sets/sync`, testes em `test_sets_sync.py`.
6. [ ] **Leitura do dia:** `GET /sets/day`, testes em `test_sets_day.py`; asserções explícitas em `test_route_protection.py`.
7. [ ] **Contrato:** `make gen-client`, tipos no `index.ts`, testes no `test_openapi_export.py`.
8. [ ] **Lógica pura do app:** `src/sets/{setForm,setErrors,format}.ts` e testes Jest.
9. [ ] **Telas**
   - `pnpm expo install expo-crypto` dentro de `apps/mobile`.
   - Perfil movido para `profile.tsx`; "Hoje" em `index.tsx`; `sets/new.tsx`; cabeçalho com "Exercícios" e "Perfil".
   - Conferir nos tipos instalados: `useFocusEffect` exportado pelo `expo-router@58`, `randomUUID` do `expo-crypto` (o `docs.expo.dev` não estava acessível nos slices anteriores).
   - `pnpm exec expo export --platform android` sem erros.
10. [ ] **PRD** v1.7.
11. [ ] **Fechamento antes do QA**
    - README (ver "Documentação").
    - Rascunho do `handoff.md`, com as instruções para o slice 004 (contrato da `POST /sets/sync`: lote de 1 a 100, `applied`/`ignored`, `422` atômico, `409`; `client_id`, `performed_at` fixo e `updated_at` por envio; `GET /sets/day` e o foco da tela "Hoje"; índice de `server_updated_at` já criado; item inválido na outbox, ver riscos) e para o 005 (`deleted_at` existe; `effective_load_kg` na leitura; histórico por exercício, D5).
    - `STATUS.md` (003 em `qa`) e critérios marcados na spec.
    - `make lint`, `make test` e `make check-client` locais. Push e PR (com o OK do dono) para o CI rodar antes do QA.

## Arquivos afetados

Novos:
- `backend/alembic/versions/2026_12_20_0004_workout_sets.py` (a data segue o `file_template`)
- `backend/src/gymvol/sets/{__init__,rules,service}.py`
- `backend/src/gymvol/api/sets.py`
- `backend/tests/{test_set_rules,test_sets_sync,test_sets_day}.py`
- `apps/mobile/src/sets/{setForm,setErrors,format}.ts` e `apps/mobile/src/sets/__tests__/{setForm,setErrors,format}.test.ts`
- `apps/mobile/src/app/profile.tsx` (conteúdo movido do `index.tsx`)
- `apps/mobile/src/app/sets/new.tsx`
- `specs/slices/003-registro-serie-online/handoff.md`

Alterados:
- `backend/src/gymvol/{models.py,catalog/seed.py,api/routing.py}`
- `backend/tests/{conftest,test_migrations,test_catalog_seed,test_route_protection,test_openapi_export}.py`
- `packages/api-client/{openapi.json,src/schema.d.ts,src/index.ts}`
- `apps/mobile/src/app/{_layout,index}.tsx`, `apps/mobile/package.json`, `pnpm-lock.yaml`
- `README.md`, `specs/STATUS.md`, `specs/prd/prd_workout_volume_tracker.md`, `specs/slices/003-registro-serie-online/spec.md`

Sem mudança: `.github/workflows/*`, `Makefile`, dependências do backend.

## Testes

**Backend (pytest contra o Postgres real; `make test-backend`):**
- `test_migrations`:
  - `upgrade head` cria `workout_sets` com as colunas, e `downgrade` até `0003` a remove;
  - restrições, inserindo direto pelo SQLAlchemy: `client_id` repetido, `reps = 0`, nota com 301 caracteres e `exercise_id` inexistente → `IntegrityError`; apagar um exercício com série → `IntegrityError` (`RESTRICT`).
- `test_set_rules` (sem banco):
  - `effective_load_kg`: perfil 80 → `+10` = 90, `0` = 80, `−20` = 60; `external` `10` = 10; peso 75 → 85, 75, 55; assistência maior que o peso (só possível depois de o perfil mudar) → `0`;
  - `load_error`: `external` `−0.01` → erro, `0` → ok; `bodyweight` com perfil 80: `−79.99` ok, `−80` e `−85` → erro;
  - `SetWeightKg` aceita `22.5`, recusa 3 casas e valores fora de `−400..1000`; `Reps` recusa `0`, `10.5`, `"10"` não numérico e `1001`; `Notes` remove espaços, vazio → `None`, 301 → erro; `performed_at` sem fuso → erro.
- `test_catalog_seed` (com `seeded_catalog`):
  - exercício com 1 série + arquivo trocando o `load_type` dele → saída `1`, `stderr` com o slug e "ADR-0002", nenhum exercício alterado (nem outra mudança válida no mesmo arquivo);
  - a mesma troca sem séries → aceita (`1 updated`);
  - série com `deleted_at` preenchido também bloqueia a troca.
- `test_sets_sync` (com `seeded_catalog` e `auth_headers`; perfil com 80 kg via `user_factory`):
  - supino reto `60 × 10` → `200`, `results = [{client_id, status: "applied"}]`; no banco, `user_id` do token, `server_updated_at` preenchido pelo servidor, `is_warmup = false` quando omitido, nota vazia → `null`;
  - mesmo `client_id` 3 vezes → 1 linha; `applied`, `ignored`, `ignored`; a linha não muda mesmo se o 3º envio trouxer outra carga;
  - lote com 2 séries novas e 1 existente → `applied`, `applied`, `ignored`, na ordem;
  - casos `422`, um por teste parametrizado, cada um conferindo o `loc` (`["body", "sets", 0, campo]`) e que nada foi gravado: `reps` `0`, `reps` `10.5`, `weight_kg` `−1` em `external`, `weight_kg` `60.125`, nota com 301 caracteres, `exercise_id` inexistente, `performed_at` sem fuso, `performed_at` 2 h no futuro, `client_id` repetido no lote, lote vazio, 101 itens, campo desconhecido;
  - lote com 1 item válido e 1 inválido → `422` com o índice `1` no `loc` e nenhum dos dois gravado;
  - barra fixa pronada (`bodyweight`) com perfil 80: `+10`, `0`, `−20` aceitas; `−80` e `−85` → `422` com `type: assistance_exceeds_body_weight`. Rosca alternada `10` aceita;
  - exercício inativo (marcado direto no banco) → aceito;
  - `client_id` já usado por outro usuário → `409` e nada gravado nem alterado.
- `test_sets_day`:
  - as séries da US-2.5 lidas com `effective_load_kg` 90, 80, 60 e 10; depois de `PATCH /profile` para 75 kg, 85, 75, 55 e 10;
  - `is_warmup = true` volta marcado; nota volta igual;
  - perfil `America/Sao_Paulo`: série em domingo 23:30 local (`2026-12-20T23:30:00-03:00`) aparece em `date=2026-12-20` e não em `date=2026-12-21`; uma série à 00:10 de segunda aparece só na segunda;
  - sem `date`, o dia é hoje no fuso do perfil (o teste usa uma série com `performed_at = agora` e confere o `date` devolvido contra `datetime.now(ZoneInfo(tz)).date()`);
  - só as séries do usuário do token (outro usuário com série no mesmo dia não aparece), em ordem de `performed_at`; série com `deleted_at` não aparece;
  - exercício inativo aparece com `is_active: false`, nome e `load_type`;
  - `date` inválido (`2026-13-01`) → `422`.
- `test_route_protection`: `("POST", "/sets/sync")` e `("GET", "/sets/day")` entre as protegidas (asserção explícita, além da cobertura automática). `PUBLIC_PATHS` sem mudança.
- `test_openapi_export`: `syncSets` e `listDaySets` presentes; `weight_kg` e `effective_load_kg` com `type: number`; `status` como `enum` (`applied`, `ignored`).

**JS (Jest com `jest-expo/node`; `make test-js`):**
- `setForm.test.ts`:
  - `parseSignedDecimal`: `22,5`, `22.5`, `-20`, `−20`, `+10`, `0` → números; `""`, `"abc"`, `"1,2,3"`, `"-"` → `null`;
  - `toggleSign`: `"20"` ↔ `"-20"`, `""` → `"-"`;
  - `parseSetForm`: repetições vazias, `0`, `10,5` e `1001` → erro em `reps`; carga negativa em `external` → erro; em `bodyweight` → ok (o limite é da API); carga com 3 casas → erro; nota com 301 caracteres → erro; nota só com espaços → `null`; caso válido monta o item com `weight_kg` numérico.
- `setErrors.test.ts`: `422` com `loc` de cada campo → mensagem certa; `assistance_exceeds_body_weight` e `performed_at_in_future` → mensagens próprias; corpo sem `detail` → nenhum erro.
- `format.test.ts`: as quatro formas de carga da P6 (incluindo `22,5` e o sinal U+2212); `formatClock(new Date(2026, 11, 20, 9, 5))` → `09:05`; `formatDayTitle`.

**Tudo:** `make lint && make test && make check-client`.

## Verificação manual

Pré-requisitos: `make db-up`, `make migrate` (migration `0004`), `make seed`, `make api`, um usuário criado com peso 80 kg (ou ajustado no perfil) e `make mobile` com o Expo Go.

1. **API com `curl`** (token do `POST /auth/login`):
   - `POST /sets/sync` sem token → `401`; `GET /sets/day` sem token → `401`;
   - supino reto `60 × 10` → `applied`; o mesmo corpo de novo → `ignored`; `SELECT count(*) FROM workout_sets` = 1;
   - barra fixa pronada `−80` → `422` com `assistance_exceeds_body_weight`; `reps: 0` → `422`;
   - `GET /sets/day` → a série com `effective_load_kg`.
2. **Seed:** trocar o `load_type` da barra fixa pronada no `exercises.toml` → `make seed` falha (`echo $?` ≠ 0) com a mensagem do exercício; desfazer. Trocar o de um exercício sem séries → aceito; desfazer e rodar `make seed` de novo.
3. **App (Expo Go, aparelho físico):**
   1. Entrar → a tela inicial é "Hoje", com "Nenhuma série hoje." (ou as séries do passo 1) e os links "Exercícios" e "Perfil" no cabeçalho; os dois abrem e voltam.
   2. "Registrar série" → buscar "supino" → "Supino reto com barra" → "Carga (kg)" com a dica do peso de um lado → `60` e `10` → "Salvar" → volta a "Hoje" com "60 kg × 10" e o horário.
   3. "Rosca alternada com halteres" com `22,5` × `12` e depois com `22.5` × `10` → as duas aparecem como "22,5 kg".
   4. "Barra fixa pronada" → "Sobrecarga (kg)" com a dica → `10` × `8` → "+10 kg × 8 · 90 kg efetivos" (perfil 80). Repetir com `0` e, usando o botão "±", com `−20` → "60 kg efetivos".
   5. Barra fixa pronada com `−80` → a API recusa e o app mostra a mensagem da assistência em português, sem sair da tela.
   6. Validação local: repetições vazias, `0`; carga `-5` num exercício externo; carga `abc`; nota com mais de 300 caracteres (o campo para em 300: colar um texto longo e conferir o contador) → mensagens junto aos campos, nada enviado.
   7. Uma série com "Aquecimento" ligado e uma nota → na lista, "Aquecimento" e a nota.
   8. Parar a API → registrar uma série → mensagem de conexão, campos preenchidos → subir a API → "Salvar" de novo → volta a "Hoje" com **uma** série (conferir no `psql` que há uma linha só para aquele `client_id`).
   9. Mudar o peso do perfil para 75 kg → voltar a "Hoje" → as séries de barra fixa mostram 85, 75 e 55 kg efetivos.
   10. Sessão expirada (`ACCESS_TOKEN_TTL_MINUTES=1` e `make set-password`, como no slice 001) → volta ao login com o aviso. Entrar de novo → "Hoje" carrega normalmente.
4. PR aberto: `backend` e `js` verdes.

## Riscos e mitigação

- **Item inválido travando a outbox do slice 004.** Com o `422` atômico (P2), uma série gravada offline que a API recusa (ex.: assistência ≥ peso do perfil, que o app não valida) bloquearia o lote inteiro. Neste slice não há outbox, e o app envia lotes de 1. Mitigação: registrado no handoff; o slice 004 decide como tratar (enviar o item recusado sozinho e mostrá-lo como "com erro", ou acrescentar um status `rejected` por item, o que mudaria o contrato e pediria um ADR).
- **Reenvio com valores editados.** Se a primeira tentativa chegou ao servidor sem a resposta chegar ao app, e o dono muda a carga antes de tentar de novo, o servidor responde `ignored` e fica a versão anterior. Mitigação: "Hoje" é lida do servidor e mostra o que foi gravado; a correção vem com a edição (slice 005) e o LWW (slice 004), para o qual o `updated_at` de cada envio já é o certo.
- **Relógio do aparelho errado:** `performed_at` adiantado mais de 1 h é recusado com mensagem clara (P4); atrasado entra num dia anterior, como aceito no ADR-0006. O `server_updated_at` registra a hora do servidor.
- **Tecla de menos ausente no teclado:** botão "±" (P5); a verificação no aparelho registra `−20` usando o botão.
- **`expo-crypto` ou `useFocusEffect` diferentes do esperado no SDK 58:** conferir os tipos instalados antes de usar; `expo export` e o teste no aparelho (passo 3.2 gera o UUID). Plano B do UUID: `Crypto.getRandomBytes` + formatação v4 numa função pura testada.
- **Seed e gravação simultâneos:** `FOR UPDATE` no seed e `FOR SHARE` na gravação (ver "Seed"). Não há teste de concorrência; o comportamento é o do Postgres em `READ COMMITTED`, descrito no código.
- **Mover o perfil de rota** pode quebrar o "voltar" ou o redirecionamento do login. Mitigação: o passo 3.1 e o 3.10 da verificação cobrem abrir o perfil, voltar, sair e entrar de novo.
- **Fuso do dia:** teste de fronteira de domingo 23:30 (`America/Sao_Paulo`); o intervalo é montado com `zoneinfo`, não com offset fixo.
- **Push e PR são ações externas:** só com o OK do dono.

## Decisões deste plano que precisam do OK do dono

Os itens abaixo detalham premissas da spec. A aprovação do plano aprova todos.

- **P1 — Rotas e formatos:** `POST /sets/sync` (lote de 1 a 100; resposta `applied`/`ignored` por `client_id`; neste slice, `client_id` existente é sempre `ignored`, sem update) e `GET /sets/day?date=` (opcional; padrão = hoje no fuso do perfil), com o exercício embutido em cada série.
- **P2 — Lote atômico:** qualquer item inválido recusa o lote inteiro com `422` e nada é gravado; o `loc` identifica o item e o campo. `client_id` de outro usuário → `409`. Alternativa: status `rejected` por item numa resposta `200` (melhor para a outbox do 004, mas contraria o `422` do critério da spec).
- **P3 — Limites:** `weight_kg` de `−400` a `1000` kg com até 2 casas (`numeric(6,2)`); `reps` de 1 a 1000 (só `reps ≥ 1` vira `CHECK`); nota até 300 caracteres, vazia vira `null`.
- **P4 — Futuro:** `performed_at` mais de 1 h à frente do relógio do servidor é recusado (`422`). Sem limite para o passado.
- **P5 — Sinal da sobrecarga:** teclado decimal + botão "±" nos exercícios de peso corporal.
- **P6 — Formato da carga:** externo "60 kg × 10"; peso corporal "+10 kg × 8 · 90 kg efetivos", "0 kg × 12 · 80 kg efetivos", "−20 kg × 6 · 60 kg efetivos"; vírgula decimal; horário `HH:MM` do aparelho.
- **P7 — Navegação:** "Hoje" em `index`, perfil em `/profile`, "Exercícios" e "Perfil" no cabeçalho de "Hoje"; registro em `sets/new`, uma tela com seletor e formulário; "Hoje" recarrega a cada foco.
- **P8 — Sem `server_received_at`:** o `server_updated_at` cumpre a auditoria; a seção 9 do PRD é ajustada.
- **P9 — Sem ADR novo:** o contrato do push detalha o ADR-0006 sem mudá-lo e fica registrado no handoff. Se o dono preferir, o dev cria um ADR "Contrato do push de séries" com P1, P2 e P4.
