# Slice 001 — Auth de usuário único + perfil

- **Status:** concluído
- **Aprovação da spec:** aprovada em 20/12/2026, com as recomendações das decisões D1–D4
- **Histórias do PRD:** US-6.1, US-6.4 (RF-F1, RF-F2; requisito de segurança da seção 7.2)
- **Depende de:** slice 000; ADR-0003, ADR-0008, ADR-0009, ADR-0010, ADR-0011, ADR-0012, ADR-0013

## Objetivo

Só o dono acessa a API: o usuário é criado por CLI, faz login no app Android com e-mail e senha, e a sessão se mantém com tokens rotacionados guardados no `expo-secure-store` (ADR-0011). Logado, o dono vê e edita o próprio perfil (nome, peso, altura, data de nascimento), que fica gravado no Postgres e é a fonte do peso corporal usado pelas métricas futuras (ADR-0003).

## Contexto herdado

Do `specs/STATUS.md` e do [handoff do slice 000](../000-walking-skeleton/handoff.md):

- **`/health` é público, e o ADR-0011 exige token em todas as rotas exceto login e refresh.** O handoff manda decidir isso neste slice por um novo ADR. Ver a decisão D1 abaixo.
- **Navegação no app ainda não decidida.** A decisão está pendente para o "primeiro slice com mais de uma tela", e este slice tem pelo menos login e perfil. O `apps/mobile/AGENTS.md` recomenda Expo Router (`src/app/`). Ver a decisão D3.
- **Dívida: o JS não tem framework de testes**, a adicionar "no primeiro slice com lógica de cliente relevante (até o 004)". A renovação de sessão (refresh rotacionado, requisições concorrentes) é lógica de cliente relevante e sensível. Ver a decisão D4.
- **Dívida: um `2xx` com corpo não-JSON vira erro de rede no app** (`useHealth.ts`), a corrigir junto com o framework de testes do JS. Entra com a D4.
- **Dívida: `openapi-typescript` com `typescript@6` fora do peer declarado.** Não afeta este slice; continua em aberto.
- **Banco de testes:** usar as fixtures `test_engine` / `db_client` do `conftest.py`. Endpoints com banco recebem a engine por `Depends(get_engine)`.
- **Migrations:** modelos herdam de `gymvol.db.Base` e são importados no `alembic/env.py`. Este slice cria as primeiras tabelas de domínio; o `test_migrations` (upgrade/downgrade) precisa continuar passando.
- **Contrato:** `make gen-client` e commit de `packages/api-client/` a cada mudança de rota ou schema; `operation_id` explícito nas rotas.
- **Mobile:** dependências com `pnpm expo install` dentro de `apps/mobile`. O dono testa num celular físico com **Expo Go** (sem emulador), então as bibliotecas usadas precisam funcionar no Expo Go (o `expo-secure-store` e o Expo Router funcionam). O TanStack Query ainda não existe no projeto.
- **CI:** `astral-sh/setup-uv` com versão completa fixada. Novas variáveis de ambiente obrigatórias (ex.: segredo do JWT) precisam entrar no `backend.yml`.

## Escopo

**Backend**
- Migration com a tabela `users` (campos do ADR-0003 e da seção 10 do PRD: `id`, `email` único, `password_hash`, `name`, `weight_kg`, `height_cm`, `birth_date`, `timezone` com padrão `America/Sao_Paulo`) e uma tabela de refresh tokens (revogáveis, ligados ao `user_id`).
- Hash de senha com Argon2 (ADR-0011).
- **Comando de CLI para criar o usuário** (não há endpoint de cadastro), exposto também como alvo do `Makefile`. A senha é lida por prompt, nunca por argumento de linha de comando.
- **Login** com e-mail e senha → JWT de acesso (~15 min) + refresh token (~60 dias).
- **Refresh** com rotação: cada uso devolve um par novo e invalida o refresh usado.
- **Logout**: revoga o refresh token da sessão.
- **Proteção contra força bruta no login** (consequência do ADR-0011).
- **Dependência de autenticação** reutilizável pelas rotas dos próximos slices, que entrega o usuário do token. Todas as consultas filtram pelo `user_id` do token.
- **Perfil**: ler e editar o perfil do usuário logado, com validação no backend.
- Configuração do segredo e da duração dos tokens por variáveis de ambiente, com `.env.example` e CI atualizados.
- Cliente TS regenerado.

