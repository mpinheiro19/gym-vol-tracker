# SPIKE-02 — App 100% local, sem servidor

- **Status:** em andamento
- **Data:** 26/12/2026
- **Origem:** ideia do dono ([parking lot](../parking-lot/2026-12-26-app-100-por-cento-local.md), com as respostas dele, medições e fontes). O dono pediu o spike, então aqui o parking lot é a entrada, e não um requisito
- **Bloqueia:** slice 008 (gráficos) e, se a resposta for "local", o deploy do slice 009

## Pergunta

Dá para guardar e calcular tudo no aparelho, sem API nem banco hospedado, sem perder a confiança nos dados nem nas métricas? O público é o dono e, no máximo, alguns amigos.

## O que precisa ser respondido

1. **Backup e restauração.** Exportar para um arquivo e importar de volta devolve tudo? E com arquivo corrompido, de versão mais nova ou de versão antiga? O Auto Backup do Android cobre o banco com a configuração atual do app (inclusive com o `expo-secure-store`) e com um APK de fora da loja? **É o critério de parada:** sem um backup confiável, a resposta é não.
2. **Métricas em TypeScript.** Semana, séries fracionadas, tonelagem, tendência, "Atenção" e deload, calculados sobre o SQLite, iguais aos do backend nos mesmos históricos aleatórios. **Critério: zero divergências**, inclusive em fusos, mudança de horário, decimais e truncamento. Medir também o tempo com 5 e 10 anos de dados.
3. **Migração.** Como o histórico atual do dono passa do servidor (e do Expo Go) para o app local, sem perda.
4. **Custo da mudança.** O que sai, o que entra e o que é reescrito, por arquivo ou módulo; ADRs e PRD afetados; tamanho relativo (S/M/L) e uma proposta de slices no lugar do 008 e do 009.
5. **Distribuição.** O que a verificação de desenvolvedor do Android exige para o dono e alguns amigos, e quantos aparelhos a conta de distribuição limitada permite.

## Regras

- O protótipo é descartável e fica em `specs/spikes/spike-02/`, com instruções para repetir os testes. O código do app e do backend não muda.
- Distinguir o que foi **testado** do que foi **lido** e do que é **suposição**. O que só um aparelho Android responde vira um roteiro curto para o dono.
- O resultado inclui uma recomendação (seguir, não seguir ou seguir com condições) e o que a faria mudar. Nenhum ADR é aceito aqui: a decisão é do dono.

## Resultado

_A preencher._
