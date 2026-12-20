# ADR-0014 — Autenticação e rotas públicas da API

- **Status:** Aceito
- **Data:** 2026-12-20
- **Substitui:** [ADR-0011](0011-autenticacao-usuario-unico.md). As decisões do 0011 estão repetidas abaixo, para este ADR bastar sozinho, e foram acrescentadas as exceções de rotas públicas e os detalhes definidos no slice 001.

## Contexto

O ADR-0011 diz que todas as rotas, exceto login e refresh, exigem token. Desde o slice 000, porém, o `/health` é público, e o FastAPI também serve `/docs`, `/redoc` e `/openapi.json` sem auth. O slice 001, que implementa a autenticação, precisava resolver essa contradição (decisão D1 da [spec](../slices/001-auth-perfil/spec.md), aprovada pelo dono).

## Decisão

**Mantidas do ADR-0011:**
- Login com e-mail + senha, com a senha guardada como hash Argon2 (Argon2id, parâmetros padrão do `argon2-cffi`).
- Sem endpoint de cadastro. O usuário é criado por um comando de CLI do backend (`make create-user`). Há também um comando para redefinir a senha (`make set-password`), que encerra todas as sessões.
- Tokens:
  - JWT de acesso de curta duração (15 min, HS256, segredo em `JWT_SECRET`, obrigatório para a API subir);
  - refresh token opaco de longa duração (60 dias), rotacionado a cada uso e revogável no banco, onde fica só o hash sha256.
- No mobile, os tokens ficam no `expo-secure-store`.
- Todas as consultas filtram pelo `user_id` do token.

**Rotas públicas (o que muda):**
- A API exige token de acesso em todas as rotas, **exceto**:
  - `POST /auth/login` e `POST /auth/refresh`, como no ADR-0011;
  - `GET /health`. Ele não expõe dados do usuário (só `ok`/`degraded`), serve ao health check da infra (SPIKE-01) e permite ao app diagnosticar a conexão antes do login;
  - `/docs`, `/redoc` e `/openapi.json`, **só enquanto `API_DOCS_ENABLED=true`** (o padrão em desenvolvimento). Com `false`, essas rotas não existem. Se ficam ligadas em produção é decisão do slice 009.
- A lista fica numa constante única (`gymvol.api.routing.PUBLIC_PATHS`). Toda rota nova entra no router protegido por padrão. Um teste percorre todas as rotas do documento OpenAPI e falha se uma rota fora da lista responder sem token.
- Como esse teste enumera as rotas pelo OpenAPI, **não se usa `include_in_schema=False`** em rotas da API.
- O logout (`POST /auth/logout`) é protegido: exige o token de acesso e só revoga refresh tokens do próprio usuário. Ele é idempotente e não afeta outras sessões.

**Proteção contra força bruta** (consequência do ADR-0011):
- Depois de 5 falhas de login para o mesmo e-mail (normalizado) em 15 minutos, o login responde `429` com `Retry-After`, mesmo com a senha certa, até a falha mais antiga sair da janela. Um login certo zera a contagem. E-mails inexistentes contam igual, e o corpo do `401` é o mesmo para e-mail inexistente e senha errada.
- Os limites são configuráveis (`LOGIN_MAX_FAILURES`, `LOGIN_FAILURE_WINDOW_MINUTES`).
- A contagem fica **em memória do processo**: reiniciar a API zera a contagem, e ela vale para uma instância só. Rever no slice 009 se a infra tiver mais de uma instância.

## Alternativas consideradas

- **Proteger também o `/health`:** o app só mostraria o estado da API depois do login, e a infra precisaria de um token para o health check.
- **Desligar as docs sempre:** atrapalha o desenvolvimento, e o contrato já é público no repositório (`packages/api-client/openapi.json`).
- **Limite de login persistido no banco ou no Redis:** sobrevive a reinícios e a várias instâncias, mas é infraestrutura a mais para um usuário só, antes da decisão do SPIKE-01.
- **Formulário OAuth2 (`OAuth2PasswordRequestForm`) no login:** daria o botão "Authorize" com senha no `/docs`, mas o app enviaria um formato diferente do resto da API. O login e o refresh usam JSON.

## Consequências

- Uma rota pública nova exige mudar `PUBLIC_PATHS`, o teste que fixa essa lista e um ADR novo que substitui este.
- O ambiente local precisa de `JWT_SECRET` no `.env`.
- O segredo de produção e a política das docs em produção ficam para o slice 009.
