# Status do projeto

> Fonte única do estado de implementação ([ADR-0012](adr/0012-processo-de-desenvolvimento-por-slices.md)). É atualizado a cada mudança de status de um slice, e obrigatoriamente no fechamento.

**Última atualização:** 20/12/2026, slice 000 concluído depois de 3 rodadas de QA ([PR #1](https://github.com/mpinheiro19/gym-vol-tracker/pull/1), aguardando merge do dono)

## Agora

- **Fase:** 0 — Fundação técnica
- **Slice em andamento:** nenhum
- **Próximo slice:** 001 — Auth de usuário único + perfil ([spec](slices/001-auth-perfil/spec.md) escrita, aguardando aprovação do dono; inclui as decisões sobre o `/health` público e a navegação no app)
- **Em paralelo:** SPIKE-01 (infra e cloud), ainda não iniciado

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
| 001 | [Auth de usuário único + perfil](slices/001-auth-perfil/spec.md) | US-6.1, US-6.4 | spec |
| 002 | Catálogo de exercícios (13 grupos, seed, seletor) | US-1.1, US-1.2 | planejado |
| 003 | Registro de série online (aquecimento, peso corporal, assistido) | US-2.1, US-2.3, US-2.5 | planejado |
| 004 | Outbox offline + sync + pull | US-3.1, US-3.2, US-3.3 | planejado |
| 005 | Repetir série, editar e excluir | US-2.2, US-2.4 | planejado |
| 006 | Métricas semanais + visão "Semana" | US-4.1, US-5.1 | planejado |
| 007 | Deload + tendência + lista "Atenção" | US-4.2, US-4.3, US-5.3 | planejado |
| 008 | Gráficos por músculo e exercício | US-5.2 | planejado |
| 009 | Deploy, backup/restore e APK (depende do SPIKE-01) | US-6.2, US-6.3 | planejado |

## Dívidas técnicas

| Origem | Dívida |
|---|---|
| Slice 000 | O JS não tem framework de testes: a lógica pura do app (ex.: `toHealthState`) só é validada por typecheck e verificação ad hoc. Adicionar um framework (ex.: Jest com o preset do Expo) no primeiro slice com lógica de cliente relevante (até o 004, outbox/sync) |
| Slice 000 | Um `2xx` com corpo não-JSON (ex.: HTML de proxy) lança `SyntaxError` no parse e aparece no app como erro de rede (`reason: 'network'`), não como erro HTTP (`useHealth.ts`). Corrigir junto com o framework de testes do JS (QA rodada 3, achado 1) |
| Slice 000 | `openapi-typescript` declara peer `typescript@^5`, e o projeto usa a 6 (liberado via `pnpm.peerDependencyRules`). Revisar quando houver suporte oficial |

## Decisões pendentes

| Tema | Necessária até |
|---|---|
| Infra e cloud (SPIKE-01) | Slice 009 |
| `/health` público vs ADR-0011 (exige token em tudo exceto login e refresh) | Slice 001 |
| Navegação no app (Expo Router, recomendado pelo `AGENTS.md` do Expo) | Primeiro slice com mais de uma tela |
| Confirmar os limiares de tendência (±5%, janela 3 + 3, mínimo 4) | Slice 007 |
| Stack da web (T5) | Fase 2 |
| Design system e biblioteca de UI (T9), decidido junto com o T5 | Fase 2 |

## Histórico de fechamentos

| Data | Slice | Resumo | Handoff |
|---|---|---|---|
| 20/12/2026 | 000 — Walking skeleton | App Expo → cliente gerado → FastAPI `/health` → Postgres, rodando localmente; CI com checagem de contrato; verificado num Android físico; QA em 3 rodadas (ADR-0013) | [handoff](slices/000-walking-skeleton/handoff.md) · [qa](slices/000-walking-skeleton/qa.md) |
