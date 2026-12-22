# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Fontes de verdade

- Requisitos: `specs/prd/prd_workout_volume_tracker.md`. O arquivo `draft_*` é só histórico.
- Decisões: `specs/adr/`. Não contrarie um ADR com status Aceito. Para mudar uma decisão, crie um novo ADR que substitui o anterior.
- Estado da implementação: @specs/STATUS.md
- `specs/parking-lot/` é só um parking lot de ideias, **não** fonte de verdade. Não trate o conteúdo como requisito em spec, plan ou QA. Uma ideia só vale depois de promovida para o PRD ou um ADR.

## Processo por slices (ADR-0012), obrigatório

- Todo código novo pertence a um slice em `specs/slices/NNN-nome/`, com `spec.md`, `plan.md` e `handoff.md` criados a partir de `specs/slices/_templates/`.
- **Branch do slice:** `slice/NNN-nome`, com o mesmo `NNN-nome` do diretório em `specs/slices/` (ex.: `slice/004-outbox-sync-offline`), criada a partir da `main` antes da spec. Todo o slice, da spec ao fechamento, fica nela. Não use nomes gerados pela ferramenta (`claude/...`) para slices, mesmo que a sessão comece numa branch assim: crie a do padrão.
- Fluxo (ADR-0013 define quem executa cada etapa):
  1. spec, escrita por um **agente em sessão nova** → aprovação do dono;
  2. plan, escrito por um **agente em sessão nova** → aprovação do dono;
  3. implementação, feita pela sessão de desenvolvimento (o "dev");
  4. QA, feito por um **agente em sessão nova** que escreve o `qa.md`. O dev corrige os achados, e um novo agente de QA reverifica, até não haver bloqueantes. Se a resposta do dev só registrar dívidas ou ajustes de documentação de fechamento (sem mudança de código), não há nova rodada;
  5. fechamento.
- Nunca implemente sem o plan aprovado. Só pode haver um slice em andamento (`em andamento` ou `qa`) por vez.
- **Agente em sessão nova** = subagente que não herda a conversa. O prompt dele leva só o número do slice, o papel (spec, plan ou QA) e a instrução de seguir este arquivo. Não passe contexto da conversa: o repositório precisa bastar.
- **Agente de QA:** não altera código nem documentos do slice, só o `qa.md` (template em `specs/slices/_templates/qa.md`). Ele avalia a branch do slice contra a `main`. Regras:
  - não commita: o dev commita o `qa.md` de cada rodada;
  - pode usar o `gh` **só para leitura** (checks e runs do PR). Espera o CI do commit avaliado terminar e registra o resultado final;
  - não para nem recria containers ou bancos que não subiu. Para testar o banco indisponível, sobe uma segunda API apontando para um banco inalcançável: `DATABASE_URL=postgresql+psycopg://x:x@127.0.0.1:1/x uv run --project backend uvicorn gymvol.main:app --port 8766`;
  - um critério que o dono já verificou vira "ok (verificado pelo dono)", com a evidência do handoff. Se o código desse critério mudou depois da verificação, o QA reconfirma o que puder executar. O que não puder reconfirmar volta a "pendente do dono";
  - refaz o clone limpo se a seção "Como rodar" do README ou o setup mudarem desde a última rodada de QA (na rodada 1, em relação à `main`). Caso contrário, roda os comandos no próprio repo.
- Ao abrir um slice: leia o `STATUS.md` e o `handoff.md` do slice anterior, e preencha a seção "Contexto herdado" da spec.
- Antes do QA: `make lint` e `make test` passando, rascunho do `handoff.md` e status `qa` no `STATUS.md`.
- Ao fechar (DoD):
  - QA com veredito `aprovado` ou `aprovado com ressalvas`, sem bloqueantes abertos;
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

Tabela completa no README. Pontos que não são óbvios:
- Todos os comandos rodam a partir da raiz, via `make`. O Python roda com `uv run --project backend`, sem ativar venv.
- `make test` roda backend + JS; o backend precisa do Postgres (`make db-up`). Os testes usam o banco `<db>_test`, criado automaticamente. Nunca aponte testes ou `alembic downgrade` para o banco de dev.
- Um teste isolado: `uv run --project backend pytest backend/tests/test_health.py::test_health_ok_with_database`.
- Testes do JS: `make test-js` (Jest, preset `jest-expo/node`, só lógica pura; testes em `src/**/__tests__/*.test.ts`). Um arquivo isolado: `pnpm --filter mobile test -- src/session/__tests__/authFetch.test.ts`.
- A API não sobe sem `JWT_SECRET` (≥ 32 caracteres) no `.env`. Os testes do backend definem o próprio segredo no `conftest.py`.
- Rota nova da API é protegida por padrão (router protegido em `gymvol.api.routing`). Rota pública exige mudar `PUBLIC_PATHS` e um ADR novo (ADR-0014). Não use `include_in_schema=False`.
- Mudou um schema ou rota da API? Rode `make gen-client` e commite `packages/api-client/` (`openapi.json` + `schema.d.ts`). O CI roda `make check-client`.
- Dependências do app: `pnpm expo install <pkg>` dentro de `apps/mobile`, nunca `pnpm add`. Isso respeita o SDK do Expo.
- `make lint` deve passar antes de fechar qualquer tarefa.
