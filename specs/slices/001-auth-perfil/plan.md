# Plano — Slice 001 — Auth de usuário único + perfil

- **Spec:** [spec.md](spec.md)
- **Aprovação do plano:** aprovado em 20/12/2026, com as decisões P1–P7

## Abordagem

A fatia é montada de trás para frente, como no slice 000: tabelas e migration → regras puras (validação do perfil, hash, tokens) → CLI → rotas de auth → rotas de perfil → contrato → framework de testes do JS → navegação → sessão no app → telas. Cada etapa tem testes antes da seguinte.

### Backend

- **Rotas protegidas por padrão.** O `main.py` monta dois routers:
  - `public_router`: `/health`, `/auth/login` e `/auth/refresh`;
  - `protected_router = APIRouter(dependencies=[Depends(get_current_user)])`: todo o resto (`/auth/logout`, `/profile` e as rotas dos próximos slices).

  Os caminhos públicos ficam numa constante única (`gymvol.api.routing.PUBLIC_PATHS`), citada pelo ADR-0014. Um teste percorre `app.routes` (inclusive as rotas do Starlette, como `/docs`) e falha se uma rota fora dessa lista responder sem token com algo diferente de `401`. Ele também falha se a lista mudar sem o teste mudar junto.
- **Rotas (JSON, não formulário OAuth2), todas com `operation_id`:**

  | Rota | `operation_id` | Auth | Resposta |
  |---|---|---|---|
  | `POST /auth/login` `{email, password}` | `login` | pública | `200 TokenPair` · `401` · `429` + `Retry-After` |
  | `POST /auth/refresh` `{refresh_token}` | `refreshTokens` | pública | `200 TokenPair` · `401` |
  | `POST /auth/logout` `{refresh_token}` | `logout` | access token | `204` (idempotente) · `401` |
  | `GET /profile` | `getProfile` | access token | `200 Profile` · `401` |
  | `PATCH /profile` | `updateProfile` | access token | `200 Profile` · `401` · `422` |

  `TokenPair = {access_token, refresh_token, token_type: "bearer", expires_in, refresh_expires_in}`, com as durações em segundos. Os erros usam o formato padrão do FastAPI (`{"detail": "<código>"}`), com códigos estáveis: `invalid_credentials`, `too_many_attempts` e `invalid_token`. O modelo `ErrorResponse` é declarado em `responses=` para o cliente gerado tipar o corpo.

  Por que JSON e não `OAuth2PasswordRequestForm`: o `openapi-fetch` envia JSON sem configuração extra, e o refresh já precisa de corpo JSON. O custo é perder o botão "Authorize" com senha no `/docs`. O esquema `HTTPBearer` continua permitindo colar um token lá.
- **Tokens.**
  - Access token: JWT HS256 (PyJWT) com `sub` (id do usuário), `iat`, `exp` e `type: "access"`. A decodificação exige esses claims, fixa `algorithms=["HS256"]` e não usa leeway.
  - Refresh token: `secrets.token_urlsafe(32)`, opaco (não é JWT). No banco fica só o `sha256` em hex (`refresh_tokens.token_hash`, único).
  - **Rotação atômica:** um único `UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = :h AND revoked_at IS NULL AND expires_at > now() RETURNING user_id`. Duas requisições concorrentes com o mesmo refresh não conseguem as duas um par novo. Na mesma transação, entra a linha do refresh novo.
  - **Logout:** revoga o refresh informado só se ele pertencer ao usuário do access token. Devolve `204` mesmo se o refresh já estiver revogado ou não existir, para o app poder repetir sem erro. Outras sessões do usuário não mudam.
  - **Limpeza:** no login, as linhas do usuário com `expires_at < now()` são apagadas. Sem isso, a tabela cresce com uma linha revogada a cada rotação (~15 min de uso).
- **Senha.** `argon2-cffi` (`PasswordHasher` com os parâmetros padrão, Argon2id). Para e-mail inexistente, o login verifica a senha contra um hash fixo, para o tempo de resposta não revelar se o e-mail existe. Num login certo, `check_needs_rehash` atualiza o hash se os parâmetros mudarem. A senha aceita no máximo 1024 caracteres, para limitar o custo do hash.
- **Força bruta.** A classe `LoginRateLimiter`, em memória, guarda as falhas por e-mail normalizado, num deque de timestamps com relógio injetável (`time.monotonic` por padrão) e um `threading.Lock`.
  - O limite é checado **antes** da senha: com 5 falhas na janela, a resposta é `429` mesmo com a senha certa.
  - `Retry-After` = segundos (arredondados para cima) até a falha mais antiga sair da janela.
  - Um login certo zera a contagem do e-mail. E-mails inexistentes contam igual, para não revelar quais existem. Chaves sem falhas na janela são podadas a cada chamada.
  - A instância fica em `app.state` e é obtida por `Depends(get_login_limiter)`. Os testes trocam por uma instância nova, com relógio falso.
