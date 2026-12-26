# QA — Slice 007 — Deload + tendência + lista "Atenção"

> Escrito por agentes de QA em sessão nova ([ADR-0013](../../adr/0013-agentes-em-sessao-nova-para-spec-plan-e-qa.md)). A pedido do dono, cada rodada tem **dois agentes independentes**, um por parte do [plan](plan.md): A (troca de conta) e B (tendência, "Atenção", deload e limiar, mais as verificações comuns). Eles devolvem os relatórios, e o dev os reúne aqui sem mudar vereditos nem severidades. Os achados levam o prefixo da parte.

## Rodada 1 — 26/12/2026

- **Commit avaliado:** `21a0884` (branch `slice/007-deload-tendencia-atencao`)
- **Veredito:** aprovado com ressalvas (Parte A: aprovado com ressalvas; Parte B: aprovado com ressalvas). Nenhum bloqueante. Faltam o CI e a verificação do dono no Android.

### Verificações executadas

| Parte | Verificação | Comando / método | Resultado |
|---|---|---|---|
| A, B | Lint | `make lint` | ok, no repositório e no clone limpo. O proxy do ambiente recusou `cdp.expo.dev`, sem efeito |
| B | Testes | `make test` | ok no repositório e no clone: backend 411; JS 34 suítes, 292 testes (Node 22.24; o projeto pede 24) |
| A, B | Contrato | `make check-client` | ok, sem diff |
| B | Clone limpo | "Como rodar" do README, com migration de `0004` para `0005`, seed e 2 usuários | ok. O `make db-up` não foi usado: a porta 5432 já estava ocupada, e o agente usou um banco próprio |
| B | Bundle Android | `pnpm expo export --platform android` | ok |
| A | Leitura do código | sessão, `authFetch`, `tokenStore`, dono, motor, telas, migration v4 | os 7 caminhos da spec estão fechados; `useDatabase()` só restou em leituras, no catálogo e em `week_metrics` |
| A | Teste aleatório | 150 cenários de até 8 logins alternados, com latência aleatória, token expirado, registros e `GET /sets/day` concorrentes | ok: nenhuma série na conta ou no aparelho errado; tudo completo quando o dono volta |
| A | Mutação | 18 alterações na Parte A | 12 detectadas, 6 não (A3) |
| B | API com HTTP real | roteiro do plan, validação e acesso, banco descartável | ok: −50% e em "Atenção", deload, `204` repetidos, `422` e `401` esperados |
| B | Oráculo independente | 60 históricos aleatórios (4 fusos, limiares, deloads, aquecimentos, excluídas, carga 0, 00h00 e 23h59) contra um cálculo escrito a partir da spec | 959 classificações e 143 itens de "Atenção", **0 divergências** |
| B | Módulos do app com a API real | Jest temporário no clone | ok |
| B | Banco indisponível | API na porta 8766 | `/health` → `503`, `degraded` |
| B | Mutação | 15 no backend, 10 no app | backend: 15 detectadas; app: 8 detectadas, 2 não (B4) |
| A, B | CI | `gh api` | 0 checks: a branch não tem PR (B1) |

Os dois agentes removeram as cópias e os bancos que criaram.

### Critérios de aceite

