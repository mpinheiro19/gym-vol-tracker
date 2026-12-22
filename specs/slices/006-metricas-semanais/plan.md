# Plano — Slice 006 — Métricas semanais + visão "Semana"

- **Spec:** [spec.md](spec.md) (aprovada em 22/12/2026, com as recomendações de D1 a D7)
- **Aprovação do plano:** aprovado em 22/12/2026, com a **O1** na opção (a): TanStack Query adotado neste slice

## Abordagem

A fatia é montada de baixo para cima, com testes em cada etapa e um commit por tarefa: agregação e rota no backend → cliente gerado → base do app (cache no SQLite, id do usuário na sessão, evento de fim de ciclo do sync) → busca e lógica pura da tela → tela → documentação.

- **Backend:** uma rota de leitura, `GET /metrics/week`. Sem migration do Alembic e sem dependência nova.
- **App:** uma tela nova (`/week`), uma migration local (v3) e uma dependência, `@tanstack/react-query`, que o ADR-0010 já reserva para as métricas (O1).
- **Não muda:** o registro, a outbox, o merge e o `GET /sets/day`. O motor de sync só ganha um aviso de "ciclo terminado".

### Backend: contrato

`GET /metrics/week?date=AAAA-MM-DD` (`operation_id="getWeekMetrics"`), no router protegido. `date` é opcional: sem ela, vale o dia de hoje no fuso do perfil, pelo relógio do servidor. A resposta traz a semana ISO que contém a data e a anterior:

```json
{
  "timezone": "America/Sao_Paulo",
  "current_week": { "start": "2026-12-14", "end": "2026-12-20" },
  "previous_week": { "start": "2026-12-07", "end": "2026-12-13" },
  "muscles": [
    {
      "slug": "triceps", "name": "Tríceps",
      "current": { "sets": 1.5, "tonnage_kg": 900 },
      "previous": { "sets": 0, "tonnage_kg": 0 }
    }
  ],
  "exercises": [
    {
      "id": 1, "name": "Supino reto com barra",
      "current": { "sets": 3, "tonnage_kg": 1800 },
      "previous": { "sets": 0, "tonnage_kg": 0 }
    }
  ]
}
```

- **Uma linha por músculo ou exercício, com as duas semanas dentro** (P1). O servidor preenche os zeros e define a ordem; o cliente não cruza listas.
- `muscles`: sempre os 13, por `muscle_groups.id` (a ordem do ADR-0001, garantida pela migration 0003; o catálogo já usa essa ordem). `sets` é `number`.
- `exercises`: só os que têm série válida em pelo menos uma das duas semanas, inclusive desativados. `sets` é `integer`. A ordem alfabética é feita em Python, sem acentos nem maiúsculas (`unicodedata`), e não depende da *collation* do banco.
- Data malformada ou cuja semana (ou a anterior) não cabe no calendário → `422` em `["query","date"]`, como no `GET /sets/day`. O erro `date_out_of_range` sai de `api/sets.py` para uma função em `api/errors.py`, usada pelas duas rotas.

### Backend: cálculo

Módulo novo `gymvol/metrics/service.py`:

- `week_start(day) -> date`: a segunda-feira ISO.
- `weekly_totals(session, user, week_starts)`: totais por `(semana, exercício)` e por `(semana, músculo)`, para **qualquer lista de semanas**. O slice 007 reusa essa função com 6 ou mais semanas. Semanas sem séries não vêm do SQL; quem monta a resposta preenche com zero.
- `week_metrics(session, user, day)`: monta as duas semanas da rota.

**Os limites das semanas são calculados em Python** e entram na consulta como parâmetros (P2). Cada limite é a meia-noite local da segunda-feira, em UTC, obtida com o `day_bounds` que já existe. O início da semana seguinte vem do calendário (`+7 dias` na data), nunca de "+168 horas", para acertar as mudanças de horário de verão.

```sql
WITH totals AS (
  SELECT w.week_start, s.exercise_id,
         count(*) AS sets,
         sum(CASE WHEN e.load_type = 'external' THEN s.weight_kg
                  ELSE greatest(:body_weight + s.weight_kg, 0) END * s.reps) AS tonnage
  FROM (VALUES (:week_1, :start_1, :end_1), (:week_2, :start_2, :end_2))
         AS w (week_start, start_at, end_at)
  JOIN workout_sets s ON s.performed_at >= w.start_at AND s.performed_at < w.end_at
  JOIN exercises e ON e.id = s.exercise_id
  WHERE s.user_id = :user_id AND s.deleted_at IS NULL AND s.is_warmup IS FALSE
  GROUP BY 1, 2
)
-- by exercise: totals JOIN exercises
-- by muscle:
SELECT t.week_start, em.muscle_group_id,
       sum(em.contribution * t.sets), sum(em.contribution * t.tonnage)
FROM totals t JOIN exercise_muscles em ON em.exercise_id = t.exercise_id
GROUP BY 1, 2
```