- **Dependência `get_current_user`.** Usa `HTTPBearer(auto_error=False)`, decodifica o access token e carrega o `User` pela sessão do SQLAlchemy. Header ausente, token malformado, assinatura inválida, token expirado, `type` diferente de `access` ou usuário inexistente → `401` com `WWW-Authenticate: Bearer` e `detail: "invalid_token"`. O tipo `CurrentUser = Annotated[User, Depends(get_current_user)]` é o que os próximos slices usam. As consultas filtram por `current_user.id`.
- **Sessão do banco.** Nova dependência `get_session` em `db.py`, que abre `Session(engine)` a partir de `Depends(get_engine)`. O override de testes do slice 000 continua funcionando.
- **Configuração** (`Settings`):
  - `jwt_secret: SecretStr | None = None`. Não há valor padrão utilizável: a API **falha na subida** (lifespan) com uma mensagem clara se ele faltar ou tiver menos de 32 caracteres.
  - Por que não um campo obrigatório: o `Settings()` é instanciado na importação do app (para a opção de docs), e o `gymvol-export-openapi` do job JS do CI precisa importar o app sem segredo. Regra de implementação: o segredo é sempre lido por `get_settings()` na hora do uso, nunca guardado em variável de módulo.
  - `access_token_ttl_minutes = 15`, `refresh_token_ttl_days = 60`, `login_max_failures = 5`, `login_failure_window_minutes = 15`, `api_docs_enabled = True`.
  - `main.py` passa a ter `create_app(settings)`. Com `api_docs_enabled=False`, `/docs`, `/redoc` e `/openapi.json` não são registrados. O export continua funcionando, porque chama `app.openapi()` direto.
- **Perfil.**
  - Os tipos validados ficam num módulo só (`gymvol/profile_rules.py`), usado pela API e pela CLI:
    - `name`: sem espaços nas pontas, 1–100 caracteres;
    - `weight_kg`: 20–400, até 2 casas;
    - `height_cm`: 50–272, até 1 casa;
    - `birth_date`: de 1900-01-01 até "hoje";
    - `timezone`: precisa estar em `zoneinfo.available_timezones()`.
  - **"Hoje" na data de nascimento** = a data atual em UTC+14, o fuso mais adiantado do mundo. Assim, a validação não depende do usuário e nunca recusa o "hoje" de nenhum fuso. O custo é aceitar, no máximo, o dia seguinte em alguns fusos.
  - `PATCH /profile`: os campos omitidos não mudam. `null` apaga `height_cm` e `birth_date`. `null` em `name`, `weight_kg` ou `timezone` dá `422` com `loc` no campo (via `field_validator`, que roda para `null` explícito). Com `extra="forbid"`, mandar `email` ou um campo desconhecido também dá `422`. A gravação só acontece depois de toda a validação, então nada é gravado parcialmente.
- **Decimais no contrato JSON (premissa da spec, proposta como ADR-0016).** `weight_kg` e `height_cm` são `number` no JSON (entrada e saída) e `Decimal` no Python e no banco (`NUMERIC`). Isso é feito com um tipo anotado: `Decimal` + `Field(ge, le, decimal_places)` + `PlainSerializer(float)` + `WithJsonSchema({"type": "number", ...})`.
  - Tradeoff: o `Decimal` padrão do Pydantic v2 sai como string no JSON (`"72.50"`) e como `number | string` na entrada do OpenAPI, o que obrigaria o app a converter. Com até 2 casas e valores até 400, o `float` do JS representa todos os valores sem ambiguidade de exibição.
  - Um teste do contrato garante `type: number` no `openapi.json`. Outro garante que `72.35` faz a ida e volta exata.
  - O mesmo padrão vale para o `weight_kg` das séries no slice 003.
