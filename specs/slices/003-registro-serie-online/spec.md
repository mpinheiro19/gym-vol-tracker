# Slice 003 — Registro de série online

- **Status:** em andamento
- **Aprovação da spec:** aprovada em 20/12/2026, com as recomendações de D1 a D5
- **Histórias do PRD:** US-2.1, US-2.3, US-2.5 (RF-B1; parte de RF-B4: a lista do dia; RF-C1 para o `client_id`)
- **Depende de:** slice 002; ADR-0001, ADR-0002, ADR-0003, ADR-0004, ADR-0006, ADR-0009, ADR-0010, ADR-0014, ADR-0015, ADR-0016, ADR-0017

## Objetivo

Logado e com a API alcançável, o dono escolhe um exercício do catálogo, informa carga, repetições, se é aquecimento e uma nota opcional, e salva. A série fica gravada no Postgres, ligada ao usuário, com o `client_id` gerado no aparelho, e aparece na hora na lista das séries do dia. As regras de carga do ADR-0002 valem na API: carga externa nunca negativa e, em peso corporal, só a sobrecarga, com a assistência menor que o peso do perfil.

## Contexto herdado

Do `specs/STATUS.md` e do [handoff do slice 002](../002-catalogo-exercicios/handoff.md):

- **Seletor de exercício pronto:** `useCatalog()` (`src/catalog/CatalogProvider.tsx`) e o componente `ExerciseList` com `onSelect`. O provider fica no `_layout.tsx`, com `key` ligada à sessão; chamar `reload()` ao abrir o seletor se `status.kind` for `idle`. O catálogo é carregado online a cada abertura (decisão D2 do slice 002); o cache no SQLite é do slice 004.
- **Catálogo na API:** `GET /exercises` devolve ativos e inativos (`Exercise`, `ExerciseMuscle`, `LoadType` em `@gymvol/api-client`). O histórico de séries precisa do nome de exercícios desativados.
- **Guarda do `load_type` (ADR-0002, ADR-0017):** o seed hoje aceita trocar o `load_type`. Com `workout_sets` existindo, o seed (`gymvol/catalog/seed.py`) precisa recusar a troca para exercícios com séries, com teste. Entra no escopo.
- **Fixtures:** `workout_sets` entra no `TRUNCATE` do `conftest.py`; `muscle_groups` continua fora (os grupos vêm da migration e `test_muscle_groups_survive_the_per_test_truncate` falha se sumirem). Testes que precisam do catálogo usam a fixture `seeded_catalog`.
- **FK das séries:** `exercises` nunca é apagado pelo seed; o `exercise_id` das séries usa `ON DELETE RESTRICT`.
- **Decimais:** o `weight_kg` das séries segue o padrão de `gymvol.profile_rules` (ADR-0016: `Decimal` no Python e no banco, `number` no JSON, casas validadas na entrada, `422` em vez de arredondar). O ADR-0016 já prevê esse uso no slice 003.
- **Rotas novas são protegidas por padrão** (ADR-0014): o router entra no `protected` de `gymvol.api.routing`, sem mudar `PUBLIC_PATHS`. Todas as consultas de séries filtram pelo `user_id` do token (PRD, seção 10: tabelas de dados do usuário têm `user_id`).
- **Contrato:** `make gen-client` e commit de `packages/api-client/` a cada rota ou schema novo, com `operation_id` explícito; o CI roda `make check-client`.
- **App:** chamadas protegidas usam `useSession().client`. Telas novas são arquivos em `src/app/`, dentro do `Stack.Protected guard={signedIn}` (ADR-0015). Lógica pura fica fora de `src/app/`, com testes Jest em `__tests__/`. O parse de decimais com vírgula ou ponto já existe em `src/profileForm.ts` (`parseDecimal`), e as mensagens de erro de rede e HTTP em `src/api/messages.ts`.
- **Ambiente:** o dono testa num Android físico com **Expo Go**, então qualquer biblioteca nova precisa funcionar no Expo Go e ser instalada com `pnpm expo install`. Nos slices anteriores o `docs.expo.dev` não estava acessível ao dev, e o Docker também não (Postgres local).
- **Antes de testar no aparelho:** `make migrate` e `make seed`.
- **Dívida aberta do slice 000** (`openapi-typescript` com `typescript@6`): não afeta este slice; continua em aberto.
- **Lacunas encontradas nos documentos** (para o dono decidir na aprovação):
  - o PRD (seção 10) lista `workout_sets` sem o `server_updated_at` do ADR-0006 e sem o `server_received_at` citado na seção 9 (riscos). Ver premissas;
  - o RF-B4 ("listar as séries do dia e o histórico por exercício") não está em nenhum slice do mapa do `STATUS.md`. Este slice entrega a lista do dia (critério da US-2.1); o histórico por exercício fica para a decisão D5.

