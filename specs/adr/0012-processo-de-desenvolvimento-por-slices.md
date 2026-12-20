# ADR-0012 — Processo de desenvolvimento por slices verticais

- **Status:** Aceito (complementado por [ADR-0013](0013-agentes-em-sessao-nova-para-spec-plan-e-qa.md): quem executa cada etapa e a etapa de QA)
- **Data:** 2026-12-20

## Contexto

O produto é desenvolvido por um dev solo com apoio de agentes (Claude Code), em sessões que não compartilham memória. Sem um registro explícito, cada sessão começa sem saber:
- o que já foi entregue;
- o que ficou pendente;
- quais desvios do plano aconteceram.

O README também tende a ficar desatualizado em relação ao produto.

## Decisão

**1. Slices verticais.**
- Toda implementação acontece em um slice. Um slice é uma fatia que atravessa as camadas necessárias (banco → API → cliente → tela → testes) e entrega algo verificável de ponta a ponta.
- Cada slice cobre histórias do backlog do PRD.

**2. Artefatos por slice**, em `specs/slices/NNN-nome-curto/`, gerados a partir de `specs/slices/_templates/`:
- `spec.md`: o quê e por quê (histórias, escopo e fora de escopo, critérios de aceite, contexto herdado);
- `plan.md`: como (tarefas, arquivos, testes, riscos);
- `handoff.md`: escrito no fechamento (entregue, desvios, dívidas, instruções para o próximo slice).

**3. Fonte única de estado.**
- `specs/STATUS.md` guarda a fase atual, o slice em andamento, o mapa de slices com status, as dívidas técnicas e as decisões pendentes.
- Só pode haver **um slice em andamento** por vez.

**4. Fluxo.**
1. `spec.md` → aprovação do dono.
2. `plan.md` → aprovação do dono.
3. Implementação.
4. Fechamento.

**5. Propagação de status.**
- Ao abrir um slice, a spec lê o `STATUS.md` e o `handoff.md` do slice anterior, e registra na seção "Contexto herdado" o que impacta o novo slice: dívidas, desvios e decisões.
- O fechamento é o que transmite o estado para o próximo slice.

**6. Definition of Done** (fechamento):
- todos os critérios de aceite da spec verificados;
- testes e lint passando localmente e no CI;
- `handoff.md` escrito;
- `specs/STATUS.md` atualizado (slice concluído, próximo slice, dívidas);
- `README.md` da raiz atualizado: status do produto e, se mudaram, comandos e estrutura;
- um ADR novo para cada decisão de arquitetura tomada durante o slice. ADR aceito não é editado, é substituído;
- PRD atualizado se o slice mudou requisitos, com uma linha no histórico de revisões.

## Alternativas consideradas

- **Issues/board no GitHub como fonte de estado:** ficam fora do repo e fora do contexto que o agente carrega. Podem ser usados como espelho, mas não como fonte.
- **Só o histórico do git:** registra o que mudou, mas não o porquê, as dívidas nem o próximo passo.
- **Desenvolvimento por camada** (todo o backend, depois todo o app): adia a integração e a validação da hipótese H1.

## Consequências

- Cada slice tem um custo fixo de documentação. Ele é pequeno, mas obrigatório.
- O `CLAUDE.md` da raiz resume estas regras, para que toda sessão as siga.
- Depois de 1–2 slices, avaliar skills `/slice-new` e `/slice-close` que automatizem os templates e a checagem do DoD.