- **CLI (`gymvol-user`)**, com `argparse` + `getpass` (sem dependência nova) e dois subcomandos:
  - `create`: pergunta e-mail, nome e peso por `input()` quando não vêm por flag (`--email`, `--name`, `--weight-kg` e, opcionais, `--height-cm`, `--birth-date`, `--timezone`). A senha é sempre lida por `getpass`, duas vezes, e nunca vem por argumento. A senha precisa ter 12 caracteres ou mais. O e-mail é normalizado (`strip().lower()`) e validado com `EmailStr` (`email-validator`). O resto usa as mesmas regras do perfil.
  - `set-password --email ...`: redefine a senha (mesmas regras e confirmação) e revoga todos os refresh tokens do usuário. **Incluído porque o custo é trivial** (a spec deixa a escolha para o plan): sem ele, uma senha esquecida exigiria apagar o banco.
  - Códigos de saída: `0` para sucesso, `1` para erro de dados (e-mail duplicado, validação, confirmação diferente, tabela inexistente → "rode `make migrate`") e `2` para uso errado (argparse). Nada é gravado em caso de erro.
  - Para testes, `main(argv, *, engine=None, input_fn=input, getpass_fn=getpass.getpass) -> int`.
  - Alvos do Makefile: `make create-user` e `make set-password EMAIL=...`.
- **Logs.** Nenhum log novo contém corpo de requisição. Tokens trafegam só em header e corpo, nunca na URL, então o access log do uvicorn não os mostra. Um teste com `caplog` em nível `DEBUG` percorre login, refresh, perfil e logout e verifica que nem a senha nem os tokens aparecem nos registros.

### Mobile

- **Navegação: Expo Router (D3, ADR-0015).** `package.json` com `"main": "expo-router/entry"`. O `App.tsx` e o `index.ts` saem. O `app.json` ganha `"scheme": "gymvol"` e o plugin `expo-router`. Rotas:
  - `src/app/_layout.tsx`: `SessionProvider` + `Stack`. Enquanto a sessão carrega do `expo-secure-store`, mostra um `ActivityIndicator`. Depois, `Stack.Protected guard={signedIn}` com `index` (perfil) e `Stack.Protected guard={!signedIn}` com `login`;
  - `src/app/login.tsx`: formulário, estado da API (`/health`) e aviso de sessão expirada;
  - `src/app/index.tsx`: perfil e botão "Sair".

  Com o `Stack.Protected`, as telas protegidas saem do stack quando a sessão acaba. Assim, o "voltar" do Android não reabre o perfil, sem `router.replace` manual.
- **Código puro separado do React**, para ser testável sem módulos nativos:
  - `src/api/errors.ts`:
    - um middleware do `openapi-fetch` que, num `2xx` com corpo que não é JSON (`content-type` sem `json`, exceto `204` ou corpo vazio), lança `UnexpectedResponseError(status)`;
    - `classifyError(err)`: `UnexpectedResponseError` ou `SyntaxError` → `http`; `AbortError` → `timeout`; o resto → `network`. **Isso resolve a dívida do `2xx` não-JSON.**
  - `src/api/messages.ts`: mensagens em português.
    - Login: `401` → "E-mail ou senha incorretos."; `429` → "Muitas tentativas. Tente de novo em N min." (a partir do `Retry-After`); rede → "Não foi possível conectar à API em <url>."
    - Perfil: erros de campo do `422`, mapeados por `loc[-1]` para mensagens fixas por campo (ex.: "Peso deve estar entre 20 e 400 kg").
  - `src/health.ts`: o `toHealthState` sai do hook. O `useHealth.ts` passa a usar o `classifyError`.
  - `src/session/tokenStore.ts`: guarda `{accessToken, refreshToken}` como um único JSON na chave `gymvol.session`, numa só gravação. Recebe a interface de armazenamento por parâmetro (`getItemAsync`, `setItemAsync`, `deleteItemAsync`); em produção, o `expo-secure-store`. JSON corrompido conta como sem sessão.
  - `src/session/authFetch.ts`: `createAuthedFetch({ fetch, store, refresh, onSessionExpired, timeoutMs })` devolve uma função compatível com a opção `fetch` do `openapi-fetch` (`(Request) => Promise<Response>`). Ela:
    - adiciona `Authorization: Bearer`;
    - guarda um `request.clone()` antes do envio, para repetir requisições com corpo;
    - num `401`: se o access token guardado já for outro (outra requisição renovou), só repete. Se não, chama o refresh **single-flight**, numa promessa compartilhada enquanto houver uma em andamento, e repete uma vez com o token novo;
    - se o refresh responder `401`: apaga os tokens, chama `onSessionExpired()` uma vez e devolve o `401` original;
    - se o refresh falhar por rede: **não** apaga a sessão e propaga o erro, para a tela mostrar "sem conexão";
    - aplica um timeout de 10 s por requisição (`AbortController`).

    O refresh usa um cliente sem o wrapper, para não haver recursão. A renovação é só reativa, pelo `401`: o app não confia no `exp` local (risco do relógio do celular, citado na spec).
  - `src/profileForm.ts`: conversões do formulário.
    - Peso e altura aceitam vírgula ou ponto ("72,5" → `72.5`). Texto vazio na altura vira `null`.
    - Data de nascimento em `DD/MM/AAAA` ↔ ISO. Datas impossíveis, como 31/02, são recusadas no app. Vazio vira `null`.
    - O app só valida o formato. As faixas são validadas pela API (ADR-0009).