**Mobile**
- Navegação entre telas (D3).
- Tela de login, com mensagens legíveis para credencial inválida, bloqueio por excesso de tentativas e API inalcançável.
- Sessão persistida no `expo-secure-store`: reabrir o app não pede login enquanto o refresh for válido.
- Renovação automática do token de acesso, com uma única renovação em andamento mesmo com várias requisições simultâneas.
- Volta para o login, com aviso, quando a sessão não puder ser renovada.
- Tela de perfil: visualizar e editar nome, peso, altura e data de nascimento; mostrar o fuso (somente leitura).
- Botão de sair.
- O estado da API (`/health`) continua visível no app (ex.: na tela de login), para diagnosticar conexão.
- Framework de testes do JS, com testes da lógica de sessão e da correção da dívida do `2xx` não-JSON (D4).

**Documentação**
- ADRs novos das decisões D1 e D3 (e D2, se o dono escolher mudar o ADR-0003 em vez do PRD).
- README: criação do usuário, novas variáveis de ambiente, comando de testes do JS, fluxo de login no app, estrutura atualizada.
- PRD atualizado se a D2 mudar o critério da US-6.4.

## Fora de escopo

- Cadastro pela API ou pelo app, multiusuário, OAuth (ADR-0011).
- Troca e recuperação de senha pelo app ou pela API. Ver a premissa sobre a CLI.
- Edição de e-mail.
- Edição do fuso horário no app (a API aceita; o app só mostra). Um seletor de fusos IANA não se paga com um usuário só.
- Histórico de pesagens e medidas corporais (RF-F3, ADR-0003 "evolução prevista").
- **Recalcular tonelagens quando o peso muda** (segundo critério da US-6.4, RF-F2): ainda não há séries nem métricas. Por construção (ADR-0003), o peso é lido na hora do cálculo e não copiado para as séries. A verificação desse critério fica para o slice 006 (métricas), e o handoff deste slice deve registrar isso.
- HTTPS, deploy e segredos de produção (SPIKE-01, slice 009). Localmente a API continua em HTTP.
- Detecção de reuso de refresh token com revogação da "família" inteira. Aqui, um refresh já usado só é recusado.
- TanStack Query (só se o plan justificar; o perfil é um único recurso).
- Polimento visual: UI funcional com componentes padrão (PRD, seção 14).

## Critérios de aceite

**Usuário e CLI**
- [x] Dado um banco migrado sem usuários, quando rodo o comando de criação do usuário (via `make`) informando e-mail, nome, peso e a senha no prompt (com confirmação), então o usuário é criado com a senha em hash Argon2 (nunca em texto) e o e-mail normalizado em minúsculas.
- [x] Quando rodo o comando de novo com um e-mail já existente, ou com dados inválidos (peso fora da faixa, senha curta, confirmação diferente), então ele termina com código diferente de zero e mensagem clara, sem criar nem alterar usuário.

**Login, tokens e sessão (API)**
- [x] Dado o usuário criado, quando faço login com as credenciais certas, então recebo `200` com um token de acesso (expira em ~15 min) e um refresh token (expira em ~60 dias).
- [x] Quando faço login com senha errada ou e-mail inexistente, então recebo `401` com o **mesmo** corpo nos dois casos (sem revelar se o e-mail existe).
- [x] Dadas 5 falhas de login seguidas para o mesmo e-mail em 15 minutos, quando tento de novo, mesmo com a senha certa, então recebo `429` com `Retry-After`, até a janela passar. Um login bem-sucedido antes do limite zera a contagem.
- [x] Quando chamo qualquer rota protegida sem token, com token malformado, com assinatura inválida ou com token expirado, então recebo `401`. Um teste percorre **todas** as rotas registradas no app e falha se alguma rota fora da lista de rotas públicas (D1) aceitar requisição sem token.
- [x] Quando uso um refresh token válido, então recebo um par novo, e o refresh usado deixa de funcionar (`401` se reutilizado).
- [x] Quando uso um refresh token expirado, revogado por logout ou inexistente, então recebo `401`.
- [x] Quando faço logout, então o refresh token da sessão é revogado no banco, e outras sessões do mesmo usuário (se houver) não são afetadas.
- [x] O refresh token é guardado no banco só como hash, e nem senhas nem tokens aparecem em logs (verificado por revisão de código e pelos logs da API durante o QA).
- [x] O `/health` se comporta como decidido na D1, e o ADR correspondente está aceito.

