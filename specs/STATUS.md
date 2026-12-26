# Status do projeto

> Fonte única do estado de implementação ([ADR-0012](adr/0012-processo-de-desenvolvimento-por-slices.md)). É atualizado a cada mudança de status de um slice, e obrigatoriamente no fechamento.

**Última atualização:** 25/12/2026, slice 006 concluído depois de 3 rodadas de QA e da verificação do dono no Android ([PR #10](https://github.com/mpinheiro19/gym-vol-tracker/pull/10), na `main`); slice 007 em QA

## Agora

- **Fase:** 1 — MVP Android pessoal. A Fase 0 está entregue, exceto o SPIKE-01, que corre em paralelo e só bloqueia o slice 009
  - Regra: a fase aqui é a do slice em andamento ou do próximo slice (PRD, seção 13). Itens que restam de uma fase anterior ficam listados nesta seção até serem concluídos
- **Slice em andamento:** 007 — Deload + tendência + lista "Atenção" ([spec](slices/007-deload-tendencia-atencao/spec.md) aprovada em 25/12/2026, com as recomendações de D1 a D9; [plan](slices/007-deload-tendencia-atencao/plan.md) aprovado em 25/12/2026; as decisões anteriores à spec estão em "Decisões do dono para o slice 007" abaixo). Implementado; [QA](slices/007-deload-tendencia-atencao/qa.md) aprovado com ressalvas em 2 rodadas, e CI passando no [PR #11](https://github.com/mpinheiro19/gym-vol-tracker/pull/11). Falta a verificação do dono no Android ([handoff](slices/007-deload-tendencia-atencao/handoff.md) em rascunho). Branch: `slice/007-deload-tendencia-atencao`
- **Em paralelo:** SPIKE-01 (infra e cloud), em andamento: [relatório](spikes/spike-01-infra-cloud.md) e [ADR-0018](adr/0018-infraestrutura-e-hospedagem.md) com status Proposto (recomenda Oracle Cloud Always Free em São Paulo com Docker Compose; plano B: VPS paga de US$ 6–7/mês). Aguardando a decisão do dono; já na `main` (PR #8)
- **Em paralelo:** SPIKE-02 (app 100% local, sem servidor), concluído como pesquisa e avaliado por um segundo agente em 26/12/2026: [relatório](https://github.com/mpinheiro19/gym-vol-tracker/blob/claude/upbeat-knuth-tt36ym/specs/spikes/spike-02-app-local.md). Recomenda seguir, se o teste do arquivo de backup passar no celular do dono, com os slices 008 a 010 redefinidos. Aguardando o teste e a decisão do dono. Ponto de partida: [parking lot](parking-lot/2026-12-26-app-100-por-cento-local.md). Fica na branch `claude/upbeat-knuth-tt36ym` até a decisão

## Mapa de slices

Status possíveis:

| Status | Significado | Conta como "em andamento"? |
|---|---|---|
| `planejado` | Está no mapa; ainda não há spec | Não |
| `spec` | `spec.md` escrita, aguardando aprovação do dono | Não |
| `plan` | Spec aprovada; `plan.md` escrito, aguardando aprovação do dono | Não |
| `em andamento` | Plan aprovado; implementação em curso | **Sim** (só um por vez) |
| `qa` | Implementação entregue ao QA ([ADR-0013](adr/0013-agentes-em-sessao-nova-para-spec-plan-e-qa.md)); correções e reverificação em curso | **Sim** |
| `concluído` | DoD cumprido e `handoff.md` escrito | Não |

| # | Slice | Histórias do PRD | Status |
|---|---|---|---|
| 000 | [Walking skeleton](slices/000-walking-skeleton/spec.md) | Fase 0 | concluído |
| 001 | [Auth de usuário único + perfil](slices/001-auth-perfil/spec.md) | US-6.1, US-6.4 | concluído |
| 002 | [Catálogo de exercícios (13 grupos, seed, seletor)](slices/002-catalogo-exercicios/spec.md) | US-1.1, US-1.2 | concluído |
| 003 | [Registro de série online (aquecimento, peso corporal, assistido)](slices/003-registro-serie-online/spec.md) | US-2.1, US-2.3, US-2.5 | concluído |
| 004 | [Outbox offline + sync + pull + cache do catálogo no SQLite (decisão D2 do slice 002)](slices/004-outbox-sync-offline/spec.md) | US-3.1, US-3.2, US-3.3 | concluído |
| 005 | [Repetir série, editar e excluir + histórico por exercício (RF-B4; decisão D5 do slice 003)](slices/005-repetir-editar-excluir-historico/spec.md) | US-2.2, US-2.4 | concluído |
| 006 | [Métricas semanais + visão "Semana"](slices/006-metricas-semanais/spec.md) | US-4.1, US-5.1 | concluído |
| 007 | [Deload + tendência + lista "Atenção"](slices/007-deload-tendencia-atencao/spec.md) | US-4.2, US-4.3, US-5.3 | qa |
| 008 | Gráficos por músculo e exercício | US-5.2 | planejado |
| 009 | Deploy, backup/restore e APK (depende do SPIKE-01) | US-6.2, US-6.3 | planejado |

## Dívidas técnicas

| Origem | Dívida |
|---|---|
| Slice 004 | O app aberto sem rede pode demorar até 5 min para sincronizar quando ela volta: o `SyncProvider.tsx` só reage a "online" depois de ter recebido um "offline". Corrigir lendo o estado inicial da rede (QA do slice 006, rodada 2, achado 2) |
| Slice 006 | A "Semana" espera a gravação da cópia local antes de mostrar a resposta da API (`src/metrics/weekQuery.ts`), e essa gravação fica na fila atrás do sync. No primeiro download de um histórico grande, os números podem demorar alguns segundos a mais. Corrigir gravando sem segurar a exibição e sem deixar uma resposta antiga sobrescrever a nova (QA do slice 006, rodada 2, achado 3) |
| Slice 005 | O `@react-native-community/datetimepicker` 9.2.1 avisa no `make mobile`: "`onChange` is deprecated. Use `onValueChange`, `onDismiss`, and `onNeutralButtonPress` instead." Trocar o `onChange` por `onValueChange` nos dois usos de `src/app/sets/[clientId].tsx` (o `DateTimePickerAndroid.open` e o fallback fora do Android). Só um aviso; o seletor funciona (relato do dono, 22/12/2026) |
| Slice 005 | Um tombstone recusado pela API (na prática, `updated_at_in_future` com o relógio do aparelho mais de 1 h adiantado) some de "Hoje" e do histórico, mas deixa o indicador em "1 com erro" sem tela para resolver: a entrada recusada não volta à fila, e com `pushed = 1` o "Descartar" não a apaga. Corrigir mostrando as exclusões recusadas com uma ação ("Tentar de novo" ou "Descartar"), ou tratando a exclusão de uma série recusada com `pushed = 0` como "Descartar" (QA do slice 005, rodada 1, achado 1) |
| Slice 003 | O `eslint` direto em `apps/mobile/src` acusa `react-hooks/set-state-in-effect` em `src/app/profile.tsx`, `src/useHealth.ts`, `src/app/deloads.tsx` e `src/sync/SyncProvider.tsx` (os dois últimos, do slice 007), mas o `expo lint` chamado pela raiz (`make lint`, CI) não reporta. Investigar a diferença e corrigir os quatro pontos |
| Slice 007 | Uma resposta lenta deixa a tela antiga até o próximo foco ou sync, sem perda de dados: (a) salvar o limiar ou o peso no "Perfil" e chegar a "Semana" antes da resposta; (b) reabrir "Semanas de deload" antes de a marcação anterior ser salva. Corrigir (a) com `refreshWeek` depois de salvar em `src/app/profile.tsx`, como em `deloads.tsx` (QA do slice 007, rodada 2, achados B7 e B8) |
| Slice 007 | Nenhum teste protege o `abort` em `finish()` (`src/session/sessionManager.ts`), que encerra o cliente quando a sessão expira. O código está certo. Acrescentar o caso em `sessionManager.test.ts`: reter uma resposta de A, expirar a sessão, entrar como B e esperar `SessionEndedError` (QA do slice 007, rodada 2, achado A6) |
| Slice 001 | "Sair" com o access token expirado deixa um refresh token válido no servidor até expirar: o logout recebe `401`, a renovação troca o par, e a repetição revoga só o token antigo. O aparelho descarta o novo, então o risco é baixo. Corrigir repetindo o logout com o token atual quando ele mudou (`src/session/sessionManager.ts`; QA do slice 007, rodada 1, achado A4) |
| Slice 000 | `openapi-typescript` declara peer `typescript@^5`, e o projeto usa a 6 (liberado via `pnpm.peerDependencyRules`). Revisar quando houver suporte oficial |

## Decisões pendentes

| Tema | Necessária até |
|---|---|
| Infra e cloud (SPIKE-01): aceitar ou trocar o [ADR-0018](adr/0018-infraestrutura-e-hospedagem.md) (proposto) e as 5 decisões do relatório | Slice 009 |
| App 100% local ou com servidor (SPIKE-02). Se for local, o ADR-0018 e o deploy do slice 009 deixam de ser necessários | Slice 008 |
| Stack da web (T5) | Fase 2 |
| Design system e biblioteca de UI (T9), decidido junto com o T5 | Fase 2 |

## Decisões do dono para o slice 007

Tomadas em 25/12/2026, antes da spec. Elas divergem de valores e regras do ADR-0005 e do PRD (RF-D5, US-4.3, seções 15 e 16). O slice formalizou a mudança no [ADR-0019](adr/0019-tendencia-com-janela-curta-e-limiar-por-usuario.md) e no PRD v1.11.

- **Limiar:** ±5% por padrão, configurável pelo usuário de 5 a 20% no "Perfil" do app. Um só valor para músculos e exercícios. O ADR-0005 previa só configuração do backend.
- **Janela:** 2 + 2 semanas (4 semanas completas e não-deload), no lugar de 3 + 3. A semana corrente continua fora.
- **Mínimo:** 2 semanas com dados, no lugar de 4. O status aparece já com 2 semanas:
  - com 2 semanas, compara 1 com 1;
  - com 3, compara a média das 2 mais recentes com a mais antiga;
  - com 4, compara 2 com 2.
  - O registro mais antigo define o início do histórico. O dono aceita que o status oscile mais até completar 4 semanas.
- **Dívida prioritária do sync** (troca de conta durante o download do histórico, slice 004): entrou no escopo do slice 007 ([ADR-0020](adr/0020-requisicoes-e-gravacoes-pertencem-a-sessao.md)).

## Histórico de fechamentos

| Data | Slice | Resumo | Handoff |
|---|---|---|---|
| 20/12/2026 | 000 — Walking skeleton | App Expo → cliente gerado → FastAPI `/health` → Postgres, rodando localmente; CI com checagem de contrato; verificado num Android físico; QA em 3 rodadas (ADR-0013) | [handoff](slices/000-walking-skeleton/handoff.md) · [qa](slices/000-walking-skeleton/qa.md) |
| 20/12/2026 | 001 — Auth de usuário único + perfil | Usuário criado por CLI; login, refresh rotacionado e logout com bloqueio de força bruta; rotas protegidas por padrão (ADR-0014); perfil editável; app com Expo Router, sessão no secure store e Jest; verificado num Android físico; QA em 2 rodadas | [handoff](slices/001-auth-perfil/handoff.md) · [qa](slices/001-auth-perfil/qa.md) |
| 20/12/2026 | 002 — Catálogo de exercícios | 13 grupos por migration; 61 exercícios num seed TOML versionado (`make seed`, atômico e idempotente, nunca apaga; ADR-0017); `GET /exercises`; tela "Exercícios" com busca sem acentos e detalhe; dívida do limitador de login do slice 001 resolvida; verificado num Android físico; QA em 1 rodada | [handoff](slices/002-catalogo-exercicios/handoff.md) · [qa](slices/002-catalogo-exercicios/qa.md) |
| 20/12/2026 | 003 — Registro de série online | `workout_sets` com as colunas de sync (ADR-0006); `POST /sets/sync` em lote, idempotente por `client_id`, com `422` atômico; `GET /sets/day` no fuso do perfil com a carga efetiva calculada no backend; seed recusa trocar `load_type` com séries; app com a tela \"Hoje\" inicial e o registro de série (sobrecarga com \"±\", aquecimento, nota); verificado num Android físico; QA em 2 rodadas | [handoff](slices/003-registro-serie-online/handoff.md) · [qa](slices/003-registro-serie-online/qa.md) |
| 21/12/2026 | 004 — Outbox offline, sync, pull e cache do catálogo | Push com last-write-wins e tombstone (`deleted_at`), faixa de datas com `422` (dívida do 003 resolvida); `GET /sets/changes` com cursor opaco `(server_updated_at, id)`; `id` no perfil; app com SQLite (espelho, outbox, catálogo), motor de sync em lotes com recusas isoladas e espera crescente, \"Hoje\" lida do aparelho com indicador de pendências, registro local-first, catálogo offline, dados ligados ao usuário; verificado num Android físico; QA em 2 rodadas | [handoff](slices/004-outbox-sync-offline/handoff.md) · [qa](slices/004-outbox-sync-offline/qa.md) |
| 22/12/2026 | 005 — Repetir, editar, excluir e histórico | Tombstone sem a regra da carga no push (D5); app com "Repetir" que só preenche o formulário (D1), pré-preenchimento pela última série de trabalho (D2), tela "Editar série" com exercício, data e hora e "Excluir" (tombstone), histórico por dia no detalhe do exercício com a carga como registrada; migration local v2 (`pushed`, "Descartar" só para séries que o servidor nunca viu); dívida do `ROLLBACK` do 004 resolvida; verificado num Android físico; QA em 1 rodada | [handoff](slices/005-repetir-editar-excluir-historico/handoff.md) · [qa](slices/005-repetir-editar-excluir-historico/qa.md) |
| 25/12/2026 | 006 — Métricas semanais + visão "Semana" | `GET /metrics/week` com séries fracionadas e tonelagem da semana ISO corrente e da anterior, no fuso do perfil, somadas em SQL a cada leitura; app com a tela "Semana" (TanStack Query), último resultado no SQLite por usuário (migration local v3) e atualização a cada ciclo de sync; correção do erro de console da query observada (`skipToken`); verificado num Android físico; QA em 3 rodadas | [handoff](slices/006-metricas-semanais/handoff.md) · [qa](slices/006-metricas-semanais/qa.md) |
