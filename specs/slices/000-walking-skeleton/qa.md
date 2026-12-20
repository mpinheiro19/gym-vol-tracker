# QA — Slice 000 — Walking skeleton

> Escrito por um agente de QA em sessão nova ([ADR-0013](../../adr/0013-agentes-em-sessao-nova-para-spec-plan-e-qa.md)). O QA não altera código nem outros documentos do slice. Cada rodada nova é adicionada ao final; as anteriores não são apagadas.

## Rodada 1 — 20/12/2026

- **Commit avaliado:** `d71ca752e7023a9e73f5c7ce287ec58e2f4ececa` (branch `slice/000-walking-skeleton`, comparada com a `main`)
- **Veredito:** aprovado com ressalvas

### Verificações executadas

| Verificação | Comando / método | Resultado |
|---|---|---|
| Lint | `make lint` | ok: ruff check e format, `expo lint`, prettier e `tsc` em `apps/mobile` e `packages/api-client` |
| Testes | `make test` (Postgres do compose já no ar) | ok: 4 passed em 0,87 s |
| Contrato atualizado | `make check-client` | ok: sem diff em `packages/api-client` |
| `/health` com banco | `uvicorn gymvol.main:app --port 8765` + `curl -si localhost:8765/health` | `200 {"status":"ok","database":"ok"}` |
| `/health` sem banco | mesma API com `DATABASE_URL=...@127.0.0.1:1/...` (porta 8766) + `curl` | `503 {"status":"degraded","database":"unavailable"}` em ~0,09 s; o log registra o erro e a resposta não traz stack trace |
| Bundle Android | `pnpm exec expo export --platform android --output-dir <scratchpad>` em `apps/mobile` | ok: bundle `.hbc` de 1,5 MB gerado e workspace resolvido com o linker isolado |
| CI no PR #1 | `gh pr checks 1` | `backend/test` e `js/check` verdes no commit `d71ca75` |
| CI com contrato desatualizado | `gh run view 50580079128` e `gh pr view 2` | `failure` só na etapa "Generated API client is up to date" (branch `tmp/contract-drift-check`); o PR #2 está fechado |
| OpenAPI | `GET /openapi.json` | `operationId: getHealth`, com as respostas `200` e `503` tipadas com `HealthResponse` |

O Postgres de dev não foi parado, porque o container já estava rodando antes do QA. O caso `503` foi verificado apontando uma segunda instância da API para um banco inalcançável. A verificação com `make db-down` está no handoff.

### Critérios de aceite

