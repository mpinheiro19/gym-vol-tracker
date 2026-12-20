# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Fontes de verdade

- Requisitos: `specs/prd/prd_workout_volume_tracker.md`. O arquivo `draft_*` é só histórico.
- Decisões: `specs/adr/`. Não contrarie um ADR com status Aceito. Para mudar uma decisão, crie um novo ADR que substitui o anterior.
- Estado da implementação: @specs/STATUS.md

## Processo por slices (ADR-0012), obrigatório

- Todo código novo pertence a um slice em `specs/slices/NNN-nome/`, com `spec.md`, `plan.md` e `handoff.md` criados a partir de `specs/slices/_templates/`.
- Fluxo:
  1. spec → aprovação do dono;
  2. plan → aprovação do dono;
  3. implementação;
  4. fechamento.
- Nunca implemente sem o plan aprovado. Só pode haver um slice em andamento por vez.
- Ao abrir um slice: leia o `STATUS.md` e o `handoff.md` do slice anterior, e preencha a seção "Contexto herdado" da spec.
- Ao fechar (DoD):
  - critérios de aceite verificados;
  - testes e lint passando;
  - `handoff.md` escrito;
  - `STATUS.md` atualizado;
  - `README.md` da raiz atualizado (status, comandos, estrutura);
  - ADR para cada decisão de arquitetura;
  - PRD atualizado se algum requisito mudou.

## Regras de domínio fáceis de errar

- As métricas (séries fracionadas, tonelagem, tendência) são calculadas **só no backend**. Os clientes nunca recalculam (ADR-0004).
- O significado de `weight_kg` depende de `exercises.load_type`: carga de um lado (`external`) ou sobrecarga, que pode ser negativa (`bodyweight`). Ver ADR-0002.
- A semana é a semana ISO no fuso do usuário (`users.timezone`), nunca em UTC.

## Idioma

- Specs, ADRs, README e conversa: português.
- Código, identificadores, comentários e mensagens de commit: inglês.

## Comandos

Ainda não há código. O slice 000 adiciona os comandos aqui.