- **`SessionProvider`** (`src/session/SessionProvider.tsx`): contexto com `status` (`loading | signedIn | signedOut`), `notice` (`expired | null`), `client` (autenticado), `signIn(email, password)` e `signOut()`.
  - Ao abrir, com tokens no secure store, o status vira `signedIn` sem chamada de rede. Se o refresh falhar na primeira requisição, a sessão é descartada.
  - `signOut()` tenta o `POST /auth/logout` (com renovação, se necessário) com timeout curto e, **dando certo ou não**, apaga os tokens e vai para `signedOut`.
- **Sem TanStack Query neste slice.** O perfil é um recurso só, carregado ao abrir a tela e atualizado com a resposta do `PATCH`. Um `useEffect` com estado local basta. O TanStack Query entra quando houver dados derivados para cachear (ADR-0010).
- **Framework de testes do JS (D4): Jest com o preset `jest-expo/node`.**
  - Os testes cobrem só lógica pura e rodam no ambiente Node, que já tem `Request`, `Response` e `fetch`, sem mocks de módulos nativos. O preset `jest-expo` (React Native) fica para quando houver teste de componente.
  - `jest.config.js` em `apps/mobile` e testes em `src/**/__tests__/*.test.ts`.
  - Script `test` no app (`jest --ci`), `pnpm test` na raiz (`pnpm -r --if-present test`), `make test-js`, e um passo novo no `js.yml`.
  - `make test` passa a rodar `test-backend` + `test-js`.

## Versões novas

Verificadas em 20/12/2026 (`npm view`, `bundledNativeModules.json` do `expo@58.1.4` e PyPI). Vale a regra do slice 000: dependências do app só com `pnpm expo install`. Se ele escolher outra versão, vale a dele, registrada no handoff.

| Item | Versão | Onde | Observação |
|---|---|---|---|
| pyjwt | 2.15.1 | `backend/pyproject.toml` | JWT HS256 |
| argon2-cffi | 25.1.0 | idem | hash de senha (ADR-0011) |
| email-validator | 2.4.0 | idem | `EmailStr` na CLI |
| tzdata | 2026.6 | idem | base IANA para o `zoneinfo`, independente do sistema |
| expo-router | ~58.1.1 | `apps/mobile` | peers obrigatórios: `expo-linking`, `expo-constants`, `react-native-screens`, `react-native-safe-area-context` |
| expo-linking | ~58.0.17 | idem | |
| expo-constants | ~58.0.16 | idem | |
| react-native-screens | ~4.31.0 | idem | |
| react-native-safe-area-context | ~5.11.1 | idem | |
| expo-secure-store | ~58.0.4 | idem | incluso no Expo Go |
| jest-expo | ~58.0.17 | `apps/mobile` (dev) | |
| jest | ^30.5.2 | idem | o `jest-expo` aceita 29 ou 30 |
| @types/jest | ^30.0.0 | idem | |
| @react-native/jest-preset | 0.88.2 | idem | peer obrigatório do `jest-expo`. Fixar igual ao `react-native` 0.88.2 (o `expo install` pode não conhecer o pacote) |

## Tarefas

Cada tarefa termina com `make lint` e os testes da área passando, e vira um ou mais commits atômicos.

1. [x] **Abertura:** `STATUS.md` (001 `em andamento`) e status da spec.
2. [ ] **Configuração do backend**
   - Dependências novas no `pyproject.toml` (tabela acima) e `uv.lock`.
   - `Settings` com os campos novos. Validação do `jwt_secret` no lifespan. `create_app(settings)` com a opção de docs.
   - `.env.example` com `JWT_SECRET` de desenvolvimento (comentário: "troque; gere com `openssl rand -hex 32`") e as variáveis opcionais comentadas. `backend.yml` com `JWT_SECRET` de teste no `env`.
   - `conftest.py`: define `JWT_SECRET` de teste e limpa o cache do `get_settings` no início da sessão.
   - Testes: sem segredo ou com segredo curto, a subida falha; com docs desligadas, `/docs` → `404`; o export funciona sem `JWT_SECRET`.