| Critério (spec) | Status | Evidência |
|---|---|---|
| API: exemplos (US-4.3) | ok | `test_trend.py`, `test_metrics_trend.py`; oráculo |
| API: semana corrente | ok | `test_the_current_week_counts_only_after_it_ends`; oráculo |
| API: métrica certa | ok | `test_each_item_uses_its_own_lens` |
| API: séries não válidas | ok | `test_warmups_and_deleted_sets_do_not_count`; oráculo |
| API: recálculo | ok | `test_changing_past_sets_changes_the_next_read` |
| API: fronteiras | ok | `test_sunday_night_belongs_to_the_week_that_ends`; oráculo |
| API: "Atenção" (US-5.3) | ok | `test_attention_lists_what_regresses_by_decrease`; oráculo |
| API: marcar e desmarcar (US-4.2) | ok | `test_deload_weeks.py`, `test_metrics_trend.py`; HTTP real |
| API: números preservados | ok | `test_deload_leaves_the_window_and_changes_no_total` |
| API: validação | ok | `test_invalid_weeks_are_refused_and_nothing_is_written`; HTTP real |
| API: limiar | ok | `test_profile.py`, `test_migrations.py`, `test_metrics_trend.py`; HTTP real |
| API: acesso | ok | `test_route_protection.py` e testes de isolamento; HTTP real |
| App: status em "Semana" (US-5.1) | pendente do dono | passos 2 e 9; textos em `weekView.test.ts` |
| App: "Atenção" | pendente do dono | passos 2 e 3; `weekView.test.ts` |
| App: deload | pendente do dono | passo 5; `deloadWeeks.test.ts` |
| App: limiar | pendente do dono | passo 4; `profileForm.test.ts`, `messages.test.ts` |
| App: offline | pendente do dono | passo 6; `weekQuery.test.ts`, `deloadWeeks.test.ts` |
| App: atualização com a cópia antiga | ok | `migrations.test.ts` (v4) |
| Troca de conta: download | ok | `accountSwitch.test.ts`, `engine.test.ts`; teste aleatório |
| Troca de conta: retomada | ok | `accountSwitch.test.ts`; teste aleatório |
| Troca de conta: envio | ok | `accountSwitch.test.ts` |
| Troca de conta: respostas atrasadas | ok | `sessionManager.test.ts`, `accountSwitch.test.ts` (ver A2) |
| Troca de conta: aparelho sem séries | ok | `accountSwitch.test.ts`, `owner.test.ts` |
| Troca de conta: mesmo usuário | ok | `accountSwitch.test.ts` |
| Troca de conta: registro no aparelho de outro usuário (D7) | pendente do dono | passo 7; lógica em `owner.test.ts`, telas conferidas por leitura |
| Troca de conta: limpeza (D8) | pendente do dono | passo 1; `migrations.test.ts` (v4) |
| `make lint`, `make test` e `make check-client`, local e no CI | ok local; CI pendente | B1 |
| DoD e ADRs | pendente (fechamento) | ADR-0019 aceito e ADR-0005 substituído |

### Achados

| # | Severidade | Achado | Evidência | Sugestão |
|---|---|---|---|---|
| A1 | menor | "Sair" com a sessão já inválida no servidor mostra "Sua sessão expirou". Regressão em relação à `main` | `sessionManager.ts`, `signOut` e `onSessionExpired`; reproduzido com API falsa | Marcar a sessão como "saindo" |
| A2 | menor | Se a sessão termina durante a leitura do **corpo**, a resposta é entregue a quem pediu, ao contrário do ADR-0020. Não há mistura: o motor e a gravação conferem de novo | `authFetch.ts`, `send`; reproduzido com corpo em streaming | Ler o corpo dentro do `send` ou ajustar o ADR |
| A3 | menor | Podem ser removidos sem falha de teste: (a) a fila do `tokenStore`; (b) o `abort` antes de limpar o store; (c) o `userDb` no motor | mutação, 292 de 292 passando | Testes para os três |
| A4 | menor (já existia) | "Sair" com o access token expirado deixa um refresh token válido no servidor | `signOut` com `authFetch.ts` e `api/auth.py`; reproduzido, igual à `main` | Dívida, ou repetir o logout |
| A5 | menor (já existia em parte) | Se o secure store falhar ao apagar, a sessão pode voltar na reabertura | `sessionManager.ts`; por leitura | Registrar a limitação |
| B1 | importante (processo) | O CI não rodou: os workflows só disparam em PR ou em push na `main` | `check-runs` → 0 | Abrir o PR antes do fechamento |
| B2 | menor | "sem séries nas últimas 2 semanas completas" fica falso com um deload recente que tem séries | API real: supino há 5, 4 e 1 semanas, a última marcada | Citar o deload no texto e avisar o dono (muda o P5) |
| B3 | menor | Quem marca um deload e volta antes da resposta pode ver o status antigo até o próximo foco ou sync | `deloads.tsx`, `change()`; por leitura, não reproduzido | `refreshWeek` depois de gravar |
| B4 | menor | Sem teste que as proteja: "Ainda faltam dados" só com **todos** os músculos sem status; "sem séries" vem de `no_recent_sets` | mutação em `weekView.ts` | Dois casos em `weekView.test.ts` |
| B5 | menor | O `eslint` direto acusa `set-state-in-effect` também em `deloads.tsx` e `SyncProvider.tsx` | `npx eslint src` | Ampliar a dívida do slice 003 |
| B6 | menor | Tarefas do `plan.md` desmarcadas | `plan.md` | Marcar |

