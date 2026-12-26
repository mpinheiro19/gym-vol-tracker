# ADR-0005 — Classificação de tendência e semanas de deload

- **Status:** Substituído por [ADR-0019](0019-tendencia-com-janela-curta-e-limiar-por-usuario.md)
- **Data:** 2026-12-20

## Contexto

O draft v0.1 comparava cada semana com a anterior. Esse delta é ruidoso: uma semana atípica (viagem, cansaço, deload planejado) vira alerta de regressão. O discovery escolheu um sinal baseado em **tendência de 4–6 semanas**, com **deloads reconhecidos** explicitamente.

## Decisão

**O que é classificado:**
- cada **músculo**, pela série semanal de séries fracionadas;
- cada **exercício**, pela série semanal de tonelagem.

**Janela de cálculo:**
- As últimas `window_weeks = 6` semanas ISO **completas** e **não-deload**.
- A semana corrente nunca entra.
- Semanas sem nenhuma série daquele músculo ou exercício contam como **zero**, e não são puladas.

**Status possíveis:**
- **`insufficient_data`:** menos de `min_weeks = 4` semanas válidas na janela.
- Caso contrário, compara-se a média da metade mais recente da janela com a média da metade anterior (3 + 3 com a janela cheia), e calcula-se `Δ% = (recente − anterior) / anterior`:
  - `progressing` se `Δ% ≥ +5%`;
  - `regressing` se `Δ% ≤ −5%`;
  - `stable` entre esses valores.
- Se a média anterior for 0 e a recente for maior que 0, o status é `progressing`.

**Deload:**
- O usuário marca uma semana ISO como deload (tabela `deload_weeks (user_id, week_start)`).
- A semana aparece destacada nos gráficos, mas é **excluída** da janela de tendência.
- Para completar a janela, o cálculo busca semanas mais antigas.

**Configuração:** `window_weeks`, `min_weeks` e o limiar de ±5% ficam em configuração do backend, não em código espalhado.

## Alternativas consideradas

- **Semana vs semana anterior** (draft): é simples, mas gera falsos alertas e não distingue deload de regressão.
- **Inclinação de regressão linear normalizada:** usa todos os pontos, mas é mais difícil de explicar na UI ("por que regredindo?"). Fica como alternativa se a hipótese H3 falhar.
- **Detecção automática de deload:** confundiria deload com regressão real, que é justamente o que se quer distinguir.

## Consequências

- **"Estável" conta como resultado legítimo** e não é alerta. O volume não deve crescer para sempre.
- Um músculo deixado de lado por uma semana (contado como zero) reduz a média recente. Esse comportamento é desejado, porque mostra negligência.
- Os parâmetros serão recalibrados no Marco de validação B (PRD, seção 13). Mudar valores não exige um novo ADR; mudar o **método** exige.