**Perfil (API)**
- [x] Dado um token válido, quando leio o perfil, então recebo nome, e-mail, peso, altura, data de nascimento e fuso do usuário do token.
- [x] Quando edito o perfil com valores válidos (parcial ou completo), então os valores são gravados e devolvidos. Altura e data de nascimento podem ser apagadas (`null`); nome e peso não.
- [x] Quando edito com valores inválidos (peso fora da faixa, nome vazio, data de nascimento futura, fuso que não é IANA), então recebo `422` indicando o campo, e nada é gravado.
- [x] Dados dois usuários no banco de testes, o token de um nunca lê nem altera o perfil do outro.

**App (Android)**
- [x] Dado o app aberto sem sessão, então aparece a tela de login com o estado da API. Com credenciais certas, vou para a tela de perfil. Com credenciais erradas, com bloqueio (`429`) ou com a API parada, vejo uma mensagem legível em português, sem crash.
- [x] Dado que fiz login, quando fecho e reabro o app, então caio direto no perfil, sem novo login.
- [x] Dado um token de acesso expirado e um refresh válido, quando o app faz uma requisição, então o token é renovado sem eu perceber. Com várias requisições simultâneas, só um refresh é feito (coberto por teste automatizado do JS).
- [x] Dado um refresh inválido (expirado ou revogado), então o app apaga os tokens e volta ao login com o aviso "sessão expirada" (ou equivalente).
- [x] Quando edito nome, peso, altura ou data de nascimento e salvo, então vejo os valores salvos, e eles continuam lá depois de reabrir o app. Um valor inválido mostra o erro do campo e não é salvo.
- [x] Quando toco em "Sair", então volto ao login, os tokens somem do `expo-secure-store` e o botão "voltar" do Android não reabre o perfil. Se a API estiver fora, o logout local acontece mesmo assim.
- [x] Os itens acima foram verificados pelo dono num aparelho Android físico com Expo Go (verificado pelo dono em 20/12/2026; ver o handoff).

**Qualidade e processo**
- [x] O framework de testes do JS roda localmente por um comando documentado e no CI, cobrindo a lógica de sessão e o caso do `2xx` com corpo não-JSON (que passa a ser tratado como erro HTTP, não de rede).
- [x] `make lint`, `make test` e `make check-client` passam localmente e no CI; o `test_migrations` cobre as novas tabelas (upgrade e downgrade).
- [x] DoD do ADR-0012/0013: ADRs das decisões D1 e D3, README, `STATUS.md` (dívidas resolvidas removidas), PRD (se a D2 mudar a US-6.4) e `handoff.md`.

## Decisões e premissas do slice

### Decisões que precisam do dono na aprovação desta spec

> **Resolvidas em 20/12/2026:** o dono aprovou a recomendação de cada uma (D1, D2, D3 e D4).

- **D1 — `/health` e rotas públicas.** O ADR-0011 (Aceito) diz que todas as rotas, exceto login e refresh, exigem token. Mudar isso exige um ADR novo que **substitui** o 0011, repetindo as decisões dele e acrescentando as exceções.
  - **Recomendação:** o `/health` continua público. Ele não expõe dados do usuário (só `ok`/`degraded`), serve para health check da infra (SPIKE-01) e permite ao app diagnosticar a conexão antes do login.
  - A mesma lista de rotas públicas precisa dizer o que acontece com `/docs`, `/redoc` e `/openapi.json`, que o FastAPI expõe por padrão e o ADR-0011 também não prevê. **Recomendação:** públicas em desenvolvimento, com uma configuração para desligá-las; a decisão de produção fica para o slice 009.
  - Alternativa: proteger o `/health`. Custo: o app só mostra o estado da API depois do login, e a infra precisa de um token para o health check.
- **D2 — Peso obrigatório × "sem peso no perfil" (US-6.4).** O ADR-0003 e o RF-F1 dizem que o peso é **obrigatório**; o critério da US-6.4 diz "sem peso no perfil, o app pede o peso antes do primeiro registro de um exercício de peso corporal", o que supõe um perfil sem peso.
  - **Recomendação:** a CLI exige nome e peso na criação, `weight_kg` é `NOT NULL`, e o perfil nunca fica sem peso. O critério da US-6.4 é reescrito no PRD (ex.: "o peso é obrigatório desde a criação do usuário"), com uma linha no histórico de revisões. Isso segue o ADR aceito e elimina um caso de borda no slice 003.
  - Alternativa: `weight_kg` nulo até o primeiro preenchimento no app, com o app pedindo o peso no primeiro login. Isso contraria o ADR-0003 e exigiria um ADR substituto.
