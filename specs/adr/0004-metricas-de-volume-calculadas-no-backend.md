# ADR-0004 — Métricas de volume calculadas só no backend

- **Status:** Aceito
- **Data:** 2026-12-20

## Contexto

O produto mede progressive overload com duas lentes, escolhidas no discovery:
1. **séries semanais por músculo**, que é a dose de volume mais usada na literatura de hipertrofia;
2. **tonelagem semanal** (`carga efetiva × reps`), que reflete a progressão de carga e reps dentro de um mesmo movimento.

Há dois clientes, mobile e web (Fase 2), e o backend é em Python. Se as regras forem duplicadas em TypeScript, os resultados podem divergir entre as plataformas.

## Decisão

**Definições:**
- **Série válida:** `is_warmup = false` e `deleted_at IS NULL`.
- **Semana:** semana ISO (segunda a domingo), calculada com `performed_at` convertido para `users.timezone`.
- **Séries por músculo/semana:** `Σ contribution` ([ADR-0001](0001-grupos-musculares-e-atribuicao-fracionada.md)) sobre as séries válidas.
- **Tonelagem por exercício/semana:** `Σ effective_load_kg × reps`.
- **Tonelagem por músculo/semana:** `Σ effective_load_kg × reps × contribution`.
- **`effective_load_kg`:** definida no [ADR-0002](0002-convencao-de-carga.md).

**Onde calcular:**
- Todas as métricas são calculadas **no backend**, com agregação em SQL no PostgreSQL.
- Os clientes recebem resultados prontos pela API e **não recalculam nada**.
- A lente principal por **músculo** é a contagem de séries. A lente principal por **exercício** é a tonelagem.

## Alternativas consideradas

- **Só tonelagem**, como no draft v0.1: favorece alta repetição com carga leve e não é comparável entre exercícios diferentes.
- **Cálculo no cliente com regras compartilhadas** (Zod/TS): não serve como fonte única com backend em Python e não funciona para a web sem duplicar a lógica.
- **e1RM e faixas-alvo de volume:** não foram escolhidos para o MVP e ficam na Fase 3.

## Consequências

- Uma mudança de regra exige só um deploy do backend, sem nova versão do app.
- Offline, o app mostra as séries registradas, mas as métricas ficam desatualizadas até o sync. Isso é aceitável porque as métricas são semanais.
- As regras exigem testes automatizados no backend para estes casos:
  - fronteira de semana com fuso;
  - aquecimento;
  - soft delete;
  - séries fracionadas;
  - peso corporal e assistidos.