| Critério (spec) | Status | Evidência |
|---|---|---|
| Clone limpo + "Como rodar" → `200` | ok | Não repeti o clone limpo. Segui os comandos do README no próprio repositório: `make install` (já instalado), `make db-up` (já no ar), API e `curl` → `200`. O handoff registra a execução num clone novo. |
| Postgres parado → `503` | ok | `curl` com banco inalcançável → `503` no corpo esperado; `test_health_degraded_when_database_unreachable` passa |
| App no Android: "API: ok · Banco: ok", erro legível com a API parada | ok (verificado pelo dono) | Não é executável pelo QA. O dono verificou num aparelho físico com Expo Go em 20/12/2026 (handoff). O QA confirmou que o bundle Android é gerado e revisou `App.tsx`/`useHealth.ts`: a API parada cai no `catch` e mostra o estado de erro com a URL e o botão "Tentar novamente". Ver o achado 1 para outros casos de erro. |
| CI falha com cliente desatualizado | ok | run 50580079128 (PR #2, fechado sem merge) |
| `make lint` e `make test` locais e no CI | ok | execução local acima; `gh pr checks 1` verde |
| pytest contra Postgres real cobrindo os dois casos do `/health` | ok | `test_health_ok_with_database` usa o banco `gymvol_test` real. O caso `503` usa uma conexão real recusada, sem mock. |
| DoD do ADR-0012 (README, `CLAUDE.md` comandos, `STATUS.md`, handoff) | ok, com ressalva | Os documentos existem e estão completos. Há uma inconsistência de estado entre eles (achado 2). |

### Achados

| # | Severidade | Achado | Evidência | Sugestão |
|---|---|---|---|---|
| 1 | importante | Respostas não-2xx diferentes do `503` com `HealthResponse` são tratadas errado no app. Uma resposta sem corpo deixa a tela presa em "Carregando…" **sem botão de retry**: o `openapi-fetch` devolve `error` vazio (`undefined` ou `""`) e nenhum ramo chama `setState`. Isso acontece, por exemplo, num `502` de proxy ou num `2xx` sem corpo. Já um 404 ou 500 com outro corpo vira `degraded` e mostra "API: undefined · Banco: undefined". O critério "API parada" passa, mas o padrão de tratamento de erro vai ser copiado nos próximos slices. | `apps/mobile/src/useHealth.ts:21-27`; `openapi-fetch/dist/index.mjs:179-198` (corpo vazio → `error: void 0`) | Tratar `response.status === 503` com corpo válido como `degraded`. Mandar qualquer outro caso, inclusive `data` e `error` vazios, para `error`, com status HTTP na mensagem. Mostrar o botão sempre que não estiver em `loading`. |
| 2 | menor | O estado do slice está contraditório nos documentos. O `STATUS.md` diz que o slice está em `qa`, mas lista o 000 no "Histórico de fechamentos". O README diz "O walking skeleton (slice 000) está concluído", e o handoff diz "Concluído em 20/12/2026". | `specs/STATUS.md` (seção "Histórico de fechamentos"); `README.md:12`; `handoff.md:3` | Tirar o 000 do histórico e ajustar o README e o handoff para "em QA" até o fechamento. Ou registrar no `STATUS.md` que o fechamento foi revertido para a aplicação retroativa do ADR-0013. |
| 3 | menor | O filtro `paths` do `js.yml` não inclui arquivos que afetam o job: `Makefile` (o job roda `make check-client`), `.nvmrc`, `.prettierrc` e `.prettierignore`. Um PR que mude só esses arquivos não roda o CI JS. | `.github/workflows/js.yml:7-15` | Adicionar esses arquivos aos `paths` do `js.yml`. O `backend.yml` pode ganhar o `Makefile` também, por coerência. |
| 4 | menor | O `.gitignore` herdado do template Python ainda tem regras sem âncora que podem engolir pastas legítimas do JS: `build/`, `env/`, `var/`, `parts/`, `downloads/` e `target/`. O plano ancorou só `lib/` e `lib64/`. | `.gitignore:11-22`, `.gitignore:76-77`, `.gitignore:156` | Ancorar essas regras a `/backend/` ou removê-las. |
| 5 | menor | O `.env.example` repete a porta em dois lugares (`POSTGRES_PORT=5432` e a URL em `DATABASE_URL`). Quem mudar a porta, caso previsto pelo plano e usado no clone limpo do handoff, precisa mudar os dois, e o README não avisa. | `.env.example:5,8`; `README.md:52` | Comentar no `.env.example` (ou no README) que o `DATABASE_URL` precisa acompanhar o `POSTGRES_PORT`. |
| 6 | menor | O teste do `503` cria uma engine e não a descarta. É inofensivo hoje, mas o padrão vai se repetir. | `backend/tests/test_health.py:18-19` | Usar `try/finally: unreachable.dispose()` ou uma fixture. |

### Conformidade

- **ADRs:**
  - **ADR-0007:** ok. Monorepo com pnpm workspaces, sem Turborepo, `backend/` como projeto uv separado e um workflow de CI por área. O compose sobe só o Postgres, e não "Postgres + API", como decidido na spec.
  - **ADR-0008:** ok. FastAPI, SQLAlchemy 2, Alembic, psycopg 3, ruff e pytest contra o Postgres real.
  - **ADR-0009:** ok. `openapi-typescript` + `openapi-fetch`, e o CI falha com diff. Os hooks de TanStack Query ficaram adiados por decisão registrada.
  - **ADR-0010:** não se aplica a este slice.
  - **ADR-0011:** o `/health` é público, o que diverge da regra "todas as rotas, exceto login e refresh, exigem token". A divergência está registrada como decisão pendente para o slice 001 (`STATUS.md`, handoff e plan), então não é um achado.
  - **ADR-0012:** a única mudança foi uma nota de status ("complementado por 0013"), sem alterar a decisão.
- **DoD (ADR-0012):** todos os critérios de aceite foram verificados, com o do Android verificado pelo dono. Testes e lint passam localmente e no CI. Handoff, `STATUS.md`, README e `CLAUDE.md` estão atualizados. Não houve decisão de arquitetura nova, e as decisões locais estão listadas no handoff. O PRD não mudou. Falta só o item do QA, que depende desta rodada e das respostas do dev.
- **Documentação** (README, `CLAUDE.md`, `STATUS.md`, handoff):
  - O README tem os pré-requisitos, o passo a passo (com `10.0.2.2` vs IP da LAN e `ufw`), os comandos e a estrutura real, e todos os comandos citados funcionam.
  - A seção "Comandos" do `CLAUDE.md` está correta; o teste isolado citado existe.
  - O handoff registra bem os desvios: `httpx2`, banco `_test`, `setup-uv@v10.4.2`, `peerDependencyRules` e o `AGENTS.md` do Expo mantido.
  - A inconsistência de estado está no achado 2.

### Resposta do dev

| # | Ação | Commit / justificativa |
|---|---|---|
| 1 | corrigido | `e415b07`. A decisão foi extraída para uma função pura, `toHealthState`. Só `200` com corpo vira `ok`, e só `503` com um `HealthResponse` válido vira `degraded`. Todo o resto vira `error` com `HTTP <status>`. Testado com respostas HTTP reais pelo `openapi-fetch` (servidor local ad hoc, não commitado): `200` → ok, `503` JSON → degraded, `502` vazio, `500` HTML, `503` HTML e `404` JSON → error. O botão "Tentar novamente" já aparecia em todo estado diferente de `loading`. |
| 2 | corrigido | `e415b07`. O 000 saiu do histórico de fechamentos, e README e handoff dizem "em QA" até o fechamento. |
| 3 | corrigido | `e415b07`. O `js.yml` agora dispara com `Makefile`, `.nvmrc`, `.prettierrc` e `.prettierignore`, e o `backend.yml` com o `Makefile`. |
| 4 | corrigido | `e415b07`. Regras ancoradas em `/backend/`: `develop-eggs/`, `downloads/`, `eggs/`, `.eggs/`, `parts/`, `sdist/`, `var/`, `wheels/`, `target/` e `env/`. `build/` e `dist/` continuam globais de propósito, porque também são saídas de build no JS. |
| 5 | corrigido | `e415b07`. Comentário no `.env.example` dizendo que a porta do `DATABASE_URL` precisa acompanhar o `POSTGRES_PORT`. |
| 6 | corrigido | `e415b07`. `try/finally` com `unreachable.dispose()`. |

**Lacunas de processo apontadas pelo QA:** resolvidas no `CLAUDE.md` (`e415b07`):
- quem commita o `qa.md`;
- o `gh` só para leitura;
- o método do `503` sem parar o banco de dev (comando verificado: retorna `503`);
- o status "ok (verificado pelo dono)", que também entrou no template;
- quando refazer o clone limpo.

## Rodada 2 — 20/12/2026

- **Commit avaliado:** `0d8b7ab0f2d341969b0a8d962608d6498ba18986` (branch `slice/000-walking-skeleton`, comparada com a `main`)
- **Veredito:** aprovado com ressalvas

Esta rodada reverifica os achados da rodada 1 (corrigidos em `e415b07`) e repete as verificações do slice. Não refiz o clone limpo: a seção "Como rodar" do README e o setup não mudaram desde a rodada 1 (o `e415b07` só acrescentou um comentário no `.env.example`).

### Verificações executadas

| Verificação | Comando / método | Resultado |
|---|---|---|
| Lint | `make lint` | ok: ruff, `expo lint`, prettier e `tsc` em `apps/mobile` e `packages/api-client` |
| Testes | `make test` (Postgres do compose já no ar) | ok: 4 passed em 0,81 s |
| Contrato atualizado | `make check-client` | ok: sem diff em `packages/api-client` |
| `/health` com banco | `uvicorn gymvol.main:app --port 8765` + `curl` | `200 {"status":"ok","database":"ok"}` |
| `/health` sem banco | comando do `CLAUDE.md` (porta 8766, banco inalcançável) + `curl` | `503 {"status":"degraded","database":"unavailable"}` em ~0,09 s |
| `toHealthState` com respostas HTTP reais | harness em Node 24 (fora do repo, no scratchpad) que importa o `apps/mobile/src/useHealth.ts` e o `createApiClient` reais e chama um servidor HTTP local | `200` JSON → `ok`; `503` `HealthResponse` → `degraded`; `502` vazio, `500` HTML, `404` JSON, `204` vazio e `503` com outro JSON → `error` com `HTTP <status>`; `200` HTML → exceção do parse → `catch` → `error`; `200` JSON com outro formato → `ok` (ver achado 1) |
| CI no PR #1 | `gh pr checks 1`, `gh run list` | `backend/test` e `js/check` verdes no commit `0d8b7ab` (runs 50581867817 e 50581867979) |
| `.gitignore` | `git status --short --ignored` | só artefatos esperados (`node_modules`, `.venv`, caches, `.env`, `.expo`, `CLAUDE.local.md`) |

### Critérios de aceite

| Critério (spec) | Status | Evidência |
|---|---|---|
| Clone limpo + "Como rodar" → `200` | ok | Sem mudança no "Como rodar" desde a rodada 1. Comandos do README no próprio repo → `200`. |
| Postgres parado → `503` | ok | `curl` na API com banco inalcançável → `503`; `test_health_degraded_when_database_unreachable` passa |
| App no Android: "API: ok · Banco: ok", erro legível com a API parada | ok (verificado pelo dono) | A verificação do dono (handoff) é anterior ao `e415b07`, que mudou o `useHealth.ts`. Os três caminhos verificados por ele continuam iguais: API parada cai no `catch` (sem mudança), `200` com corpo → `ok` e `503` com `HealthResponse` → `degraded`. O harness confirmou isso com o `openapi-fetch` real. |
| CI falha com cliente desatualizado | ok | Sem mudança desde a rodada 1 (run 50580079128) |
| `make lint` e `make test` locais e no CI | ok | Execução local acima; CI verde em `0d8b7ab` |
| pytest contra Postgres real cobrindo os dois casos do `/health` | ok | Os 4 testes passam; o teste do `503` agora descarta a engine |
| DoD do ADR-0012 (README, `CLAUDE.md` comandos, `STATUS.md`, handoff) | ok | Estado coerente entre README, `STATUS.md`, spec e handoff ("em QA"/`qa`). Falta só o fechamento, que depende deste veredito. |

### Reverificação dos achados da rodada 1

| # | Status | Evidência |
|---|---|---|
| 1 | resolvido | `apps/mobile/src/useHealth.ts:21-35`. Nenhum caso deixa a tela presa em "Carregando…": todo resultado do `GET` passa por `toHealthState`, e exceções vão para o `catch`. O botão aparece em todo estado diferente de `loading` (`App.tsx:30`). Resta uma assimetria menor (achado 1 desta rodada). |
| 2 | resolvido | `STATUS.md` sem o 000 no histórico; README, handoff e spec dizem "em QA"/`qa` |
| 3 | resolvido | `.github/workflows/js.yml:15-18` e `backend.yml:10` |
| 4 | resolvido | `.gitignore` ancorado em `/backend/`; `build/` e `dist/` globais de propósito, o que é razoável para o JS |
| 5 | resolvido | `.env.example:7` |
| 6 | resolvido | `backend/tests/test_health.py:21-26` |

### Achados

| # | Severidade | Achado | Evidência | Sugestão |
|---|---|---|---|---|
| 1 | menor | `toHealthState` valida o corpo no `503`, mas não no `200`. Um `2xx` com JSON de outro formato (por exemplo, outro serviço na mesma porta) vira `ok` e mostra "API: undefined · Banco: undefined". | `apps/mobile/src/useHealth.ts:26`; harness: `200 {"foo":1}` → `{"kind":"ok","health":{"foo":1}}` | Usar `isHealthResponse(data)` também no ramo `ok`. |
| 2 | menor | A mensagem de erro diz "não foi possível conectar à API" mesmo quando houve resposta HTTP (`HTTP 404`, `HTTP 502`). O texto engana quem está diagnosticando a URL. | `apps/mobile/App.tsx:42` | Diferenciar "sem conexão/timeout" de "resposta inesperada (HTTP n)", ou usar um texto neutro como "Erro ao consultar a API em …". |
| 3 | menor | A lógica de `toHealthState` é pura e foi testada só com um servidor ad hoc não commitado. Não há runner de testes no JS, e o padrão de tratamento de resposta vai ser copiado nos próximos slices. A spec exclui testes de UI, mas isso é lógica, não UI. | `apps/mobile/package.json` (sem `test`); "Resposta do dev" da rodada 1 | Registrar no `STATUS.md` como dívida: adicionar um runner (por exemplo, `jest-expo` ou `vitest`) no primeiro slice com lógica no cliente, cobrindo `toHealthState`. |

### Conformidade

- **ADRs:** sem mudança desde a rodada 1. O `e415b07` não toca em decisões de arquitetura. O ADR-0004 continua respeitado: o cliente só classifica a resposta, não calcula métricas. A divergência do `/health` público com o ADR-0011 segue registrada como decisão pendente para o slice 001.
- **DoD (ADR-0012):** todos os critérios de aceite verificados, testes e lint passando local e no CI, documentos coerentes. Sem bloqueantes abertos: o slice pode ser fechado com este veredito, depois da resposta do dev aos achados menores (corrigir ou registrar como dívida).
- **Documentação** (README, `CLAUDE.md`, `STATUS.md`, handoff):
  - As regras do agente de QA adicionadas ao `CLAUDE.md` bastaram para esta rodada. O comando do `503` funciona como está escrito.
  - Ambiguidade: a regra "refaz o clone limpo só se o 'Como rodar' ou o setup mudarem no slice" não diz se a comparação é com a `main` ou com a rodada anterior. No slice 000 tudo mudou em relação à `main`. Interpretei como "desde a última rodada de QA". Sugiro deixar isso explícito no `CLAUDE.md`.
  - Lacuna menor: quando o dev muda código depois de uma verificação do dono, o `CLAUDE.md` não diz se o "ok (verificado pelo dono)" continua valendo. Tratei como válido porque os caminhos verificados não mudaram e o harness os reconfirmou. Sugiro uma regra: se o código do critério mudou, o QA reconfirma o que puder e, se não puder, marca "pendente do dono".

### Resposta do dev

| # | Ação | Commit / justificativa |
|---|---|---|
| 1 | corrigido | `274cbde`. `toHealthState` usa `isHealthResponse` também no `200`. Um `200` com outro JSON vira `error` (`HTTP 200`). Testado com resposta HTTP real, como na rodada 1. |
| 2 | corrigido | `274cbde`. O estado `error` ganhou `reason: 'network' \| 'http'`. Falha de rede ou timeout mostra "não foi possível conectar à API em …", e uma resposta HTTP inesperada mostra "a API em … respondeu HTTP <status>". |
| 3 | virou dívida | Registrado no `STATUS.md`. Adicionar um framework de testes ao JS é escopo próprio, previsto até o slice 004 (outbox/sync), o primeiro com lógica de cliente relevante. |

**Lacunas de processo apontadas pelo QA:** resolvidas no `CLAUDE.md` (`274cbde`).
- O clone limpo é comparado com a última rodada de QA (na rodada 1, com a `main`).
- Um critério verificado pelo dono cujo código mudou depois é reconfirmado pelo QA no que ele puder executar. O resto volta a "pendente do dono".
- Neste slice, o texto da tela de erro mudou depois da verificação do dono. O caminho de erro de rede, que foi o que o dono testou, mantém o mesmo texto.

## Rodada 3 — 20/12/2026

- **Commit avaliado:** `de93dbdbd253f0c120d014f95f700ecffc910353` (branch `slice/000-walking-skeleton`, comparada com a `main`)
- **Veredito:** aprovado com ressalvas

Esta rodada reverifica os achados da rodada 2 (corrigidos em `274cbde`) e repete as verificações do slice. Não refiz o clone limpo: desde a rodada 2 (`0d8b7ab`), só mudaram `CLAUDE.md`, `apps/mobile/App.tsx`, `apps/mobile/src/useHealth.ts`, `specs/STATUS.md` e o `qa.md`. O README e o setup não mudaram.

### Verificações executadas

| Verificação | Comando / método | Resultado |
|---|---|---|
| Lint | `make lint` | ok (exit 0): ruff, `expo lint`, prettier e `tsc` em `apps/mobile` e `packages/api-client` |
| Testes | `make test` (Postgres do compose já no ar) | ok: 4 passed em 0,83 s |
| Contrato atualizado | `make check-client` | ok: sem diff em `packages/api-client` |
| `/health` com banco | `uvicorn gymvol.main:app --port 8765` + `curl -si` | `200 {"status":"ok","database":"ok"}` |
| `/health` sem banco | comando do `CLAUDE.md` (porta 8766, banco inalcançável) + `curl` | `503 {"status":"degraded","database":"unavailable"}` em ~0,09 s |
| `toHealthState` com respostas HTTP reais | mesmo método da rodada 2: harness em Node 24 no scratchpad (fora do repo) que importa o `useHealth.ts` e o `createApiClient` reais e chama um servidor HTTP local | `200` `HealthResponse` → `ok`; `503` `HealthResponse` → `degraded`; `200 {"foo":1}` → `error`/`http` (`HTTP 200`); `204` vazio, `502` vazio, `500` HTML, `404` JSON e `503 {"foo":1}` → `error`/`http`; conexão recusada → exceção → `catch` → `error`/`network`; `200` HTML → exceção do parse → `catch` → `error`/`network` (ver achado 1) |
| CI no PR #1 | `gh pr checks 1`, `gh run list` | `js/check` e `backend/test` verdes no commit `de93dbd` (runs 50582184018 e 50582184028); o HEAD local é igual ao `origin` |

### Critérios de aceite

| Critério (spec) | Status | Evidência |
|---|---|---|
| Clone limpo + "Como rodar" → `200` | ok | Sem mudança no "Como rodar" nem no setup desde a rodada 2. Comandos do README no próprio repo → `200`. |
| Postgres parado → `503` | ok | `curl` na API com banco inalcançável → `503`; `test_health_degraded_when_database_unreachable` passa |
| App no Android: "API: ok · Banco: ok", erro legível com a API parada | ok (verificado pelo dono) | O `274cbde` mudou o código deste critério depois da verificação do dono, então reconfirmei o que é executável, como pede o `CLAUDE.md`. Com o harness: `200` com `HealthResponse` → `ok` (texto "API: ok · Banco: ok" inalterado em `App.tsx:39`); `503` → `degraded`; API parada (conexão recusada) → `catch` → `reason: 'network'`, com o mesmo texto que o dono viu ("não foi possível conectar à API em …", `App.tsx:42`). A renderização no aparelho não é executável pelo QA, mas nenhum caminho verificado pelo dono mudou de comportamento. |
| CI falha com cliente desatualizado | ok | Sem mudança desde a rodada 1 (run 50580079128) |
| `make lint` e `make test` locais e no CI | ok | Execução local acima; CI verde em `de93dbd` |
| pytest contra Postgres real cobrindo os dois casos do `/health` | ok | 4 testes passam |
| DoD do ADR-0012 (README, `CLAUDE.md` comandos, `STATUS.md`, handoff) | ok, com ressalva | Estado coerente (`qa`/"em QA") em README, `STATUS.md`, spec e handoff. Há duas pequenas defasagens de documentação (achados 2 e 3). |

### Reverificação dos achados da rodada 2

| # | Status | Evidência |
|---|---|---|
| 1 | resolvido | `apps/mobile/src/useHealth.ts:26` usa `isHealthResponse(data)`; harness: `200 {"foo":1}` → `error` (`HTTP 200`) |
| 2 | resolvido, com resíduo | `useHealth.ts:10,34,50` e `App.tsx:41-43`: respostas HTTP inesperadas mostram "a API em … respondeu HTTP n". Resta um caso classificado como `network` (achado 1 desta rodada). |
| 3 | virou dívida (aceito) | `specs/STATUS.md`, tabela "Dívidas técnicas" (prazo: até o slice 004). Ver o achado 2 sobre o handoff. |

### Achados

| # | Severidade | Achado | Evidência | Sugestão |
|---|---|---|---|---|
| 1 | menor | Um `2xx` com corpo que não é JSON (por exemplo, a página HTML de um proxy ou captive portal) faz o `openapi-fetch` lançar `SyntaxError` no parse. O erro cai no `catch`, que marca toda exceção como `reason: 'network'`, e a tela diz "não foi possível conectar à API em …", embora tenha havido resposta. É o mesmo diagnóstico enganoso do achado 2 da rodada 2, num caso mais raro. | `apps/mobile/src/useHealth.ts:48-50`; harness: `200 text/html "<html></html>"` → `catch` com `SyntaxError: Unexpected token '<'` | Classificar no `catch`: `controller.signal.aborted` ou `TypeError` (falha do `fetch`) → `network`; qualquer outra exceção → `http` com uma mensagem como "resposta inválida". Ou aceitar como está e registrar quando o framework de testes do JS chegar. |
| 2 | menor | O handoff e o `STATUS.md` divergem nas dívidas do slice. A dívida "JS sem framework de testes", criada na resposta à rodada 2, está no `STATUS.md`, mas não na seção "Dívidas técnicas criadas" do handoff, que o próximo slice lê ao abrir (`CLAUDE.md`). | `specs/slices/000-walking-skeleton/handoff.md` ("Dívidas técnicas criadas" lista só o `openapi-typescript`); `specs/STATUS.md:44` | Acrescentar a dívida ao handoff no fechamento. |
| 3 | menor | A linha "Última atualização" do `STATUS.md` ainda diz "reaberto em `qa` para a primeira rodada de QA". A tabela de dívidas mudou depois, no `274cbde`. | `specs/STATUS.md:5` | Atualizar a linha no fechamento, que já exige atualizar o `STATUS.md`. |

### Conformidade

- **ADRs:**
  - As mudanças do `274cbde` ficam só na classificação de respostas no cliente, sem decisão de arquitetura.
  - O ADR-0004 continua respeitado: o cliente não calcula métricas.
  - A divergência do `/health` público com o ADR-0011 segue registrada como decisão pendente para o slice 001.
  - ADR-0013: esta é a 3ª rodada e não há bloqueantes, então o limite de 3 rodadas com bloqueante não se aplica.
- **DoD (ADR-0012):** critérios de aceite verificados, testes e lint passando local e no CI, sem bloqueantes abertos. O slice pode ser fechado com este veredito. No fechamento, o dev deve responder aos achados menores (corrigir ou registrar como dívida) e atualizar o handoff, o `STATUS.md` e o README para `concluído`.
- **Documentação** (README, `CLAUDE.md`, `STATUS.md`, handoff):
  - As duas regras acrescentadas ao `CLAUDE.md` no `274cbde` (base do clone limpo e reconfirmação de critério verificado pelo dono) bastaram e foram aplicadas nesta rodada.
  - Lacuna menor de processo: o `CLAUDE.md` não diz se o QA deve esperar o CI do commit avaliado terminar. Nesta rodada, os checks estavam `pending` no início; esperei e registrei o resultado final.
  - Lacuna menor de processo: a verificação de lógica do cliente depende de um harness ad hoc, descrito só nos `qa.md`. A dívida do framework de testes no JS cobre isso a partir do slice 004.

### Resposta do dev

| # | Ação | Commit / justificativa |
|---|---|---|
| 1 | virou dívida | Registrado no `STATUS.md` e no handoff. É um caso raro (um `2xx` não-JSON vindo de proxy), e corrigir exigiria uma rodada 4 de QA para um achado menor. A correção vai junto com o framework de testes do JS, que já é dívida, para nascer com teste. |
| 2 | corrigido no fechamento | A seção "Dívidas técnicas criadas" do handoff agora lista as três dívidas do `STATUS.md`. |
| 3 | corrigido no fechamento | A "Última atualização" do `STATUS.md` reflete o fechamento. |

**Encerramento do ciclo:** 3 rodadas, nenhum bloqueante aberto, e a rodada 3 aprovou com ressalvas. Como esta resposta só registra dívida e ajustes de documentação de fechamento, não há nova rodada (regra adicionada ao `CLAUDE.md`). A lacuna "o QA espera o CI do commit avaliado" também virou regra no `CLAUDE.md`.