- **Agregar por exercício antes de juntar com `exercise_muscles`** resolve o risco da contagem multiplicada: a contagem por exercício nunca vê as linhas dos músculos. A soma por músculo é igual à do RF-D2 e do RF-D3, porque a contribuição é constante dentro do exercício.
- Tudo é `NUMERIC` no banco e `Decimal` no Python; vira `float` só no JSON (ADR-0016).
- O peso e o fuso vêm do `user` já carregado na requisição, então limites e cargas usam o mesmo perfil.
- A expressão SQL da carga efetiva fica em `metrics/service.py`, com comentários cruzados com o `effective_load_kg` de `sets/rules.py`. Um teste compara as duas.
- O tipo de saída `LoadKg` vira um alias de um `JsonDecimal` genérico (em `profile_rules.py`), usado também pelas métricas. O OpenAPI das rotas atuais não muda.

Esta consulta foi executada na escrita do plano, em SQLAlchemy sobre um PostgreSQL 16 temporário com o seed real. Os dados do exemplo base deram os números da tabela da spec.

### App: cache e usuário

**Migration local v3** (passo novo em `src/db/migrations.ts`):

```sql
-- Last GET /metrics/week per user, as one JSON document (slice 006, D5).
CREATE TABLE week_metrics (
  user_id TEXT PRIMARY KEY,
  metrics TEXT NOT NULL,
  fetched_at TEXT NOT NULL
);
```

`src/local/weekMetrics.ts`: `readWeekMetrics(db, userId)` e `writeWeekMetrics(db, userId, metrics, now)`. Um JSON ilegível conta como "sem dados". O `hasLocalData` não considera esta tabela, então ela não interfere no dono dos dados (D6 do slice 004).

**Quem é o usuário, offline** (P3). O `owner` do `SyncProvider` não basta: fica `unknown` ao reabrir o app sem rede, justamente quando o cache precisa aparecer, e também logo depois do login de outro usuário. O app passa a ler o `sub` do token de acesso guardado:
- `src/session/tokenUser.ts`, `tokenUserId(accessToken): string | null`: decodifica o payload do JWT, sem validar a assinatura. Serve só para escolher a linha do cache; quem autoriza é sempre a API.
- `useSession()` ganha `userId`, definido junto com o `status` (ao carregar os tokens e no login) e nulo ao sair ou expirar.
- Token ilegível → `userId` nulo: a tela funciona com rede, sem ler nem gravar o cache.

### App: quando buscar

O `version` muda várias vezes por ciclo, então não serve de gatilho. O motor ganha `subscribeCycles(listener)`, chamado uma vez em `afterCycle` com o resultado, e o `SyncProvider` expõe `completedCycles`, que só aumenta quando o resultado é `done`.

A tela usa um único `useFocusEffect`, dependente de `completedCycles`. Ele roda ao abrir, ao voltar para a tela e a cada ciclo concluído com ela em foco: **uma busca por ciclo**. Isso cobre, sem código a mais, a volta da rede e a volta do app ao primeiro plano, porque ambas já disparam um ciclo.

`src/metrics/weekQuery.ts` (sem React, testável no Jest):
- `createQueryClient()`: `retry: false`, `staleTime: Infinity`, `networkMode: 'always'`. O React Native não informa a rede ao TanStack Query, e o sync já cuida das novas tentativas.
- Chave `['metrics', 'week', userId]`.
- `hydrateWeek(...)`: se não há dado em memória, lê o SQLite e chama `setQueryData` com `updatedAt` = `fetched_at`.
- `refreshWeek(...)`: `cancelQueries` e depois `fetchQuery`. O cancelamento explícito é necessário: sem dado em memória, uma segunda busca se juntaria à primeira, que pode ter lido o servidor antes do push. A `queryFn` só grava no SQLite se o `signal` não foi abortado. Uma falha de escrita no cache é ignorada, como no catálogo.
- A tela sempre espera o `hydrateWeek` antes do `refreshWeek`, e lê o estado com `useQuery({ enabled: false })`.

O `QueryClientProvider` fica em `Routes`, com a mesma `key` do `CatalogProvider`: cada sessão começa com a memória vazia.

### App: tela "Semana"

`src/app/week.tsx`, título "Semana". Em "Hoje", um botão "Semana" ao lado de "Registrar série", que continua maior (D4).

