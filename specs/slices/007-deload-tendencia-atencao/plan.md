# Plano — Slice 007 — Deload + tendência + lista "Atenção"

- **Spec:** [spec.md](spec.md) (aprovada em 25/12/2026, com as recomendações de D1 a D9)
- **Aprovação do plano:** aprovado em 25/12/2026, com P1, P4 e P5
- **QA (pedido do dono):** dois agentes em sessão nova por rodada, um para a Parte A e outro para a Parte B. O dev concilia os dois relatórios num só `qa.md`

## Abordagem

Duas partes quase independentes, com um commit por tarefa:

- **Parte A, troca de conta (só app).** Vem primeiro porque hoje pode gravar séries na conta errada.
- **Parte B, deload e tendência (backend, contrato e app).**

Sem dependência nova. Há uma migration do Alembic (`0005`) e uma local (v4).

### Parte A: troca de conta

**Causa comum:** o `client` é um só para todas as sessões e lê o token guardado no momento do envio. Um ciclo de sync que sobrou da sessão de A passa a usar o token de B. Além disso, as gravações no SQLite não conferem de quem são os dados.

São duas barreiras, uma para requisições e outra para gravações.

**Barreira 1: cada login cria uma sessão, com cliente próprio, que morre no "Sair".**

`src/session/sessionManager.ts` (novo, sem React, testável no Jest) recebe a lógica que hoje está no `SessionProvider`: `restore`, `signIn`, `signOut` e os avisos de mudança de estado. Cada sessão tem `key` (contador), `userId`, `client` e um `AbortController`. O `SessionProvider` só repassa o estado ao React.

- **`authFetch.ts`** ganha a opção `signal`, o fim da sessão. Depois de encerrada:
  - as requisições em andamento são abortadas, e as novas são recusadas;
  - a resposta que ainda chegar é descartada (`SessionEndedError`), sem renovação e sem repetição;
  - o resultado de uma renovação em andamento não é gravado, não limpa tokens e não chama `onSessionExpired`.
- O sinal é conferido **depois de cada `await`** do `authFetch`, porque nem toda implementação de `fetch` respeita o abort.
- **Tokens da sessão ficam em memória, na própria sessão.** O secure store serve só para reabrir o app. A sessão de A nunca lê os tokens de B.
- **`tokenStore.ts`:** `save` e `clear` passam por uma fila (`createSerialQueue`, que já existe). Uma gravação iniciada por A termina antes da limpeza do "Sair" e do login de B.
- **"Sair":** `POST /auth/logout` (até 3 s, como hoje) → encerra a sessão → limpa o store → tela de login.
- **Renovação de token do mesmo usuário não troca de sessão:** `key` e `client` continuam os mesmos, e o ciclo de sync segue.
- **Token sem `sub` legível:** no login, conta como resposta inesperada da API; ao reabrir o app, leva à tela de login. Assim, toda sessão ativa tem `userId`.
- **`_layout.tsx`:** a `key` dos providers passa a ser a da sessão, no lugar de `signedIn`/`signedOut`.

**Barreira 2: toda gravação de séries confere o dono dentro da própria transação.**

`src/local/owner.ts` (novo):

- **`claimDevice(db, userId)`** → `owner` ou `foreign`. Numa única transação, lê o dono guardado e se há dados locais, e aplica o `ownerVerdict`, que passa a receber o id como texto. Ao assumir o aparelho, grava o dono **e zera o `pull_cursor`**.
- **`ownedDriver(db, userId)`** → um `SqlDriver` com as mesmas leituras. `run`, `exec` e `transaction` conferem o `owner_user_id` dentro da transação e lançam `ForeignDataError` se for outro. Com `userId` nulo, recusa sempre; não pode comparar `null` com `null`.

Usar um driver que envolve o atual evita mudar a assinatura de `recordSet`, `editSet`, `deleteSet`, `discardRejected`, `mergeServerSets` e das funções da outbox. Os testes atuais delas continuam valendo.

**Sync:**

- **`src/sync/sessionSync.ts`** (novo, sem React): junta `claimDevice`, `ownedDriver` e o motor para uma sessão. O `SyncProvider` cria um por sessão e mantém só os gatilhos (app em primeiro plano, rede) e o estado.
- **O dono é conferido no aparelho, sem `GET /profile`** (P1). Vale offline, como a D7 pede, e elimina a resposta atrasada do `/profile`. O `gate` responde `unreachable` só quando a leitura local falha.
- **`engine.ts`:** depois de `dispose`, o ciclo para antes de cada lote ou página e antes de gravar uma resposta. Um ciclo descartado termina em `stopped`, sem agendar nova tentativa.
- **`useSync()`** ganha `userDb`, o driver com dono, usado por todas as telas que gravam séries.

