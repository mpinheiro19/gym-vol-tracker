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
