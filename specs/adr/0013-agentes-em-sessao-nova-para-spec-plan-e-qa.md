# ADR-0013 — Agentes em sessão nova para spec, plan e QA

- **Status:** Aceito
- **Data:** 2026-12-20
- **Complementa:** [ADR-0012](0012-processo-de-desenvolvimento-por-slices.md). As regras dele continuam valendo; este ADR acrescenta quem faz cada etapa e a etapa de QA.

## Contexto

O ADR-0012 define o fluxo spec → plan → implementação → fechamento, mas não diz quem executa cada etapa. Duas observações do slice 000 motivam este ADR:
- O plano escrito por um agente em sessão nova, só com o repositório como contexto, encontrou lacunas reais nos documentos de processo. Uma sessão com contexto acumulado não teria visto essas lacunas.
- Quem implementa tende a verificar o próprio trabalho com o mesmo viés com que o construiu.

## Decisão

**1. Spec e plan são escritos por um agente em sessão nova.**
- Esse agente não herda a conversa. Recebe só o número do slice e a instrução de seguir o `CLAUDE.md`, e todo o resto vem do repositório.
- O dono aprova cada documento, como no ADR-0012.
- Se o agente apontar lacunas ou contradições nos documentos, elas são corrigidas antes da aprovação.

**2. A implementação é feita pela sessão de desenvolvimento** (o "dev"). Ao terminar, o dev:
- garante que `make lint` e `make test` passam;
- escreve o rascunho do `handoff.md`;
- muda o status do slice para `qa`.

**3. O QA é feito por um agente em sessão nova**, que não participou da implementação. O agente de QA:
- lê o `CLAUDE.md`, a spec, o plan, o rascunho do handoff, os ADRs relevantes e o diff da branch do slice contra a `main`;
- roda `make lint`, `make test` e as verificações dos critérios de aceite que puder executar;
- verifica cada critério de aceite, a conformidade com os ADRs aceitos e o DoD do ADR-0012;
- **não altera código nem documentos do slice**, exceto o próprio `qa.md`;
- escreve `specs/slices/NNN-nome/qa.md` (a partir de `specs/slices/_templates/qa.md`), com:
  - veredito: `aprovado`, `aprovado com ressalvas` ou `reprovado`;
  - achados classificados em **bloqueante**, **importante** ou **menor**, cada um com evidência (comando, saída, arquivo:linha) e sugestão.

**4. O relatório volta para o dev.**
- O dev corrige os achados bloqueantes e importantes, ou responde no próprio `qa.md` por que não corrige, na seção "Resposta do dev".
- Achados menores podem virar dívida técnica no `STATUS.md`.
- Depois das correções, **um novo agente de QA, também em sessão nova,** reverifica os achados e registra uma nova rodada no mesmo `qa.md`.

**5. Encerramento do ciclo.**
- O fechamento (DoD) só acontece com veredito `aprovado` ou `aprovado com ressalvas` e sem bloqueantes abertos.
- Após 3 rodadas ainda com bloqueante, o ciclo para e a decisão vai para o dono.
- Critérios que dependem do dono (por exemplo, verificação num aparelho físico) são marcados pelo QA como "pendente do dono", e não como falha.

**Status do slice:** entra o status `qa`, entre `em andamento` e `concluído`. Ele **conta como em andamento**.

## Alternativas consideradas

- **QA na mesma sessão do dev:** é mais barato, mas sofre de viés de confirmação e não testa se os documentos bastam.
- **QA corrigindo o código diretamente:** é mais rápido, mas mistura papéis e tira do dev o aprendizado sobre os próprios erros. Além disso, o QA deixa de ser independente na rodada seguinte.
- **Só CI e code review automatizado:** cobrem lint e testes, mas não os critérios de aceite, a conformidade com ADRs nem a qualidade dos documentos.

## Consequências

- Cada slice ganha um `qa.md` e pelo menos uma rodada de QA. Isso aumenta o custo por slice.
- Os documentos do repositório (`CLAUDE.md`, ADRs, spec, plan, handoff) passam a ser testados a cada slice, porque são o único contexto dos agentes novos.
- As lacunas de documentação que os agentes encontrarem são corrigidas no próprio slice.
