# Parking lot de ideias

Lugar para ideias, rascunhos e brainstorm que **ainda não são requisito**. Serve para tirar a ideia da cabeça sem poluir o PRD, os ADRs ou o `STATUS.md`.

## Regras

- **Não é fonte de verdade.** Requisitos estão no [PRD](../prd/prd_workout_volume_tracker.md); decisões, nos [ADRs](../adr/README.md).
- **Agentes de spec, plan e QA ignoram esta pasta.** Nada aqui entra num slice sem antes ser promovido.
- **Promover** uma ideia = levá-la para o PRD (requisito, história ou item de roadmap) ou para um ADR, com aceite do dono. Depois, marque a linha como `promovida` com o link para onde ela foi.
- **Descartar** também é registrar: marque como `descartada`, com o motivo em uma linha. Não apague, para não rediscutir depois.
- Cabe numa linha? Fica na tabela. Precisa de mais? Crie um arquivo `AAAA-MM-DD-nome-curto.md` nesta pasta e linke na tabela.

Status possíveis: `ideia` · `em discussão` · `promovida` · `descartada`.

## Ideias

| Data | Ideia | Origem | Status |
|---|---|---|---|
| 20/12/2026 | [Treino fixo por dia da semana](2026-12-20-treino-fixo-por-dia-da-semana.md): o app carrega os exercícios previstos para o dia da semana e o usuário marca cada um como concluído | Dono, durante a spec do slice 003 | ideia |
| 26/12/2026 | [App 100% local, sem servidor](2026-12-26-app-100-por-cento-local.md): todos os dados no aparelho de quem baixa, sem hospedar API nem banco. Decidir antes dos slices 008 e 009 | Dono, durante a verificação do slice 007 | em discussão |

## Atritos de UX observados (entrada do overhaul da Fase 2)

Anote aqui o que incomodou no uso real do app durante a Fase 1: toques demais, texto pequeno, informação difícil de achar, fluxo confuso. Este log é a principal entrada do overhaul de design, UI e UX da Fase 2 (PRD, RF-G).

| Data | Tela / fluxo | Atrito | Ideia de solução (opcional) |
|---|---|---|---|
| 20/12/2026 | "Registrar série" (slice 003) | Para registrar a série seguinte do mesmo exercício, é preciso refazer tudo: tocar "Registrar série", achar o exercício na lista e preencher do zero. Quem treina faz 3 ou 4 séries de cada exercício e registra uma a uma, enquanto executa | Já previsto no slice 005: repetir a última série com um toque (US-2.2) e pré-preencher a carga. Conversa com a ideia [treino fixo por dia da semana](2026-12-20-treino-fixo-por-dia-da-semana.md), que ataca o mesmo atrito pela lista de exercícios do dia |