Como cada caminho da spec é fechado:

| Caminho | O que o fecha |
|---|---|
| Download e envio | Cliente da sessão encerrado; motor parado; gravação com dono conferido |
| Registro no aparelho de outro usuário | `ownedDriver` recusa a gravação; as telas bloqueiam antes (D7) |
| Repetição depois de `401` | A sessão de A só conhece os próprios tokens; encerrada, não repete |
| Renovação em andamento no "Sair" | Resultado ignorado; fila no `tokenStore` |
| Verificação do dono | Deixa de depender da rede |
| "Hoje" (`GET /sets/day`) | Cliente da sessão; `mergeServerSets` pelo `userDb` |
| "Semana" | Cliente da sessão; a cópia já é gravada por usuário |

**Telas (D7), com `foreignData`:**

- "Hoje": "Registrar série" desabilitado; sem "Repetir" e "Descartar"; tocar numa série não abre a edição.
- `sets/new` e `sets/[clientId]`: mostram só o aviso e "Voltar", para cobrir quem chega pelo histórico.
- O aviso vira: "Este aparelho tem séries de outro usuário. Elas não serão enviadas nem misturadas. Para registrar com esta conta, limpe os dados do app."
- "Sair" não mostra o aviso de séries pendentes, porque elas são do outro usuário.

**Migration local v4 (D8):**

```sql
-- The answer of GET /metrics/week changed (trend, deload).
DELETE FROM week_metrics;
-- Copies may mix two users (slice 007, D8): download them again. Queued sets stay.
DELETE FROM sets
 WHERE sync_state = 'synced' AND client_id NOT IN (SELECT client_id FROM outbox);
DELETE FROM meta WHERE key = 'pull_cursor';
```

O dono guardado é mantido. A migration roda uma vez, na abertura do app.

### Parte B: backend

**Migration `0005`:**

- `deload_weeks (user_id, week_start)`: PK composta, FK para `users` com `ON DELETE CASCADE` e `CHECK (extract(isodow FROM week_start) = 1)`.
- `users.trend_threshold_percent INTEGER NOT NULL DEFAULT 5`. A faixa de 5 a 20 fica no Pydantic (`profile_rules.py`), como as outras regras do perfil. A CLI não muda.

**Rotas** (router protegido):

| Rota | Resposta |
|---|---|
| `GET /deload-weeks` (`listDeloadWeeks`) | `{timezone, weeks: [{start, end, is_deload}]}`: a semana corrente e as 12 anteriores, da mais recente para a mais antiga |
| `PUT /deload-weeks/{week_start}` (`markDeloadWeek`) | `204`, também se já estava marcada |
| `DELETE /deload-weeks/{week_start}` (`unmarkDeloadWeek`) | `204`, também se não estava marcada |
| `GET /profile`, `PATCH /profile` | Ganham `trend_threshold_percent`, inteiro estrito de 5 a 20 |
| `GET /metrics/week` | Ganha `is_deload`, `trend` e `attention` |

O servidor define as 13 semanas, porque a semana corrente depende do fuso do perfil. No `PUT` e no `DELETE`, uma data futura ou que não é segunda-feira responde `422`, com `loc` em `week_start`.

**`GET /metrics/week`, só o que muda:**

```json
{
  "current_week":  { "start": "2026-12-21", "end": "2026-12-27", "is_deload": false },
  "previous_week": { "start": "2026-12-14", "end": "2026-12-20", "is_deload": true },
  "muscles": [
    { "slug": "chest", "name": "Peito", "current": {}, "previous": {},
      "trend": { "status": "regressing", "change_percent": -25.0,
                 "previous_average": 12, "recent_average": 9, "no_recent_sets": false } }
  ],
  "exercises": [],
  "attention": {
    "muscles":   [ { "slug": "chest", "name": "Peito", "trend": {} } ],
    "exercises": [ { "id": 1, "name": "Supino reto com barra", "trend": {} } ]
  }
}
```