## Escopo

**Banco (backend)**
- Migration com a tabela `workout_sets`: `id`, `client_id` (UUID, único), `user_id`, `exercise_id` (`ON DELETE RESTRICT`), `weight_kg`, `reps`, `is_warmup`, `notes` (`CHECK (char_length(notes) <= 300)`), `performed_at`, `updated_at`, `deleted_at` e `server_updated_at` (PRD, seção 10; ADR-0006). O `deleted_at` existe desde já, mas só é usado no slice 005.
- Regras no banco que reforçam a API: `reps ≥ 1`, tamanho da nota, `client_id` único. As regras que dependem do exercício ou do perfil (sinal da carga) ficam na API.
- Seed do catálogo: recusa trocar o `load_type` de um exercício que tem séries, com mensagem clara e nada gravado (ADR-0002).

**API**
- Gravação de séries (formato na decisão D1), protegida e idempotente por `client_id`: reenviar a mesma série não cria outra.
- Validação de uma série (ADR-0002, RF-B1):
  - exercício existente;
  - `reps` inteiro ≥ 1;
  - `weight_kg` decimal com até 2 casas; `≥ 0` para `external`; `> −peso do perfil` para `bodyweight`;
  - `notes` com até 300 caracteres;
  - `performed_at` e `updated_at` com fuso.
- Leitura das séries do dia do usuário, com o dia calculado no fuso do perfil (`users.timezone`), em ordem cronológica, com os dados do exercício necessários para exibir a série. Inclui a carga efetiva calculada no backend, se aprovada a D2.
- Cliente TS regenerado.

**Mobile**
- Tela "Hoje" com as séries do dia (exercício, carga, repetições, aquecimento, nota e horário) e um botão "Registrar série" (navegação na decisão D3).
- Fluxo de registro: escolher o exercício com o `ExerciseList` (só os ativos) → formulário com carga, repetições, aquecimento (padrão: não) e nota → salvar → a série aparece na lista do dia.
- No formulário, o rótulo e a ajuda da carga dependem do `load_type`: "Carga (kg)", com a dica de registrar o peso de um lado em halteres e unilaterais, ou "Sobrecarga (kg)", com a dica de que `0` é só o corpo, positivo é lastro e negativo é assistência.
- Validação local com mensagens em português (mesmas regras da API, exceto o limite da assistência, que depende do peso do perfil; ver premissas) e exibição dos erros da API.
- `client_id` (UUID v4) gerado no aparelho ao abrir o formulário e mantido nas tentativas de reenvio da mesma série.
- Estados de carregamento, erro (API fora, erro HTTP, sessão expirada) e lista vazia ("Nenhuma série hoje").
- Lógica do formulário e da formatação da carga como funções puras, com testes Jest.

**Documentação**
- README: o que o app faz agora, telas e estrutura.
- PRD: seção 10 alinhada ao ADR-0006 (ver premissas) e o que mais mudar nas decisões, com linha no histórico.

## Fora de escopo

- **Registro offline:** outbox, fila no SQLite, reenvio automático, indicador de pendências, pull (`GET /sets/changes`) e cache do catálogo (slice 004, US-3.1–3.3). O trecho "mesmo offline" do critério da US-2.1 é verificado no slice 004. Aqui, sem API, o app mostra erro e não perde o que foi digitado enquanto a tela estiver aberta.
- **Resolução de conflito LWW** entre versões de uma série com `updated_at` diferentes (US-3.2, slice 004). Neste slice só existe criação.
- **"Repetir última série" e pré-preenchimento** com a última carga e repetições do exercício (US-2.2, RF-B2, slice 005).
- **Editar e excluir séries** (US-2.4, RF-B3, slice 005). O `deleted_at` existe na tabela, mas nada o preenche.
- **Histórico por exercício** (RF-B4), salvo decisão diferente na D5.
- **Escolher data e hora da série** no formulário, salvo decisão diferente na D4. `performed_at` é o momento em que o dono toca em salvar.
- **Métricas** (séries fracionadas, tonelagem, tendência) e a verificação de que aquecimentos não contam (US-2.3, parte de métrica; slice 006). Este slice garante o dado (`is_warmup`) e a exibição.
- Sessões ou treinos como entidade (agrupar séries num "treino"), timer de descanso, notas por sessão (PRD, seção 16, item 5).
- Polimento visual: UI funcional com componentes padrão (PRD, seção 14).