De cima para baixo:
1. **Aviso**, se houver:
   - pendências ou erros: "1 pendente. Os números ainda não refletem as mudanças deste aparelho." (reusa o `summaryText`);
   - aparelho com dados de outro usuário: o mesmo texto de "Hoje", no lugar do aviso de pendências, que seriam do outro usuário.
2. **"Atualizado em 22/12 às 19:05"**, no relógio do aparelho. Se a última busca falhou: "Não foi possível atualizar. Atualizado em …" (P4).
3. **Cabeçalho das duas colunas:** "Esta semana · 21 a 27/12 · em andamento" e "Semana anterior · 14 a 20/12".
4. **"Músculos"** e **"Exercícios"**, numa `SectionList`. Cada linha tem o nome em cima e, embaixo, as duas colunas. Nos músculos, as séries vêm em destaque, com a tonelagem menor. Nos exercícios, a tonelagem vem em destaque (lente principal no ADR-0004). Sem exercícios: "Nenhuma série de trabalho nestas duas semanas."

Se o dia de hoje no aparelho estiver fora de `current_week`, os dois títulos viram só datas ("Semana de 14 a 20/12"), sem "Esta semana" nem "em andamento".

Sem dado nenhum: carregando, ou a mensagem de `requestFailureMessage` com "Tentar novamente". Num `401`, o layout já leva ao login.

Lógica pura em `src/metrics/weekView.ts`:
- `weekViewState({ data, updatedAt, isFetching, failure })` → `loading` | `error` | `ready`;
- `weekTitles(metrics, todayIso)`;
- `formatWeekRange(start, end)`: "21 a 27/12" ou "28/12 a 03/01", a partir do texto ISO, sem `Date`;
- `formatSets` ("7,5 séries", "1 série", "0 séries"), `formatTonnage` ("1.800 kg", sem `Intl`), `formatUpdatedAt`;
- `pendingNotice(summary)`.

## Tarefas

1. [ ] **Backend, métricas:** `JsonDecimal`, `metrics/service.py`, `api/metrics.py`, router, erro de data compartilhado e testes. Commit.
2. [ ] **Contrato:** `make gen-client`, tipos exportados em `packages/api-client/src/index.ts` (`WeekMetrics`, `MuscleWeeks`, `ExerciseWeeks`). `make check-client` depois do commit.
3. [ ] **App, base:** migration v3, `local/weekMetrics.ts`, `tokenUser.ts` e `userId` na sessão, `subscribeCycles` e `completedCycles`, com testes. Commit.
4. [ ] **App, busca e lógica pura:** `pnpm expo install @tanstack/react-query` em `apps/mobile` (`EXPO_OFFLINE=1` se não houver acesso ao `api.expo.dev`), `weekQuery.ts`, `weekView.ts`, com testes. Commit.
5. [ ] **App, tela:** `week.tsx`, `_layout.tsx`, botão em "Hoje". `pnpm expo export --platform android` sem erros. Commit.
6. [ ] **Documentação e entrega ao QA:** PRD, README, rascunho do `handoff.md`, `STATUS.md` em `qa`. `make lint`, `make test` e `make check-client` passando. Commit.

## Arquivos afetados

**Backend**
- Novos: `src/gymvol/metrics/__init__.py`, `src/gymvol/metrics/service.py`, `src/gymvol/api/metrics.py`, `tests/test_metrics_week.py`.
- Alterados: `src/gymvol/api/routing.py`, `api/errors.py`, `api/sets.py` (erro de data), `profile_rules.py` e `sets/rules.py` (`JsonDecimal`), `tests/test_route_protection.py` (a rota nova na lista esperada).

**Contrato:** `packages/api-client/openapi.json`, `src/schema.d.ts`, `src/index.ts`.

**App** (`apps/mobile/`)
- Novos: `src/app/week.tsx`, `src/metrics/weekQuery.ts`, `src/metrics/weekView.ts`, `src/local/weekMetrics.ts`, `src/session/tokenUser.ts` e os testes de cada módulo.
- Alterados: `package.json` e `pnpm-lock.yaml` (raiz), `src/db/migrations.ts`, `src/session/SessionProvider.tsx`, `src/sync/engine.ts`, `src/sync/SyncProvider.tsx`, `src/app/_layout.tsx`, `src/app/index.tsx`; `src/db/__tests__/migrations.test.ts` (versão 3, tabela nova, e o passo quebrado do teste passa a ser a versão 4) e `src/sync/__tests__/engine.test.ts`.

