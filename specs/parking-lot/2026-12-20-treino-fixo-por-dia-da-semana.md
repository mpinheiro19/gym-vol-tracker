# Treino fixo por dia da semana

- **Origem:** ideia do dono, 20/12/2026, durante a spec do slice 003
- **Status:** ideia (parking lot). Não é requisito até ser promovida ao PRD ou a um ADR

## Ideia

Ter um treino pré-definido para cada dia da semana. Ao abrir o app, ele identifica o dia da semana (no fuso do usuário) e já carrega os exercícios previstos para aquele dia.

Exemplo: 21/12/2026 é uma segunda-feira → o app carrega o "Push 1". O usuário:
1. vê a lista de exercícios do dia;
2. escolhe um, registra as séries (carga e reps) e marca o exercício como concluído;
3. escolhe o próximo da lista e repete até terminar o treino.

## Pontos em aberto

- Modelo de dados: plano/rotina (`routines`), dias da semana e exercícios previstos, com a ordem e talvez as séries e reps-alvo.
- Rotina que não fecha em 7 dias (ex.: push/pull/legs em ciclo) versus um mapeamento fixo por dia da semana.
- O que acontece quando o treino do dia é pulado ou trocado (ex.: treinar o de segunda na terça).
- Estado "exercício concluído" e "treino finalizado": hoje o PRD não tem entidade de sessão/treino (o slice 003 deixa isso fora de escopo).
- Conversa com o slice 005 (repetir a última série / pré-preencher carga) e com a tela "Hoje" do slice 003.
- Editar a rotina: só pelo app, ou também por seed/arquivo, como o catálogo.
