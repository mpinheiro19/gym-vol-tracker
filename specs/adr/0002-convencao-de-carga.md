# ADR-0002 — Convenção de carga

- **Status:** Aceito
- **Data:** 2026-12-20

## Contexto

A tonelagem (`carga × reps`) depende de como a carga é registrada. Sem uma convenção, o mesmo exercício pode ser registrado de formas diferentes em dias diferentes, e a comparação entre semanas deixa de fazer sentido.

Alguns casos são ambíguos por natureza:
- halteres (dois pesos);
- exercícios unilaterais;
- exercícios de peso corporal com ou sem lastro;
- exercícios assistidos (por exemplo, barra no gravitron).

O objetivo da métrica é **comparar semanas**, não medir o trabalho mecânico exato. Por isso a convenção prioriza simplicidade e consistência sobre precisão física.

## Decisão

Cada exercício do catálogo tem um `load_type`:

| `load_type` | O que se registra em `weight_kg` | Carga efetiva usada na tonelagem |
|---|---|---|
| `external` | A carga externa. Para **halteres e unilaterais, o peso de um lado** (rosca com halteres de 10 kg em cada mão = `10`) | `weight_kg` |
| `bodyweight` | Só a **sobrecarga**. `0` = só o peso corporal; positivo = lastro; **negativo = assistência** | `max(users.weight_kg + weight_kg, 0)` |

Regras complementares:
- **Unilaterais** (remada unilateral, búlgaro): as `reps` são de um lado, e 1 série = os dois lados executados.
- **Peso corporal:**
  - entra com **100% do BW** em todos os exercícios de peso corporal (barra, paralela, flexão, etc.);
  - o BW vem do perfil do usuário ([ADR-0003](0003-perfil-do-usuario-e-peso-corporal.md)).
- **Validação na API:**
  - para `external`, `weight_kg ≥ 0`;
  - para `bodyweight`, `weight_kg > −users.weight_kg`, porque a assistência não pode ser maior ou igual ao peso corporal.
- **Contagem de séries:** não depende da carga. A convenção afeta **só a tonelagem**.

## Alternativas consideradas

- **Soma dos dois halteres:** é mais próxima do trabalho real, mas obriga a lembrar de multiplicar no registro e gera erros. Como a comparação é relativa, o fator 2 não muda a tendência.
- **Fração do BW por exercício** (flexão ≈ 0,65, barra = 1,0): é mais precisa, mas o valor absoluto não tem uso prático aqui. Pode entrar depois como um fator no catálogo sem quebrar o registro.
- **Não suportar assistidos:** deixaria de fora uma progressão comum, em que a assistência diminui até a barra livre.

## Consequências

- O `load_type` do exercício define a semântica de `weight_kg`. Um exercício não pode trocar de `load_type` depois de ter séries registradas sem migração dos dados.
- Uma redução da assistência (por exemplo, de −30 para −20) aparece como aumento de tonelagem, que é o comportamento desejado.
- A tonelagem de halteres é metade da "real". Isso é aceitável porque a comparação é sempre com o mesmo exercício.
- A tonelagem por músculo mistura exercícios de tipos diferentes. Por isso a lente principal por músculo é a contagem de séries ([ADR-0004](0004-metricas-de-volume-calculadas-no-backend.md)).
