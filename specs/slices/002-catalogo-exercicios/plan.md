# Plano — Slice 002 — Catálogo de exercícios

- **Spec:** [spec.md](spec.md)
- **Aprovação do plano:** aprovado em 20/12/2026, com as decisões P1–P8 e os slugs do anexo

## Abordagem

Como nos slices anteriores, a fatia é montada de trás para frente, com testes em cada etapa antes da seguinte: migration (tabelas + 13 grupos) → validação pura do arquivo de seed → comando de seed → rota de leitura → contrato → lógica pura do app (busca e ordenação) → telas. A dívida do limitador de login (D4) é uma tarefa separada, independente do catálogo.

Nenhuma dependência nova, nem no backend nem no app: o arquivo de seed é TOML lido com o `tomllib` da biblioteca padrão, e as telas usam só componentes do React Native e do Expo Router já instalados.

### Backend: banco

- **Migration `0003`** (`exercise_catalog`), escrita à mão e conferida contra o autogenerate:
  - `muscle_groups`: `id` integer identity, `slug` varchar(32) único, `name` varchar(64) não nulo. A própria migration insere os 13 grupos do ADR-0001 (`op.bulk_insert`, na ordem da tabela do ADR), com os nomes em português exatamente como no ADR. A migration tem a lista literal: não importa código do app, para continuar reproduzível se o código mudar.
  - `exercises`:
    - `id` bigint identity;
    - `slug` varchar(64) único, com `CHECK (slug ~ '^[a-z][a-z0-9_]*$')`;
    - `name` varchar(100) não nulo, com `CHECK (char_length(btrim(name)) > 0)` e índice único em `lower(name)` (unicidade sem diferenciar maiúsculas);
    - `load_type` varchar(16) com `CHECK (load_type IN ('external', 'bodyweight'))`. Texto + `CHECK`, e não `ENUM` do Postgres, para evoluir com uma migration simples;
    - `is_active` boolean não nulo, padrão `true`;
    - `created_at`/`updated_at` timestamptz, como em `users`.
  - `exercise_muscles`:
    - `exercise_id` FK para `exercises` com `ON DELETE RESTRICT` (o catálogo nunca apaga exercícios) e `muscle_group_id` FK para `muscle_groups` com `RESTRICT`;
    - PK composta `(exercise_id, muscle_group_id)`: um músculo no máximo uma vez por exercício;
    - `role` varchar(16) com `CHECK (role IN ('primary', 'secondary'))`;
    - `contribution` numeric(3,2) com `CHECK (contribution > 0 AND contribution <= 1)` e `CHECK (role <> 'primary' OR contribution = 1)`;
    - índice único parcial `(exercise_id) WHERE role = 'primary'`: no máximo um primário por exercício. "Pelo menos um" fica com o seed (premissa da spec).
  - O `0.5` dos secundários **não** vira `CHECK`: o ADR-0001 guarda a contribuição por linha justamente para o ajuste fino da Fase 3 não exigir migration de esquema. O seed é quem grava `0.5` (ver P3).
  - Downgrade: remove as três tabelas.
- **Modelos** em `gymvol/models.py`: `MuscleGroup`, `Exercise` (com `muscles: relationship` para `ExerciseMuscle`, ordenado) e `ExerciseMuscle` (com `muscle_group: relationship`). Constantes `LOAD_TYPES`, `ROLES`, `PRIMARY_CONTRIBUTION = Decimal("1.0")` e `SECONDARY_CONTRIBUTION = Decimal("0.5")` num módulo novo `gymvol/catalog/rules.py` (ADR-0001).
- **Fixtures de teste (risco do `TRUNCATE` da spec):**
  - o `db_engine` passa a truncar `users, refresh_tokens, exercise_muscles, exercises` (`RESTART IDENTITY CASCADE`). O `muscle_groups` **não** é truncado: os grupos vêm da migration e nenhum teste os altera. O `CASCADE` só alcança tabelas que referenciam as truncadas, então não chega ao `muscle_groups`; no slice 003, o `workout_sets` (que referencia `exercises`) passa a ser truncado junto, o que é o desejado;
  - fixture nova `seeded_catalog`, que aplica o seed com o arquivo do repositório no banco de testes e devolve o resultado (contagens). Só os testes que precisam do catálogo a usam;
  - um teste garante que, depois do `TRUNCATE` de um teste qualquer, os 13 grupos continuam lá (guarda contra alguém incluir o `muscle_groups` no `TRUNCATE`).

### Backend: arquivo de seed e comando