3. [ ] **Modelos e migration**
   - `gymvol/models.py`:
     - `User`: `id` bigint identity, `email` varchar(320) único com `CHECK (email = lower(email))`, `password_hash` text, `name` varchar(100), `weight_kg` numeric(5,2) not null com `CHECK (weight_kg > 0)`, `height_cm` numeric(4,1) null, `birth_date` date null, `timezone` varchar(64) not null com default `America/Sao_Paulo` no servidor, `created_at`/`updated_at` timestamptz;
     - `RefreshToken`: `id` bigint identity, `user_id` FK com `ON DELETE CASCADE` e índice, `token_hash` char(64) único, `created_at`, `expires_at`, `revoked_at` null.
   - As faixas de validação ficam no Pydantic, não em `CHECK`, para poderem mudar sem migration.
   - Importar os modelos no `alembic/env.py` e gerar a migration `0002` por autogenerate, revisada à mão.
   - `conftest.py`: fixture de sessão que aplica `upgrade head` no banco de testes e fixture por teste que faz `TRUNCATE users, refresh_tokens RESTART IDENTITY CASCADE`.
   - `test_migrations`: depois do `upgrade`, as duas tabelas existem. Depois do `downgrade base`, não existem. No fim, volta para `head`, para não quebrar os testes seguintes.
4. [ ] **Regras puras:** `profile_rules.py` (tipos anotados do perfil, `TimezoneName`, `BirthDate`) e `security.py` (hash e verificação de senha, hash fixo para e-mail inexistente, `create_access_token(user_id, now, ttl)`, `decode_access_token`, `new_refresh_token()`, `hash_refresh_token()`). Testes unitários das faixas (limites inclusivos, casas decimais, `72.35` exato) e dos tokens.
5. [ ] **CLI `gymvol-user`** (`create` e `set-password`), `[project.scripts]` e alvos `create-user` e `set-password` no Makefile. Testes com `input_fn` e `getpass_fn` falsos contra o banco de testes. Os cenários estão na seção "Testes".
6. [ ] **Auth:** `LoginRateLimiter`, `get_current_user`/`CurrentUser`, `get_session`, routers público e protegido, e rotas `login`, `refresh` e `logout`. Testes de auth, de proteção de todas as rotas e de logs.
7. [ ] **Perfil:** `GET` e `PATCH /profile`. Testes de perfil e de isolamento entre dois usuários.
8. [ ] **ADRs e contrato**
   - ADR-0014 "Autenticação e rotas públicas da API", que **substitui o ADR-0011**: repete todas as decisões dele e acrescenta a lista de rotas públicas (`/health`, `/auth/login`, `/auth/refresh`, e `/docs`, `/redoc` e `/openapi.json` só enquanto `API_DOCS_ENABLED=true`; a decisão de produção fica para o slice 009), o logout protegido e os parâmetros da proteção contra força bruta. ADR-0011 → "Substituído por ADR-0014".
   - ADR-0016 "Decimais como `number` no contrato JSON".
   - Índice do `specs/adr/README.md`.
   - `make gen-client`. No `packages/api-client/src/index.ts`, `createApiClient(baseUrl, options?)` repassa `fetch` e middlewares, e entram os tipos `TokenPair`, `Profile`, `ProfileUpdate` e `ErrorResponse`.
9. [ ] **Framework de testes do JS**
   - `pnpm expo install jest-expo jest @types/jest -- --save-dev` e `@react-native/jest-preset@0.88.2` (dev) em `apps/mobile`, mais o `jest.config.js` (`preset: 'jest-expo/node'`).
   - Scripts `test` (app e raiz), `make test-js`, `make test` = backend + JS, e passo `pnpm test` no `js.yml`.
   - Mover o `toHealthState` para `src/health.ts`, criar `src/api/errors.ts` e corrigir o `2xx` não-JSON, com testes.
10. [ ] **Expo Router** (ADR-0015 "Navegação no app com Expo Router")
    - `pnpm expo install expo-router expo-linking expo-constants react-native-screens react-native-safe-area-context`, `main`, `scheme` e plugin.
    - `src/app/_layout.tsx` e `src/app/login.tsx`, por enquanto só com o estado da API. Remover `App.tsx` e `index.ts`.
    - Validar cedo: `pnpm exec expo export --platform android` gera o bundle. Se possível, o dono abre no Expo Go nesse ponto, antes da sessão (mitigação do risco da spec).
