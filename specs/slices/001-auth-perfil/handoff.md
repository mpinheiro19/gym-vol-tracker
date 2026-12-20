# Handoff — Slice 001 — Auth de usuário único + perfil

- **Concluído em:** 20/12/2026, depois de 2 rodadas de QA ([qa.md](qa.md)), ambas "aprovado com ressalvas" e sem bloqueantes
- **Commits/PR:** [#4](https://github.com/mpinheiro19/gym-vol-tracker/pull/4) (branch `slice/001-auth-perfil`)

## Entregue

- **Backend:**
  - migration `0002` com `users` (campos do ADR-0003, `weight_kg NOT NULL`, e-mail único em minúsculas) e `refresh_tokens` (só o hash sha256, revogável);
  - CLI `gymvol-user` (`make create-user`, `make set-password EMAIL=...`), com a senha lida só por `getpass`, duas vezes, e validação igual à da API;
  - `POST /auth/login`, `POST /auth/refresh` (rotação atômica) e `POST /auth/logout` (protegido, idempotente, só a sessão informada);
  - bloqueio em memória de 5 falhas de login por e-mail em 15 min → `429` com `Retry-After`;
  - rotas protegidas por padrão: `PUBLIC_PATHS = {/health, /auth/login, /auth/refresh}`, mais as docs enquanto `API_DOCS_ENABLED=true` (ADR-0014);
  - `GET`/`PATCH /profile`, com validação compartilhada em `gymvol.profile_rules` e decimais como `number` no JSON (ADR-0016);
  - `JWT_SECRET` obrigatório na subida (≥ 32 caracteres) e `create_app(settings)`.
- **Contrato:** cliente regenerado; `createApiClient(baseUrl, { fetch, middleware })` e os tipos `TokenPair`, `Profile`, `ProfileUpdate`, `ErrorResponse` e `ValidationError`.
- **Mobile:**
  - Expo Router com rotas em `src/app/` e `Stack.Protected` (ADR-0015);
  - sessão no `expo-secure-store` (`src/session/`), com renovação reativa no `401`, uma só por vez (single-flight);
  - telas de login (com estado da API e aviso de sessão expirada) e de perfil (edição, fuso só leitura, "Sair").
- **Testes:** 111 no backend (pytest contra Postgres real) e 41 no JS (Jest, `jest-expo/node`).

## Critérios de aceite

Verificados pelo dev e reverificados pelo QA nas rodadas 1 e 2:

- [x] **Usuário e CLI:** `tests/test_cli.py` (criação com hash Argon2id e e-mail em minúsculas; duplicado e dados inválidos → saída `1` sem gravar). Manual: `gymvol-user create` contra o banco de dev, conferido no `psql` (`$argon2id$`, `dono@example.com`, `72.50`), e a repetição com o mesmo e-mail → saída `1`.
- [x] **Login e tokens:** `tests/test_auth.py`. Manual com `curl`: `expires_in` 900 e `refresh_expires_in` 5184000; refresh `200` e reuso do refresh antigo `401`; 5 senhas erradas → `429` com `retry-after: 900` mesmo com a senha certa.
- [x] **Rotas protegidas:** `tests/test_route_protection.py` enumera as rotas pelo OpenAPI. Conferido que o teste falha ao adicionar uma rota pública fora da lista (mudança temporária, revertida).
- [x] **Logout e sessões:** `tests/test_auth.py` (só a sessão informada; idempotente; não revoga token de outro usuário).
- [x] **Segredos fora dos logs:** `tests/test_logging.py` (com o log SQL do SQLAlchemy em `DEBUG`) e o log do uvicorn da verificação manual, sem senha nem tokens.
- [x] **`/health` (D1):** continua público e está na lista do ADR-0014 (aceito).
- [x] **Perfil (API):** `tests/test_profile.py` (leitura, edição parcial e completa, `null` apaga altura e data, inválidos → `422` com `loc` no campo e nada gravado, isolamento entre dois usuários).
- [x] **Sessão do app contra a API real:** teste Jest temporário (não commitado) com o cliente gerado e o `authFetch` contra a API local: 3 requisições simultâneas com access token inválido → 1 refresh e as 3 com `200`; `PATCH` com `72.35` volta exato; `422` com peso 500; depois do logout, a próxima renovação encerra a sessão (`onSessionExpired` uma vez, tokens apagados).
- [x] **API sem `JWT_SECRET`:** não sobe (`InvalidSettingsError` com a instrução do `openssl rand -hex 32`).
- [x] **Bundle Android:** `expo export --platform android` sem erros depois do Expo Router e depois das telas.
- [x] **App no Android físico (Expo Go): verificado pelo dono em 20/12/2026.** O dono seguiu o roteiro de verificação no aparelho físico (login com o estado da API, erros de credencial, bloqueio e API parada, sessão lembrada ao reabrir, edição do perfil com valores válidos e inválidos, renovação com `ACCESS_TOKEN_TTL_MINUTES=1`, sessão expirada depois do `make set-password`, "Sair" com e sem API, e o "voltar" do Android) e confirmou que tudo funcionou. Antes, precisou rodar `make migrate` (migration `0002`) e acrescentar `JWT_SECRET` ao `.env` do slice 000, como o README descreve.
- [x] **CI verde** com o passo novo `pnpm test`: `backend/test` e `js/check` com `success` no commit `cf060fc`, o último com mudança de código (registrado pelo QA na rodada 2). Os commits seguintes são só de documentação.

## Desvios do plano

- **Enumeração das rotas pelo OpenAPI.** No FastAPI 0.168, o `app.routes` não lista as rotas de routers incluídos (ficam num `_IncludedRouter` privado). O teste de proteção enumera as rotas do documento OpenAPI mais as rotas Starlette do `app.routes` (as docs). Consequência registrada no ADR-0014: não usar `include_in_schema=False` em rotas da API.
- **`tests/` virou pacote** (`tests/__init__.py`), para os testes importarem helpers do `conftest.py` (`login`, `DEFAULT_PASSWORD`, `FakeClock`).
- **`pnpm expo install` precisou de `EXPO_OFFLINE=1`** no ambiente do dev, porque a rede bloqueava `api.expo.dev`. Em modo offline, o Expo usa o `bundledNativeModules.json` local, e as versões instaladas são as mesmas da tabela do plan.
- **`"types": ["jest"]` no `tsconfig.json` do app.** O TypeScript 6 não inclui mais os `@types` automaticamente, e o typecheck não achava `describe`/`expect`.
- **Força bruta com requisições simultâneas (QA rodada 1, achado 1).** O plan checava o limite antes da senha e registrava a falha depois. Com logins simultâneos, todos passavam pela checagem antes de qualquer falha ser registrada. Agora a tentativa é contada como falha, sob o lock, antes da verificação da senha, e o login certo zera a contagem.
- **`5xx` na renovação do token (QA rodada 1, achado 2)** aparecia como erro de conexão. Agora é um `HttpStatusError`, classificado como erro HTTP.
- **`DOMException` nem sempre é subclasse de `Error`** no ambiente do Jest. O `classifyError` checa o `name` do erro, não o `instanceof`.
- **`timeoutSignal` próprio** no `SessionProvider` em vez de `AbortSignal.timeout`, que nem todo runtime do React Native oferece.
- **A documentação do Expo (`docs.expo.dev`) não estava acessível** também para o dev. A configuração do Expo Router seguiu o template oficial e os tipos do `expo-router@58.1.1`; o bundle Android foi gerado sem erros. A validação no Expo Go fica com o dono.

## Dívidas técnicas criadas

- **Um login que falha por erro do servidor conta como tentativa** (QA rodada 2, achado 3). Desde a correção da força bruta concorrente, a tentativa é contada antes da verificação da senha. Se a consulta falhar (ex.: banco fora → `500`), a tentativa fica contada, e 5 delas bloqueiam o login por 15 min, até a janela passar ou a API reiniciar. Correção sugerida: liberar a tentativa (`cancel_attempt`) quando o login termina sem veredito sobre a senha, com um teste em que a sessão do banco levanta erro. Também registrada no `STATUS.md`.

## Para o próximo slice

- **Rotas novas são protegidas por padrão.** Inclua o router no `protected` de `gymvol.api.routing.build_api_router()`. Use `CurrentUser` (de `gymvol.api.deps`) e filtre toda consulta por `user.id`. Sessão do banco: `DbSession`.
- **Fixtures de teste:** `db_engine` (banco migrado e truncado por teste), `db_client`, `user_factory`, `tokens` e `auth_headers`. Ao criar tabelas novas, inclua-as no `TRUNCATE` do `conftest.py`.
- **Decimais** (ex.: `weight_kg` das séries no slice 003): use o padrão de `gymvol.profile_rules` (`_decimal_number`), que mantém `Decimal` no Python e `number` no JSON (ADR-0016).
- **App:** chamadas protegidas usam `useSession().client` (já renova o token). Telas novas são arquivos em `src/app/`, dentro do `Stack.Protected guard={signedIn}` do `_layout.tsx`. Lógica pura fica fora de `src/app/`, com testes em `__tests__/`.
- **US-6.4, segundo critério** ("quando altero o peso, as tonelagens de peso corporal de todas as semanas usam o valor novo"): fica para o **slice 006** (métricas). Por construção (ADR-0003), o peso é lido do perfil na hora do cálculo.
- **`.env` antigo:** quem tem o `.env` do slice 000 precisa acrescentar `JWT_SECRET` (o README explica).
- **Limite de login em memória:** reiniciar a API zera a contagem. Rever no slice 009 se houver mais de uma instância (ADR-0014).

## Checklist do DoD (ADR-0012 + ADR-0013)

- [x] QA aprovado, sem bloqueantes abertos ([qa.md](qa.md)): 2 rodadas, ambas "aprovado com ressalvas"
- [x] Critérios de aceite verificados (os do app, pelo dono num Android físico)
- [x] Testes e lint passando (local + CI)
- [x] `specs/STATUS.md` atualizado
- [x] `README.md` atualizado
- [x] ADRs novos para decisões de arquitetura: 0014 (substitui 0011), 0015 e 0016
- [x] PRD atualizado: v1.4 (US-6.4)