## Critérios de aceite

**Banco e seed (backend)**
- [ ] Dado um banco migrado, então `workout_sets` existe com as colunas, a unicidade do `client_id`, a FK `ON DELETE RESTRICT` para `exercises` e os `CHECK` de `reps` e `notes`; o `test_migrations` cobre a tabela nova (upgrade e downgrade), e `workout_sets` entra no `TRUNCATE` das fixtures.
- [ ] Dado um exercício com pelo menos uma série, quando o arquivo do seed troca o `load_type` dele e rodo o seed, então o comando termina com código diferente de zero, com uma mensagem que identifica o exercício e o motivo (ADR-0002), e nada é gravado. Sem séries, a troca continua aceita. Coberto por teste.

**API**
- [ ] Dado um token válido, quando envio uma série válida de um exercício `external` (ex.: supino reto, `weight_kg` `60`, `reps` `10`), então ela é gravada com o `user_id` do token e o `server_updated_at` do servidor, e a resposta identifica o resultado pelo `client_id`.
- [ ] Quando envio a mesma série (mesmo `client_id`) 3 vezes, então existe 1 registro no banco, e as 3 respostas indicam sucesso sem erro.
- [ ] Quando envio `reps` `0`, `reps` não inteiro, `weight_kg` negativo num exercício `external`, `weight_kg` com 3 casas decimais, nota com 301 caracteres, `exercise_id` inexistente ou `performed_at` sem fuso, então a série é recusada (`422`), nada é gravado, e o erro identifica o campo.
- [ ] Dado o perfil com 80 kg e "Barra fixa pronada" (`bodyweight`), quando envio `+10`, `0` e `−20`, então as três são aceitas; com `−80` ou `−85`, a série é recusada (`422`). Dado "Rosca alternada com halteres" (`external`) com `10`, então é aceita.
- [ ] Se a D2 for aprovada: as séries acima são lidas com carga efetiva de 90, 80 e 60 kg (peso corporal) e 10 kg (externo), calculada no backend; depois de mudar o peso do perfil para 75 kg, a mesma leitura devolve 85, 75 e 55 kg (ADR-0003).
- [ ] Uma série com `is_warmup = true` é gravada e lida com a marcação; o padrão, quando omitido, é `false`.
- [ ] Dado o fuso do perfil `America/Sao_Paulo`, uma série com `performed_at` num domingo às 23h30 no horário local aparece nas séries daquele domingo, e não nas da segunda-feira (que é o dia dela em UTC).
- [ ] A leitura do dia devolve só as séries do usuário do token, em ordem cronológica, com o nome e o `load_type` do exercício (inclusive se ele estiver inativo).
- [ ] Sem token, ou com token inválido, as rotas de séries respondem `401`; o teste de proteção de rotas cobre as rotas novas sem mudar `PUBLIC_PATHS`.
- [ ] O cliente TS gerado expõe as rotas e os tipos das séries, com `weight_kg` como `number` (ADR-0016), e `make check-client` passa.

**App (Android)**
- [ ] Dado que estou logado, então chego à tela "Hoje" (conforme a D3), com as séries do dia ou a mensagem de lista vazia, e o perfil e os exercícios continuam acessíveis.
- [ ] Quando toco em "Registrar série", escolho um exercício pela lista com busca (só ativos), preencho carga e repetições e salvo, então volto à tela "Hoje" e a série aparece nela, sem precisar recarregar.
- [ ] Num exercício `bodyweight`, o campo se chama "Sobrecarga (kg)" e aceita valores negativos; num `external`, "Carga (kg)", com a dica do peso de um lado. Carga com vírgula ou ponto (`22,5` / `22.5`) é aceita.
- [ ] Com repetições vazias ou `0`, carga negativa num exercício externo, carga inválida ou nota com mais de 300 caracteres, o app bloqueia o envio e mostra a mensagem junto ao campo. Uma assistência maior ou igual ao peso do perfil é recusada pela API, e o app mostra a mensagem em português. Coberto por teste Jest da validação do formulário.
- [ ] Uma série marcada como aquecimento aparece na lista com a indicação "Aquecimento"; a nota, quando existe, aparece com a série.
- [ ] Com a API parada, ao salvar, vejo uma mensagem legível em português, os campos continuam preenchidos e posso tentar de novo; com a API de volta, a nova tentativa grava **uma** série só (mesmo `client_id`). Com a sessão expirada, volto ao login como nos slices anteriores.
- [ ] Os itens acima foram verificados pelo dono num aparelho Android físico com Expo Go.

