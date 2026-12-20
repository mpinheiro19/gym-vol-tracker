# ADR-0003 — Perfil do usuário e origem do peso corporal

- **Status:** Aceito
- **Data:** 2026-12-20

## Contexto

A carga efetiva dos exercícios de peso corporal depende do peso do usuário ([ADR-0002](0002-convencao-de-carga.md)). O app também precisa de dados básicos do usuário. No futuro, devem entrar medidas corporais, como % de gordura por bioimpedância.

## Decisão

A tabela `users` ganha campos de perfil no MVP:

| Campo | Tipo | Obrigatório | Uso |
|---|---|---|---|
| `name` | texto | sim | Exibição |
| `weight_kg` | decimal | sim | Peso corporal usado na carga efetiva |
| `height_cm` | decimal | não | Informativo |
| `birth_date` | data | não | Informativo |
| `timezone` | texto (IANA) | sim, padrão `America/Sao_Paulo` | Corte das semanas ISO |

- O peso corporal é um **valor único e atual** do perfil, lido **na hora do cálculo** das métricas. Ele não é copiado para cada série.
- O perfil pode ser editado no app. O peso é obrigatório, porque sem ele a tonelagem dos exercícios de peso corporal não pode ser calculada.

## Alternativas consideradas

- **Log de pesagens com data**, em que cada série usa a pesagem vigente: congela o histórico e captura o efeito real de ganhar ou perder peso. Fica adiado para quando entrarem as medidas corporais.
- **Copiar o BW para cada série:** congela o histórico sem tabela nova, mas duplica dados e mistura perfil com registro.

## Consequências

- Quando o peso muda, a tonelagem histórica dos exercícios de peso corporal é **recalculada** com o peso novo. Para o objetivo, comparar semanas, isso é desejável: todas as semanas usam o mesmo BW, e a tendência reflete só a mudança de sobrecarga e reps.
- Fica oculto o aumento de carga real causado por ganho de peso, por exemplo, fazer as mesmas barras pesando 5 kg a mais.
- **Evolução prevista:** uma tabela `body_measurements (user_id, measured_at, weight_kg, body_fat_pct, ...)`.
  - O perfil passa a refletir a última medição.
  - Se for desejado, um novo ADR pode trocar o cálculo para "pesagem vigente na data da série".