- **D3 — Navegação no app.** **Recomendação:** Expo Router, como orienta o `apps/mobile/AGENTS.md`, com rotas em `apps/mobile/src/app/` e um grupo de rotas protegido pela sessão. Vira um ADR novo.
- **D4 — Framework de testes do JS neste slice.** **Recomendação:** adicionar agora (ex.: Jest com o preset do Expo, a confirmar no plan), em vez de esperar o slice 004, porque a renovação de sessão com refresh rotacionado tem casos (requisições concorrentes, refresh recusado) que typecheck e teste manual não cobrem. A correção da dívida do `2xx` não-JSON entra junto, como pede o `STATUS.md`. Se o dono preferir adiar, os critérios de teste do JS saem da spec e a dívida continua.

### Premissas (o plan pode detalhar; mudanças relevantes voltam ao dono)

- **Faixas de validação do perfil:** nome com 1–100 caracteres (sem espaços nas pontas); peso entre 20 e 400 kg, com até 2 casas decimais; altura entre 50 e 272 cm, opcional; data de nascimento entre 1900-01-01 e hoje, opcional; fuso deve existir na base IANA (`zoneinfo`). As mesmas regras valem para a CLI.
- **Senha:** mínimo de 12 caracteres, sem outras regras de composição. Alteração de senha fica fora do escopo; se o dono esquecê-la, recria o usuário (o banco ainda não tem dados de treino). O plan pode incluir um comando de CLI para redefinir a senha se o custo for trivial.
- **Força bruta:** 5 falhas por e-mail em 15 minutos → `429`. O estado pode ficar em memória do processo (uma instância só, usuário único); reiniciar a API zera a contagem. Números são premissa ajustável por configuração.
- **Tokens:** acesso ~15 min e refresh ~60 dias, configuráveis por variável de ambiente. O segredo de assinatura do JWT vem de variável de ambiente obrigatória, sem valor padrão no código; o `.env.example` traz um valor só para desenvolvimento.
- **Logout** é rota protegida (exige token de acesso), como manda o ADR-0011. O app, se o token de acesso estiver expirado, renova antes ou descarta a sessão localmente.
- **Peso no contrato JSON:** o tipo exposto para `weight_kg` e `height_cm` (número ou string decimal) é decidido no plan, mantendo o tipo `decimal` no banco (ADR-0003). O mesmo padrão valerá para `weight_kg` das séries no slice 003.
- **Formato das rotas** (caminhos, corpo JSON vs formulário OAuth2, `PATCH` vs `PUT`) fica para o plan, com `operation_id` explícito em todas.
- **UI:** componentes padrão do React Native, textos em português, sem design system (PRD, seção 14).

## Riscos

- **Expo Router num app já existente** (troca do `index.ts`/`App.tsx` por `src/app/`): pode exigir mudanças de configuração (`main` no `package.json`, `app.json`). Mitigação: seguir a documentação versionada do SDK 58, como manda o `AGENTS.md`, e validar no Expo Go cedo.
- **Framework de testes do JS com pnpm workspaces e Expo SDK 58** (transformações, `jest-expo`, hoisting). Mitigação: testar primeiro só a lógica pura (sessão, parse de respostas), isolada de componentes nativos; mocks do `expo-secure-store`.
- **Corrida no refresh rotacionado:** duas requisições que renovam ao mesmo tempo usam o mesmo refresh, e a segunda recebe `401` e derruba a sessão. Mitigação: uma única renovação em andamento por vez no cliente, com teste automatizado.
- **Relógio do celular errado** fazendo o app achar que o token expirou (ou não). Mitigação: o app confia no `401` da API para renovar, e não só no `exp` local.
- **Segredo do JWT** vazando por commit do `.env`. Mitigação: o `.env` já está no `.gitignore`; o valor de produção é tratado no slice 009.
- **Contrato com decimais:** o `Decimal` do Pydantic pode sair como string no OpenAPI e confundir o app. Mitigação: decidir no plan e cobrir com teste do contrato.