**Documentos**
- PRD v1.10: RF-E1 (13 músculos em ordem fixa, seção de exercícios, status no slice 007), critérios da US-4.1 e da US-5.1, nota da US-2.4 e linha no histórico.
- README: visão "Semana", rota, dependência nova (`make install` e reiniciar o `make mobile`), estrutura.
- `STATUS.md` e `handoff.md`.

## Testes

`make test` (backend com `make db-up`; o SQL do app exige Node 24), `make lint`, `make check-client`. Isolados: `uv run --project backend pytest backend/tests/test_metrics_week.py` e `pnpm --filter mobile test -- src/metrics`.

**Datas nos testes do backend:** o push recusa datas mais de 1 h no futuro. As séries com datas futuras da spec (semana de 28/12/2026) são inseridas direto pelo ORM. As demais usam a API.

**Backend** (`test_metrics_week.py`)
- Exemplo base: todas as linhas da tabela, músculos e exercícios, na mesma resposta.
- Fronteira: domingo 20/12 23h30 e segunda 21/12 00h00 em `America/Sao_Paulo`; o mesmo com o perfil em `UTC`.
- Horário de verão em `America/New_York`, nos dois sentidos (um limite de "+168 horas" falharia nos dois):
  - domingo 01/11/2026 23h30 conta na semana de 26/10 a 01/11;
  - segunda 09/03/2026 00h00 não conta na semana de 02 a 08/03.
- Virada do ano: 28/12/2026 e 03/01/2027 na mesma semana.
- Fuso com nome antigo (`America/Buenos_Aires`) responde `200` (P2).
- Não válidas: aquecimento, excluída e tombstone com `−85`; exercício só com aquecimentos não aparece.
- Peso corporal: `−20 × 10` com 80 kg → 600; perfil em 20 kg → tonelagem 0, com a série contada.
- SQL × Python: séries de 1 repetição dos dois tipos de carga, com assistência e lastro, antes e depois de baixar o peso; `tonnage_kg` = `effective_load_kg` do `GET /sets/day`.
- Recálculo pelo `POST /sets/sync`: editar carga, repetições, aquecimento, exercício e data (muda de semana); excluir; restaurar.
- Perfil: peso muda só a tonelagem de peso corporal, nas duas semanas; fuso muda o corte.
- Exercício desativado conta; ordem alfabética com acentos.
- Sem séries: 13 músculos na ordem do ADR-0001, com zeros, e `exercises` vazio.
- Séries de outro usuário não entram. O `401` vem do `test_route_protection.py`, que cobre rotas novas.
- Exatidão: 3 séries de `0,1 × 1` → `0.3`. `openapi.json` com `number` nas séries por músculo e na tonelagem, e `integer` nas séries por exercício.
- Data: padrão = hoje no fuso do perfil; `2026-13-01`, `ontem`, `0001-01-01` e `9999-12-31` → `422`.

**App (Jest)**
- `migrations`: banco vazio → v3; banco v2 com séries e outbox → v3 sem perder dados.
- `weekMetrics`: ida e volta; **outro usuário lê `null`**; JSON corrompido → `null`.
- `tokenUser`: token no formato da API, base64url com `-` e `_`, sem *padding*; lixo → `null`.
- `engine`: um push com pull de várias páginas avisa **um** ciclo `done`; `run` pedido durante um ciclo também resulta em um aviso; falha avisa `retry`.
- `weekQuery` (QueryClient real + `node:sqlite` + cliente falso):
  - sucesso grava o cache; falha mantém o dado e a data anteriores;
  - reabrir (QueryClient novo) offline mostra o dado guardado, com a data original;
  - sem cache e sem rede → erro, e a tentativa seguinte funciona;
  - duas buscas em voo com a primeira mais lenta: vale a segunda, inclusive no SQLite;
  - cache do usuário A nunca aparece com o usuário B; `userId` nulo não lê nem grava.
- `weekView`: estados; títulos com hoje dentro da semana, depois dela e antes dela; faixas de datas no mesmo mês, entre meses e entre anos; formatos ("7,5 séries", "1 série", "0,5 séries", "1.800 kg", "1.234.567 kg", "0 kg"); aviso de pendências.

Telas não têm teste automatizado: `expo export` e o roteiro do dono.

## Verificação manual

Antes: `make install`, reiniciar o `make mobile`, `make db-up`, `make migrate` (nada novo), `make seed`, `make api`, perfil com 80 kg.

**API (dev e QA, com `curl`):** exemplo base com `?date=`; excluir uma série e ler de novo; mudar o peso do perfil e ler de novo; `?date=9999-12-31` → `422`; sem token → `401`.

