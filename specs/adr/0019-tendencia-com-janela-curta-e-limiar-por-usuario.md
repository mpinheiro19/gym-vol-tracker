# ADR-0019 — Tendência com janela de 2 + 2 semanas e limiar por usuário

- **Status:** Aceito
- **Data:** 2026-12-25
- **Substitui:** [ADR-0005](0005-classificacao-de-tendencia-e-deload.md)

## Contexto

O ADR-0005 definiu a tendência com uma janela de 6 semanas (3 + 3), mínimo de 4 e limiar de ±5% fixo na configuração do backend. Antes de implementar, no slice 007, o dono mudou os valores e a forma de configurar:
- quer ver o status mais cedo, já com 2 semanas de dados;
- quer ajustar o limiar no app, sem mexer no servidor.

O ADR-0005 também deixava três casos sem definição: onde começa o histórico, se uma semana sem treino conta para o mínimo e o que fazer quando as duas médias são zero.

## Decisão

**O que é classificado** (sem mudança):
- cada **músculo**, pelas séries fracionadas por semana;
- cada **exercício**, pela tonelagem por semana.

**Janela:**
- As **4** semanas ISO **completas** e **não-deload** mais recentes, no fuso do perfil. A semana corrente nunca entra.
- O histórico começa na semana da primeira série válida **daquele** músculo ou exercício. O de um músculo começa com o primeiro exercício que o treina, pelo catálogo atual.
- Depois do início do histórico, uma semana sem séries vale **zero** e não é pulada.

**Comparação:** a média das semanas mais recentes com a média das anteriores:

| Semanas na janela | Recentes | Anteriores |
|---|---|---|
| 4 | 2 | 2 |
| 3 | 2 | 1 |
| 2 | 1 | 1 |

`Δ% = (recente − anterior) / anterior`, com o valor exato:
- `progressing` se `Δ% ≥ +limiar`;
- `regressing` se `Δ% ≤ −limiar`;
- `stable` entre esses valores;
- média anterior zero e recente maior que zero: `progressing`, sem percentual.

**`insufficient_data`:**
- menos de **2** semanas da janela com pelo menos uma série válida do item; ou
- as duas médias iguais a zero (ex.: só séries com carga 0).

**Limiar:** um número inteiro **por usuário**, de 5 a 20%, com padrão 5, editado no "Perfil" (`users.trend_threshold_percent`). É o mesmo para músculos e exercícios. A janela e o mínimo são constantes do backend.

**Deload** (sem mudança no princípio):
- O usuário marca uma semana ISO (`deload_weeks (user_id, week_start)`). Ela sai da janela, e o cálculo busca uma mais antiga.
- Os totais da semana não mudam, e ela aparece destacada.

**Onde calcular:** no backend, a cada leitura (ADR-0004). A variação sai com uma casa decimal, truncada em direção a zero, para nunca parecer que atingiu um limiar que não atingiu.

## Alternativas consideradas

- **Manter 3 + 3 com mínimo de 4:** menos sensível a uma semana atípica, mas o status só aparece depois de um mês.
- **2 + 2 só com a janela cheia:** evita comparar uma semana com outra, mas também demora 4 semanas. O dono preferiu ver o status cedo e aceitou a oscilação.
- **Histórico a partir da primeira série do usuário:** é mais simples, mas um exercício novo apareceria "progredindo" só por ser novo.
- **Contar semanas decorridas no mínimo, com ou sem treino:** um exercício feito uma única vez viraria alerta de −100%.
- **Limiar em variável de ambiente:** não exige migration, mas recalibrar dependeria do servidor.

## Consequências

- O status aparece a partir da segunda semana completa, e oscila mais até a quarta.
- Um músculo ou exercício abandonado fica cerca de 2 semanas em `regressing` e depois passa a `insufficient_data`.
- Uma semana de viagem sem marcação de deload pode pôr tudo em `regressing`. Marcar a semana corrige.
- "Estável" continua sendo um resultado legítimo, e não um alerta.
- Mudar o limiar reclassifica tudo na leitura seguinte, sem recalcular dados guardados.
- Os valores serão reavaliados no Marco de validação B (PRD, seção 13). Mudar a janela ou o mínimo não exige um ADR novo; mudar o **método** exige.