**Qualidade e processo**
- [ ] `make lint`, `make test` e `make check-client` passam localmente e no CI.
- [ ] DoD do ADR-0012/0013: README, `STATUS.md`, PRD (seção 10 e o que mudar nas decisões), ADR novo se houver decisão de arquitetura, e `handoff.md` com as instruções para o slice 004 (rota de gravação, `client_id`, `updated_at`, como a tela "Hoje" lê as séries) e para o 005.

## Decisões e premissas do slice

### Decisões que precisam do dono na aprovação desta spec

> Aprovadas pelo dono em 20/12/2026: valem as recomendações de D1 a D5.

- **D1 — Rota de gravação: `POST /sets/sync` desde já ou `POST /sets` agora.** O ADR-0006 define o push como `POST /sets/sync` (lote, upsert por `client_id`, resposta por item), e o slice 004 traz a outbox que vai usá-lo.
  - **Recomendação:** criar já a `POST /sets/sync` do ADR-0006, recebendo um lote (o app envia lotes de 1 neste slice), idempotente por `client_id` e com a resposta por item. O slice 004 acrescenta a outbox, o pull e os testes de conflito (LWW com `updated_at`), sem trocar a rota que o app usa. O payload já leva `client_id` e `updated_at` (relógio do cliente).
  - Alternativa: `POST /sets` para uma série só, e a `/sets/sync` no slice 004. É mais simples de explicar agora, mas cria uma rota que o slice 004 abandona ou mantém em paralelo, com duas formas de gravar a mesma coisa.
- **D2 — Carga efetiva visível neste slice?** A US-2.5 fala em carga efetiva (80 kg + 10 = 90 kg). Pelo ADR-0004, ela só pode ser calculada no backend; pelo ADR-0003, usa o peso atual do perfil, lido na hora.
  - **Recomendação:** o backend calcula a carga efetiva na leitura das séries (`max(peso do perfil + weight_kg, 0)` para `bodyweight`; `weight_kg` para `external`), sem gravá-la, e a tela "Hoje" a mostra nas séries de peso corporal (ex.: "+10 kg · 90 kg efetivos"). A função fica no backend e é reutilizada pelas métricas do slice 006. Os exemplos da US-2.5 viram testes agora.
  - Alternativa: só a validação da sobrecarga neste slice; a carga efetiva aparece no slice 006, dentro da tonelagem. Custo: a US-2.5 fica parcialmente verificada até lá.
- **D3 — Tela inicial e navegação.** Hoje a tela logada inicial é o perfil, com "Exercícios" no cabeçalho.
  - **Recomendação:** a tela "Hoje" passa a ser a inicial da área logada, com "Registrar série" em destaque, e o perfil e os exercícios ficam a um toque, no cabeçalho. Mantém a pilha atual (`Stack`) e põe o registro, que é o fluxo mais usado (H1), no primeiro toque. Abas (Expo Router `Tabs`) podem entrar quando houver uma segunda visão principal ("Semana", slice 006).
  - Alternativa: abas já neste slice (Hoje, Exercícios, Perfil).
- **D4 — Data e hora da série editáveis no registro?** O RF-B1 diz "`performed_at` (padrão: agora)".
  - **Recomendação:** neste slice, `performed_at` é sempre o momento de salvar, sem campo no formulário. Registrar um treino passado ou corrigir o horário entra com a edição (slice 005, US-2.4). Menos campos no formulário favorece a H1.
  - Alternativa: um campo opcional de data e hora já no formulário.
- **D5 — Onde entra o histórico por exercício (RF-B4)?** O RF-B4 não está em nenhum slice do mapa.
  - **Recomendação:** no slice 005, junto com "repetir" e o pré-preenchimento, que já precisam da última série de cada exercício. O mapa do `STATUS.md` ganha o RF-B4 no 005 quando esta spec for aprovada.
  - Alternativa: incluir aqui uma lista simples das séries de um exercício (a partir do detalhe do catálogo). Aumenta o slice.

### Premissas (o plan pode detalhar; mudanças relevantes voltam ao dono)

