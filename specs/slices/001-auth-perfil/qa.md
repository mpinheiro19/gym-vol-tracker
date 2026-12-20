# QA — Slice 001 — Auth de usuário único + perfil

> Escrito por um agente de QA em sessão nova ([ADR-0013](../../adr/0013-agentes-em-sessao-nova-para-spec-plan-e-qa.md)). O QA não altera código nem outros documentos do slice. Cada rodada nova é adicionada ao final; as anteriores não são apagadas.

## Rodada 1 — 20/12/2026

- **Commit avaliado:** `d21e35d` (branch `slice/001-auth-perfil`, [PR #4](https://github.com/mpinheiro19/gym-vol-tracker/pull/4))
- **Base de comparação:** `origin/main` (`8c592a9`). A `main` local estava desatualizada (sem o PR #3), então o diff foi feito contra a `origin/main`.
- **Veredito:** aprovado com ressalvas

### Verificações executadas

| Verificação | Comando / método | Resultado |
|---|---|---|
| Lint | `make lint` (repo e clone limpo) | ok nos dois (ruff, eslint, prettier, typecheck) |
| Testes | `make test` (repo e clone limpo) | ok nos dois: 107 no backend, 40 no JS (6 suítes) |
| Contrato | `make check-client` (repo e clone limpo) | ok, sem diff em `packages/api-client/` |
| CI do commit avaliado | `gh api .../commits/d21e35d/check-runs` e jobs | `backend/test` **success** (ruff, format, pytest); `js/check` **success** (typecheck, lint, format, `pnpm test`, cliente atualizado) |
| Clone limpo | A seção "Como rodar" do README mudou em relação à `main`. Clone novo da branch, seguindo o passo a passo: `cp .env.example .env`, `cp apps/mobile/.env.example apps/mobile/.env`, `make install`, `make db-up`, `make migrate`, `make create-user`, `make api` | ok. Única adaptação: `POSTGRES_PORT=5433` (e a porta no `DATABASE_URL`) no `.env` do clone, porque a 5432 já estava em uso pelo Postgres do repo. A API subiu com o `JWT_SECRET` do `.env.example`, e `/health` → `{"status":"ok","database":"ok"}` |
| CLI | `make create-user` no clone (via `script`, para o `getpass` ter um TTY) | e-mail `QA.Owner@Example.com` gravado como `qa.owner@example.com`, hash `$argon2id$`, peso `72,5` → `72.50`, fuso padrão `America/Sao_Paulo`. E-mail repetido, peso 500, senha curta e confirmação diferente → `error: ...` e saída 1 (o `make` sai com 2), `count(*)` de `users` continua 1 |
| `set-password` | `make set-password EMAIL=QA.Owner@example.com` | ok: "all sessions were signed out", 0 de 5 refresh tokens ativos depois |
| Login, tokens e perfil | `curl` contra a API do clone (porta 8001) | ver a tabela de critérios |
| Rotação concorrente | 5 `POST /auth/refresh` simultâneos com o mesmo refresh | exatamente um `200` e quatro `401` |
| Força bruta concorrente | 20 `POST /auth/login` simultâneos com senha errada (e-mail inexistente), API de QA na porta 8769 | **20 × `401`** antes do primeiro `429` (achado 1) |
| Banco indisponível | `DATABASE_URL=postgresql+psycopg://x:x@127.0.0.1:1/x uv run --project backend uvicorn gymvol.main:app --port 8766` | `/health` → `503 {"status":"degraded","database":"unavailable"}`; `/profile` com token inválido → `401`; `/auth/login` → `500` (texto puro), que o app mostra como "A API respondeu HTTP 500. Tente de novo." |
| Sem `JWT_SECRET` / segredo curto | `JWT_SECRET= uvicorn ...` e `JWT_SECRET=short uvicorn ...` | a subida falha com `InvalidSettingsError: JWT_SECRET must be set with at least 32 characters (... openssl rand -hex 32)` |
| Docs desligadas | `API_DOCS_ENABLED=false uvicorn ... --port 8768` | `/docs`, `/redoc` e `/openapi.json` → `404`; `/health` → `200` |
| Segredos nos logs | `grep` no log do uvicorn da API do clone (55 linhas), pelas senhas usadas e pelos 6 tokens emitidos | nenhuma ocorrência |
| Revisão de código | diff `origin/main...d21e35d` (backend, mobile, contrato, CI, docs) | ver os achados |

Todos os processos e o Postgres do clone (`gvt-qa1-clone-db-1`, com o volume) foram subidos e derrubados pelo QA. O Postgres do repo (`gym-vol-tracker-db-1`) não foi parado nem recriado.

### Critérios de aceite

| Critério (spec) | Status | Evidência |
|---|---|---|
| CLI cria o usuário com Argon2 e e-mail em minúsculas | ok | `make create-user` no clone; `psql`: `qa.owner@example.com`, `$argon2id$`, `72.50`; `tests/test_cli.py` |
| CLI recusa e-mail repetido e dados inválidos com saída ≠ 0, sem gravar | ok | e-mail repetido, peso 500, senha de 5 caracteres e confirmação diferente → saída 1 e mensagem clara; `users` continua com 1 linha |
| Login certo → `200`, acesso ~15 min e refresh ~60 dias | ok | `expires_in: 900`, `refresh_expires_in: 5184000`; JWT com `exp - iat = 900`, `type: access` |
| Senha errada e e-mail inexistente → `401` com o mesmo corpo | ok | os dois → `{"detail":"invalid_credentials"}` |
| 5 falhas em 15 min → `429` com `Retry-After`, mesmo com a senha certa; sucesso antes zera | ok (sequencial), com ressalva | 4 falhas + sucesso → `200`; mais 5 falhas → `429`, `retry-after: 900`, com a senha certa; e-mail inexistente também bloqueia na 6ª. Em rajada concorrente, o limite não segura (achado 1) |
| Rotas protegidas: sem token, malformado, assinatura inválida, expirado → `401`; teste percorre todas as rotas | ok | `curl`: sem token, `garbage`, assinatura adulterada e token expirado → `401 invalid_token`; `tests/test_route_protection.py` enumera OpenAPI + rotas Starlette e fixa `PUBLIC_PATHS` |
| Refresh válido → par novo; o usado deixa de funcionar | ok | `200` com par novo; reuso → `401`; 5 refresh simultâneos → 1 × `200`, 4 × `401` |
| Refresh expirado, revogado por logout ou inexistente → `401` | ok | revogado e inexistente por `curl`; expirado em `tests/test_auth.py` |
| Logout revoga a sessão no banco, sem afetar outras | ok | logout da sessão A → `204` (repetido → `204`), refresh de A → `401`; refresh da sessão B → `200`; `refresh_tokens` mostra só a linha de A revogada |
| Refresh só como hash; senhas e tokens fora dos logs | ok | `token_hash` com 64 caracteres (sha256), `security.hash_refresh_token`; log do uvicorn sem senhas nem tokens; `tests/test_logging.py` |
| `/health` conforme D1, ADR aceito | ok | público, `200`/`503`; ADR-0014 aceito, ADR-0011 "Substituído por ADR-0014" |
| Perfil: leitura dos seis campos do usuário do token | ok | `GET /profile` → `email`, `name`, `weight_kg`, `height_cm`, `birth_date`, `timezone` |
| Perfil: edição parcial/completa; `null` apaga altura e data; nome e peso não | ok | `PATCH` com `72.35`/`178.5`/`1990-05-01` volta exato; `null` em altura e data → apagados; `{"name": null}` → `422` |
| Perfil: inválidos → `422` com o campo, nada gravado | ok | peso 500 junto com `name: "Novo"` → `422` em `weight_kg` e o nome não mudou; `Mars/Olympus`, `2999-01-01` e `email` → `422` com `loc` no campo |
| Dois usuários: token de um não lê nem altera o outro | ok | `tests/test_profile.py` (isolamento); `get_current_user` carrega só o usuário do `sub` |
| App: login com estado da API; mensagens de erro em português | ok (verificado pelo dono) | handoff, "App no Android físico (Expo Go)", 20/12/2026. O código do app não mudou depois (`8f954b7` é o último commit em `apps/mobile`; os seguintes são só docs) |
| App: reabrir cai direto no perfil | ok (verificado pelo dono) | idem |
| App: renovação transparente; um só refresh com requisições simultâneas (teste JS) | ok (verificado pelo dono) + ok | idem; `authFetch.test.ts` "makes exactly one refresh for concurrent 401s" passa |
| App: refresh inválido → apaga tokens e volta ao login com aviso | ok (verificado pelo dono) + ok | idem; `authFetch.test.ts` "clears the session and reports it once when the refresh is rejected" |
| App: editar e salvar o perfil; inválido mostra erro do campo | ok (verificado pelo dono) | idem |
| App: "Sair" volta ao login, apaga tokens, "voltar" não reabre; funciona com a API fora | ok (verificado pelo dono) | idem |
| App: verificado num Android físico com Expo Go | ok (verificado pelo dono) | handoff, 20/12/2026 |
| Framework de testes do JS local e no CI, cobrindo sessão e `2xx` não-JSON | ok | `make test-js` (40 testes); passo `pnpm test` no `js.yml`, verde no CI; `health.test.ts` "reports a 2xx non-JSON body as an HTTP error, not a network error" |
| `make lint`, `make test`, `make check-client` locais e no CI; `test_migrations` cobre as tabelas novas | ok | repo e clone limpo; CI `success` em `d21e35d`; `test_migrations` checa `users` e `refresh_tokens` no upgrade e no downgrade |
| DoD: ADRs D1 e D3, README, `STATUS.md`, PRD, `handoff.md` | ok (para a etapa de QA) | ADR-0014, 0015 e 0016; README e `CLAUDE.md` atualizados; `STATUS.md` com 001 em `qa` e as duas dívidas do JS removidas; PRD v1.4; handoff em rascunho. Itens de fechamento na seção "Conformidade" |

### Achados

| # | Severidade | Achado | Evidência | Sugestão |
|---|---|---|---|---|
| 1 | importante | **O limite de 5 falhas de login não vale para tentativas concorrentes.** O `login` consulta o limitador (`retry_after`) antes de verificar a senha e só registra a falha depois do Argon2. Enquanto as verificações estão em andamento, todas as requisições da rajada passam pela checagem. Na prática, cada janela de 15 min aceita tantas tentativas quanto couberem em paralelo no threadpool do uvicorn (~40), e não 5. O critério da spec (sequencial) passa, mas o controle do ADR-0014 pode ser contornado. A API vai ficar exposta na internet (PRD 7.2). | `backend/src/gymvol/api/auth.py:93-107`, `backend/src/gymvol/rate_limit.py:34-46`. 20 `POST /auth/login` simultâneos com senha errada → 20 × `401` e só a 21ª → `429` | Tornar "checar + contar" atômico: um método do limitador que, sob o lock, recusa se já houver `max_failures` e senão registra a tentativa como falha pendente; um login certo chama `reset`. Teste com várias threads (ou `concurrent.futures`) contra o limitador garantindo no máximo 5 tentativas avaliadas por janela |
| 2 | menor | **Um refresh que falha com `5xx` aparece no app como "Não foi possível conectar à API".** O `refresh` lança um `Error` genérico para status diferente de `401`, e o `classifyError` classifica qualquer `Error` que não seja `UnexpectedResponseError`/`SyntaxError`/abort como `network`. Com a API no ar e o banco fora, por exemplo, a mensagem aponta para a conexão. A sessão é preservada, que é o comportamento certo. | `apps/mobile/src/session/SessionProvider.tsx:75`, `apps/mobile/src/api/errors.ts` (`classifyError`) | Lançar um erro tipado com o status (ex.: reaproveitar `UnexpectedResponseError` ou um `RefreshFailedError(status)`) e classificá-lo como `http`. Pode virar dívida |

### Conformidade

- **ADRs:**
  - ADR-0014 (substitui o 0011) cumprido: `PUBLIC_PATHS` = `/health`, `/auth/login`, `/auth/refresh`; docs só com `API_DOCS_ENABLED=true` (conferido com `false` → `404`); logout protegido, idempotente e restrito ao próprio usuário; Argon2id; JWT HS256 de 15 min com `algorithms` fixo e claims obrigatórios; refresh opaco de 60 dias, rotacionado com `UPDATE ... RETURNING` atômico e guardado só como sha256. A ressalva é o achado 1.
  - ADR-0003: `weight_kg NOT NULL`, `numeric(5,2)`, fuso padrão `America/Sao_Paulo`, peso não é copiado para lugar nenhum.
  - ADR-0016: `weight_kg`/`height_cm` como `number` no `openapi.json` e na resposta; `72.35` faz a ida e volta exata.
  - ADR-0009: cliente regenerado e `make check-client` limpo; `operation_id` explícito em todas as rotas novas.
  - ADR-0015: Expo Router com `src/app/`, `main: expo-router/entry`, `Stack.Protected`.
  - ADR-0004 e ADR-0002: não se aplicam (sem métricas nem séries). O segundo critério da US-6.4 está registrado no handoff para o slice 006.
  - `CLAUDE.md`: dependências do app no `package.json` com as versões da tabela do plan (o handoff registra o `EXPO_OFFLINE=1`); a nova rota protegida segue o router protegido; não há `include_in_schema=False`.
- **DoD (ADR-0012):** para entrar em QA, ok (`make lint`/`make test` passando, handoff em rascunho, status `qa`). Para o fechamento, falta: o veredito final do QA, a resposta do dev a este relatório, o handoff definitivo (data de conclusão, "Dívidas técnicas criadas", checklist do DoD), o `STATUS.md` de fechamento e o README com o status "concluído".
- **Documentação** (README, `CLAUDE.md`, `STATUS.md`, handoff):
  - README: o passo a passo do clone limpo funcionou como descrito, inclusive o `make create-user` e o aviso do `JWT_SECRET`.
  - `CLAUDE.md`: comandos de teste do JS, `JWT_SECRET` e rotas protegidas por padrão documentados, e corretos.
  - O handoff está desatualizado em dois pontos, para corrigir no fechamento: "PR a abrir com o OK do dono" (o PR #4 já existe) e "CI verde ... pendente do push" (o CI de `d21e35d` passou).
  - O `make set-password` não zera o bloqueio de login em memória: quem errou a senha 5 vezes e a redefiniu ainda espera a janela (ou reinicia a API). É coerente com a spec e o ADR-0014; vale uma linha no README, opcional.

### Resposta do dev

| # | Ação | Commit / justificativa |
|---|---|---|
| 1 | Corrigido. O limitador passou a contar a tentativa como falha, sob o lock, **antes** da verificação da senha (`LoginRateLimiter.begin_attempt`); o login certo zera a contagem (`reset`). Testes novos: `tests/test_rate_limit.py::test_concurrent_attempts_cannot_exceed_the_limit` (20 threads → 5 liberadas) e `tests/test_auth.py::test_concurrent_wrong_passwords_are_limited` (20 logins simultâneos com senha errada → 5 × `401` e 15 × `429`). Conferido que este último falha com o código anterior (20 × `401`). | `66b8523` |
| 2 | Corrigido. A renovação lança `HttpStatusError(status)` num `5xx`, e o `classifyError` o classifica como `http` ("A API em … respondeu algo inesperado."), não mais como `network`. Teste novo em `src/api/__tests__/errors.test.ts`. | `7ac24ef` |

Documentação de fechamento sugerida: o handoff cita o PR #4 e o CI verde da rodada 1, e o README avisa que o `make set-password` não zera o bloqueio de login em memória (commit da documentação a seguir).

## Rodada 2 — 20/12/2026

- **Commit avaliado:** `cf060fc` (branch `slice/001-auth-perfil`, [PR #4](https://github.com/mpinheiro19/gym-vol-tracker/pull/4))
- **Base de comparação:** `origin/main` (`8c592a9`). Mudanças desde a rodada 1: `d21e35d..cf060fc` (`66b8523`, `7ac24ef`, `cf060fc`).
- **Veredito:** aprovado com ressalvas

### Verificações executadas

| Verificação | Comando / método | Resultado |
|---|---|---|
| Lint | `make lint` (repo e clone limpo) | ok nos dois |
| Testes | `make test` (repo e clone limpo) | ok nos dois: 111 no backend, 41 no JS (6 suítes) |
| Contrato | `make check-client` (repo e clone limpo) | ok, sem diff em `packages/api-client/` |
| CI do commit avaliado | `gh api .../commits/cf060fc.../check-runs` (esperado até terminar) | `test` (backend) **success**; `check` (JS) **success** |
| Clone limpo | A seção "Como rodar" do README mudou desde a rodada 1 (uma frase sobre o bloqueio em memória), então o clone foi refeito: `cp .env.example .env`, `cp apps/mobile/.env.example apps/mobile/.env`, `make install`, `make db-up`, `make migrate`, `make create-user`, `make api API_PORT=8001` | ok. Mesma adaptação da rodada 1: `POSTGRES_PORT=5433` (e a porta no `DATABASE_URL`), porque a 5432 é do Postgres do repo. `/health` → `{"status":"ok","database":"ok"}` |
| CLI | `make create-user` (via `script`) e `make set-password EMAIL=QA2.Owner@example.com` | `qa2.owner@example.com`, `$argon2id$`, peso `81,25` → `81.25`, fuso `America/Sao_Paulo`; `set-password` → "all sessions were signed out", 0 de 6 refresh tokens ativos |
| Achado 1 (força bruta concorrente) | 20 `POST /auth/login` simultâneos com senha errada, por `curl`, contra a API do clone | e-mail existente: **5 × `401` e 15 × `429`**; depois, a senha certa → `429` com `retry-after: 892`. E-mail inexistente: também 5 × `401` e 15 × `429` |
| Achado 1, teste de regressão | No clone, `auth.py` e `rate_limit.py` voltados para `d21e35d` e `pytest tests/test_auth.py::test_concurrent_wrong_passwords_are_limited` (depois restaurados) | o teste falha com o código antigo (`assert 20 == 5`) e passa com o novo |
| Limite sequencial (regressão) | API reiniciada; `curl` | 4 erradas + certa → `401 ×4`, `200`; 5 erradas + certa → `401 ×5`, `429` |
| Fluxos da API (regressão) | `curl` contra a API do clone | `expires_in` 900 / `refresh_expires_in` 5184000; `GET /profile` ok; sem token e `garbage` → `401`; `PATCH` com `72.35`/`178.5`/`1990-05-01` volta exato; peso 500 + nome → `422` e nada gravado; 5 refresh simultâneos → 1 × `200`, 4 × `401`; senha errada e e-mail inexistente → mesmo corpo `invalid_credentials`; logout da sessão A → `204`, refresh de A → `401`, refresh de B → `200` |
| Banco indisponível | `DATABASE_URL=postgresql+psycopg://x:x@127.0.0.1:1/x ... uvicorn gymvol.main:app --port 8766` | `/health` → `503 degraded`; `/auth/refresh` → `500`. `/auth/login` com a senha **certa**: `500` × 5 e, na 6ª, **`429` com `retry-after: 900`** (achado 3) |
| Achado 2 (5xx na renovação) | Revisão de `7ac24ef` e `src/api/__tests__/errors.test.ts` | `refresh` lança `HttpStatusError(status)` em status ≠ 200/401; `classifyError` → `http` → "A API em … respondeu algo inesperado."; teste novo passa |
| Bundle Android | `EXPO_OFFLINE=1 pnpm exec expo export --platform android` no clone | ok, sem erros (o código do app mudou em `7ac24ef`) |
| Segredos nos logs | `grep` no log do uvicorn do clone (104 linhas), pelas duas senhas usadas e por um access e um refresh token emitidos | nenhuma ocorrência |
| Revisão de código | diff `d21e35d..cf060fc` | ver os achados |

Todos os processos (APIs nas portas 8001 e 8766) e o Postgres do clone (`gvt-qa2-db-1`, com o volume) foram subidos e derrubados pelo QA. O Postgres do repo (`gym-vol-tracker-db-1`) não foi parado nem recriado.

### Critérios de aceite

Só as linhas que mudam em relação à rodada 1; as demais continuam como lá, reconfirmadas pela regressão acima e pelos testes.

| Critério (spec) | Status | Evidência |
|---|---|---|
| 5 falhas em 15 min → `429` com `Retry-After`, mesmo com a senha certa; sucesso antes zera | ok | sequencial e concorrente (20 simultâneos → 5 avaliados), por `curl` e por `test_rate_limit.py`/`test_auth.py`. A ressalva da rodada 1 foi resolvida. Ver o achado 3 (efeito colateral com o banco fora) |
| App: renovação transparente; um só refresh com requisições simultâneas (teste JS) | ok (verificado pelo dono) + ok | `7ac24ef` mudou só o ramo de status ≠ 200/401 do `refresh` no `SessionProvider`, que não faz parte do que o dono verificou (renovação com sucesso e refresh recusado). Reconfirmado o que é executável: `authFetch.test.ts` passa e o bundle Android é gerado sem erros |
| App: refresh inválido → apaga tokens e volta ao login com aviso | ok (verificado pelo dono) + ok | ramo `401` não mudou; `authFetch.test.ts` passa |
| Demais critérios do app (login, reabrir, perfil, "Sair", Android físico) | ok (verificado pelo dono) | código não mudou desde a verificação, exceto `classifyError`, que só ganhou um caso novo (`HttpStatusError`), lançado apenas pela renovação |
| Framework de testes do JS local e no CI | ok | 41 testes; CI `check` **success** em `cf060fc` |
| `make lint`, `make test`, `make check-client` locais e no CI | ok | repo e clone limpo; CI `success` nos dois jobs em `cf060fc` |
| DoD: ADRs, README, `STATUS.md`, PRD, `handoff.md` | ok (para a etapa de QA) | README com a frase sobre o bloqueio em memória; handoff com o PR #4, o CI da rodada 1 e os dois desvios. Itens de fechamento na seção "Conformidade" |

### Achados

| # | Severidade | Achado | Evidência | Sugestão |
|---|---|---|---|---|
| 1 | — | Rodada 1, achado 1: **resolvido** | ver "Verificações executadas" | — |
| 2 | — | Rodada 1, achado 2: **resolvido** | ver "Verificações executadas" | — |
| 3 | menor | **Um login que falha por erro do servidor (ex.: banco fora) conta como falha de credencial.** Desde `66b8523`, a tentativa é contada antes da verificação e só o sucesso zera a contagem. Se a consulta ao usuário levantar exceção, a tentativa fica contada. Com o banco fora, 5 logins com a senha **certa** → `500`, e o 6º → `429` por 15 min, mesmo depois que o banco volta (o app mostra "Muitas tentativas. Tente de novo em 15 min."). O ADR-0014 fala em "5 falhas de login"; um `500` não é falha de credencial. O impacto é limitado: usuário único, a janela é de 15 min e reiniciar a API desfaz (o README já diz isso). | `backend/src/gymvol/api/auth.py:94-107`, `backend/src/gymvol/rate_limit.py:34-49`. API com `DATABASE_URL` inalcançável na porta 8766: `500 500 500 500 500 429`, `retry-after: 900` | Liberar a tentativa quando o login termina sem veredito sobre a senha: por exemplo, um `try/except` em volta da consulta e da verificação que, numa exceção que não seja o `401`, chama um `limiter.cancel_attempt(email)` (remove o timestamp registrado por esta tentativa) e relança. Teste: dependência de sessão que levanta erro → 6 tentativas → nenhuma `429`. Pode virar dívida |

### Conformidade

- **ADRs:** ADR-0014 cumprido, agora também para tentativas concorrentes. A ressalva é o achado 3 (um `500` conta como falha). O `plan.md` ainda descreve o desenho antigo ("checado antes da senha", falha registrada depois); o desvio está registrado no handoff, como pede o processo. ADR-0003, 0009, 0015 e 0016 sem mudanças desde a rodada 1.
- **DoD (ADR-0012):** para entrar em QA, ok. Para o fechamento, falta: a resposta do dev a esta rodada; o handoff definitivo (data de conclusão, "Dívidas técnicas criadas" — o achado 3, se não for corrigido —, checklist do DoD, e o CI verde citando o commit final em vez do `d21e35d`); o `STATUS.md` de fechamento; o README com o status "concluído".
- **Documentação** (README, `CLAUDE.md`, `STATUS.md`, handoff):
  - README: o passo a passo do clone limpo funcionou como descrito; a frase nova sobre o bloqueio em memória está correta (conferido: reiniciar a API zera, `set-password` não).
  - Handoff: os dois pontos desatualizados da rodada 1 foram corrigidos. Os desvios novos (achados 1 e 2) estão registrados. A linha "Testes: 107 no backend ... e 40 no JS" ficou desatualizada (agora 111 e 41), para corrigir no fechamento.
  - `CLAUDE.md` e `STATUS.md`: sem mudanças nesta rodada; corretos para a etapa de QA.

### Resposta do dev

| # | Ação | Commit / justificativa |
|---|---|---|
| 3 | **Registrado como dívida técnica**, sem mudança de código (pelo CLAUDE.md, não há nova rodada). O critério de parada definido pelo dono para este slice ("aprovado" ou "aprovado com ressalvas não bloqueantes") foi atingido nesta rodada, e o impacto é limitado: usuário único, janela de 15 min, e reiniciar a API desfaz. A correção sugerida (`cancel_attempt` quando o login termina sem veredito sobre a senha, com teste) está descrita na dívida do `STATUS.md` e no handoff. | dívida em `specs/STATUS.md` |
