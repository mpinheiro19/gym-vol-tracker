# Handoff — Slice 006 — Métricas semanais + visão "Semana"

- **Concluído em:** 25/12/2026, depois de 3 rodadas de QA ([qa.md](qa.md)): as duas primeiras aprovadas com ressalvas, a terceira aprovada, todas sem bloqueantes. Roteiro verificado pelo dono no Android em 25/12/2026
- **Commits/PR:** [#10](https://github.com/mpinheiro19/gym-vol-tracker/pull/10) (branch `slice/006-metricas-semanais`)

## Entregue

- **API, `GET /metrics/week`** (`getWeekMetrics`, protegida; `date` opcional): a semana ISO da data e a anterior, no fuso do perfil. Uma linha por músculo ou exercício, com `current` e `previous` dentro. `muscles` traz sempre os 13, na ordem do ADR-0001; `exercises`, só os que têm série válida em uma das duas semanas, em ordem alfabética sem acentos, inclusive desativados.
- **Cálculo, `gymvol/metrics/service.py`:**
  - `weekly_totals(session, user, week_starts)`: totais por `(segunda-feira, exercício)` e `(segunda-feira, músculo)` para qualquer lista de semanas, somados em SQL. Semanas sem séries não têm chave.
  - `week_metrics`: monta as duas semanas da rota e preenche os zeros.
  - Os limites das semanas são calculados em Python com o `day_bounds` (P2). Sem migration no banco.
- **Compartilhado no backend:** `JsonDecimal` em `profile_rules.py` (o `LoadKg` virou um alias) e `date_out_of_range` em `api/errors.py`, usado também pelo `GET /sets/day`.
- **App, base:**
  - Migration local v3: tabela `week_metrics`, com o último resultado por usuário em JSON (`src/local/weekMetrics.ts`).
  - `useSession().userId`: o `sub` do token guardado (`src/session/tokenUser.ts`), conhecido também offline.
  - `subscribeCycles` no motor de sync e `useSync().completedCycles`, que aumenta uma vez por ciclo concluído.
- **App, tela "Semana"** (`src/app/week.tsx`, botão em "Hoje"): colunas "Esta semana" e "Semana anterior", seções "Músculos" e "Exercícios", "Atualizado em …", aviso de pendências, carregamento, e erro com "Tentar novamente". A busca está em `src/metrics/weekQuery.ts`, e os textos e estados em `src/metrics/weekView.ts`.
- **Dependência nova:** `@tanstack/react-query` 5.108 (O1, opção a; ADR-0010), só JavaScript.
- **Documentos:** PRD v1.10 (RF-E1, US-2.4, US-4.1, US-5.1), README, `STATUS.md`. Convenção de nome da branch de slice no `CLAUDE.md`, a pedido do dono.
- **Testes:** 345 no backend (22 novos) e 241 no JS (31 novos).

## Critérios de aceite

Evidência do dev. O QA e o dono completam.

**API** — testes em `backend/tests/test_metrics_week.py`
- [x] Exemplo base: `test_base_example_of_the_spec`, e o roteiro com `curl` abaixo.
- [x] Fronteira de semana: `test_week_boundary_follows_the_profile_time_zone`.
- [x] Virada do ano e horário de verão: `test_week_across_the_new_year`, `test_weeks_with_a_dst_change` (nos dois sentidos).
- [x] Séries não válidas: `test_warmups_and_deleted_sets_do_not_count`.
- [x] Peso corporal: `test_assisted_sets_never_have_negative_tonnage`.
- [x] Recálculo: `test_every_kind_of_edit_is_in_the_next_read`.
- [x] Perfil: `test_profile_weight_changes_only_the_body_weight_tonnage`; o fuso, no teste de fronteira.
- [x] Exercícios desativados: `test_inactive_exercises_count_and_names_sort_without_accents`.
- [x] Sem séries: `test_without_sets_the_13_muscles_come_with_zero`.
- [x] Acesso: `test_route_protection.py` (`401`) e `test_sets_of_another_user_do_not_count`.
- [x] `number` no contrato e soma exata: `test_contract_uses_plain_numbers`, `test_sums_are_exact`.

**App**
- [x] Visão da semana, registrar e voltar, excluir, mudar de semana, peso do perfil, offline e offline sem dados guardados: verificados pelo dono num Android físico com Expo Go em 25/12/2026, com o roteiro abaixo, no commit `471d816`.
- [x] Virada da semana offline: `metrics/__tests__/weekView.test.ts` (`weekTitles`).
- [x] Outro usuário no aparelho: `metrics/__tests__/weekQuery.test.ts` e `local/__tests__/weekMetrics.test.ts`.

**Qualidade e processo**
- [x] `make lint`, `make test` e `make check-client` passando localmente.
- [x] CI verde no PR #10 (`check` e `test`, commit `471d816`).

## Roteiro de verificação

Antes: `make install` (dependência nova), reiniciar o `make mobile`, `make db-up`, `make migrate` (nada novo), `make seed`, `make api` e o perfil com 80 kg.

**API (feito pelo dev com `curl` num Postgres 17, 22/12/2026)**
1. Exemplo base na semana de 14 a 20/12, `GET /metrics/week?date=2026-12-18` → os números da tabela da spec. **ok**
2. Excluir uma das séries de supino → peito 2 e 1.200 kg; tríceps e deltoide anterior + lateral 1 e 600 kg. **ok**
3. Perfil em 85 kg → barra fixa de 720 para 760 kg; as séries não mudam. **ok**
4. `?date=9999-12-31` → `422`; sem token → `401`. **ok**

**App (dono, Android físico com Expo Go)**
1. **Visão:** registrar 1 aquecimento de supino `40 × 10`, 3 séries de supino `60 × 10` e 1 de barra fixa `+10 × 8`. "Hoje" → "Semana" → datas das duas semanas, 13 músculos, os dois exercícios e os números da tabela da spec (somados ao que já houver na semana). Conferir se dá para ler sem cortes, e se "Registrar série" e "Semana" cabem lado a lado em "Hoje".
2. **Registrar e voltar:** mais uma série de supino → "Semana" → peito +1, tríceps e deltoide anterior + lateral +0,5. Um aquecimento não muda nada.
3. **Excluir:** excluir essa série → os números voltam.
4. **Mudar de semana:** editar uma série para o domingo passado às 23h30 → sai de "Esta semana" e entra em "Semana anterior".
5. **Peso:** "Perfil" → 85 kg → "Semana" → a tonelagem da barra fixa muda, as séries não. Voltar a 80.
6. **Offline:** com "Semana" já vista, modo avião → fechar e reabrir o app → "Semana" mostra os números e "Não foi possível atualizar. Atualizado em …". Registrar uma série → números iguais e aviso de 1 pendente. Com "Semana" aberta, desligar o modo avião → os números mudam sozinhos e o aviso some.
7. **Sem dados guardados:** limpar os dados do Expo Go, entrar, cortar a rede, abrir "Semana" → erro e "Tentar novamente". Com rede, o botão carrega a tela.
8. **Regressão:** registrar, repetir, editar e excluir em "Hoje" como antes.

Se o Expo Go precisar da rede para servir o bundle, troque o modo avião por parar a API. Nesse caso não há evento de rede: ao subir a API, a atualização vem na próxima tentativa do sync (até 5 min) ou ao voltar o app para o primeiro plano.

## Desvios do plano

- **`queryClient.query()` no lugar de `fetchQuery()`:** o TanStack Query 5.108 marca o `fetchQuery` como obsoleto e indica o `query`, com o mesmo comportamento.
- **`invalidateQueries` antes de cada busca:** sem isso, um resultado guardado com data no futuro (relógio do aparelho atrasado depois) seria considerado novo, e a tela não buscaria de novo. Coberto por teste.
- **`src/metrics/MetricsQueryProvider.tsx`:** o provider ficou num componente próprio, dentro do `CatalogProvider`, e segue a mesma `key`.
- **`skipToken` no lugar de `enabled: false`:** a tela observava a query sem `queryFn`, e o TanStack Query registrava um erro no console a cada renderização (relato do dono no Android, depois da rodada 2 de QA). Os números não eram afetados. As opções ficam em `weekObserverOptions` (`src/metrics/weekQuery.ts`), usadas pela tela e pelo teste.
- **Títulos das colunas fixos** acima da lista, para continuarem visíveis ao rolar os 13 músculos.
- **Texto do aparelho com dados de outro usuário** extraído de "Hoje" para `src/sync/summary.ts` (`FOREIGN_DATA_TEXT`), usado nas duas telas.

## Dívidas técnicas criadas

Todas também no `STATUS.md`. Nenhuma altera os números da tela.

- Deste slice: O teste do observador da "Semana" (`apps/mobile/src/metrics/__tests__/weekQuery.test.ts`) não garante que ele fique desabilitado: com uma `queryFn` de verdade no lugar do `skipToken`, nenhum teste falha. O código está certo. Corrigir trocando `toBeDefined()` por `toBe(skipToken)` (QA do slice 006, rodada 3, achado 1).
- Deste slice: A "Semana" espera a gravação da cópia local antes de mostrar a resposta da API (`src/metrics/weekQuery.ts`), e essa gravação fica na fila atrás do sync. No primeiro download de um histórico grande, os números podem demorar alguns segundos a mais. Corrigir gravando sem segurar a exibição e sem deixar uma resposta antiga sobrescrever a nova (QA do slice 006, rodada 2, achado 3).
- Já existente (slice 004), encontrada no QA: **Prioritária.** Trocar de conta no aparelho durante o download do histórico mistura séries de dois usuários no SQLite: o `pull` de `src/sync/engine.ts` só confere a sessão no início do ciclo, e a página seguinte vai com o token do novo usuário. O cursor também avança, e o primeiro usuário deixa de baixar parte das próprias séries. O servidor não perde nada, e a "Semana" continua certa. Corrigir parando o ciclo quando a sessão termina ou o motor é descartado (conferir antes de cada página e antes de gravar), com teste (QA do slice 006, rodada 2, achado 1).
- Já existente (slice 004), encontrada no QA: O app aberto sem rede pode demorar até 5 min para sincronizar quando ela volta: o `SyncProvider.tsx` só reage a "online" depois de ter recebido um "offline". Corrigir lendo o estado inicial da rede (QA do slice 006, rodada 2, achado 2). No passo 6 do roteiro, se os números não mudarem logo que a rede voltar, a causa provável é esta.

## Para o próximo slice (007 — deload e tendência)

- **Reuso da agregação:** `weekly_totals` aceita as 6 ou mais segundas-feiras da janela. Uma semana sem séries não tem chave: a tendência precisa decidir se ela vale zero ou se não é "semana com dados" (RF-D5, ADR-0005).
- **Limites de semana:** use `week_start` e `week_end`. Não some 168 horas, por causa do horário de verão.
- **Fuso:** o perfil aceita nomes que o PostgreSQL pode não conhecer (`America/Buenos_Aires`), então não use `AT TIME ZONE` com o fuso do perfil (P2).
- **Carga efetiva em dois lugares:** SQL em `metrics/service.py` e Python em `sets/rules.py`. Um teste compara os dois.
- **O status entra na mesma linha** de `muscles` e `exercises`. Quem mudar o formato da resposta precisa limpar `week_metrics` na migration local seguinte (v4), senão um resultado antigo guardado quebra a tela nova.
- **Buscas novas de dados derivados:** siga o `weekQuery.ts` (hidratar do SQLite, cancelar, invalidar, buscar) e use o `completedCycles` como gatilho, não o `version`.
- **Dívida prioritária do sync:** a mistura de séries ao trocar de conta durante o download afeta a integridade dos dados no aparelho. A spec do 007 deve propor ao dono se ela entra no escopo.
- **Limiares de tendência:** ainda precisam da confirmação do dono (`STATUS.md`).

## Checklist do DoD (ADR-0012 + ADR-0013)

- [x] QA aprovado, sem bloqueantes abertos ([qa.md](qa.md))
- [x] Critérios de aceite verificados (roteiro do dono em 25/12/2026)
- [x] Testes e lint passando (local + CI)
- [x] `specs/STATUS.md` atualizado
- [x] `README.md` atualizado
- [x] ADRs novos para decisões de arquitetura (se houver): nenhum (P5)
- [x] PRD atualizado (v1.10)
