# ADR-0011 — Autenticação para usuário único

- **Status:** Substituído por [ADR-0014](0014-autenticacao-e-rotas-publicas.md)
- **Data:** 2026-12-20

## Contexto

O MVP tem um usuário só (o dono), mas a API fica exposta na internet e guarda dados pessoais. A estratégia de auth estava em aberto no draft. O modelo de dados já tem `user_id` em todas as tabelas, então é possível ter multiusuário no futuro.

## Decisão

- **Login com e-mail + senha**, com a senha guardada como hash Argon2.
- **Sem endpoint de cadastro.** O usuário é criado por um comando de CLI do backend.
- **Tokens:**
  - JWT de acesso de curta duração (cerca de 15 min);
  - refresh token de longa duração (cerca de 60 dias), rotacionado a cada uso e revogável no banco.
- **No mobile:** os tokens ficam no `expo-secure-store`.
- Todas as rotas, exceto login e refresh, exigem o token. Todas as consultas filtram pelo `user_id` do token.

## Alternativas consideradas

- **Token estático de longa duração:** é o mais simples, mas não tem rotação nem revogação, e um vazamento dá acesso permanente.
- **OAuth Google:** é cômodo, mas depende de domínio, console do Google e da decisão de infra (SPIKE-01). Pode ser adicionado depois sem trocar o modelo.
- **Auth gerenciada** (Supabase Auth, Clerk): cria dependência de fornecedor antes da decisão de infra.

## Consequências

- O caminho para multiusuário é abrir o cadastro e fazer uma revisão de segurança, sem mudar o esquema.
- Exige proteção básica contra força bruta no login, como rate limit ou atraso progressivo.