### Conformidade

- **ADRs:** 0001, 0002, 0004, 0006, 0009, 0010, 0014, 0016 e 0019 ok. 0020 ok, com a ressalva do A2.
- **DoD (ADR-0012):** faltam o CI, a verificação do dono e o fechamento.
- **Documentação:** PRD v1.11, README, `STATUS.md` e roteiro do handoff conferidos.

### Resposta do dev

| # | Ação | Commit / justificativa |
|---|---|---|
| A1 | corrigido | `e004a31`, com teste |
| A2 | corrigido no ADR | O ADR-0020 descreve o limite. Reconstruir a resposta dentro do `send` traria risco no aparelho sem ganho para os dados |
| A3 | corrigido | `e004a31`: três testes; cada um falha sem a proteção que cobre |
| A4 | virou dívida | `STATUS.md` |
| A5 | documentado | Limitação no ADR-0020 e no handoff |
| B1 | pendente | O PR depende da autorização do dono |
| B2 | corrigido | `c937bfe`: "sem séries nas últimas 2 semanas completas fora de deload"; P5 atualizado no plan |
| B3 | corrigido | `c937bfe`: busca de novo quando a resposta chega com a tela já fechada |
| B4 | corrigido | `c937bfe`, dois casos novos |
| B5 | virou dívida | Acrescentado à dívida do slice 003 |
| B6 | corrigido | Tarefas marcadas |

## Rodada 2 — 26/12/2026

- **Commit avaliado:** `75a8d8b` (branch `slice/007-deload-tendencia-atencao`)
- **Veredito:** aprovado com ressalvas (Parte A: aprovado com ressalvas; Parte B: aprovado com ressalvas). Nenhum bloqueante. Faltam o CI (B1) e a verificação do dono no Android.

### Verificações executadas

| Parte | Verificação | Comando / método | Resultado |
|---|---|---|---|
| A, B | Lint | `make lint` | ok (Node 22.24; o projeto pede 24). O proxy recusou `cdp.expo.dev`, sem efeito |
| B | Testes | `make test`, com banco próprio | ok: backend 411; JS 34 suítes, 296 testes |
| A, B | Contrato | `make check-client` | ok, sem diff |
| A, B | Diff desde a rodada 1 | `git diff 21a0884..HEAD` | só app, testes e documentos. Backend e contrato não mudaram: o oráculo e as mutações do backend continuam valendo |
| A | Teste aleatório | 150 cenários de 2 a 8 logins alternados, com renovação aceita e recusada | ok: nenhuma série na conta errada; tudo completo quando o dono volta |
| A | Casos dirigidos | "Sair" com token expirado, expiração real, `refreshWeek` de sessão encerrada, resposta de A retida até B entrar | ok |
| A | Mutação | 16 alterações na Parte A | 12 detectadas, inclusive as do A1 e do A3. Das 4 restantes, uma é o A6, e três não têm efeito alcançável pela interface |
| B | API com HTTP real | banco descartável | ok: −25%, −12,5% com deload, volta a −25%; `204`, `422` e `401` esperados |
| B | Telas reais com a API real | `week.tsx`, `deloads.tsx` e `profile.tsx` no Jest com jsdom, componentes nativos simulados e atraso na rede | ok para marcar, desmarcar, offline e B3; revelou B7 e B8. Não substitui o Android |
| B | Mutação do B2 e do B4 | 4 alterações em `weekView.ts` | 4 detectadas |
| B | Bundle Android | `expo export --platform android` | ok |
| B | Banco indisponível | API na porta 8766 | `/health` → `503`, `degraded` |
| A, B | Clone limpo | — | não refeito: README e setup não mudaram desde a rodada 1 |
| A, B | CI | `gh api` | 0 checks: a branch não tem PR (B1) |

