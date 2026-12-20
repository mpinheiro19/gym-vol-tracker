# ADR-0001 — Grupos musculares e atribuição fracionada de séries

- **Status:** Aceito
- **Data:** 2026-12-20

## Contexto

A métrica principal do produto é o número de **séries semanais por grupo muscular** (PRD, RF-D2). Exercícios compostos estimulam vários músculos ao mesmo tempo. Na literatura de hipertrofia, é comum contar séries de forma fracionada: o músculo primário recebe a série inteira e os secundários recebem uma fração.

A granularidade dos grupos precisa refletir como o dono treina, que é uma divisão **push / pull / legs**. O deltoide anterior e o lateral são treinados no dia de push, e o posterior no dia de pull.

## Decisão

**Grupos musculares (13, lista fixa no MVP):**

| Slug | Nome |
|---|---|
| `chest` | Peito |
| `back` | Costas / dorsais |
| `front_side_delts` | Deltoide anterior + lateral |
| `rear_delts` | Deltoide posterior |
| `biceps` | Bíceps |
| `triceps` | Tríceps |
| `forearms` | Antebraço |
| `quads` | Quadríceps |
| `hamstrings` | Posteriores de coxa |
| `glutes` | Glúteos |
| `adductors` | Adutores |
| `calves` | Panturrilhas |
| `abs` | Abdômen |

**Atribuição:**
- Cada exercício tem **exatamente 1** grupo primário, com contribuição `1.0`.
- Cada exercício tem **0..n** grupos secundários, com contribuição `0.5`.
- A contribuição é guardada **por linha** em `exercise_muscles (exercise_id, muscle_group_id, role, contribution)`. Assim os pesos podem ser ajustados no futuro sem migração de esquema.
- O seed do catálogo falha se um exercício não tiver primário ou tiver mais de um.

**Exemplos:**
- Supino reto: `chest` 1.0; `triceps` 0.5; `front_side_delts` 0.5.
- Elevação lateral: `front_side_delts` 1.0. É primário mesmo se o exercício for feito no dia de pull: o que vale é o músculo, não o dia.
- Remada curvada: `back` 1.0; `rear_delts` 0.5; `biceps` 0.5.

## Alternativas consideradas

- **Contar só o primário:** é mais simples, mas subestima de forma sistemática os músculos que trabalham como secundários (tríceps, bíceps, deltoides).
- **Deltoide como grupo único:** misturaria os estímulos de push e pull e esconderia um deltoide posterior negligenciado.
- **Deltoide em 3 cabeças:** dá mais precisão, mas o dono não treina a lateral separada da anterior e a granularidade a mais seria só ruído.
- **Costas divididas em dorsais e trapézio/romboides:** considerada e recusada por ora.

## Consequências

- Mudar a lista de grupos exige migração de dados e recálculo das métricas. Por isso, novas divisões entram só por um novo ADR.
- A contagem fracionada gera séries não inteiras (por exemplo, 7,5 séries de tríceps), e a UI precisa exibir decimais.
- Os pesos 1,0 / 0,5 são uma simplificação deliberada. O ajuste fino fica para a Fase 3.