**App (dono, Android físico com Expo Go)**
1. **Visão:** registrar os dados do exemplo base. "Hoje" → "Semana" → datas das duas semanas, 13 músculos, os dois exercícios e os números da tabela da spec (somados ao que já houver na semana). Conferir se dá para ler sem cortes.
2. **Registrar e voltar:** mais uma série de supino → "Semana" → peito +1, tríceps e deltoide anterior + lateral +0,5. Um aquecimento não muda nada.
3. **Excluir:** excluir essa série → os números voltam.
4. **Mudar de semana:** editar uma série para o domingo passado às 23h30 → sai de "Esta semana" e entra na anterior.
5. **Peso:** "Perfil" → 85 kg → "Semana" → a tonelagem da barra fixa muda, as séries não. Voltar a 80.
6. **Offline:** com "Semana" já vista, modo avião → fechar e reabrir o app → "Semana" mostra os números e a data da última atualização. Registrar uma série → números iguais e aviso de 1 pendente. Com "Semana" aberta, desligar o modo avião → os números mudam sozinhos e o aviso some.
7. **Sem dados guardados:** limpar os dados do Expo Go, entrar, cortar a rede, abrir "Semana" → erro e "Tentar novamente". Com rede, o botão carrega a tela.
8. **Regressão:** registrar, repetir, editar e excluir em "Hoje" como antes.

Se o Expo Go precisar da rede para servir o bundle, troque o modo avião por parar a API. Nesse caso não há evento de rede: ao subir a API, a atualização vem na próxima tentativa do sync (até 5 min) ou ao voltar o app para o primeiro plano.

## Riscos e mitigação

- **Divergência entre a carga efetiva em SQL e em Python:** teste que compara as duas pela API.
- **Resposta antiga sobrescrevendo a nova:** cancelamento explícito e verificação do `signal` antes de gravar, com teste.
- **Aviso some antes de os números mudarem:** o push zera as pendências, e a busca só acontece no fim do pull. O intervalo é curto; aceito.
- **Músculos e exercícios lidos em duas consultas:** um push entre elas deixaria a resposta incoerente por um instante. A busca do fim do ciclo corrige; aceito com um usuário.
- **Formato do JSON guardado muda num slice futuro** (o 007 acrescenta o status): um cache antigo quebraria a tela nova. O handoff registra a regra: quem mudar a resposta limpa `week_metrics` na migration local seguinte.
- **`atob` no Hermes** (leitura do token): se faltar, o `userId` fica nulo e só o modo offline da tela falha. O passo 6 do roteiro confirma no aparelho.
- **Tela longa em celular estreito:** passo 1 do roteiro; atritos vão para o parking lot.

## Decisões do plano

- **P1 — Uma linha por item, com as duas semanas dentro.** A alternativa, uma lista por semana, obrigaria cada cliente a cruzar listas e inventar zeros. O slice 007 acrescenta o status na mesma linha.
- **P2 — Limites das semanas em Python, e não `date_trunc … AT TIME ZONE` no SQL**, como na consulta de referência do PRD. O resultado é o mesmo, a regra é a do `GET /sets/day` e o índice `(user_id, performed_at)` é aproveitado. Há também um motivo prático: o perfil aceita fusos que o PostgreSQL pode não conhecer. No PostgreSQL 16 usado para testar este plano, nomes antigos como `America/Buenos_Aires` e `Asia/Calcutta` não existiam, e a consulta de referência falharia com eles. A agregação continua em SQL (ADR-0004).
- **P3 — Usuário do cache pelo `sub` do token.** Alternativa descartada: apagar o cache no login. Ela depende da ordem entre apagar e gravar a sessão, que os testes Jest não cobrem.
- **P4 — "Não foi possível atualizar"** junto da data quando a última busca falha. A spec só pede a data; sem isso, um erro persistente da API ficaria invisível atrás do cache.
- **P5 — Sem ADR novo**, com a O1 na opção (a): a decisão já está nos ADRs 0004, 0010 e 0016.

### Decisão do dono (22/12/2026: opção a)

- **O1 — Usar o TanStack Query agora?** O ADR-0010 (Aceito) diz que ele guarda os dados derivados do servidor, "como métricas e tendências". Os slices anteriores o adiaram até haver métricas, e a spec não o menciona.
  - **(a) Recomendação:** adotar agora, com a cópia offline no SQLite. Cumpre o ADR e serve aos slices 007 e 008, que terão mais leituras desse tipo. Custo: uma dependência só de JavaScript, que funciona no Expo Go.
  - (b) Repetir o padrão do catálogo (estado local + SQLite), sem dependência. Menos peças para uma tela só, mas contraria o ADR-0010 e exige um ADR novo que o substitua nesse ponto.