- `status`: `progressing`, `stable`, `regressing` ou `insufficient_data`.
- Médias por semana: séries para músculo, kg para exercício. São nulas em `insufficient_data`.
- `change_percent` é nulo em `insufficient_data` e quando a média anterior é zero.
- `no_recent_sets`: nenhuma série válida nas semanas recentes da janela. É um campo próprio porque tonelagem zero não significa "sem séries" (ex.: carga 0).
- `attention` já vem filtrada e ordenada da maior queda para a menor, com desempate pelo nome. A ordem usa a variação exata.

**Cálculo:** `gymvol/metrics/trend.py` (novo) tem as constantes (`WINDOW_WEEKS = 4`, `MIN_WEEKS_WITH_SETS = 2`) e uma função pura de classificação. `metrics/service.py` reúne os dados:

1. Busca o primeiro `performed_at` válido por exercício (`min`, com `GROUP BY`). O de um músculo é o menor entre os exercícios que o treinam, pelo catálogo atual. A data vira semana no Python, com o fuso do perfil.
2. Lê os deloads do usuário.
3. Monta a janela: a partir da semana anterior à de referência, volta pulando deloads até ter 4 semanas ou passar da primeira semana do usuário. O segundo limite também evita sair do calendário em datas muito antigas.
4. Chama `weekly_totals` **uma vez**, com a semana corrente, a anterior e a janela (no máximo 6).
5. Para cada item, corta as semanas anteriores ao início do histórico dele, preenche os zeros e classifica.

Com `n` semanas, as recentes são as `(n + 1) // 2` mais novas. Isso dá 1 + 1, 2 + 1 e 2 + 2.

**Exatidão:**

- As médias dividem por 1 ou 2, então são exatas em `Decimal`.
- A comparação não divide: `(recente − anterior) × 100 ≥ limiar × anterior`.
- `change_percent` é truncado para uma casa em direção a zero, **no servidor** (P2): 4,96 vira 4,9. Um resultado `-0.0` vira `0`.

Um protótipo desta regra, em Python, reproduziu as 11 linhas da tabela da spec, o caso do limiar de 10% e o de 4,96%.

**Atenção na implementação:** hoje `week_metrics` monta `exercises` com todos os ids de `by_exercise`. Com 6 semanas na consulta, é preciso filtrar pelas duas da tela, ou a lista ganha exercícios a mais.

### Parte B: app

**"Semana"** (`week.tsx`), de cima para baixo:

1. Aviso e "Atualizado em …", como hoje.
2. **"Atenção":** "Peito · −25%", com "de 12 para 9 séries por semana" embaixo. Com `no_recent_sets`, acrescenta "sem séries nas últimas 2 semanas completas fora de deload". Lista vazia: "Nada regredindo", ou "Ainda faltam dados para a tendência" se todos os músculos estiverem em `insufficient_data`.
3. Títulos das colunas, com "Deload" na semana marcada.
4. Músculos e exercícios, com uma linha de status em cada: "▲ Progredindo +7,5%", "● Estável 0%", "▼ Regredindo −10%", "Dados insuficientes". O texto entra no rótulo de acessibilidade.

- **A `SectionList` vira uma `FlatList`** de linhas tipadas, com os títulos das colunas em `stickyHeaderIndices` (P3). Assim, "Atenção" fica acima das colunas e os títulos continuam visíveis ao rolar.
- Olhar só os músculos basta para "faltam dados": todo exercício com status tem um músculo com status.
- Textos e linhas ficam em `src/metrics/weekView.ts`. O app só formata: não calcula, não ordena e não compara com o limiar.

**"Semanas de deload"** (`src/app/deloads.tsx`, rota `/deloads`), aberta por um link "Deloads" no cabeçalho de "Semana":

- 13 linhas com o intervalo de datas e um `Switch`; a primeira traz "semana corrente".
- O `Switch` só muda depois da resposta da API. Com a gravação em curso, fica desabilitado.
- Em falha, mostra o erro, mantém a marcação e tenta reler a lista, porque a resposta pode ter se perdido depois de gravar.
- Sem rede ao abrir: erro e "Tentar novamente".
- Chamadas e estado em `src/metrics/deloadWeeks.ts`, sem React.
- Ao voltar, "Semana" já busca de novo por causa do foco.

**"Perfil":** campo "Limiar de tendência (%)", com teclado numérico. O app confere só se é um número inteiro; a faixa vem do `422` da API, como nos outros campos. Mensagem: "O limiar deve ser um número inteiro de 5 a 20."

## Tarefas

