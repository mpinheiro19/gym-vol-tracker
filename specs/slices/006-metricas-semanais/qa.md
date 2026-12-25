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

## Rodada 2 — 24/12/2026

QA completo a pedido do dono, com o banco já povoado antes de o slice ser usado. A rodada 1 não foi usada como prova.

- **Commit avaliado:** `8349068` (branch `slice/006-metricas-semanais`, [PR #10](https://github.com/mpinheiro19/gym-vol-tracker/pull/10)), comparado com a `main` (`6a2dbe6`)
- **Veredito:** aprovado com ressalvas. Não há bloqueantes, e nenhum número errado foi encontrado. Falta o roteiro do dono no Android físico. Os achados 1 e 2 já existem na `main`; o 3 é deste slice e é menor.

### Ambiente

- Dois clones limpos: a branch do slice e a `main`. Um Postgres 17.12 próprio (outro projeto do Compose, porta 5544). O container e o banco de dev não foram usados.
- **Banco povoado pelo código da `main`:** migrations, seed e 18.900 séries enviadas pelo `POST /sets/sync` da `main` (dois usuários, cerca de 3 anos no principal, com aquecimentos, excluídas e assistidas). Só depois o código do slice rodou sobre esse banco.
- **App no navegador:** as telas reais rodaram no Chrome (React Native Web, 360 × 740 e 320 × 640) contra a API do slice. Foram trocados por versões de teste o driver do SQLite (`node:sqlite`, com o SQL e as migrations do app), o secure store, o seletor de data e o `Alert`. Isso testa a lógica das telas, mas **não substitui o Android**: Hermes, `expo-sqlite`, eventos de rede e layout nativos não foram exercitados.
- Tudo o que o QA criou foi removido no fim.

### Verificações executadas

| Verificação | Comando / método | Resultado |
|---|---|---|
| Lint, testes e contrato | `make install`, `make lint`, `make test`, `make check-client` no clone limpo | ok: backend 345 passed; JS 30 suítes, 241 testes; sem diff no cliente |
| Bundle Android | `expo export --platform android` | ok (`.hbc` de 3 MB) |
| CI do commit avaliado | `gh api` (check runs) | `test` e `check` com `success` |
| Atualização com banco povoado | `make migrate` e `make seed` do slice sobre o banco da `main` | nenhuma migration nova; seed com 61 sem mudança; semana corrente correta na primeira leitura |
| Números × cálculo independente | script do QA soma as linhas cruas pela data local de cada série, sem usar o código do slice; 160 semanas do usuário principal e 35 do segundo | nenhuma divergência |
| Fusos | os 597 fusos que o perfil aceita, em 2 datas cada | nenhuma divergência e nenhum erro |
| Fronteiras e horário de verão | 1.670 leituras em semanas com mudança de horário, com séries de −2 h a +2 h em volta da meia-noite de segunda | nenhuma divergência |
| Peso do perfil | 20, 45,75, 80 e 400 kg sobre o histórico | nenhuma divergência |
| Dados antigos fora da faixa | séries inseridas direto no banco com datas no ano 1, em 4000 a.C., em 9999, em 2031 e `infinity` | `200` e semana corrente correta; nenhum `500` |
| Datas do `?date=` | bordas do calendário em 3 fusos e valores malformados | `422` onde se espera. Um número (`1766361600`) é aceito como timestamp |
| Catálogo alterado com histórico | seed que renomeia, desativa e troca os músculos do supino; depois volta ao original | totais por exercício iguais, músculos recalculados, ordem sem acentos correta; ao voltar, números iguais aos iniciais |
| Sync | reenvio do mesmo lote, edição antiga, lote com item inválido, excluir, restaurar, mudar de semana, trocar exercício, virar aquecimento | reenvio e edição antiga ignorados; `422` não grava nada; as demais mudanças aparecem na leitura seguinte |
| Volume | cerca de 317 mil séries, 30 leituras | mediana de 14,5 ms, máximo de 20,1 ms |
| Leituras durante 150 envios seguidos | 6 leitores em paralelo, 896 leituras | nenhum erro e resultado final correto. Em 77 leituras, músculo e exercício saíram de instantes diferentes: é o risco aceito no plan |
| Acesso e banco fora do ar | sem token, token inválido; API na porta 8766 sem banco | `401`, `401`; `/metrics/week` → `500`, `/health` → `503` |
| App: atualização do aparelho | app da `main` (SQLite v2) com histórico parcial e 1 série pendente → app do slice | migration v3 aplicada, pendente enviada, download retomado; 16.681 séries no aparelho no fim |
| App: tela × API | todas as linhas da "Semana" comparadas com a API: sem séries, exemplo base, 3 anos de dados (58 linhas), segundo usuário | idênticas |
| App: roteiro do handoff | registrar, aquecimento, excluir, mudar para domingo 23h30, peso 70 → 85, offline, reabrir offline, sem dados guardados | todos com o resultado esperado; a volta da rede depois de abrir o app offline tem a ressalva do achado 2 |
| App: série de outro cliente | série enviada direto à API, depois voltar à tela | número novo ao voltar |
| App: falhas da API | `500`, HTML no lugar de JSON, API sem resposta, token vencido, sessão inválida | mensagem e "Tentar novamente"; sem resposta vira erro em 10 s; com dados guardados, eles ficam na tela; uma só renovação de token; sessão inválida leva ao login |
| App: série recusada, semana encerrada, outro usuário | assistência de 300 kg; relógio em 29/12 offline; troca de conta | "1 com erro" com o aviso; só as datas, sem "Esta semana"; cada usuário vê só os próprios números, também offline |

### Critérios de aceite

| Critério (spec) | Status | Evidência |
|---|---|---|
| API: exemplo base (US-4.1) | ok | `test_base_example_of_the_spec`; com o perfil em 70 kg, os números proporcionais no app |
| API: fronteira de semana | ok | fronteiras e fusos acima |
| API: virada do ano e horário de verão | ok | `test_week_across_the_new_year`; fronteiras acima |
| API: séries não válidas | ok | cálculo independente, com 4.407 aquecimentos e excluídas no usuário principal; teste do slice |
| API: peso corporal (ADR-0002) | ok | histórico com o perfil em 20 kg |
| API: recálculo | ok | linha "Sync" |
| API: perfil | ok | pesos e fusos acima |
| API: exercícios desativados | ok | catálogo alterado com histórico |
| API: sem séries | ok | usuário sem séries, na API e na tela |
| API: acesso | ok | `401`; dois usuários no mesmo banco |
| API: `number` no contrato e soma exata | ok | `make check-client`; `test_sums_are_exact` |
| App: visão da semana (US-5.1) | pendente do dono | ok no navegador; falta o aparelho |
| App: registrar e voltar | pendente do dono | ok no navegador, com uma busca depois do envio |
| App: excluir (US-2.4) | pendente do dono | ok no navegador |
| App: mudar de semana | pendente do dono | ok no navegador, com seletor de data de teste |
| App: peso do perfil | pendente do dono | ok no navegador |
| App: offline (D5) | pendente do dono | ok no navegador; ver achado 2 |
| App: offline sem dados guardados | pendente do dono | ok no navegador |
| App: virada da semana offline | ok | `weekView.test.ts`; relógio adiantado no navegador |
| App: outro usuário no aparelho | ok | `weekQuery.test.ts`; troca de conta no navegador. O achado 1 é sobre as séries, não sobre estes números |
| `make lint`, `make test` e `make check-client`, local e no CI | ok | clone limpo e CI do `8349068` |
| DoD do ADR-0012/0013 | pendente (fechamento) | faltam o roteiro do dono, o handoff final e o `STATUS.md` |

### Achados

| # | Severidade | Achado | Evidência | Sugestão |
|---|---|---|---|---|
| 1 | importante (já existe na `main`, slice 004) | Trocar de conta enquanto o app ainda baixa o histórico mistura as séries dos dois usuários no aparelho. O ciclo em andamento não para no "Sair": a página seguinte vai com o token do novo usuário e é gravada no SQLite do primeiro. O cursor também avança, e o primeiro usuário deixa de baixar parte das próprias séries. O servidor não perde nada, e as métricas da "Semana" continuam certas. Exige entrar com a outra conta enquanto uma página está sendo gravada, o que é raro com um só usuário | Reproduzido com o app da `main` e com o do slice. Na `main`, depois de voltar à primeira conta com "Tudo sincronizado": 3.532 séries no aparelho, sendo 1.500 do outro usuário, contra 16.682 no servidor. `apps/mobile/src/sync/engine.ts` (`pull`) só consulta o `gate` no início do ciclo | Registrar como dívida no `STATUS.md`. Correção: encerrar o ciclo ao sair e conferir a sessão antes de gravar cada página |
| 2 | menor (já existe na `main`, slice 004) | Se o app é aberto sem rede e o primeiro evento já é "online", a volta da rede não dispara o sync: o `SyncProvider` só reage depois de ter visto um evento "offline". A "Semana" só se atualiza na próxima tentativa automática, que pode levar até 5 min, ou ao voltar para o app. No Android isso depende da ordem dos eventos do sistema | No navegador: 0,1 s com o evento "offline" antes e 7,4 s sem ele. `apps/mobile/src/sync/SyncProvider.tsx` (`last === false && now === true`) | Observar no passo 6 do roteiro. Correção: iniciar `last` com `Network.getNetworkStateAsync()` |
| 3 | menor | No primeiro download de um histórico grande, a "Semana" pode ficar no carregamento com a resposta já recebida. A leitura e a gravação da cópia local esperam na fila do SQLite, atrás das páginas do sync, e a tela só mostra os números depois da gravação | No navegador: resposta em 1,7 s e números em 4,3 s numa execução, e em 1,8 s em outra. O driver de teste é mais lento por comando, então o tempo no aparelho pode ser outro. `apps/mobile/src/metrics/weekQuery.ts` (`await writeWeekMetrics` antes do `return data`) | Não esperar a gravação para devolver os dados, mantendo a verificação do `signal`. Pode virar dívida |

### Conformidade

- **ADRs:** 0001, 0002, 0004, 0010, 0014, 0015 e 0016 respeitados. O app não calcula métricas, a rota é protegida e o contrato usa `number`.
- **DoD (ADR-0012):** testes, lint, CI, README e PRD ok. Faltam o roteiro do dono e o fechamento.
- **Documentação:** os achados 2 e 3 da rodada 1 (nota no PRD e frase do README) estão corrigidos. O handoff, o `STATUS.md` e a descrição do PR ainda dizem que o CI está pendente; atualizar no fechamento.
- **Não verificado:** tudo o que depende do Android físico (`atob` no Hermes, `expo-sqlite`, modo avião, leitura e cortes com a fonte do aparelho). Os testes de mutação da rodada 1 não foram repetidos.

### Resposta do dev

| # | Ação | Commit / justificativa |
|---|---|---|
| 1 | registrado como dívida prioritária | Confirmado no código (`pull` em `sync/engine.ts`). Já existia na `main` e exige trocar de conta no meio do download; o app tem um só usuário. `STATUS.md` e handoff |
| 2 | registrado como dívida | Confirmado no código (`SyncProvider.tsx`). Já existia na `main`; nota no handoff para o passo 6 do roteiro |
| 3 | registrado como dívida | Confirmado no código (`weekQuery.ts`). Atraso de poucos segundos, só no primeiro download de um histórico grande |

CI atualizado no handoff e no `STATUS.md`. Sem mudança de código: não há nova rodada de QA (`CLAUDE.md`).