11. [ ] **Sessão no app**
    - `pnpm expo install expo-secure-store`.
    - `tokenStore.ts`, `authFetch.ts`, `messages.ts` e `SessionProvider.tsx`, com o `Stack.Protected` no layout.
    - Tela de login completa: formulário, estado da API, erros e aviso de sessão expirada.
    - Testes do `tokenStore`, do `authFetch` e das mensagens.
12. [ ] **Tela de perfil:** `profileForm.ts`, com testes, e `src/app/index.tsx`, com os campos, o fuso só para leitura, "Salvar", erros por campo e "Sair".
13. [ ] **PRD (D2):** reescrever o primeiro critério da US-6.4 ("O peso é obrigatório desde a criação do usuário, pela CLI; o perfil nunca fica sem peso.") e adicionar a linha v1.4 no histórico de revisões.
14. [ ] **Fechamento antes do QA**
    - README: status; `JWT_SECRET` no `.env`, com aviso para quem já tem `.env` do slice 000; `make create-user` e `make set-password`; login no app; `make test-js`; tabela de comandos; estrutura com `src/app/`.
    - `CLAUDE.md`, seção "Comandos": testes do JS e um teste JS isolado (`pnpm --filter mobile test -- src/session/__tests__/authFetch.test.ts`).
    - Rascunho do `handoff.md`, incluindo que o critério "recalcular tonelagens quando o peso muda" fica para o slice 006. `STATUS.md` (001 em `qa` e dívidas do JS removidas) e critérios marcados na spec.
    - `make lint`, `make test` e `make check-client` locais. Push e PR (com o OK do dono) para o CI rodar antes do QA.

## Arquivos afetados

Novos:
- `backend/src/gymvol/{models,security,profile_rules,rate_limit,cli}.py`
- `backend/src/gymvol/api/{routing,deps,auth,profile,errors}.py`
- `backend/alembic/versions/2026_12_20_0002_users_and_refresh_tokens.py` (a data segue o `file_template`)
- `backend/tests/{test_settings,test_security,test_profile_rules,test_cli,test_auth,test_route_protection,test_profile,test_logging}.py`
- `apps/mobile/jest.config.js`
- `apps/mobile/src/app/{_layout,login,index}.tsx`
- `apps/mobile/src/{health,profileForm}.ts`, `apps/mobile/src/api/{errors,messages}.ts`, `apps/mobile/src/session/{tokenStore,authFetch}.ts`, `apps/mobile/src/session/SessionProvider.tsx`
- `apps/mobile/src/**/__tests__/*.test.ts`
- `specs/adr/0014-autenticacao-e-rotas-publicas.md`, `specs/adr/0015-navegacao-no-app-com-expo-router.md`, `specs/adr/0016-decimais-como-number-no-contrato.md`
- `specs/slices/001-auth-perfil/handoff.md`

Alterados:
- `backend/pyproject.toml`, `backend/uv.lock`, `backend/src/gymvol/{config,db,main}.py`, `backend/alembic/env.py`, `backend/tests/{conftest,test_migrations,test_openapi_export,test_health}.py`
- `packages/api-client/{openapi.json,src/schema.d.ts,src/index.ts}`
- `apps/mobile/{package.json,app.json}`, `apps/mobile/src/useHealth.ts`, `package.json` da raiz, `pnpm-lock.yaml`
- `Makefile`, `.env.example`, `.github/workflows/backend.yml`, `.github/workflows/js.yml`
- `README.md`, `CLAUDE.md`, `specs/STATUS.md`, `specs/adr/README.md`, `specs/adr/0011-autenticacao-usuario-unico.md` (só a linha de status), `specs/prd/prd_workout_volume_tracker.md`, `specs/slices/001-auth-perfil/spec.md`

Removidos:
- `apps/mobile/App.tsx`, `apps/mobile/index.ts`

## Testes

**Backend (pytest contra o Postgres real; `make test-backend`):**
- `test_settings`: subida sem `JWT_SECRET` ou com menos de 32 caracteres falha com mensagem clara; `API_DOCS_ENABLED=false` → `/docs`, `/redoc` e `/openapi.json` dão `404`.
- `test_migrations`: `upgrade head` cria `users` e `refresh_tokens`; `downgrade base` remove as duas.
- `test_profile_rules` / `test_security`:
  - faixas de cada campo com limites inclusivos;
  - casas decimais;
  - fuso inexistente e `localtime`;
  - data futura;
  - hash Argon2id (`$argon2id$`) e verificação;
  - JWT com `exp - iat == 900`, assinatura trocada, `type` errado e expirado (criado com `now` no passado).