**Parte A**
1. [x] **Sessão:** `sessionManager.ts`, `signal` no `authFetch`, fila no `tokenStore`, `SessionProvider` e `key` do layout, com testes. Commit.
2. [x] **Dono dos dados e motor:** `local/owner.ts`, `ownerCheck.ts`, `sessionSync.ts`, paradas no `engine.ts`, `SyncProvider`, com o teste de troca de conta. Commit.
3. [x] **Telas (D7):** `userDb` e bloqueio em "Hoje", `sets/new` e `sets/[clientId]`; textos. Commit.
4. [x] **Migration local v4 (D8)**, com testes. Commit.

**Parte B**
5. [x] **ADR-0019 e backend, deload e limiar:** migration `0005`, modelo, `api/deloads.py`, perfil, com testes. Commit.
6. [x] **Backend, tendência:** `trend.py`, `service.py`, `api/metrics.py`, com testes. Commit.
7. [x] **Contrato:** `make gen-client` e tipos novos em `packages/api-client/src/index.ts`. Commit e `make check-client`.
8. [x] **App, "Semana":** `weekView.ts`, `week.tsx`, fixtures e o teste do `skipToken` (D9). Commit.
9. [x] **App, deloads e "Perfil":** `deloadWeeks.ts`, `deloads.tsx`, `profileForm.ts`, `messages.ts`. `pnpm expo export --platform android` sem erros. Commit.

**Entrega**
10. [x] **Documentação e QA:** ADR-0020, PRD, README, rascunho do `handoff.md`, `STATUS.md` em `qa` (dívidas do sync e do `skipToken` removidas). `make lint`, `make test` e `make check-client` passando. Commit.

Entre as tarefas 4 e 8, a migration v4 já rodou, mas a API ainda responde no formato antigo. O dono só deve abrir o app nesta branch depois da tarefa 9.

## Arquivos afetados

**Backend** (`backend/`)
- Novos: `alembic/versions/…_0005_deload_weeks_and_trend_threshold.py`, `src/gymvol/metrics/trend.py`, `src/gymvol/metrics/deloads.py`, `src/gymvol/api/deloads.py`, `tests/test_trend.py`, `tests/test_metrics_trend.py`, `tests/test_deload_weeks.py`.
- Alterados: `models.py`, `metrics/service.py`, `api/metrics.py`, `api/profile.py`, `api/routing.py`, `api/errors.py`, `profile_rules.py`; `tests/test_migrations.py`, `test_profile.py`, `test_metrics_week.py`, `test_route_protection.py`, `test_cli.py`.

**Contrato:** `packages/api-client/openapi.json`, `src/schema.d.ts`, `src/index.ts`.

**App** (`apps/mobile/src/`)
- Novos: `session/sessionManager.ts`, `local/owner.ts`, `sync/sessionSync.ts`, `metrics/deloadWeeks.ts`, `app/deloads.tsx`, os testes de cada módulo, `sync/__tests__/accountSwitch.test.ts` e uma API falsa com tokens por usuário para ele.
- Alterados:
  - sessão e sync: `session/SessionProvider.tsx`, `authFetch.ts`, `tokenStore.ts`, `sync/engine.ts`, `ownerCheck.ts`, `summary.ts`, `SyncProvider.tsx`, `db/migrations.ts`;
  - telas: `app/_layout.tsx`, `index.tsx`, `week.tsx`, `profile.tsx`, `sets/new.tsx`, `sets/[clientId].tsx`;
  - lógica: `metrics/weekView.ts`, `profileForm.ts`, `api/messages.ts`, e os testes correspondentes.

**Documentos**
- **ADR-0019**, substitui o ADR-0005: janela 2 + 2, mínimo de 2, limiar por usuário, início do histórico por item (D1), semanas com série (D2) e médias zero. O ADR-0005 passa a "Substituído por ADR-0019"; índice atualizado.
- **ADR-0020**, complementa o 0006 e o 0010: requisições e gravações pertencem à sessão que as iniciou (P4).
- PRD v1.11, nas seções listadas na spec. README: tendência, telas, rotas, troca de conta e `make migrate`.

## Testes

`make test` (backend com `make db-up`), `make lint` e `make check-client`. Isolados: `uv run --project backend pytest backend/tests/test_metrics_trend.py` e `pnpm --filter mobile test -- src/sync`.