- **Arquivo** `backend/src/gymvol/catalog/exercises.toml`, dentro do pacote e lido com `importlib.resources`, para o comando achar o arquivo de qualquer diretório e, no slice 009, dentro da imagem instalada. Formato (P1):

  ```toml
  # Catálogo de exercícios (ADR-0001, ADR-0002). O slug é a chave estável e nunca muda.
  # Para remover um exercício, marque active = false: o seed nunca apaga.

  [[exercise]]
  slug = "barbell_bench_press"
  name = "Supino reto com barra"
  load_type = "external"
  primary = "chest"
  secondary = ["triceps", "front_side_delts"]

  [[exercise]]
  slug = "push_up"
  name = "Flexão de braço"
  load_type = "bodyweight"   # weight_kg = sobrecarga (ADR-0002)
  primary = "chest"
  secondary = ["triceps", "front_side_delts"]
  # active = true            # padrão
  ```

  - Campos: `slug`, `name`, `load_type`, `primary` (um slug de grupo), `secondary` (lista, padrão vazia) e `active` (padrão `true`). Chaves desconhecidas são erro (pega erro de digitação, como `secundary`).
  - O papel vem do campo (`primary`/`secondary`), e a contribuição é derivada (`1.0`/`0.5`), como pede a premissa da spec.
  - `primary` aceita uma string ou uma lista, só para o erro "mais de um primário" ser expresso e reportado com clareza: uma lista com 2+ itens é "mais de um primário"; ausente, vazio ou lista vazia é "sem primário".
  - O conteúdo inicial são os 61 itens do anexo A da spec, na mesma ordem, com os slugs do [anexo deste plano](#anexo--slugs-dos-61-exercícios).
- **Validação pura** (`gymvol/catalog/seed_file.py`): `load_catalog(text: str, known_muscles: set[str]) -> list[CatalogEntry]`, que levanta `CatalogFileError` com **todos** os problemas encontrados (não só o primeiro), cada um identificando o exercício pelo slug e pela posição (`exercise #12 'chin_up': ...`). Regras:
  - TOML inválido → erro com a linha (mensagem do `tomllib`);
  - Pydantic por entrada (`extra="forbid"`): `slug` no padrão `snake_case` e até 64 caracteres; `name` sem espaços nas pontas, 1–100 caracteres; `load_type` em `external`/`bodyweight`;
  - sem primário; mais de um primário;
  - slug de músculo inexistente (contra `known_muscles`, lido do banco);
  - músculo repetido no exercício (primário também listado como secundário, ou secundário duplicado);
  - slug duplicado no arquivo; nome duplicado sem diferenciar maiúsculas nem espaços nas pontas.
  - Mensagens em inglês, como as da CLI do slice 001 (código e mensagens de programa em inglês, CLAUDE.md).
- **Aplicação** (`gymvol/catalog/seed.py`): `apply_catalog(session, entries) -> SeedResult(created, updated, unchanged)`, numa transação só:
  1. `SELECT pg_advisory_xact_lock(<constante>)`, para dois seeds simultâneos não se atropelarem;
  2. carrega os grupos (`slug → id`) e valida o arquivo contra eles (passo da validação pura acima);
  3. carrega os exercícios existentes por slug. Se algum slug do banco não estiver no arquivo, falha com `exercise 'x' exists in the database but not in the file; mark it with active = false instead of removing it` (critério da spec), sem gravar nada;
  4. para cada entrada: cria, ou compara `name`, `load_type`, `is_active` e o conjunto `{(músculo, papel, contribuição)}`. Se algo mudou, atualiza o exercício e, se os músculos mudaram, troca as linhas de `exercise_muscles` daquele exercício (apaga e insere, com `flush` entre os dois por causa do índice parcial do primário). O `id` do exercício nunca muda;
  5. `commit` só no fim. Qualquer erro → `rollback`, nada gravado.
  - A troca de `load_type` é aceita neste slice (premissa da spec: ainda não há séries). O slice 003 passa a recusá-la para exercícios com séries; fica no handoff.
- **Comando** `gymvol-catalog seed [--file PATH]` (`gymvol/catalog/cli.py`, `[project.scripts]`), no mesmo molde do `gymvol-user`: `main(argv, *, engine=None) -> int`, sem dependência nova (`argparse`).
  - Saída de sucesso: `Catalog seeded from <arquivo>: 61 created, 0 updated, 0 unchanged.`
  - Códigos: `0` sucesso; `1` erro de dados (arquivo inválido, exercício removido do arquivo, tabela inexistente → "run `make migrate`", banco fora → "run `make db-up`"); `2` uso errado (argparse). As mensagens de erro vão para o `stderr`, uma linha por problema.
  - `--file` existe para os testes e para experimentar um arquivo alternativo; o padrão é o arquivo do pacote.
  - Alvo `make seed` no Makefile (`$(UV) gymvol-catalog seed`).

### Backend: API

- Router novo `gymvol/api/catalog.py`, incluído no `protected` de `build_api_router()` (ADR-0014). `PUBLIC_PATHS` não muda.

  | Rota | `operation_id` | Auth | Resposta |
  |---|---|---|---|
  | `GET /exercises` | `listExercises` | access token | `200 list[Exercise]` · `401` |

- Schemas (P2):
  - `Exercise = {id, slug, name, load_type: "external" | "bodyweight", is_active, muscles: list[ExerciseMuscle]}`;
  - `ExerciseMuscle = {slug, name, role: "primary" | "secondary", contribution: number}`.
  - `load_type` e `role` como `Literal`, para o cliente gerado ter as uniões de string.
  - `contribution` segue o ADR-0016: `Decimal` no Python, `number` no JSON. Tipo anotado `Contribution` em `gymvol/catalog/rules.py`, no padrão do `_decimal_number` do `profile_rules` (`PlainSerializer(float)` + `WithJsonSchema({"type": "number"})`).
- Devolve **todos** os exercícios, ativos e inativos (premissa da spec), ordenados por `id`. Os músculos vêm com o primário primeiro e os secundários na ordem do `muscle_groups.id` (a ordem do ADR). Duas consultas (`selectinload`), sem filtro por `user_id`: o catálogo é global (RF-A1).
- Sem rota de grupos musculares neste slice: o app só precisa dos músculos de cada exercício, que já vêm embutidos. Uma rota `/muscle-groups` entra quando uma tela precisar da lista (provavelmente o slice 006).
- `make gen-client`; no `packages/api-client/src/index.ts`, exportar os tipos `Exercise`, `ExerciseMuscle`, `LoadType` e `MuscleRole`.

### Backend: dívida do limitador de login (D4)

- `LoginRateLimiter.cancel_attempt(key)`: sob o lock, remove a tentativa mais recente da chave, se houver (sem efeito se a chave já foi zerada por um `reset` ou podada). O `begin_attempt` não muda de assinatura, para não mexer nos testes existentes.
  - Com requisições simultâneas, a tentativa removida pode não ser exatamente a da requisição que falhou. O que importa para o bloqueio é a contagem; a diferença no `Retry-After` é de segundos. Isso fica registrado no docstring.
- No `login`, o trecho que chega ao veredito sobre a senha (consulta do usuário + `verify_password`/`burn_password_check`) fica num `try`. Qualquer exceção ali chama `cancel_attempt(email)` e é relançada (vira `500`, como hoje). O `raise _invalid_credentials()` fica **fora** do `try`: senha errada continua contando.
  - Falhas depois do veredito (ex.: o `commit` do login certo) não precisam de tratamento: o `reset` já zerou a contagem.

### Mobile

- **Navegação (P4):** continua a pilha do `_layout.tsx`. Entram duas telas dentro do `Stack.Protected guard={signedIn}`:
  - `src/app/exercises/index.tsx` ("Exercícios"): lista e busca;
  - `src/app/exercises/[id].tsx`: detalhe, com o nome do exercício no título.

  O perfil (`index`) ganha um botão "Exercícios" no cabeçalho (`headerRight` com `Link href="/exercises"`), a 1 toque. O "voltar" do Android volta ao perfil, que continua acessível. Abas (`Tabs`) ficam para quando houver 3+ destinos de primeiro nível (registro no 003, semana no 006), e a escolha volta ao dono nessa hora.
- **Estado do catálogo (P5):** `src/catalog/CatalogProvider.tsx`, um contexto com `state` (`idle | loading | loaded | error`), `exercises` e `reload()`.
  - Montado no `Routes` do `_layout.tsx`, em volta do `Stack`, com `key` ligada à sessão: ao sair, o estado some junto.
  - A tela "Exercícios" chama `reload()` a cada abertura (D2: online, sem cache local; o SQLite entra no slice 004). O detalhe lê do contexto, sem nova chamada. Se o contexto estiver vazio (ex.: o app voltou direto no detalhe), o detalhe chama `reload()`; se o id não existir na lista carregada, mostra "Exercício não encontrado.".
  - Chamadas com `useSession().client` (renovação do token já incluída). Erros como no perfil: `401` → o layout já voltou ao login; status HTTP e falhas de rede → `requestFailureMessage`, com o botão "Tentar novamente".
  - O mesmo contexto atende o seletor de exercício do slice 003, sem buscar de novo.
- **Lógica pura** em `src/catalog/search.ts`, com testes Jest:
  - `foldText(s)`: minúsculas e sem acentos, por uma tabela própria das letras acentuadas do português (`á à â ã ä é ê è í ó ô õ ú ü ç`, maiúsculas incluídas) mais a remoção de marcas combinantes (`/[\u0300-\u036f]/g`), para texto já decomposto. Não usa `normalize('NFD')` nem `Intl`, que dependem do motor JS (risco da spec sobre o Hermes): o mesmo código roda igual no Jest e no aparelho;
  - `matchesQuery(name, query)` (P6): a busca é dividida em palavras (espaços colapsados), e o nome precisa conter **todas**, em qualquer posição. "supino halteres" acha "Supino reto com halteres"; "elevacao" acha "Elevação lateral com halteres"; busca vazia ou só espaços acha tudo;
  - `compareByName(a, b)`: compara pelo `foldText` do nome e desempata pelo nome original. Um nome que começa com letra acentuada (ex.: "Ábaco") fica junto dos que começam com "A", não no fim, sem depender do `localeCompare` do motor;
  - `visibleExercises(exercises, query)`: só ativos, filtrados e ordenados;
  - `primaryMuscle(ex)`, `secondaryMuscles(ex)` e `loadTypeLabel(loadType)` ("Carga externa" / "Peso corporal").
- **Componente reutilizável** `src/components/ExerciseList.tsx`: campo de busca + `FlatList` (`keyboardShouldPersistTaps="handled"`), cada item com o nome e o grupo primário; props `exercises` e `onSelect(exercise)`; mensagem "Nenhum exercício encontrado para "…"." sem resultado. A tela "Exercícios" usa `onSelect` para abrir o detalhe; o slice 003 usa o mesmo componente como seletor.
- **Detalhe:** "Tipo de carga: Carga externa" (ou "Peso corporal"), "Primário: Peito" e "Secundários: Tríceps, Deltoide anterior + lateral" (ou "Nenhum"). Nomes dos músculos vindos da API.
- Textos em português, componentes padrão (PRD, seção 14).

### Documentação

- **ADR-0017 "Catálogo de exercícios mantido por seed"** (P7), que **complementa** o ADR-0008 sem contrariá-lo: grupos por migration; exercícios por arquivo TOML versionado + `gymvol-catalog seed`; `slug` como chave estável e imutável; seed atômico e idempotente; o seed nunca apaga (desativar com `active = false`); contribuição derivada do papel (`1.0`/`0.5`) e só o primário fixado por `CHECK`. Índice do `specs/adr/README.md`.
- **PRD:** seção 10, `exercises` com `slug`; linha v1.6 no histórico de revisões.
- **README:** `make seed` no passo a passo (depois do `make migrate`), seção curta "Catálogo de exercícios" (onde fica o arquivo, como editar, que o slug nunca muda, desativar em vez de remover, rodar `make seed` de novo), `make seed` na tabela de comandos, tela "Exercícios" no fluxo do app e a estrutura com `gymvol/catalog/` e `src/catalog/`.

## Tarefas

Cada tarefa termina com `make lint` e os testes da área passando, e vira um ou mais commits atômicos.

1. [x] **Abertura:** `STATUS.md` (002 `em andamento`, plan aprovado) e status da spec.
2. [x] **Dívida do limitador (D4):** `cancel_attempt`, `try` no `login` e testes (ver "Testes"). Remove a linha da dívida do `STATUS.md` no fechamento.
3. [x] **Migration e modelos**
   - `gymvol/catalog/__init__.py` e `rules.py` (constantes e `Contribution`); `MuscleGroup`, `Exercise` e `ExerciseMuscle` em `models.py`.
   - Migration `0003` com as três tabelas, os `CHECK`, os índices e os 13 grupos. Conferir com `alembic revision --autogenerate` num banco descartável (as diferenças esperadas são só os dados dos grupos).
   - `conftest.py`: `TRUNCATE` com as tabelas novas (sem `muscle_groups`).
   - `test_migrations`: tabelas novas no upgrade e fora no downgrade; os 13 grupos com slugs e nomes do ADR.
4. [x] **Validação do arquivo:** `seed_file.py` com testes unitários de cada regra, sem banco.
5. [x] **Seed e comando:** `seed.py`, `cli.py`, `[project.scripts]`, `make seed`, fixture `seeded_catalog`. Testes contra o banco de testes.
6. [x] **Conteúdo do catálogo:** `exercises.toml` com os 61 itens do anexo A e os slugs do anexo deste plano; testes de conteúdo (supino reto; 13 grupos como primário de algum ativo; o arquivo aplica sem erro). Conferir que o arquivo entra no pacote: `uv build --project backend` e listar o `.whl` (ver riscos).
7. [x] **Rota:** `GET /exercises`, testes da API e da proteção.
8. [x] **Contrato:** `make gen-client`, tipos exportados no `index.ts`, teste do contrato (`contribution` com `type: number`, `operationId` novo).
9. [x] **Lógica pura do app:** `src/catalog/search.ts` e testes Jest.
10. [x] **Telas:** `CatalogProvider`, `ExerciseList`, `exercises/index.tsx`, `exercises/[id].tsx`, botão no cabeçalho do perfil. Validar `pnpm exec expo export --platform android` sem erros.
11. [x] **ADR-0017** e índice dos ADRs; **PRD** v1.6.
12. [x] **Fechamento antes do QA**
    - README (ver "Documentação").
    - Rascunho do `handoff.md`, com as instruções para o slice 003: `GET /exercises` e os tipos; `useCatalog()` e `ExerciseList` como seletor; recusar troca de `load_type` de exercício com séries (ADR-0002), no seed; incluir `workout_sets` no `TRUNCATE`; o `exercise_id` das séries referencia exercícios que nunca são apagados.
    - `STATUS.md` (002 em `qa`) e critérios marcados na spec.
    - `make lint`, `make test` e `make check-client` locais. Push e PR (com o OK do dono) para o CI rodar antes do QA.

## Arquivos afetados

Novos:
- `backend/src/gymvol/catalog/{__init__,rules,seed_file,seed,cli}.py`
- `backend/src/gymvol/catalog/exercises.toml`
- `backend/src/gymvol/api/catalog.py`
- `backend/alembic/versions/<data>_0003_exercise_catalog.py` (a data segue o `file_template`)
- `backend/tests/{test_catalog_file,test_catalog_seed,test_catalog_content,test_catalog_api}.py`
- `apps/mobile/src/catalog/{search.ts,CatalogProvider.tsx}`, `apps/mobile/src/catalog/__tests__/search.test.ts`
- `apps/mobile/src/components/ExerciseList.tsx`
- `apps/mobile/src/app/exercises/{index,[id]}.tsx`
- `specs/adr/0017-catalogo-de-exercicios-mantido-por-seed.md`
- `specs/slices/002-catalogo-exercicios/handoff.md`

Alterados:
- `backend/pyproject.toml` (script `gymvol-catalog`), `backend/src/gymvol/{models,rate_limit}.py`, `backend/src/gymvol/api/{routing,auth}.py`
- `backend/tests/{conftest,test_migrations,test_route_protection,test_rate_limit,test_auth,test_openapi_export}.py`
- `packages/api-client/{openapi.json,src/schema.d.ts,src/index.ts}`
- `apps/mobile/src/app/{_layout,index}.tsx`
- `Makefile`
- `README.md`, `specs/STATUS.md`, `specs/adr/README.md`, `specs/prd/prd_workout_volume_tracker.md`, `specs/slices/002-catalogo-exercicios/spec.md`

Sem mudança: `.github/workflows/*` (os testes novos rodam nos jobs existentes), dependências do backend e do app.

## Testes

**Backend (pytest contra o Postgres real; `make test-backend`):**
- `test_migrations`:
  - `upgrade head` cria `muscle_groups`, `exercises` e `exercise_muscles`, e `downgrade base` remove as três;
  - os 13 grupos, comparados com uma tabela literal do ADR-0001 no próprio teste (slug → nome), que serve de oráculo independente da migration;
  - os 13 grupos continuam lá depois do `TRUNCATE` do `db_engine`.
- Restrições do banco (`test_catalog_seed`, inserindo direto pelo SQLAlchemy): segundo primário no mesmo exercício, músculo repetido, `role` ou `load_type` inválido, primário com contribuição `0.5`, nome igual com outra caixa → `IntegrityError`.
- `test_catalog_file` (sem banco; um TOML por caso, em string):
  - arquivo válido → entradas com papéis e contribuições `1.0`/`0.5`, `active` padrão `true`, `secondary` padrão vazio;
  - cada caso inválido do critério da spec, um por teste parametrizado: sem primário, dois primários, slug de músculo inexistente, músculo repetido (primário nos secundários e secundário duplicado), slug duplicado, nome duplicado com outra caixa, nome vazio ou só espaços, `load_type` `machine`, chave desconhecida, TOML malformado. Cada mensagem contém o slug (ou a posição) do exercício e o problema;
  - vários erros no mesmo arquivo são todos reportados.
- `test_catalog_seed` (via `gymvol-catalog` `main(argv, engine=...)`, com `--file` em `tmp_path`):
  - banco vazio + arquivo do repositório → saída `0`, `61 created, 0 updated, 0 unchanged`; cada exercício com exatamente 1 `primary` `1.0` e os secundários `0.5`;
  - segunda execução → `0 created, 0 updated, 61 unchanged`, mesmos `id` e mesma contagem de linhas nas duas tabelas;
  - cada caso inválido (sem primário, dois primários, músculo inexistente, repetido, duplicados, nome vazio, `load_type` inválido) num arquivo com outros exercícios válidos → saída `1`, mensagem no `stderr` e contagens das tabelas iguais às de antes (nada gravado, nem os válidos);
  - mudar nome, secundários, primário e `active` de um exercício existente → banco atualizado, mesmo `id`, `1 updated`;
  - exercício do banco ausente do arquivo → saída `1`, mensagem com "active = false", nada gravado;
  - banco sem migration (`ProgrammingError`) → saída `1` com "make migrate".
- `test_catalog_content` (sobre o arquivo do repositório, sem banco, validado contra a lista do ADR-0001):
  - o arquivo é válido e tem 61 exercícios;
  - "Supino reto com barra" (`barbell_bench_press`) tem `chest` `1.0`, `triceps` `0.5` e `front_side_delts` `0.5`, e nenhum outro músculo;
  - cada um dos 13 grupos é primário de pelo menos 1 exercício ativo.
- `test_catalog_api` (com `seeded_catalog`):
  - `GET /exercises` com token → `200`, 61 itens com `id`, `slug`, `name`, `load_type`, `is_active` e `muscles`; o supino reto com os 3 músculos (slug, nome em português, papel), primário primeiro; `contribution` é número no JSON (`1.0` e `0.5`, não string);
  - um exercício marcado inativo por seed continua na resposta, com `is_active: false`.
- `test_route_protection`: a enumeração passa a conter `("GET", "/exercises")` entre as protegidas (asserção explícita, além da cobertura automática). `PUBLIC_PATHS` sem mudança.
- `test_openapi_export`: `listExercises` presente; `ExerciseMuscle.contribution` com `type: number`; `load_type` e `role` como `enum`.
- **D4:**
  - `test_rate_limit`: `cancel_attempt` desfaz a última tentativa (5 tentativas + 1 cancelada → a 6ª passa); `cancel_attempt` numa chave sem tentativas não falha;
  - `test_auth`: com o `get_session` trocado por uma sessão cuja consulta levanta `OperationalError`, 6 logins terminam em erro do servidor (`500` com `TestClient(..., raise_server_exceptions=False)`), e depois, com o banco de volta, o login certo dá `200` (não `429`). Senha errada continua contando (testes existentes).

**JS (Jest com `jest-expo/node`; `make test-js`):**
- `search.test.ts`:
  - `foldText`: "Elevação" → "elevacao", "AÇÚCAR" → "acucar", texto decomposto (`"e\u0301"`) → "e";
  - "elevacao" acha "Elevação lateral com halteres"; "SUPINO" acha os 6 supinos de uma lista de exemplo e nada mais; "supino halteres" acha só os supinos com halteres; "  " e "" acham todos; "xyz" acha nenhum;
  - `visibleExercises` exclui inativos e ordena com acento no lugar certo (nomes sintéticos: "Ábaco" < "Abdominal" < "Bola"; sem a dobra de acentos, "Ábaco" iria para o fim);
  - `primaryMuscle`/`secondaryMuscles` e `loadTypeLabel`.

**Tudo:** `make lint && make test && make check-client`.

## Verificação manual

Pré-requisitos: `make db-up`, `make migrate`, `make api` e um usuário criado.

1. `make seed` → `61 created, 0 updated, 0 unchanged`, saída `0`. De novo → `0 created, 0 updated, 61 unchanged`.
2. No `psql`: `SELECT count(*) FROM muscle_groups` = 13; os músculos do supino reto com `1.00`/`0.50`.
3. Editar o arquivo: tirar o primário de um exercício → `make seed` falha com a mensagem do exercício (`echo $?` ≠ 0) e nada muda no banco. Desfazer. Renomear um exercício e marcar outro como `active = false` → `0 created, 2 updated`, mesmos `id`. Apagar um bloco do arquivo → falha orientando `active = false`. Desfazer tudo e rodar `make seed` de novo.
4. `curl` em `GET /exercises` sem token → `401`; com token → lista com `contribution` numérica.
5. App (Expo Go, aparelho físico):
   - do perfil, tocar "Exercícios" → lista em ordem alfabética, com nome e grupo primário; "voltar" → perfil;
   - buscar "elevacao", "SUPINO", "supino halteres" e "xyz" (mensagem de nenhum resultado); apagar a busca → lista completa;
   - tocar num exercício → tipo de carga em português, primário e secundários; conferir uma flexão de braço ("Peso corporal");
   - um exercício marcado inativo (passo 3) não aparece na lista;
   - API parada → mensagem e "Tentar novamente", sem crash; subir a API e tentar de novo → lista;
   - sessão expirada (`ACCESS_TOKEN_TTL_MINUTES=1` e `make set-password`, como no slice 001) → volta ao login com o aviso.
6. PR aberto: `backend/test` e `js/check` verdes.

## Riscos e mitigação

- **Arquivo TOML fora do pacote instalado.** O `uv_build` precisa incluir o `.toml` do `src/gymvol/catalog/` no wheel; no desenvolvimento o pacote é editável e o problema não aparece. Mitigação: a tarefa 6 confere o conteúdo do wheel. Se o arquivo não entrar, configurar a inclusão no `pyproject.toml` ou, em último caso, mover o arquivo para `backend/catalog/` com o caminho padrão passado pelo `make seed` (`--file`), registrado no handoff.
- **`TRUNCATE` apagando os grupos** (risco da spec): o `muscle_groups` fica fora do `TRUNCATE`, e um teste falha se ele entrar. O `test_migrations` termina em `head`, que recria os grupos.
- **Conteúdo do catálogo errado:** o teste de conteúdo cobre o exemplo do ADR e a cobertura dos 13 grupos; o resto foi conferido pelo dono no anexo A. Corrigir depois é editar o arquivo e rodar `make seed` (até haver séries, no slice 003).
- **Renomear trocando nomes entre dois exercícios** (A vira o nome de B e vice-versa) esbarra no índice único de `lower(name)` no meio da transação: o seed falha com `IntegrityError` e nada é gravado. É raro; a mensagem orienta a fazer em duas execuções. Registrado no README.
- **Busca e ordenação no Hermes:** sem `normalize` e sem `Intl`, o comportamento é o mesmo do Jest. A verificação no aparelho inclui "elevacao".
- **Lista longa:** `FlatList` e filtro em memória sobre ~60 itens.
- **Seed em produção (slice 009):** idempotente, atômico, com lock e sem exclusão; o mesmo comando roda contra o banco remoto.
- **D4 com requisições simultâneas:** `cancel_attempt` remove a tentativa mais recente, não necessariamente a da requisição que falhou; a contagem fica certa e o `Retry-After` pode variar em segundos (documentado no código).
- **Push e PR são ações externas:** só com o OK do dono.

## Decisões deste plano que precisam do OK do dono

Os itens abaixo detalham premissas da spec. A aprovação do plano aprova todos, e a P7 vira o ADR-0017.

- **P1 — Arquivo de seed em TOML** dentro do pacote (`gymvol/catalog/exercises.toml`), lido com o `tomllib` (sem dependência nova), com `primary` + `secondary` por exercício e `active` opcional; comando `gymvol-catalog seed` e alvo `make seed`.
- **P2 — Uma rota só, `GET /exercises`**, com os músculos embutidos e o `slug` do exercício na resposta; sem rota de grupos musculares neste slice.
- **P3 — Restrições do banco:** primário sempre `1.0` (`CHECK`); secundário entre 0 e 1, gravado como `0.5` pelo seed, mas sem `CHECK` fixando o `0.5`, para o ajuste fino da Fase 3 não exigir migration (ADR-0001).
- **P4 — Navegação em pilha:** botão "Exercícios" no cabeçalho do perfil, lista e detalhe em `src/app/exercises/`. Abas ficam para quando houver 3+ destinos.
- **P5 — Catálogo em memória num contexto (`CatalogProvider`)**, recarregado a cada abertura da lista e reaproveitado pelo detalhe e, no slice 003, pelo seletor. Sem SQLite (D2).
- **P6 — Busca por palavras:** o nome precisa conter todas as palavras digitadas, em qualquer ordem e posição, sem acentos nem caixa ("supino halteres" acha "Supino reto com halteres"). Remoção de acentos por tabela própria, sem `normalize` nem `Intl`.
- **P7 — ADR-0017 "Catálogo de exercícios mantido por seed"**, que complementa o ADR-0008 (grupos por migration, slug imutável, seed atômico que nunca apaga).
- **P8 — D4 com `cancel_attempt(key)`** sem mudar a assinatura do `begin_attempt`.

## Anexo — slugs dos 61 exercícios

Chave estável de cada item do anexo A da spec (D3). Depois do primeiro `make seed`, o slug não muda; o nome pode ser corrigido à vontade.

| # | Nome | Slug |
|---|---|---|
| 1 | Supino reto com barra | `barbell_bench_press` |
| 2 | Supino inclinado com barra | `barbell_incline_bench_press` |
| 3 | Supino reto com halteres | `dumbbell_bench_press` |
| 4 | Supino inclinado com halteres | `dumbbell_incline_bench_press` |
| 5 | Supino na máquina | `machine_chest_press` |
| 6 | Crucifixo com halteres | `dumbbell_fly` |
| 7 | Crossover na polia | `cable_crossover` |
| 8 | Voador (peck deck) | `pec_deck` |
| 9 | Flexão de braço | `push_up` |
| 10 | Paralelas (mergulho) | `dip` |
| 11 | Barra fixa pronada | `pull_up` |
| 12 | Barra fixa supinada | `chin_up` |
| 13 | Puxada frontal na polia | `lat_pulldown` |
| 14 | Remada curvada com barra | `barbell_bent_over_row` |
| 15 | Remada unilateral com halter | `one_arm_dumbbell_row` |
| 16 | Remada baixa na polia | `seated_cable_row` |
| 17 | Remada cavalinho | `t_bar_row` |
| 18 | Pulldown com braços estendidos | `straight_arm_pulldown` |
| 19 | Levantamento terra | `deadlift` |
| 20 | Desenvolvimento com barra | `barbell_overhead_press` |
| 21 | Desenvolvimento com halteres | `dumbbell_shoulder_press` |
| 22 | Elevação lateral com halteres | `dumbbell_lateral_raise` |
| 23 | Elevação lateral na polia | `cable_lateral_raise` |
| 24 | Elevação frontal com halteres | `dumbbell_front_raise` |
| 25 | Crucifixo invertido com halteres | `dumbbell_reverse_fly` |
| 26 | Voador invertido | `reverse_pec_deck` |
| 27 | Face pull na polia | `cable_face_pull` |
| 28 | Rosca direta com barra | `barbell_curl` |
| 29 | Rosca alternada com halteres | `alternating_dumbbell_curl` |
| 30 | Rosca martelo com halteres | `dumbbell_hammer_curl` |
| 31 | Rosca Scott | `preacher_curl` |
| 32 | Rosca na polia | `cable_curl` |
| 33 | Tríceps na polia | `cable_triceps_pushdown` |
| 34 | Tríceps testa | `skull_crusher` |
| 35 | Tríceps francês | `overhead_triceps_extension` |
| 36 | Supino fechado | `close_grip_bench_press` |
| 37 | Rosca de punho | `wrist_curl` |
| 38 | Rosca de punho invertida | `reverse_wrist_curl` |
| 39 | Agachamento livre com barra | `barbell_back_squat` |
| 40 | Agachamento hack | `hack_squat` |
| 41 | Leg press 45° | `leg_press_45` |
| 42 | Cadeira extensora | `leg_extension` |
| 43 | Agachamento búlgaro com halteres | `dumbbell_bulgarian_split_squat` |
| 44 | Afundo com halteres | `dumbbell_lunge` |
| 45 | Stiff com barra | `barbell_stiff_leg_deadlift` |
| 46 | Mesa flexora | `lying_leg_curl` |
| 47 | Cadeira flexora | `seated_leg_curl` |
| 48 | Elevação pélvica com barra | `barbell_hip_thrust` |
| 49 | Glúteo na polia | `cable_glute_kickback` |
| 50 | Cadeira abdutora | `hip_abduction_machine` |
| 51 | Cadeira adutora | `hip_adduction_machine` |
| 52 | Panturrilha em pé | `standing_calf_raise` |
| 53 | Panturrilha sentado | `seated_calf_raise` |
| 54 | Abdominal no solo | `floor_crunch` |
| 55 | Abdominal na polia | `cable_crunch` |
| 56 | Elevação de pernas na barra | `hanging_leg_raise` |
| 57 | Abdominal na máquina | `machine_crunch` |
| 58 | Tríceps francês na polia | `cable_overhead_triceps_extension` |
| 59 | Desenvolvimento na máquina | `machine_shoulder_press` |
| 60 | Leg press horizontal unilateral | `single_leg_horizontal_leg_press` |
| 61 | Elevação pélvica na máquina | `machine_hip_thrust` |
