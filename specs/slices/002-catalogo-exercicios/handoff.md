# Handoff — Slice 002 — Catálogo de exercícios

- **Concluído em:** 20/12/2026, depois de 1 rodada de QA ([qa.md](qa.md)), "aprovado com ressalvas" e sem bloqueantes
- **Commits/PR:** [#5](https://github.com/mpinheiro19/gym-vol-tracker/pull/5) (branch `slice/002-catalogo-exercicios`)

## Entregue

- **Banco:**
  - migration `0003` com `muscle_groups` (os 13 grupos do ADR-0001, inseridos pela própria migration), `exercises` (com `slug` estável) e `exercise_muscles`;
  - regras no banco: um primário no máximo, músculo sem repetição, primário com contribuição `1`, `role` e `load_type` válidos, nome único sem diferenciar maiúsculas e `slug` em `snake_case` (ADR-0017).
- **Seed:**
  - `backend/src/gymvol/catalog/exercises.toml`, com os 61 exercícios do anexo A da spec e os slugs do anexo do plan;
  - `make seed` (`gymvol-catalog seed [--file]`): atômico, idempotente, com advisory lock. Relata quantos exercícios foram criados, atualizados e mantidos. Valida o arquivo inteiro e lista todos os problemas. Nunca apaga: se um exercício do banco sumir do arquivo, falha e orienta a usar `active = false`;
  - o `.toml` entra no wheel (conferido com `uv build`).
- **API:** `GET /exercises` (`listExercises`), protegida. Devolve todos os exercícios, ativos e inativos, ordenados por `id`, com os músculos embutidos: primário primeiro, depois os secundários na ordem do ADR-0001, com `contribution` como `number` (ADR-0016).
- **Contrato:** cliente regenerado; tipos `Exercise`, `ExerciseMuscle`, `LoadType` e `MuscleRole` exportados por `@gymvol/api-client`.
- **App:**
  - botão "Exercícios" no cabeçalho do perfil → tela "Exercícios" (`src/app/exercises/index.tsx`) com a lista dos ativos em ordem alfabética, nome e grupo primário, busca e estados de carregamento, erro (com "Tentar novamente") e "nenhum resultado";
  - detalhe (`src/app/exercises/[id].tsx`): tipo de carga em português, primário e secundários;
  - `CatalogProvider`/`useCatalog()` (catálogo em memória, recarregado a cada abertura da lista) e `ExerciseList` (componente reutilizável);
  - lógica pura em `src/catalog/search.ts`: dobra de acentos por tabela própria, busca por palavras e ordenação sem `localeCompare`.
- **Dívida do slice 001 (D4):** um login que termina em erro do servidor não conta mais para o bloqueio (`LoginRateLimiter.cancel_attempt`).
- **Documentos:** ADR-0017; PRD v1.5 (escopo do `user_id`) e v1.6 (`slug` na seção 10; seed inicial feito); README; `STATUS.md`.
- **Testes:** 168 no backend (57 novos) e 56 no JS (15 novos).
- **QA:** 1 rodada, "aprovado com ressalvas". Os 2 achados menores foram respondidos com documentação: renomeação em cadeia no README e o passo de sair e entrar de novo no roteiro do dono.

## Critérios de aceite

Verificados pelo dev e reverificados pelo QA na rodada 1:


- [x] **13 grupos e `test_migrations`:** `test_migrations.py` compara os grupos com uma tabela literal do ADR-0001 (oráculo independente da migration), cobre upgrade e downgrade das 3 tabelas e verifica que os grupos sobrevivem ao `TRUNCATE` das fixtures.
- [x] **Seed num banco vazio:** `test_catalog_seed.py::test_repository_file_seeds_an_empty_catalog` (saída `0`, `61 created, 0 updated, 0 unchanged`, 1 primário `1.0` e secundários `0.5` por exercício). Manual: `make seed` no banco de dev e conferência no `psql` (13 grupos; supino reto com `chest 1.00`, `triceps 0.50` e `front_side_delts 0.50`).
- [x] **Segunda execução:** `test_second_run_changes_nothing` (mesmos `id`, mesmas contagens, `0 created, 0 updated, 61 unchanged`). Manual: idem.
- [x] **Arquivo inválido não grava nada:** `test_invalid_file_writes_nothing` (8 casos, com um exercício novo e válido no mesmo arquivo, que também não é gravado) e `test_catalog_file.py` (cada regra, sem banco). Manual: tirar o primário das paralelas → `make seed` com saída `≠ 0` e a mensagem `exercise #10 'dip': no primary muscle`.
- [x] **Mudança preserva o `id`:** `test_changes_to_an_existing_exercise_keep_its_id` (nome, primário, secundários e `active`). Manual: renomear um exercício e desativar outro → `0 created, 2 updated, 59 unchanged`, mesmos `id`.
- [x] **Exercício removido do arquivo:** `test_exercise_removed_from_the_file_fails_and_writes_nothing`. Manual: apagar o bloco do `wrist_curl` → falha com a orientação de usar `active = false`.
- [x] **Conteúdo do arquivo:** `test_catalog_content.py` (supino reto conforme o ADR-0001 e a US-1.2; cada um dos 13 grupos é primário de algum exercício ativo; 61 exercícios).
- [x] **Leitura do catálogo:** `test_catalog_api.py` (61 itens, campos, ordem dos músculos, `contribution` numérica, inativos incluídos, catálogo vazio). Manual: `curl` com token → 61 itens.
- [x] **`401` sem token:** `test_route_protection.py` cobre `GET /exercises` (asserção explícita), sem mudar `PUBLIC_PATHS`. Manual: `curl` sem token → `401`.
- [x] **Cliente gerado:** `make check-client` passa; `test_catalog_api.py::test_contract_types` (`operationId`, `type: number`, `enum`).
- [x] **App no Android físico (Expo Go): verificado pelo dono em 20/12/2026.** O dono seguiu o roteiro abaixo (lista, busca, detalhe, exercício inativo, API parada, sair e entrar de novo, sessão expirada) e confirmou que tudo funcionou. Evidências do dev, antes:
  - teste Jest da busca e da ordenação (`search.test.ts`);
  - teste Jest temporário, não commitado, com o cliente gerado contra a API local e o catálogo real: 61 exercícios; "elevacao" → as 6 elevações; "SUPINO" → os 6 supinos; "supino halteres" → 2; a lista começa por "Abdominal na máquina / Abdômen";
  - `expo export --platform android` sem erros.
- [x] **D4:** `test_auth.py::test_server_errors_do_not_count_towards_the_block` (6 logins com o banco inalcançável → `500`; depois, com o banco de volta, o login certo → `200`). O teste falha sem a correção (`429`). Testes unitários de `cancel_attempt` em `test_rate_limit.py`. A dívida saiu do `STATUS.md`.
- [x] **CI verde:** `backend` e `js` com `success` no commit `01610f2`, o último com mudança de código (registrado pelo QA na rodada 1). Os commits seguintes são só de documentação.

### Roteiro de verificação do dono (Expo Go), executado em 20/12/2026

Antes: `make migrate` (migration `0003`) e `make seed`.

1. No perfil, tocar "Exercícios" (canto superior direito) → lista em ordem alfabética, com nome e grupo primário. O "voltar" retorna ao perfil.
2. Buscar "elevacao", "SUPINO", "supino halteres" e "xyz" (mensagem de nenhum resultado). Apagar a busca → lista completa.
3. Tocar num exercício → tipo de carga, primário e secundários. Conferir a "Flexão de braço" ("Peso corporal").
4. Marcar um exercício com `active = false` no arquivo, rodar `make seed` e reabrir a lista → ele não aparece. Desfazer e rodar `make seed` de novo.
5. Parar a API → abrir "Exercícios" → mensagem e "Tentar novamente", sem crash. Subir a API e tentar de novo → lista.
6. Sair pelo perfil → entrar de novo → abrir "Exercícios" → a lista carrega de novo, sem tela em branco nem aviso de sessão expirada. O "voltar" a partir do detalhe e da lista funciona como antes (QA rodada 1, achado 2).
7. Sessão expirada (`ACCESS_TOKEN_TTL_MINUTES=1` e `make set-password`, como no slice 001) → volta ao login com o aviso.

## Desvios do plano

- **Teste da D4 com banco inalcançável.** O plan sugeria trocar a sessão por uma que levanta `OperationalError`. O teste aponta o `get_engine` para `127.0.0.1:1`, que é o caso real (banco fora) e passa pelo mesmo caminho.
- **Dobra de acentos aplicada antes do `toLowerCase`.** A tabela inclui as maiúsculas acentuadas, e o `toLowerCase` só precisa tratar ASCII. Assim, a busca não depende do mapeamento Unicode de maiúsculas do motor JS (Hermes).
- **O detalhe mostra "Exercício desativado."** quando aberto para um exercício inativo. Hoje isso não acontece pela lista; serve ao histórico do slice 003.
- **`seeded_catalog` chama `seed_catalog` direto**, sem passar pela CLI. A CLI tem testes próprios.
- **ADR-0017 já criado como "Aceito"**, porque a aprovação do plan aprovou a P7.
- **PRD:** o cabeçalho dizia v1.3 desde a v1.4. Foi corrigido para v1.6.
- **Renomeação no seed (QA rodada 1, achado 1):** um exercício não pode receber, na mesma execução, um nome que outro ainda tem no banco (troca ou cadeia). O README explica como fazer em duas execuções. A mensagem da CLI cita só a troca, mas o seed falha sem gravar nada nos dois casos.
- **Ambiente do dev:**
  - Docker indisponível: os testes rodaram num Postgres 16 local (o compose usa o 17), com o mesmo usuário, senha e banco do `.env.example`;
  - `uv` atualizado para a 0.14 via `pip`;
  - Node 22 em vez do 24 do `.nvmrc`. O pnpm só avisa;
  - `docs.expo.dev` inacessível, como no slice 001. As APIs do Expo Router (`Link asChild`, `useLocalSearchParams`, `Stack.Screen` dentro da tela) foram conferidas nos tipos do `expo-router@58.1.1`.

## Dívidas técnicas criadas

- Nenhuma até aqui.

## Para o próximo slice (003 — registro de série online)

- **Catálogo na API:** `GET /exercises` devolve ativos e inativos. Os tipos vêm de `@gymvol/api-client` (`Exercise`, `ExerciseMuscle`, `LoadType`).
- **Seletor de exercício:** use `useCatalog()` (`src/catalog/CatalogProvider.tsx`) e o componente `ExerciseList` com `onSelect`. O provider fica no `_layout.tsx`, com `key` ligada à sessão. Chame `reload()` ao abrir o seletor se `status.kind` for `idle`.
- **`load_type` com séries (ADR-0002):** o seed hoje aceita trocar o `load_type`. Quando existir `workout_sets`, o seed (`gymvol/catalog/seed.py`) precisa recusar a troca para exercícios com séries, com teste.
- **Fixtures:** inclua `workout_sets` no `TRUNCATE` do `conftest.py`. Não inclua `muscle_groups`: os grupos vêm da migration, e `test_muscle_groups_survive_the_per_test_truncate` falha se eles sumirem. Testes que precisam do catálogo usam a fixture `seeded_catalog`.
- **FK das séries:** `exercises` nunca é apagado pelo seed. Use `ON DELETE RESTRICT` no `exercise_id` das séries.
- **Decimais:** o `weight_kg` das séries segue o padrão de `gymvol.profile_rules` (ADR-0016). A `contribution` usa o tipo `Contribution` de `gymvol.catalog.rules`.
- **Catálogo offline:** fica para o slice 004 (decisão D2), junto com a outbox e o `expo-sqlite`.
- **Antes de testar no aparelho:** `make migrate` e `make seed`.

## Checklist do DoD (ADR-0012 + ADR-0013)

- [x] QA aprovado, sem bloqueantes abertos ([qa.md](qa.md)): 1 rodada, "aprovado com ressalvas"
- [x] Critérios de aceite verificados (os do app, pelo dono num Android físico)
- [x] Testes e lint passando (local + CI)
- [x] `specs/STATUS.md` atualizado
- [x] `README.md` atualizado
- [x] ADRs novos para decisões de arquitetura: 0017
- [x] PRD atualizado: v1.5 e v1.6