**Backend**
- `test_trend.py`: as 11 linhas da tabela; limiar 10; +4,96% estável e exibido 4,9; −4,96% estável; exatamente ±5%; variação minúscula negativa sem `-0.0`; médias zero.
- `test_metrics_trend.py`, pela API com `?date=`:
  - a tabela para um músculo e para um exercício;
  - semana corrente sem efeito, inclusive na virada de domingo para segunda no fuso do perfil;
  - carga 10% maior com o mesmo número de séries: exercício progredindo, músculo estável;
  - aquecimentos e excluídas fora dos valores, do início do histórico e das semanas com dados;
  - editar, excluir e restaurar mudam o status, inclusive ao excluir a primeira série do histórico;
  - domingo 23h30, virada do ano e horário de verão em `America/New_York`;
  - "Atenção": ordem, exercício fora das duas semanas da tela, `no_recent_sets`; `exercises` continua só com os das duas semanas;
  - deload tira a semana da janela, busca uma mais antiga e não muda os totais; desmarcar devolve o status;
  - limiar novo na leitura seguinte; séries, deloads e limiar de outro usuário sem efeito.
- `test_deload_weeks.py`: 13 semanas em ordem, no fuso do perfil; idempotência; semana corrente aceita; futura, terça-feira e data inválida → `422`, sem gravar; isolamento entre usuários.
- `test_profile.py`: padrão 5; 5 e 20 aceitos; 4, 21, 7,5 e `null` → `422`, sem gravar os outros campos do mesmo envio.
- `test_migrations.py`: `deload_weeks` em `DOMAIN_TABLES`; usuário criado na `0004` fica com 5; `downgrade` para `0004`; `CHECK` da segunda-feira.
- O `401` das rotas novas vem do `test_route_protection.py`, que as cobre sozinho.

**App (Jest)**
- `authFetch`: os testes atuais passam **sem alteração**. Novos: `200` e `401` que chegam depois do fim da sessão; renovação aceita ou recusada depois do fim não altera o store nem chama `onSessionExpired`; `fetch` que ignora o abort.
- `sessionManager`: reabrir; login; "Sair" com a API lenta; resposta de A depois do login de B; gravação de A na fila antes do login de B; token sem `sub`.
- `owner`: assumir zera o cursor; mesmo usuário mantém o cursor; outro usuário é recusado; `ownedDriver` recusa cada operação de série e não grava nada; `userId` nulo.
- `accountSwitch` (manager, cliente e motor reais sobre `node:sqlite`, com respostas que o teste segura e solta):
  - B entra entre duas páginas, e com uma página em trânsito;
  - B entra entre dois lotes: nada de A com o token de B, e tudo é enviado quando A volta;
  - A volta: o aparelho termina com todas as séries de A e nenhuma de B;
  - aparelho sem séries: B baixa desde o início;
  - A sai e entra no meio de um ciclo: o novo ciclo termina sozinho;
  - **renovação de token do mesmo usuário no meio de um ciclo:** o ciclo termina normalmente;
  - "Hoje" e "Semana" com resposta atrasada.
- `engine`: os testes atuais continuam passando; descartar durante o push e durante o pull não grava nada nem agenda nova tentativa.
- `migrations`: v3 com sincronizadas, excluídas, pendentes e com erro → v4 mantém só as que estão na fila, com a outbox e o dono intactos; `week_metrics` e cursor vazios. As versões esperadas passam a 4, o passo quebrado passa a 5, e o teste da v2 migra só até a v2, porque a v4 apaga as sincronizadas dele.
- `weekView`: status, variação, "Atenção" (com itens, vazia, sem dados), "Deload" no título, ordem das linhas e índice da linha fixa.
- `deloadWeeks`, `profileForm` e `messages`: sucesso, falha, resposta perdida e limiar.
- `weekQuery`: `toBe(skipToken)` (D9).

Para provar os testes de troca de conta, o dev confere que eles **falham no código atual** e registra isso no handoff.

Telas não têm teste automatizado: `expo export` e o roteiro do dono.

## Verificação manual

**Antes:** `make migrate` (há migration nova), reiniciar o `make api` e só depois o `make mobile`.

**API (dev e QA, com `curl`):** duas semanas passadas com 2 e 1 séries de supino → peito regredindo −50% e em "Atenção"; marcar uma delas → "dados insuficientes"; desmarcar → volta; `PUT` numa terça-feira e numa semana futura → `422`; limiar 4 e 7,5 → `422`; sem token → `401`.

**App (dono, Android físico com Expo Go).** Para lançar séries em semanas passadas, registrar e mudar a data em "Editar série". Usar três exercícios nunca registrados; os status dos músculos dependem do que já houver no histórico.

