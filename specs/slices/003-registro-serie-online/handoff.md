# Handoff — Slice 003 — Registro de série online

- **Concluído em:** 20/12/2026, depois de 2 rodadas de QA ([qa.md](qa.md)), "aprovado com ressalvas" e sem bloqueantes
- **Commits/PR:** [#6](https://github.com/mpinheiro19/gym-vol-tracker/pull/6) (branch `slice/003-registro-serie-online`)

## Entregue

- **Banco:** migration `0004` com `workout_sets`:
  - colunas: `client_id` uuid único, `user_id` (FK com cascade), `exercise_id` (FK `RESTRICT`), `weight_kg numeric(6,2)`, `reps` com `CHECK (reps >= 1)`, `is_warmup`, `notes` (`varchar(300)` + `CHECK`), `performed_at`, `updated_at`, `deleted_at` e `server_updated_at` (padrão `now()`);
  - índices `(user_id, performed_at)` para a leitura do dia e `(user_id, server_updated_at)`, que deixa pronto o pull do slice 004;
  - conferida com `alembic check` (sem diferença entre o modelo e a migration).
- **Regras puras** (`gymvol/sets/rules.py`): tipos `SetWeightKg` (−400 a 1000, 2 casas), `Reps` (1 a 1000, estrito), `Notes` (até 300, vazia vira `null`); `effective_load_kg` (reutilizável pelas métricas do 006) e `load_error` (`negative_external_load`, `assistance_exceeds_body_weight`).
- **Seed:** recusa trocar o `load_type` de um exercício com séries, inclusive excluídas, com a mensagem `exercise 'pull_up': load_type cannot change from 'bodyweight' to 'external' because it has 1 logged set (ADR-0002)`. Nada é gravado. O seed trava os exercícios com `FOR UPDATE`, e a gravação de séries os lê com `FOR SHARE`.
- **API** (protegidas, ADR-0014; `PUBLIC_PATHS` sem mudança):
  - `POST /sets/sync` (`syncSets`): lote de 1 a 100, `INSERT … ON CONFLICT (client_id) DO NOTHING`, resposta `applied`/`ignored` por `client_id` na ordem do lote. Qualquer item inválido recusa o lote inteiro com `422` (`loc = ["body", "sets", i, campo]`, `type` com o código). `client_id` de outro usuário → `409 client_id_conflict`. `performed_at` mais de 1 h no futuro → `422 performed_at_in_future`. Exercício inativo é aceito.
  - `GET /sets/day?date=` (`listDaySets`): sem `date`, "hoje" no fuso do perfil; intervalo montado com `zoneinfo`; só as séries do usuário, sem `deleted_at`, em ordem de `performed_at`; exercício embutido (inclusive inativo); `effective_load_kg` calculada na leitura com o peso atual do perfil; datas sempre em UTC.
- **Contrato:** cliente regenerado; `@gymvol/api-client` exporta `SetIn`, `SetSyncRequest`, `SyncResult`, `SyncItemResult`, `SyncStatus`, `WorkoutSet`, `SetExercise` e `DaySets`.
- **App:**
  - "Hoje" (`src/app/index.tsx`) é a tela inicial: "Registrar série" no topo, lista do dia (exercício, carga formatada, horário, "Aquecimento" e nota), recarga a cada foco (`useFocusEffect`), estados de carregamento, erro com "Tentar novamente" e "Nenhuma série hoje.". Título "Hoje · DD/MM". Links "Exercícios" e "Perfil" no cabeçalho.
  - Perfil movido sem mudança para `src/app/profile.tsx`.
  - "Registrar série" (`src/app/sets/new.tsx`): seletor (`ExerciseList`, só ativos) e formulário com "Trocar exercício", carga ou sobrecarga com botão "±", repetições, "Aquecimento", nota com contador e "Salvar". O `client_id` (`expo-crypto` `randomUUID`) é gerado uma vez por tela e sobrevive a "Trocar exercício" (QA rodada 1, achado 1); `performed_at` fica fixo no primeiro "Salvar" (e é refeito depois de uma recusa por relógio adiantado, achado 3); `updated_at` é o momento de cada envio.
  - Lógica pura com Jest em `src/sets/`: `setForm.ts`, `setErrors.ts` e `format.ts`.
- **Documentos:** PRD v1.7, README, `STATUS.md`.
- **Testes:** 258 no backend (90 novos) e 85 no JS (29 novos).
- **QA:** rodada 1 "aprovado com ressalvas"; os 3 achados foram corrigidos (`e7a7c1a`, `2781aeb`) e vão para a rodada 2.
- **QA rodada 2:** "aprovado com ressalvas"; os 3 achados da rodada 1 conferidos; achado 4 respondido com documentação (`make install`) e achado 5 registrado como dívida para o slice 004.

## Critérios de aceite

Verificados pelo dev e reverificados pelo QA nas rodadas 1 e 2:

- [x] **Tabela e restrições:** `test_migrations.py` (colunas e nulos, `reps = 0`, nota de 301 caracteres, `exercise_id` inexistente, `client_id` repetido, exclusão de exercício com série barrada, downgrade até `0003` remove só `workout_sets`); `workout_sets` no `TRUNCATE` do `conftest.py`.
- [x] **Seed recusa troca de `load_type` com séries:** `test_catalog_seed.py::test_load_type_change_is_refused_for_an_exercise_with_sets` (série ativa e excluída; outra mudança válida no mesmo arquivo também não é gravada) e `test_load_type_change_is_accepted_without_sets`. Manual: `make seed` com a barra fixa trocada para `external` → saída `≠ 0` e a mensagem acima; sem séries, aceito e desfeito.
- [x] **Gravação:** `test_sets_sync.py::test_creates_a_set` (`user_id` do token, `server_updated_at` do servidor, `is_warmup` `false` por padrão, nota vazia → `null`).
- [x] **Idempotência:** `test_same_client_id_three_times_stores_one_set` (`applied`, `ignored`, `ignored`; a 3ª tentativa com outra carga não muda a linha). Manual com `curl`: `applied`, depois `ignored`, 1 linha.
- [x] **`422` com o campo:** `test_invalid_item_is_refused_and_nothing_is_written` (9 casos: `reps` 0 e 10,5, carga negativa externa, 3 casas, nota 301, exercício inexistente, data sem fuso, data no futuro, campo desconhecido), lote atômico, `client_id` repetido no lote, lote vazio e com 101 itens.
- [x] **US-2.5:** `test_bodyweight_overload_and_assistance_are_accepted` (`+10`, `0`, `−20`, `−79,99`), `test_assistance_at_or_above_the_body_weight_is_refused` (`−80`, `−85`), rosca alternada `10` aceita. Manual: `−80` → `422 assistance_exceeds_body_weight`.
- [x] **Carga efetiva (D2):** `test_sets_day.py::test_us_2_5_examples_with_effective_load` (90, 80, 60 e 10; depois de mudar o perfil para 75 kg, 85, 75, 55 e 10).
- [x] **Aquecimento:** `test_warmup_flag_and_notes_are_stored` e `test_set_fields`.
- [x] **Fuso:** `test_day_follows_the_profile_time_zone` (domingo 23:30 em `America/Sao_Paulo` fica no domingo; 00:10 de segunda fica na segunda), `test_day_uses_another_time_zone_when_the_profile_changes`, `test_day_bounds_handle_dst_days`.
- [x] **Leitura do dia:** só do usuário, ordem cronológica, exercício inativo com nome e `load_type`, excluídas ocultas, `date` inválido ou fora do intervalo de `datetime` (`9999-12-31`, `0001-01-01` a leste de UTC) → `422` (achado 2), padrão = hoje.
- [x] **`401`:** `test_route_protection.py` com asserções explícitas para as duas rotas; manual com `curl` → `401` nas duas.
- [x] **Contrato:** `make check-client` passa; `test_sets_sync.py::test_contract_types`.
- [x] **App no Android físico (Expo Go): verificado pelo dono em 20/12/2026.** O dono seguiu o roteiro abaixo e deu a implementação como validada. Evidências do dev, antes: testes Jest de `setForm`, `setErrors` e `format`; `expo export --platform android` sem erros.
- [x] **CI verde:** `backend` e `js` com `success` no PR #6, no commit `1e6408e`, o último com mudança de código (registrado pelo QA na rodada 2). Os commits seguintes são só de documentação.

### Roteiro de verificação do dono (Expo Go), executado em 20/12/2026

Antes: `make install` (o app ganhou o `expo-crypto`; sem ele o Metro falha com `Unable to resolve "expo-crypto"`), `make migrate` (migration `0004`) e `make seed`, com a API rodando (`make api`) e o peso do perfil em 80 kg. Reinicie o `make mobile` depois do `make install`.

1. Entrar → a tela inicial é "Hoje · DD/MM", com "Nenhuma série hoje." (ou as séries já registradas) e os links "Exercícios" e "Perfil" no cabeçalho. Os dois abrem, e o "voltar" retorna a "Hoje".
2. "Registrar série" → buscar "supino" → "Supino reto com barra" → o campo é "Carga (kg)", com a dica "Halteres e unilaterais: o peso de um lado." → `60` e `10` → "Salvar" → volta a "Hoje" com "60 kg × 10" e o horário.
3. "Rosca alternada com halteres" com `22,5` × `12` e depois `22.5` × `10` → as duas aparecem como "22,5 kg".
4. "Barra fixa pronada" → o campo é "Sobrecarga (kg)", com o botão "±" e a dica → `10` × `8` → "+10 kg × 8 · 90 kg efetivos". Repetir com `0` ("0 kg × … · 80 kg efetivos") e, usando o botão "±", com `−20` ("−20 kg × … · 60 kg efetivos").
5. Barra fixa pronada com `−80` (pelo "±") → a API recusa, e o app mostra "A assistência precisa ser menor que o seu peso do perfil." sem sair da tela.
6. Validação local, sem envio: repetições vazias e `0`; carga `-5` num exercício externo; carga `abc`; nota longa (o campo para em 300; o contador mostra `300/300`) → mensagens junto aos campos.
7. Uma série com "Aquecimento" ligado e uma nota → na lista, "Aquecimento" e a nota.
8. "Trocar exercício" no formulário volta à lista sem perder carga e repetições. Para conferir que o `client_id` se mantém (QA rodada 1, achado 1): pare a API, toque "Salvar" (falha de conexão), troque o exercício e volte ao mesmo, suba a API e salve → **uma** série só.
9. Parar a API → registrar uma série → mensagem "Não foi possível conectar à API…", campos preenchidos → subir a API → "Salvar" de novo → volta a "Hoje" com **uma** série. Conferir no `psql`: `SELECT client_id, count(*) FROM workout_sets GROUP BY 1 HAVING count(*) > 1;` não retorna nada.
10. Mudar o peso do perfil para 75 kg → voltar a "Hoje" → as séries da barra fixa mostram 85, 75 e 55 kg efetivos. Voltar o peso para 80 kg.
11. Sessão expirada (`ACCESS_TOKEN_TTL_MINUTES=1` e `make set-password`, como no slice 001) → volta ao login com o aviso. Entrar de novo → "Hoje" carrega normalmente.

## Desvios do plano

- **`expo install` sem rede para o `api.expo.dev`:** o `expo-crypto` foi instalado com `EXPO_OFFLINE=1 pnpm expo install expo-crypto`, que usa a tabela de versões do próprio pacote `expo` (`bundledNativeModules.json`): `~58.0.9`, a versão do SDK 58.
- **Nota longa no banco:** o `varchar(300)` recusa a nota antes do `CHECK` (erro `DataError`, não `IntegrityError`). O teste espera o erro certo para cada caso. O `CHECK` fica como guarda, caso o tipo mude.
- **Datas fixas dos testes do dia:** usam 21/12/2025 (domingo), porque um domingo 23:30 de 2026 ainda estaria no futuro e seria recusado pela regra P4.
- **Mensagens de erro de `exercise_id` e `performed_at`** aparecem na área de mensagem do formulário, porque esses campos não aparecem no formulário.
- **Nome da restrição única:** ficou o padrão do Postgres (`workout_sets_client_id_key`), não o `uq_workout_sets_client_id` do plan. Sem efeito no comportamento.
- **Asserções de contrato** ficaram em `test_sets_sync.py::test_contract_types`, não em `test_openapi_export.py`, seguindo o padrão do slice 002 (`test_catalog_api.py::test_contract_types`).
- **`decimal_number`** (antes `_decimal_number`) de `gymvol.profile_rules` virou público para ser reutilizado pelas regras da série.
- **Ambiente do dev:** Docker indisponível (Postgres 16 local, como no slice 002); `uv` 0.14 via `pip`; Node 22 (o pnpm só avisa).

## Dívidas técnicas criadas

- **Datas fora da faixa no `POST /sets/sync` (QA rodada 2, achado 5).** A API aceita `performed_at` antes do ano 1 em UTC, que o Postgres grava como BC, e `updated_at` depois de 9999. O psycopg não lê esses valores de volta, e o `GET /sets/day` daquele dia passa a responder `500`. O app não chega a esse caso; só uma chamada direta à API. Fica para o slice 004, que revisa o contrato do push: limitar os dois campos a uma faixa razoável, com `422` e teste.
- **Lint do app inconsistente (pré-existente, fora do slice).** O `eslint` direto em `apps/mobile/src` acusa `react-hooks/set-state-in-effect` em `src/app/profile.tsx` (o antigo `index.tsx`, sem mudança) e em `src/useHealth.ts`. O `make lint` e o CI passam, porque o `expo lint` chamado pela raiz não os reporta. A investigação ficou inconclusiva. Os arquivos novos deste slice passam nos dois modos. Confirmada pelo QA na rodada 1.

## Para o próximo slice

**Atrito de UX observado pelo dono (para o slice 005):** registrar a série seguinte do mesmo exercício exige refazer todo o fluxo ("Registrar série", achar o exercício, preencher do zero). Quem treina faz 3 ou 4 séries seguidas de cada exercício, registrando à medida que executa. A US-2.2 (repetir a última série) e o pré-preenchimento da carga do slice 005 devem partir desse relato. Registrado no [parking lot](../../parking-lot/README.md) ("Atritos de UX observados").

**Slice 004 (outbox offline + sync + pull):**
- **Contrato da gravação:** `POST /sets/sync` com lote de 1 a 100; resposta `applied`/`ignored` por `client_id`; `422` atômico (qualquer item inválido recusa o lote, com o índice no `loc`); `409` para `client_id` de outro usuário. Neste slice, um `client_id` existente é sempre `ignored`, sem update: o LWW por `updated_at` é do 004.
- **Item inválido na outbox:** com o `422` atômico, uma série offline que a API recusa (ex.: assistência ≥ peso do perfil, que o app não valida) travaria o lote. O 004 decide: enviar o item recusado sozinho e marcá-lo "com erro", ou criar um status `rejected` por item (muda o contrato e pede ADR).
- **Campos do aparelho:** `client_id` (`expo-crypto`), `performed_at` fixo no primeiro "Salvar" e `updated_at` a cada envio. A tela "Registrar série" hoje guarda isso só em memória.
- **Leitura:** "Hoje" chama `GET /sets/day` sem `date` a cada foco. O índice `(user_id, server_updated_at)` já existe para o `GET /sets/changes`.
- **Faixa das datas do push:** limitar `performed_at` e `updated_at` (dívida do QA rodada 2, achado 5).
- **Reenvio com valores editados:** se a 1ª tentativa chegou ao servidor sem a resposta chegar, e o dono muda a carga antes de tentar de novo, a resposta é `ignored` e fica a versão anterior. O LWW resolve.

**Slice 005 (repetir, editar, excluir, histórico):**
- `deleted_at` já existe e a leitura do dia já o filtra. O seed conta séries excluídas ao recusar a troca de `load_type`.
- `effective_load_kg` vem na leitura; o app só formata (`src/sets/format.ts`).
- Histórico por exercício (RF-B4, decisão D5) entra no 005.

**Antes de testar no aparelho:** `make install` (dependência nova no app), `make migrate` e `make seed`.

## Checklist do DoD (ADR-0012 + ADR-0013)

- [x] QA aprovado, sem bloqueantes abertos ([qa.md](qa.md)): 2 rodadas, "aprovado com ressalvas"
- [x] Critérios de aceite verificados (os do app, pelo dono num Android físico)
- [x] Testes e lint passando (local + CI)
- [x] `specs/STATUS.md` atualizado
- [x] `README.md` atualizado
- [x] ADRs novos para decisões de arquitetura: nenhum (P9)
- [x] PRD atualizado: v1.7