- **Colunas de controle do ADR-0006 desde já:** `client_id` (gerado no aparelho), `updated_at` (relógio do cliente), `deleted_at` e `server_updated_at` (atribuído pelo servidor). Criar a tabela completa agora evita uma migration no slice 004. O PRD, seção 10, ganha o `server_updated_at` no fechamento. O `server_received_at`, citado na seção 9 do PRD, fica a cargo do plan (o `server_updated_at` já cumpre a auditoria do ADR-0006); se o plan dispensá-lo, a seção 9 é ajustada.
- **`weight_kg`:** `Decimal` com até 2 casas, com limite superior definido no plan (o tipo atual do perfil, `WeightKg`, vai de 20 a 400 e não serve: a carga de série pode ser `0` ou negativa). O limite inferior depende do `load_type` e do peso do perfil, por isso é validado na API e não por `CHECK`.
- **Limite da assistência no app:** o app não repete a regra `> −peso do perfil`, que depende de um dado do servidor; mostra a mensagem de erro da API. As demais regras são validadas também no app, para a mensagem aparecer antes do envio.
- **`notes`:** espaços nas pontas são removidos; nota vazia vira `null`. Limite de 300 caracteres (PRD, premissa).
- **`reps`:** inteiro ≥ 1, com limite superior razoável definido no plan.
- **Exercício inativo:** o seletor mostra só os ativos, mas a API aceita séries de um exercício inativo que existe. Assim, uma série registrada offline (slice 004) não é perdida se o exercício for desativado antes do sync. Exercício inexistente é `422`.
- **"Dia":** o dia é calculado no backend com `users.timezone`, como a semana (ADR-0004). O app mostra o horário de cada série no relógio do aparelho; para o uso real (aparelho e perfil em `America/Sao_Paulo`) os dois coincidem.
- **`performed_at` e `updated_at`** vêm do aparelho, com fuso. O plan decide se a API recusa um `performed_at` muito no futuro (relógio errado) e com que tolerância.
- **`client_id`:** UUID v4 gerado no aparelho com uma biblioteca que funcione no Expo Go (ex.: `expo-crypto`), instalada com `pnpm expo install`. O mesmo `client_id` é reutilizado enquanto o formulário daquela série estiver aberto, inclusive nas novas tentativas depois de um erro.
- **Depois de salvar,** o app volta à tela "Hoje" e mostra a série nova. O formulário não guarda os valores para a próxima série; "repetir" é do slice 005.
- **A lista "Hoje" é lida da API** a cada abertura e depois de cada registro. O espelho local (`sets` no SQLite, ADR-0010) é do slice 004.
- **Sem TanStack Query neste slice:** os dados vêm da API com o mesmo padrão das telas existentes (`useSession().client` e estado local). O ADR-0010 reserva o TanStack Query para dados derivados (métricas).
- **Formato da carga na lista:** externo "60 kg × 10"; peso corporal "+10 kg × 8", "0 kg × 12" (só o corpo) ou "−20 kg × 6" (assistido). Texto exato a cargo do plan.

## Riscos

- **Retrabalho no slice 004 se a gravação online não seguir o ADR-0006.** Mitigação: D1 (rota de sync desde já) e as colunas de controle completas na migration.
- **Duplicação de série em reenvio depois de timeout** (a primeira tentativa chegou, mas a resposta não). Mitigação: `client_id` gerado uma vez por série no aparelho, reutilizado nas novas tentativas, e idempotência na API, com teste.
- **Relógio do aparelho errado** altera o dia da série e, no slice 004, o LWW (risco aceito no ADR-0006). Mitigação: `server_updated_at` para auditoria; tolerância de futuro decidida no plan.
- **Sinal e decimal no teclado do Android:** o teclado numérico de alguns aparelhos não tem a tecla de menos, o que impediria registrar assistência. Mitigação: o plan escolhe o teclado (ou um controle de sinal) e a verificação no aparelho inclui registrar `−20`.
- **Fuso do dia:** uma série de domingo às 23h30 no horário local cai na segunda-feira em UTC. Mitigação: o dia é calculado no backend com `users.timezone`, com teste de fronteira.
- **Biblioteca de UUID fora do Expo Go** ou `crypto.randomUUID` ausente no Hermes. Mitigação: biblioteca do SDK do Expo, conferida no aparelho.
- **Troca de `load_type` corrompendo o significado de séries antigas** (ADR-0002). Mitigação: o seed recusa a troca para exercícios com séries, com teste.
- **Registro lento demais para a H1** enquanto não há "repetir" (slice 005). Mitigação: formulário curto (D4), o registro no primeiro toque (D3); atritos anotados no parking lot durante o uso.