1. **Limpeza:** antes de atualizar, deixar 1 série pendente (API parada). Atualizar e abrir o app → a pendente continua. Com rede, "Hoje" e o histórico voltam completos.
2. **Status:** exercício A com `40 × 10` há duas semanas e `43 × 10` na semana passada → "Progredindo +7,5%". Exercício B com `40 × 10` e `36 × 10` → "Regredindo −10%" e em "Atenção", com as médias. Exercício C só na semana passada → "Dados insuficientes".
3. **Atenção com músculo:** se nenhum músculo estiver regredindo, lançar mais séries de um músculo há duas semanas até ele aparecer.
4. **Limiar:** "Perfil" → 10 → "Semana" → A fica "Estável +7,5%", e B continua regredindo (o limite conta). Tentar 4 → erro no campo e nada salvo. Voltar a 5.
5. **Deload:** "Semana" → "Deloads" → marcar a semana passada → a coluna mostra "Deload" com os mesmos números, e A e B mudam para "Dados insuficientes". Desmarcar → tudo volta.
6. **Offline:** modo avião, fechar e reabrir → "Semana" com status, "Atenção" e a data da atualização. Com "Deloads" aberta antes de cortar a rede, tentar marcar → erro, e a marcação não muda.
7. **Outro usuário:** `make create-user` com um segundo e-mail. Sair, entrar como ele → aviso; não dá para registrar, repetir, editar, excluir nem descartar, com e sem rede, inclusive depois de reabrir o app. Voltar ao primeiro usuário → tudo funciona, e nenhuma série mudou.
8. **Regressão:** registrar, repetir, editar e excluir; "Sair" e entrar com o mesmo usuário → o sync termina sozinho.
9. **Leitura:** conferir se "Semana" dá para ler sem cortes e se os títulos das colunas continuam visíveis ao rolar.

Se o Expo Go precisar da rede para servir o bundle, trocar o modo avião por parar a API.

## Riscos e mitigação

- **A mudança na sessão quebrar o login ou o sync normal:** os testes atuais do `authFetch` e do motor servem de rede, com um teste novo de renovação no meio de um ciclo. O passo 8 confere no aparelho.
- **Gravação que escape do `userDb`:** o dev procura por `useDatabase` nas telas; sobram só leituras, catálogo e a cópia de "Semana", que é por usuário. O QA repete a busca.
- **Séries ainda não enviadas que B já registrou no aparelho de A** continuam na fila e vão para a conta de A. O aparelho não permite identificá-las (fora de escopo na spec).
- **App novo com a API antiga:** "Semana" quebraria sem o `trend`. A ordem de atualização está no roteiro e no README.
- **Linha fixa da `FlatList` com problema no Android:** plano B, voltar os títulos para cima da lista, com "Atenção" rolando abaixo deles. Registrar como desvio.
- **Lista "Atenção" longa** depois de uma viagem: marcar a semana como deload resolve. Outros atritos vão para o parking lot.
- **Slice grande:** se a Parte B atrasar, a Parte A está completa e testada nos próprios commits.

## Decisões do plano

- **P1 — Dono do aparelho pelo `sub` do token guardado, sem `GET /profile`.** Substitui o P8 do slice 004. O id é o mesmo que a API devolveria, e quem autoriza continua sendo a API. Alternativa descartada: manter o `/profile` e comparar offline só quando ele falhar, o que deixa dois caminhos para a mesma decisão.
- **P2 — A variação sai truncada do servidor.** Os clientes não precisam repetir a regra de "não arredondar para cima do limiar" (ADR-0004), e a web futura mostra o mesmo número.
- **P3 — "Atenção" acima dos títulos das colunas.** Abaixo deles, a lista pareceria pertencer a "Esta semana".
- **P4 — ADR-0020 para a regra da sessão.** A spec só pede o ADR da tendência. A regra vale para toda tela e rota futura, então fica num ADR e não só neste plano.
- **P5 — "Últimas 2 semanas completas fora de deload"** (o "fora de deload" entrou no QA, rodada 1, Parte B, achado 2) no texto da D6, em vez de "últimas 2 semanas": o exercício pode ter séries na semana corrente e ainda estar na lista.
- **P6 — Janela e mínimo são constantes em `trend.py`**, sem variável de ambiente. Só o limiar é configurável, por usuário.

Nenhuma decisão em aberto para o dono. Na aprovação, vale conferir P1, P4 e P5, que mudam ou completam algo já aprovado.
