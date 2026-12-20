# QA — Slice 003 — Registro de série online

> Escrito por um agente de QA em sessão nova ([ADR-0013](../../adr/0013-agentes-em-sessao-nova-para-spec-plan-e-qa.md)). O QA não altera código nem outros documentos do slice. Cada rodada nova é adicionada ao final; as anteriores não são apagadas.

## Rodada 1 — 20/12/2026

- **Commit avaliado:** `494fb07` (branch `slice/003-registro-serie-online`, [PR #6](https://github.com/mpinheiro19/gym-vol-tracker/pull/6)), comparado com `origin/main` (`e8c6d7f`)
- **Veredito:** aprovado com ressalvas (sem bloqueantes; 1 achado importante e 2 menores; critérios do app pendentes do dono)

### Verificações executadas

| Verificação | Comando / método | Resultado |
|---|---|---|
| Lint | `make lint` (repo e clone limpo) | ok, saída `0` nos dois |
| Testes | `make test` (repo e clone limpo) | ok: backend 256 passed; JS 10 suítes, 85 testes |
| Contrato | `make check-client` (repo e clone limpo) | ok, sem diferença em `packages/api-client/` |
| Clone limpo | a seção "Como rodar" do README mudou em relação à `main` (texto do `make mobile` e regra nova do seed) e o `package.json` do app ganhou o `expo-crypto`. Clone da branch em diretório temporário, `.env` copiados dos exemplos, banco próprio `gymvol_qa003` no Postgres local (Docker indisponível no ambiente do QA); `make install`, `make migrate`, `make seed`, `make lint`, `make test`, `make check-client` | ok em todos; seed: `61 created`. Os bancos `gymvol_qa003` e `gymvol_qa003_test` foram apagados no fim |
| Bundle Android | `EXPO_OFFLINE=1 pnpm exec expo export --platform android` no clone limpo | ok, bundle gerado sem erros |
| API manual | API do clone na porta 8767, usuário criado pela CLI (`gymvol.cli.main`, 80 kg, `America/Sao_Paulo`), `curl` | sem token: `401` em `POST /sets/sync` e `GET /sets/day`; supino `60 × 10` 3 vezes com o mesmo `client_id` → `applied`, `ignored`, `ignored`, 1 linha no banco; barra fixa `+10`, `0` (aquecimento), `−20` → `applied`; `−80` e `−85` → `422 assistance_exceeds_body_weight` com `loc ["body","sets",0,"weight_kg"]`; rosca alternada `10` → `applied`; `reps 0` + `performed_at` sem fuso → `422` com os dois campos; nota `"  nota 10  "` lida como `"nota 10"`; `GET /sets/day` → `2026-12-20`, `America/Sao_Paulo`, efetivos 90/80/60 e 10; depois de `PATCH /profile` 75 kg → 85/75/55 e 10; `date=2026-13-01` → `422`; `date=9999-12-31` → `500` (achado 2) |
| Seed com séries | no clone, `load_type` da "Barra fixa pronada" trocado para `external` no `exercises.toml`, `make seed` | falha (`make` sai com erro; o comando com `1`): `exercise 'pull_up': load_type cannot change from 'bodyweight' to 'external' because it has 3 logged sets (ADR-0002)`; arquivo restaurado, `make seed` → `61 unchanged` |
| Banco inalcançável | segunda API com `DATABASE_URL=postgresql+psycopg://x:x@127.0.0.1:1/x` na porta 8766 | `GET /sets/day` e `POST /sets/sync` → `500`, igual a `/profile` e `/exercises` (comportamento já existente); o app mostra "A API respondeu HTTP 500" |
| Esquema no banco | `\d workout_sets` no banco de teste | colunas, nulos, `numeric(6,2)`, `varchar(300)`, `CHECK` de `reps` e `notes`, `UNIQUE (client_id)`, FK `exercise_id` `RESTRICT`, FK `user_id` `CASCADE` e os dois índices, como no plan |
| Dívida de lint relatada | `pnpm exec eslint src` em `apps/mobile` | confirmada: 2 erros `react-hooks/set-state-in-effect`, em `src/app/profile.tsx:66` e `src/useHealth.ts:34`. O `profile.tsx` é idêntico ao `index.tsx` da `main` (`diff` vazio), então é pré-existente |
| CI | `gh api .../commits/494fb07.../check-runs` e `actions/runs?head_sha=...` | `backend` (job `test`) success; `js` (job `check`) success |
| Revisão de código | leitura do diff contra a `main`: `gymvol/sets/`, `api/sets.py`, `catalog/seed.py`, migration `0004`, `models.py`, `src/sets/`, `src/app/{index,sets/new,_layout}.tsx` e testes | achados abaixo |

### Critérios de aceite

| Critério (spec) | Status | Evidência |
|---|---|---|
| `workout_sets` com colunas, `client_id` único, FK `RESTRICT`, `CHECK` de `reps` e `notes`; `test_migrations` (upgrade e downgrade); tabela no `TRUNCATE` | ok | `test_migrations.py`; `conftest.py` com `workout_sets` no `TRUNCATE`; `\d workout_sets` |
| Seed recusa troca de `load_type` com séries (código ≠ 0, mensagem com exercício e motivo, nada gravado); sem séries, aceita | ok | `test_load_type_change_is_refused_for_an_exercise_with_sets` (série e série excluída; outra mudança no mesmo arquivo não é gravada), `test_load_type_change_is_accepted_without_sets`; manual no clone |
| Série `external` válida gravada com `user_id` do token e `server_updated_at`; resposta pelo `client_id` | ok | `test_creates_a_set`; manual (`applied`) |
| Mesmo `client_id` 3 vezes → 1 registro, 3 sucessos | ok | `test_same_client_id_three_times_stores_one_set`; manual (`applied`, `ignored`, `ignored`; `count = 1`) |
| `422` com o campo para `reps` 0 / não inteiro, carga negativa externa, 3 casas, nota 301, exercício inexistente, `performed_at` sem fuso; nada gravado | ok | `test_invalid_item_is_refused_and_nothing_is_written` (parametrizado), `test_one_invalid_item_refuses_the_whole_batch`; manual |
| US-2.5: perfil 80, barra fixa `+10`, `0`, `−20` aceitas; `−80`, `−85` → `422`; rosca alternada `10` aceita | ok | `test_bodyweight_overload_and_assistance_are_accepted`, `test_assistance_at_or_above_the_body_weight_is_refused`, `test_external_dumbbell_load_is_accepted`; manual |
| D2: carga efetiva 90/80/60 e 10; com 75 kg, 85/75/55 | ok | `test_us_2_5_examples_with_effective_load`; manual com `PATCH /profile` |
| `is_warmup` gravado e lido; padrão `false` | ok | `test_warmup_flag_and_notes_are_stored`, `test_creates_a_set`; manual |
| Domingo 23h30 em `America/Sao_Paulo` fica no domingo | ok | `test_day_follows_the_profile_time_zone`, `test_day_bounds_handle_dst_days` |
| Leitura do dia: só do usuário, ordem cronológica, nome e `load_type` (inclusive inativo) | ok | `test_only_the_users_own_sets_in_chronological_order`, `test_inactive_exercise_is_still_shown`, `test_deleted_sets_are_hidden` |
| `401` sem token ou com token inválido; teste de proteção cobre as rotas novas sem mudar `PUBLIC_PATHS` | ok | `test_route_protection.py:52-53`; `routing.py` só inclui o router no `protected`; manual `401` |
| Cliente TS com rotas e tipos, `weight_kg` como `number`; `make check-client` | ok | `test_contract_types`; `make check-client` local, no clone e no CI |
| App: "Hoje" inicial, lista ou vazio, perfil e exercícios acessíveis | pendente do dono | código revisado (`index.tsx`, `_layout.tsx`); bundle Android ok |
| App: registrar série pelo seletor (só ativos) e ver na lista sem recarregar | pendente do dono | `useFocusEffect` em `index.tsx`; `router.back()` após `200` |
| App: "Sobrecarga (kg)" aceita negativos; "Carga (kg)" com a dica; vírgula ou ponto | pendente do dono | `setForm.test.ts`; rótulos e "±" em `sets/new.tsx` |
| App: validação local com mensagem junto ao campo; assistência ≥ peso recusada pela API em português; Jest | pendente do dono (parte Jest ok) | `setForm.test.ts`, `setErrors.test.ts` |
| App: "Aquecimento" e nota na lista | pendente do dono | `SetRow` em `index.tsx` |
| App: API parada → mensagem, campos preservados, nova tentativa grava uma série só; sessão expirada → login | pendente do dono | ver achado 1 (o `client_id` é mantido nas novas tentativas, mas não depois de "Trocar exercício") |
| Itens do app verificados pelo dono num Android físico com Expo Go | pendente do dono | sem registro no handoff até este commit |
| `make lint`, `make test`, `make check-client` locais e no CI | ok | ver "Verificações executadas" |
| DoD: README, `STATUS.md`, PRD, ADR se houver, handoff com instruções para 004 e 005 | ok para a etapa de QA | README, PRD v1.7, `STATUS.md` em `qa`, handoff rascunho com seções para 004 e 005; fechamento ainda pendente (ver "Conformidade") |

### Achados

| # | Severidade | Achado | Evidência | Sugestão |
|---|---|---|---|---|
| 1 | importante | O `client_id` e o `performed_at` são recriados depois de "Trocar exercício", ao contrário do plan aprovado ("gerado uma vez quando a tela monta … e mantido em todas as tentativas, inclusive depois de 'Trocar exercício'") e do handoff ("gerado uma vez por tela"). Os dois ficam no componente `SetForm`, que é desmontado quando `NewSetScreen` mostra o seletor (`exercise === null`) e montado de novo, com um `useState(() => randomUUID())` e um `useRef` novos. Efeito: se um "Salvar" chegou ao servidor sem a resposta chegar ao app (timeout), e o dono troca o exercício (ou volta ao mesmo) antes de tentar de novo, a nova tentativa vai com outro `client_id` e grava uma segunda série. É o risco "duplicação em reenvio depois de timeout" da spec | `apps/mobile/src/app/sets/new.tsx:38-50` (renderização condicional) e `:101-104` (`clientId` e `performedAt` dentro de `SetForm`); plan, seção "Mobile", item `client_id`; handoff, "Entregue" › App | Subir o `clientId` e o `performedAt` para `NewSetScreen` (como já foi feito com `form`), conforme o plan. Se o dev preferir um id novo ao trocar de exercício (para não receber `ignored` com o exercício antigo), registrar o desvio no handoff e corrigir a frase "gerado uma vez por tela" |
| 2 | menor | `GET /sets/day` responde `500` (em vez de `422`) para datas nos limites do calendário, porque `day_bounds` estoura o `datetime`: `date=9999-12-31` em qualquer fuso, e `date=0001-01-01` em fusos à frente de UTC. Não é alcançável pelo app (que não manda `date`), só por chamada direta autenticada | `curl "…/sets/day?date=9999-12-31"` → `500`; `day_bounds(date(9999,12,31), 'America/Sao_Paulo')` e `day_bounds(date(1,1,1), 'Asia/Tokyo')` → `OverflowError`; `backend/src/gymvol/sets/service.py` (`day_bounds`) e `api/sets.py` (`list_day_sets`) | Limitar o `date` da query a uma faixa razoável (ex.: 1900 a 9998) ou converter o `OverflowError` em `422`, com teste |
| 3 | menor | Com `422 performed_at_in_future`, o app pede "Confira a hora e tente de novo", mas o `performedAt` fica fixo desde o primeiro "Salvar"; depois de acertar o relógio, a nova tentativa manda o mesmo horário adiantado e é recusada de novo. O dono só sai disso deixando a tela (e perde o que digitou) | `apps/mobile/src/app/sets/new.tsx:118` (`performedAt.current ??= …`) e `src/sets/setErrors.ts` (mensagem de `performed_at_in_future`) | Limpar o `performedAt` quando a resposta for `performed_at_in_future`, ou ajustar a mensagem. Pode ficar como dívida |

### Conformidade

- **ADRs:**
  - ADR-0002: regras de sinal da carga na API (`load_error`), rótulos e dicas por `load_type` no app, seed recusando a troca de `load_type` com séries (inclusive excluídas); ok.
  - ADR-0003 e ADR-0004: carga efetiva calculada só no backend, com o peso atual do perfil, sem gravar; o app só formata (`format.ts`); ok.
  - ADR-0006: `client_id`, `updated_at` do aparelho, `deleted_at`, `server_updated_at` do servidor, `POST /sets/sync` em lote idempotente com `ON CONFLICT DO NOTHING`; ok.
  - ADR-0009: cliente regenerado e commitado, `operation_id` explícitos; ok.
  - ADR-0014: router no `protected`, `PUBLIC_PATHS` sem mudança, sem `include_in_schema=False`; ok.
  - ADR-0015: telas novas em `src/app/` dentro do `Stack.Protected`; ok.
  - ADR-0016: `weight_kg` `Decimal` no Python e no banco, `number` no contrato, casas validadas com `422`; ok.
  - ADR-0017: seed continua atômico e sem apagar; ok.
  - Regra da semana/dia no fuso do usuário: dia calculado com `users.timezone` e `zoneinfo`; ok.
  - `expo-crypto` instalado com `expo install` (modo offline, desvio registrado no handoff), versão `~58.0.9` do SDK 58; ok.
- **Desvios pequenos do plan, sem efeito:** a restrição única ficou com o nome padrão do Postgres (`workout_sets_client_id_key`) em vez de `uq_workout_sets_client_id`, igual às outras tabelas do projeto; as asserções de contrato ficaram em `test_sets_sync.py::test_contract_types`, e não em `test_openapi_export.py`. Não precisam de ação além de, se o dev quiser, uma linha em "Desvios do plano".
- **DoD (ADR-0012):** para a etapa de QA, ok (`make lint` e `make test` passando, handoff em rascunho, `STATUS.md` em `qa`). Faltam para o fechamento: verificação do dono no Android físico, handoff final, `STATUS.md` (concluído, histórico e a dívida de lint do app, que o QA confirmou como pré-existente) e o `README.md` trocando "Em andamento" pelo slice concluído.
- **Documentação:**
  - README: estrutura, rotas, tela "Hoje" e regra do seed sobre `load_type` atualizadas; ok. Os comandos de setup não mudaram e funcionaram no clone limpo.
  - PRD v1.7: seções 9 e 10 e RF-B4 conforme P8 e D5, com linha no histórico; ok.
  - `STATUS.md`: 003 em `qa`, 005 com o RF-B4; ok.
  - `CLAUDE.md`: sem mudança necessária.
  - Handoff: completo para a etapa, com instruções para os slices 004 e 005; a frase sobre o `client_id` precisa de ajuste (achado 1).

### Resposta do dev

| # | Ação | Commit / justificativa |
|---|---|---|
| 1 | **Corrigido.** O `clientId` e o `performedAt` subiram para `NewSetScreen`, como o `form`, e sobrevivem a "Trocar exercício". O `SetForm` recebe o id e duas funções (`stampPerformedAt`, `clearPerformedAt`) em vez da ref, para não mutar uma prop (regra do React Compiler). A frase do handoff passa a valer como está. O roteiro do dono ganhou a conferência no passo 8. | `e7a7c1a` |
| 2 | **Corrigido.** `GET /sets/day` responde `422` com `loc = ["query", "date"]` e `type: date_out_of_range` quando o dia não cabe num `datetime` UTC. Testes: `9999-12-31` no parametrizado de datas inválidas e `0001-01-01` com o fuso `Asia/Tokyo`. | `2781aeb` |
| 3 | **Corrigido.** Depois de um `422 performed_at_in_future`, o app limpa o `performedAt`, e a próxima tentativa pega a hora nova (o `client_id` continua o mesmo, e nada foi gravado na recusa). | `e7a7c1a` |

Os dois desvios sem efeito (nome padrão da restrição única e asserções de contrato em `test_sets_sync.py`) foram registrados no handoff. Como a resposta muda código, há nova rodada de QA (`CLAUDE.md`).

## Rodada 2 — 20/12/2026

- **Commit avaliado:** `1e6408e` (branch `slice/003-registro-serie-online`, [PR #6](https://github.com/mpinheiro19/gym-vol-tracker/pull/6)), comparado com `origin/main` (`e8c6d7f`)
- **Veredito:** aprovado com ressalvas (os 3 achados da rodada 1 foram corrigidos e conferidos; sem bloqueantes; 2 achados menores novos; critérios do app continuam pendentes do dono)

### Verificações executadas

| Verificação | Comando / método | Resultado |
|---|---|---|
| Escopo da rodada | `git diff 494fb07..1e6408e` | só `sets/new.tsx`, `api/sets.py`, `test_sets_day.py`, handoff e `qa.md`. README ("Como rodar"), `Makefile`, `package.json` e lockfile sem mudança desde a rodada 1, então sem clone limpo; comandos rodados no próprio repo |
| Dependências | `pnpm install --frozen-lockfile` | ok, lockfile consistente com o `package.json` (`expo-crypto` `~58.0.9` → `58.0.9`) |
| Lint | `make lint` | ok, saída `0` |
| Testes | `make test` | ok: backend 258 passed; JS 10 suítes, 85 testes |
| Contrato | `make check-client` | ok, sem diferença em `packages/api-client/` |
| Bundle Android | `EXPO_OFFLINE=1 pnpm exec expo export --platform android` | ok, bundle gerado sem erros |
| Erro relatado pelo dono (`Unable to resolve "expo-crypto"`) | worktree temporário em `origin/main`, `pnpm install`; depois `git checkout 1e6408e` **sem** reinstalar e `expo export --platform android`; depois `pnpm install` e `expo export` de novo | reproduzido: a mesma mensagem (`Unable to resolve "expo-crypto" from "apps/mobile/src/app/sets/new.tsx"`) sem reinstalar; com `pnpm install`, o bundle sai. Não é defeito do código nem do lockfile: o `node_modules` do dono é anterior à dependência nova (achado 4). Worktree removido |
| API manual (achado 2) | banco próprio `gymvol_qa003r2` no Postgres local, `alembic upgrade head`, seed (`61 created`), usuário pela CLI (80 kg, `America/Sao_Paulo`), API na porta 8767, `curl` | `date=9999-12-31` → `422` `date_out_of_range` com `loc ["query","date"]`; `9998-12-31` e `0001-01-01` (São Paulo) → `200`; com `Asia/Tokyo`, `0001-01-01` → `422` e `0001-01-02` → `200`; `Etc/GMT+12` com `9999-12-30` → `200`; nenhum traceback no log para esses casos |
| Limites de data na gravação | mesma API: `POST /sets/sync` com `performed_at` ou `updated_at` fora do intervalo do `datetime` do Python | achado 5: `performed_at = 0001-01-01T00:00:00+05:00` → `applied` (gravado como `0001-12-31 19:00:00+00 BC`); `updated_at = 0001-01-01T00:00:00+05:00` e `9999-12-31T23:00:00-05:00` → `applied`; depois disso, `GET /sets/day` do dia → `500` (`psycopg.DataError: timestamp too small (before year 1)`) |
| Banco e API de teste | `DROP DATABASE gymvol_qa003r2`; API da porta 8767 parada | ok |
| CI | `gh api .../commits/1e6408e.../check-runs` e `actions/runs?head_sha=...` | `backend` (job `test`) success; `js` (job `check`) success |
| Revisão de código | leitura do diff da rodada (`sets/new.tsx`, `api/sets.py`, `test_sets_day.py`) | ver "Reverificação da rodada 1" |

### Reverificação da rodada 1

| # | Status | Evidência |
|---|---|---|
| 1 | corrigido | `clientId` (`useState(() => randomUUID())`) e `performedAt` (`useRef`) agora ficam em `NewSetScreen` (`sets/new.tsx:39-51`), que não desmonta quando o seletor aparece; o `SetForm` só recebe o id e as funções `stampPerformedAt`/`clearPerformedAt`. Um "Salvar" bem-sucedido volta a "Hoje", e a próxima série monta uma tela nova com outro id. Conferência no aparelho incluída no passo 8 do roteiro do dono |
| 2 | corrigido | `OverflowError` vira `RequestValidationError` com `type: date_out_of_range` e `loc ["query","date"]` (`api/sets.py:150-163`); testes `test_invalid_date_is_refused[9999-12-31]` e `test_first_day_of_the_calendar_east_of_utc_is_refused`; manual acima |
| 3 | corrigido | `clearPerformedAt()` quando o `422` traz erro em `performed_at` (`sets/new.tsx:159-161`); o `client_id` é mantido (nada foi gravado na recusa) |

### Critérios de aceite

Os critérios de backend, contrato, testes e CI continuam ok, como na rodada 1 (os testes e o CI foram refeitos neste commit). Os do app seguem pendentes do dono: o handoff ainda não registra a verificação no Android físico.

| Critério (spec) | Status | Evidência |
|---|---|---|
| Critérios de banco, seed, gravação, idempotência, `422`, US-2.5, carga efetiva, aquecimento, fuso, leitura do dia, `401` e contrato | ok | rodada 1; `make test` (258) e `make check-client` neste commit; manual do `GET /sets/day` acima |
| App: "Hoje" inicial; registrar pelo seletor; rótulos e sinal; validação local; aquecimento e nota; API parada e sessão expirada | pendente do dono | código revisado; bundle Android ok; ver achado 4 antes de testar |
| `make lint`, `make test`, `make check-client` locais e no CI | ok | ver "Verificações executadas" |
| DoD da etapa de QA | ok | `STATUS.md` em `qa`; handoff em rascunho com a resposta aos achados |

### Achados

| # | Severidade | Achado | Evidência | Sugestão |
|---|---|---|---|---|
| 4 | menor | O roteiro do dono no handoff ("Antes: `make migrate` e `make seed`…") e a nota "Antes de testar no aparelho" não pedem `make install`, embora o slice tenha adicionado a dependência `expo-crypto` ao app. Quem já tinha o `node_modules` da `main` recebe `Unable to resolve "expo-crypto" from "apps/mobile/src/app/sets/new.tsx"` ao abrir o app no Expo Go, que é o erro relatado pelo dono | reprodução em worktree descrita em "Verificações executadas"; `handoff.md`, "Roteiro de verificação do dono" e "Para o próximo slice" | Incluir `make install` (e reiniciar o `make mobile`, se ele estava rodando) no "Antes" do roteiro e na nota final do handoff. Só documentação |
| 5 | menor | `POST /sets/sync` aceita `performed_at` e `updated_at` que o Postgres guarda, mas o Python não consegue ler de volta (antes do ano 1 em UTC, ou depois de 9999). Uma série dessas, gravada por chamada direta, faz o `GET /sets/day` daquele dia responder `500` até alguém corrigir o banco, e vai quebrar também o pull do slice 004 (`GET /sets/changes`), que lê por `server_updated_at`. O `updated_at` não tem limite nenhum (o `performed_at` ao menos tem o teto de 1 h no futuro). Não é alcançável pelo app, que manda o relógio do aparelho | `curl` descrito em "Verificações executadas"; `backend/src/gymvol/api/sets.py` (`SetIn`, `AwareDatetime` sem limites) | Limitar os dois campos a uma faixa razoável (ex.: a partir de 2000 e, no `updated_at`, o mesmo teto do `performed_at`) com `422` e teste; ou registrar como dívida para o slice 004, que vai mexer no `updated_at` (LWW) |

### Conformidade

- **ADRs:** sem mudança em relação à rodada 1. A correção do achado 2 usa o formato de `422` do FastAPI (`detail[].loc`/`type`), igual aos outros erros de validação; não muda o contrato gerado (`make check-client` ok).
- **DoD (ADR-0012):** para a etapa de QA, ok. Faltam para o fechamento: verificação do dono no Android físico (registrada no handoff), handoff final, `STATUS.md` (concluído, histórico e a dívida de lint do app confirmada na rodada 1) e o `README.md` com o slice concluído.
- **Documentação:** handoff atualizado com a resposta aos 3 achados e com os desvios da rodada 1; falta o `make install` no roteiro (achado 4). README, PRD e `CLAUDE.md` sem mudança necessária nesta rodada.

### Resposta do dev

| # | Ação | Commit / justificativa |
|---|---|---|
| 4 | **Documentação.** O roteiro do dono e a nota "Antes de testar no aparelho" do handoff passam a pedir `make install` (o app ganhou o `expo-crypto`) e reiniciar o `make mobile`. A descrição do PR já pedia `make migrate`. | commit de documentação desta resposta |
| 5 | **Dívida para o slice 004.** O app não chega a esse caso (manda sempre a hora do aparelho), e o slice 004 já vai revisar o contrato do `POST /sets/sync` (LWW, item inválido na outbox) e criar o pull, que leria essas linhas. Registrada no handoff ("Dívidas técnicas criadas" e "Para o próximo slice") e no `STATUS.md`, com a sugestão de limitar `performed_at` e `updated_at` a uma faixa razoável, com `422` e teste. | commit de documentação desta resposta |

Pelo `CLAUDE.md`, a resposta só traz documentação e dívida, sem mudança de código, então não há nova rodada de QA.

**Verificação do dono (20/12/2026):** o dono seguiu o roteiro do handoff num Android físico com Expo Go e deu a implementação como validada. Os critérios do app marcados como "pendente do dono" passam a "ok (verificado pelo dono)". O dono observou um atrito de UX (registrar a série seguinte do mesmo exercício exige refazer todo o fluxo), registrado no parking lot e encaminhado ao slice 005 (US-2.2), sem mudança neste slice.
