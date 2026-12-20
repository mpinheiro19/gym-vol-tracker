# ADR-0016 — Decimais como `number` no contrato JSON

- **Status:** Aceito
- **Data:** 2026-12-20

## Contexto

O peso corporal (ADR-0003) e, a partir do slice 003, o peso das séries (ADR-0002) são guardados como `NUMERIC` no Postgres e tratados como `Decimal` no Python, para não acumular erro de ponto flutuante nas métricas (ADR-0004). Por padrão, o Pydantic v2 serializa `Decimal` como string no JSON (`"72.50"`) e o declara como `number | string` na entrada do OpenAPI. Com isso, o cliente gerado (ADR-0009) obrigaria o app a converter strings em todo lugar.

## Decisão

- Valores decimais da API (`weight_kg`, `height_cm` e os que vierem depois) são **`number` no JSON**, na entrada e na saída, e `Decimal` no Python e no banco.
- Isso é feito com tipos anotados em `gymvol.profile_rules`: `Decimal` + `Field(ge, le, decimal_places, max_digits)` + serialização como `float` só no modo JSON + schema OpenAPI `{"type": "number"}`.
- As casas decimais são validadas na entrada (peso com até 2 casas, altura com até 1).
- Testes garantem `type: number` no `openapi.json` e a ida e volta exata de `72.35`.
- O slice 003 usa o mesmo padrão no `weight_kg` das séries.

## Alternativas consideradas

- **String decimal no JSON:** é exata por construção, mas espalha conversões pelo app e pela web, e o contrato fica menos óbvio.
- **`float` também no Python e no banco:** é mais simples, mas acumula erro nas somas de tonelagem.

## Consequências

- Com até 2 casas decimais e valores abaixo de 10 mil, o `double` do JavaScript representa todos os valores sem ambiguidade de exibição. As métricas continuam calculadas só no backend, com `Decimal` (ADR-0004).
- Um valor com mais casas do que o permitido é recusado com `422`, em vez de arredondado em silêncio.