- `test_cli`:
  - `create` com dados válidos grava o hash Argon2 (nunca a senha) e o e-mail em minúsculas;
  - e-mail duplicado (com outra caixa), peso fora da faixa, senha com menos de 12 caracteres e confirmação diferente → saída `1`, mensagem clara e contagem de usuários inalterada;
  - `set-password` troca o hash e revoga os refresh tokens.
- `test_auth`:
  - login certo → `200`, durações de ~15 min e ~60 dias (`expires_in` e `expires_at` da linha no banco), e `token_hash` = sha256 do token, diferente do token;
  - senha errada e e-mail inexistente → `401` com corpos idênticos;
  - 5 falhas → `429` com `Retry-After`, mesmo com a senha certa; avançar o relógio falso além da janela → `200`; 4 falhas + sucesso → contagem zerada;
  - refresh → par novo, e o antigo dá `401`;
  - refresh expirado (linha inserida com `expires_at` no passado), revogado por logout ou inexistente → `401`;
  - duas sessões, logout de uma → o refresh da outra continua válido, e a linha da primeira tem `revoked_at`;
  - logout sem access token → `401`.
- `test_route_protection`:
  - para cada rota e método em `app.routes` fora de `PUBLIC_PATHS`, sem token → `401`;
  - em `/profile`, token malformado, assinatura inválida e expirado → `401`;
  - `PUBLIC_PATHS` é exatamente o conjunto esperado.
- `test_profile`:
  - `GET` devolve os seis campos;
  - `PATCH` parcial e completo;
  - `null` em altura e data apaga;
  - `null` em nome, peso ou fuso → `422`;
  - tabela de inválidos (peso 19,99 e 400,01, 3 casas, nome vazio ou só espaços, data futura, fuso `Mars/Olympus`, campo `email`) → `422` com `loc` no campo e o banco inalterado;
  - `weight_kg` sai como `number`;
  - dois usuários: o token de A lê e altera só o perfil de A.
- `test_logging`: com `caplog` em `DEBUG`, o fluxo completo não registra a senha nem os tokens.
- `test_openapi_export`: funciona sem `JWT_SECRET`; tem os `operationId` novos; `weight_kg` e `height_cm` têm `type: number`.

**JS (Jest com `jest-expo/node`; `make test-js` ou `pnpm test`):**
- `authFetch`:
  - adiciona o Bearer;
  - `401` → um refresh → repete com o token novo e persiste o par novo;
  - **3 requisições simultâneas com `401` → exatamente 1 chamada de refresh**, e as 3 são repetidas com o token novo;
  - uma requisição que volta `401` depois que outra já renovou não renova de novo;
  - refresh `401` → store limpo e `onSessionExpired` chamado uma vez;
  - refresh com erro de rede → store intacto e erro propagado;
  - `POST` repetido mantém o corpo;
  - timeout aborta.
- `errors`/`health`:
  - `200` com `text/html` → `http`, não `network` (**dívida do slice 000**);
  - JSON malformado → `http`;
  - falha de `fetch` → `network`;
  - `503` com `HealthResponse` → `degraded`.
- `messages`: `401`, `429` com `Retry-After` de 600 → "10 min", rede e mapeamento de `422` por campo.
- `tokenStore`: salva e lê, limpa, e JSON corrompido → sem sessão.
- `profileForm`: vírgula e ponto, vazio → `null`, `31/02/1990` inválido, ida e volta ISO.

**Tudo:** `make lint && make test && make check-client`.

## Verificação manual

Pré-requisitos: `JWT_SECRET` no `.env`, `make db-up`, `make migrate` e `make api`.