### Achados da rodada 1

| # | Situação | Evidência |
|---|---|---|
| A1 | resolvido | Remover a marca `leaving` faz 2 testes falharem |
| A2 | resolvido (documentação) | O texto do ADR-0020 corresponde ao código |
| A3 | resolvido | Cada mutação faz falhar o teste novo correspondente |
| A4 | dívida registrada | `STATUS.md` |
| A5 | documentado | ADR-0020 e handoff |
| B1 | **aberto** | Depende da autorização do dono para o PR |
| B2 | resolvido | Conferido com a API real; ver B9 |
| B3 | resolvido | Reproduzido no código de `21a0884`; no atual, a tela e a cópia local são atualizadas. Sem teste automatizado |
| B4 | resolvido | As duas mutações agora são detectadas |
| B5 | resolvido (dívida) | Os 4 arquivos estão no `STATUS.md` |
| B6 | resolvido | 10 tarefas marcadas |

### Critérios de aceite

Sem mudança em relação à rodada 1: todos os critérios da API e da troca de conta cobertos por testes continuam **ok**. Continuam **pendentes do dono** os cinco de "App: tendência e deload" (status, "Atenção", deload, limiar e offline), o D7 e o D8. O CI continua pendente.

### Achados novos

| # | Severidade | Achado | Evidência | Sugestão |
|---|---|---|---|---|
| A6 | menor | Nenhum teste protege o `abort` em `finish()`, que encerra o cliente quando a sessão **expira**. O código está certo | `sessionManager.ts`, `finish`; sem a linha, os testes passam. Um teste temporário falha com a mutação e passa no código atual | Caso novo em `sessionManager.test.ts`, ou dívida |
| B7 | menor | Quem salva o limiar no "Perfil" e chega a "Semana" antes da resposta pode ver o status antigo até o próximo foco ou sync. O mesmo vale para o peso (já existia) | `profile.tsx`, `save()`; reproduzido com `PATCH` de 1 s | `refreshWeek` depois de salvar, ou dívida |
| B8 | menor | Reabrir "Semanas de deload" antes de a marcação anterior ser salva mostra a chave no estado antigo até reabrir a tela. Não há perda | `deloads.tsx`; reproduzido com `PUT` de 1 s | Aceitar, ou dívida |
| B9 | menor | O plan ainda traz o texto antigo do alerta na descrição de "Semana" | `plan.md:155` | Ajustar |

### Conformidade

- **ADRs:** 0004, 0006, 0010, 0019 e 0020 ok.
- **DoD (ADR-0012):** faltam o CI, a verificação do dono e o fechamento.
- **Documentação:** coerente com o código. O dono precisa confirmar o texto novo do alerta ("… fora de deload"), que muda a D6 e o P5.

### Resposta do dev

Só dívidas e documentação, sem mudança de código: não há nova rodada (`CLAUDE.md`).

| # | Ação | Commit / justificativa |
|---|---|---|
| A6 | virou dívida | `STATUS.md` |
| B1 | resolvido depois da rodada | O dono autorizou o [PR #11](https://github.com/mpinheiro19/gym-vol-tracker/pull/11). CI passando em `8cef2a7` (o código avaliado, mais documentação) e em `f444c44`, com Node 24 |
| B7 | virou dívida | `STATUS.md` |
| B8 | virou dívida | `STATUS.md`, junto com o B7 |
| B9 | corrigido | Texto do plan ajustado |
