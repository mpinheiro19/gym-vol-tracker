# QA — Slice 002 — Catálogo de exercícios

> Escrito por um agente de QA em sessão nova ([ADR-0013](../../adr/0013-agentes-em-sessao-nova-para-spec-plan-e-qa.md)). O QA não altera código nem outros documentos do slice. Cada rodada nova é adicionada ao final; as anteriores não são apagadas.

## Rodada 1 — 20/12/2026

- **Commit avaliado:** `01610f2` (branch `slice/002-catalogo-exercicios`, [PR #5](https://github.com/mpinheiro19/gym-vol-tracker/pull/5)), comparado com `origin/main` (`36701b6`, merge do slice 001)
- **Veredito:** aprovado com ressalvas (sem bloqueantes; os critérios do app no aparelho continuam pendentes do dono)

### Verificações executadas

O "Como rodar" do README mudou em relação à `main` (`make seed` entrou no passo a passo), então os comandos rodaram num **clone limpo** da branch, além do próprio repo.

| Verificação | Comando / método | Resultado |
|---|---|---|
| Lint (repo) | `make lint` | ok (ruff, eslint, prettier, typecheck) |
| Testes (repo) | `make test` | ok: backend 168 passed; JS 7 suítes, 56 testes |
| Contrato (repo) | `make check-client` | ok (sem diff em `packages/api-client`) |
| CI do commit `01610f2` | `gh run list --branch slice/002-catalogo-exercicios` | `backend`: success (run 50664838908); `js`: success (run 50664838987) |
| Clone limpo, setup | `git clone -b slice/002-catalogo-exercicios`; `cp .env.example .env`; `cp apps/mobile/.env.example apps/mobile/.env`; `make install`; `make migrate`; `make seed` (2×) | ok. Migrations `0001 → 0003`. 1ª execução: `61 created, 0 updated, 0 unchanged`; 2ª: `0 created, 0 updated, 61 unchanged`. Banco próprio do QA (`gymvol_qa002`, criado e apagado pelo QA), no Postgres 16 local já em execução; `make db-up` não foi rodado (ver ambiente) |
| Clone limpo, qualidade | `make lint`, `make test`, `make check-client` | ok (168 + 56 testes) |
| Banco depois do seed | `psql`: grupos, supino reto, exercícios sem exatamente 1 primário | 13 grupos; supino reto `chest 1.00`, `triceps 0.50`, `front_side_delts 0.50`; nenhum exercício com ≠ 1 primário |
| Conteúdo do seed × spec × plan | script Python: `exercises.toml` contra o anexo A da spec (nome, `load_type`, primário, secundários) e o anexo de slugs do plan | 61 × 61 × 61, **0 divergências** (inclui os itens 57–61 da conferência do dono) |
| Seed com arquivo inválido | `gymvol-catalog seed --file` com 15 variações, cada uma com um exercício novo e válido no fim | todas com saída `1`, mensagem `exercise #N 'slug': …` e o banco intacto (61 exercícios, o válido não gravado): sem primário, `primary = ""`, dois primários, slug de músculo inexistente, músculo repetido, primário repetido no secundário, slug duplicado, nome duplicado (só caixa; e caixa com acento, `ELEVAÇÃO…`), nome vazio, nome só com espaços, nome com NBSP no fim, `load_type = "assisted"`, slug fora do `snake_case`, exercício removido do arquivo (`wrist_curl` → orienta `active = false`) |
| Mudança preserva o `id` | renomear o supino reto, desativar `wrist_curl`, trocar o primário do terra para `hamstrings` | `0 created, 3 updated, 58 unchanged`; mesmos `id` (1, 19, 37), `is_active` e músculos refletidos; `make seed` com o arquivo original volta tudo (`3 updated`) |
| API manual | API do clone na porta 8765; usuário criado pela CLI | `GET /exercises` sem token → `401`; com token inválido → `401`; com token → 61 itens, primário primeiro, `contribution` numérica (`1.0`/`0.5`) |
| D4 com banco inalcançável | segunda API com `DATABASE_URL=postgresql+psycopg://x:x@127.0.0.1:1/x` na porta 8766; 7 logins com senha errada | `500` nas 7 (nenhum `429`); `/health` → `degraded` |
| Wheel | `uv build --project backend` | `gymvol/catalog/exercises.toml` está no wheel |

### Critérios de aceite

| Critério (spec) | Status | Evidência |
|---|---|---|
| 13 grupos do ADR-0001 e `test_migrations` com upgrade e downgrade | ok | `psql` no clone (13); `test_migrations.py` compara com tabela literal e verifica que os grupos sobrevivem ao `TRUNCATE` |
| Seed num banco vazio via `make`, saída `0`, contagens, 1 primário `1.0` e secundários `0.5` | ok | `make seed` no clone (`61 created…`); consulta de primários; `test_catalog_seed.py` |
| Segunda execução não muda nada | ok | `make seed` 2× no clone (`0 created, 0 updated, 61 unchanged`); `test_second_run_changes_nothing` |
| Arquivo inválido: saída ≠ 0, mensagem com exercício e problema, nada gravado | ok | 15 variações acima; `test_invalid_file_writes_nothing`, `test_catalog_file.py` |
| Mudança de nome/primário/secundários/ativo preserva o `id` | ok | execução manual acima; `test_changes_to_an_existing_exercise_keep_its_id` |
| Exercício do banco ausente do arquivo → falha orientando `active = false`, nada gravado | ok | execução manual (`wrist_curl`); `test_exercise_removed_from_the_file_fails_and_writes_nothing` |
| Supino reto conforme ADR-0001/US-1.2; cada grupo primário de ≥ 1 ativo, por teste | ok | `test_catalog_content.py`; `psql` |
| Leitura do catálogo com todos os campos e `contribution` como `number` | ok | `curl` (61 itens); `test_catalog_api.py` |
| `401` sem token/token inválido; `test_route_protection` cobre a rota sem mudar `PUBLIC_PATHS` | ok | `curl`; asserção `("GET", "/exercises")` em `test_route_protection.py`; `PUBLIC_PATHS` sem mudança |
| Cliente TS expõe rota e tipos; `make check-client` passa | ok | `make check-client` no repo, no clone e no CI; `listExercises`, `Exercise`, `ExerciseMuscle`, `LoadType`, `MuscleRole` em `packages/api-client` |
| App: chegar a "Exercícios" pela área logada, perfil acessível | pendente do dono | código: botão no `headerRight` do perfil (`_layout.tsx`), pilha `exercises/index` e `exercises/[id]` |
| App: só ativos, ordem alfabética, nome + grupo primário | pendente do dono | `visibleExercises` filtra `is_active` e ordena com `compareByName`; Jest cobre |
| App: busca sem caixa/acento em qualquer posição, mensagem sem resultado, apagar volta a lista; Jest | pendente do dono (Jest: ok) | `search.test.ts` ("SUPINO", "elevacao", vazio, sem resultado); busca por palavras conforme a P6 do plan aprovado |
| App: detalhe com tipo de carga em português e primário separado dos secundários | pendente do dono | `exercises/[id].tsx` + `loadTypeLabel` (Jest) |
| App: API parada/erro HTTP → mensagem e "Tentar novamente"; sessão expirada → login | pendente do dono | `CatalogProvider` usa `requestFailureMessage`; 401 não vira erro na tela (o layout leva ao login) |
| Itens do app verificados no Android físico com Expo Go | pendente do dono | roteiro no handoff |
| D4: login que termina em `500` não conta para o bloqueio, com teste; dívida sai do `STATUS.md` | ok | `test_server_errors_do_not_count_towards_the_block`, `test_rate_limit.py`; manual na API com banco inalcançável (7 × `500`, sem `429`); dívida removida do `STATUS.md` |
| `make lint`, `make test`, `make check-client` local e CI | ok | repo e clone limpo; CI verde no `01610f2` |
| DoD: README, `STATUS.md`, PRD, ADR, handoff com instruções para o 003 | ok (parcial, esperado em QA) | README (seed no "Como rodar", manutenção do catálogo, estrutura), `STATUS.md` em `qa`, PRD v1.5/v1.6, ADR-0017 e índice, handoff em rascunho com a seção do slice 003. Falta só o fechamento |

### Achados

| # | Severidade | Achado | Evidência | Sugestão |
|---|---|---|---|---|
| 1 | menor | Uma renomeação **em cadeia** no mesmo seed também falha, não só a troca entre dois nomes. Se um exercício recebe o nome que outro está largando na mesma execução, o seed aplica os nomes na ordem do arquivo, e o índice `uq_exercises_name_lower` recusa o primeiro. O estado final do arquivo é válido, e nada é gravado (atômico). A mensagem e o README só falam em "trocar o nome de dois exercícios entre si". | `gymvol/catalog/seed.py` (loop de atualização); teste manual: supino reto → "Supino inclinado com barra" e o inclinado → nome novo, ambos no mesmo arquivo → `IntegrityError … uq_exercises_name_lower`, saída `1` | Ampliar o texto do README e da mensagem da CLI ("um exercício que recebe o nome de outro, mesmo que o outro também mude, exige duas execuções"), ou aplicar as mudanças de nome em duas fases (nome temporário e depois o final) dentro da transação |
| 2 | menor | A recomendação de verificação no aparelho não cobre **sair e entrar de novo**. O `CatalogProvider` passou a envolver o `<Stack>` com `key` ligada à sessão. Por isso o navegador inteiro é remontado a cada login/logout, o que muda o caminho do fluxo de sessão do slice 001. Os testes Jest não exercitam telas. | `apps/mobile/src/app/_layout.tsx` (`<CatalogProvider key={signedIn ? …}>`); roteiro do handoff, passo 6 (só a sessão expirada) | Incluir no roteiro do dono: logout pelo perfil → login de novo → abrir "Exercícios" (lista recarregada, sem tela em branco nem aviso), e o "voltar" a partir do detalhe e da lista |

### Conformidade

- **ADRs:**
  - ADR-0001: 13 grupos literais na migration, primário `1.0` (CHECK) e secundário `0.5` (gravado pelo seed, sem CHECK fixo, conforme a P3);
  - ADR-0002: `load_type` restrito por CHECK; a guarda contra troca com séries fica para o 003 e está no handoff;
  - ADR-0004: nenhum cálculo de métrica no cliente (a busca e a ordenação não são métricas);
  - ADR-0010: cache SQLite adiado para o 004 (D2), registrado no `STATUS.md`;
  - ADR-0014: rota no router protegido, `PUBLIC_PATHS` intacto, sem `include_in_schema=False`;
  - ADR-0015: telas em `src/app/` dentro do `Stack.Protected`;
  - ADR-0016: `contribution` como `number` no contrato;
  - ADR-0017 (novo, Aceito): seguido pelo código (TOML no pacote, slug imutável, seed atômico com advisory lock, nunca apaga).
- **DoD (ADR-0012):** QA em curso. Lint, testes e CI ok. README, `STATUS.md`, PRD e ADR atualizados. Faltam a verificação do dono no aparelho e o fechamento do handoff.
- **Documentação:**
  - README: comando de seed no "Como rodar" e na tabela, regras de manutenção do catálogo, estrutura com `catalog/`;
  - `STATUS.md`: slice 002 em `qa`, dívida do 001 removida, D2 anotada no 004;
  - handoff: rascunho completo, com os desvios do plano e as instruções para o 003;
  - `CLAUDE.md`: sem mudança necessária.
- **Ambiente do QA (não são achados do slice):**
  - o `uv` padrão do PATH (`~/.local/bin/uv`, 0.11) não atende ao `required-version >= 0.14`, e o `make` falha com ele. Os comandos rodaram com o `uv` 0.14 de `/usr/local/bin`. O README já documenta o pré-requisito;
  - Docker não foi usado. Os testes usaram o Postgres 16 local, já em execução, e não o 17 do compose;
  - Node 22, em vez do 24 do `.nvmrc`;
  - `expo export` não foi rodado (hosts do Expo bloqueados pela rede da sessão).

### Resposta do dev

| # | Ação | Commit / justificativa |
|---|---|---|
| 1 | **Documentação, sem mudança de código.** O README passa a dizer que um exercício não pode receber, na mesma execução, um nome que outro ainda tem no banco, seja na troca, seja na cadeia, e explica como fazer em duas execuções. O handoff registra o caso. A aplicação em duas fases não foi feita: o caso é raro (o catálogo muda pouco e só pelo dono), o seed falha sem gravar nada, e o ADR-0017 (Aceito) já registra essa consequência. A mensagem da CLI continua citando só a troca. | commit de documentação desta resposta |
| 2 | **Documentação.** O roteiro do dono no handoff ganhou o passo 6: sair, entrar de novo, abrir "Exercícios" e testar o "voltar" a partir do detalhe e da lista. A verificação no aparelho está em curso com o dono. | commit de documentação desta resposta |

Pelo `CLAUDE.md`, a resposta só traz ajustes de documentação, sem mudança de código, então não há nova rodada de QA.

**Verificação do dono (20/12/2026):** o dono seguiu o roteiro do handoff num Android físico com Expo Go, incluindo o passo novo do achado 2, e confirmou que tudo funcionou. Os critérios do app marcados como "pendente do dono" passam a "ok (verificado pelo dono)".