1. `make create-user`: informar e-mail com maiúsculas, nome, peso e senha (duas vezes). Conferir no `psql` que o `password_hash` começa com `$argon2id$` e que o e-mail está em minúsculas. Repetir com o mesmo e-mail → erro e saída diferente de zero (`echo $?`).
2. `curl` no `POST /auth/login` → par de tokens. Errar a senha 5 vezes → `429` com `Retry-After`. Refresh → par novo, e repetir o refresh antigo → `401`. `GET /profile` sem token → `401`, e com token → perfil. Acompanhar o terminal da API: nenhum token ou senha nos logs.
3. App (Expo Go, celular físico, `apps/mobile/.env` com o IP da LAN):
   - a tela de login mostra o estado da API. Com senha errada → "E-mail ou senha incorretos.". Depois de 5 erros → mensagem de bloqueio. Com a API parada → mensagem de conexão, sem crash;
   - login certo → perfil. Fechar o app de vez e reabrir → perfil direto;
   - editar nome, peso (com vírgula), altura e data, e salvar → valores salvos. Reabrir → continuam. Peso 500 → erro no campo, e o valor antigo continua no servidor;
   - renovação: subir a API com `ACCESS_TOKEN_TTL_MINUTES=1`, esperar 1 min e salvar o perfil → funciona sem pedir login;
   - sessão expirada: com o app aberto, rodar `make set-password` (que revoga os refresh tokens) e esperar o access token expirar (TTL de 1 min) → o app volta ao login com o aviso;
   - "Sair" → login. O "voltar" do Android não reabre o perfil. Com a API parada, "Sair" também volta ao login, e reabrir o app pede login.
4. PR aberto: `backend/test` e `js/check` verdes, com o passo `pnpm test`.

## Riscos e mitigação

- **Expo Router num app existente** (risco da spec): a migração é uma tarefa separada (10), com `expo export --platform android` logo em seguida e, se o dono puder, um teste no Expo Go antes da tela de sessão. A documentação versionada do Expo (`docs.expo.dev`) não estava acessível do ambiente do plan. A configuração acima foi conferida no template oficial `expo-template-default@58.0.40` (`main: expo-router/entry`, `src/app/`, plugin `expo-router`, `scheme`) e nos tipos do `expo-router@58.1.1` (`Stack.Protected` com `guard`). O dev deve conferir na documentação do SDK 58, como pede o `AGENTS.md`.
- **Jest com pnpm estrito:** o `jest-expo` exige o peer `@react-native/jest-preset`, instalado explicitamente na versão do `react-native`. O preset `node` evita os mocks nativos. Se o babel não resolver a configuração sem um `babel.config.js`, adicionar um com `babel-preset-expo` (instalado com `expo install`), registrado no handoff.
- **Corrida no refresh rotacionado:** single-flight no cliente, com teste de 3 requisições simultâneas, e `UPDATE ... RETURNING` atômico no servidor.
- **`.env` do dono sem `JWT_SECRET`:** a API não sobe, com uma mensagem que diz o que fazer. O README e o handoff avisam. O comando de QA do `CLAUDE.md` (segunda API com banco inalcançável) continua funcionando, porque o segredo vem do `.env`.
- **Estado do limitador em memória:** reiniciar a API zera a contagem (premissa aceita na spec), e o limitador vale para uma instância só. Isso é registrado no ADR-0014, para ser revisto no slice 009, se a infra tiver mais de uma instância.
- **Testes compartilhando estado:** o limitador é trocado por teste, as tabelas são truncadas por teste e o `test_migrations` termina em `head`.
- **Custo do Argon2 na suíte:** cada hash leva dezenas de milissegundos. Os testes criam poucos usuários (fixture `user_factory`). Se a suíte passar de ~30 s, avaliar parâmetros reduzidos só nos testes.
- **Decimais:** a decisão está no ADR-0016 e é coberta pelo teste do contrato e pela ida e volta do `72.35`.
- **Segredo do JWT em commit:** o `.env` já é ignorado, e o valor do `.env.example` é só de desenvolvimento.
- **Push e PR são ações externas:** só com o OK do dono (como no slice 000).

## Decisões deste plano que precisam do OK do dono

Os itens abaixo detalham premissas da spec. A aprovação do plano aprova todos, e a P1 vira o ADR-0016.

- **P1 — Decimais como `number` no JSON**, e `Decimal` no Python e no banco (ADR-0016; vale também para o slice 003).
- **P2 — `gymvol-user set-password` incluído**, porque o custo é trivial e evita apagar o banco se a senha for esquecida.
- **P3 — Rotas JSON** (`/auth/login`, `/auth/refresh`, `/auth/logout`, `GET`/`PATCH /profile`), não o formulário OAuth2.
- **P4 — Altura com até 1 casa decimal**, porque a spec só fixa as casas do peso. "Hoje" na data de nascimento é a data em UTC+14.
- **P5 — `make test` passa a rodar backend + JS**, com `make test-backend` e `make test-js` separados.
- **P6 — Sem TanStack Query neste slice.**
- **P7 — Jest só com lógica pura (`jest-expo/node`)**, sem testes de componente.
