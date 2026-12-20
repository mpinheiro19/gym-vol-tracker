# ADR-0015 — Navegação no app com Expo Router

- **Status:** Aceito
- **Data:** 2026-12-20

## Contexto

Até o slice 000, o app tinha uma tela só (`App.tsx`). O slice 001 traz pelo menos duas (login e perfil), e a navegação estava listada como decisão pendente para "o primeiro slice com mais de uma tela". O `apps/mobile/AGENTS.md`, mantido pelo Expo, recomenda o Expo Router com as rotas em `src/app/`. A decisão D3 da [spec do slice 001](../slices/001-auth-perfil/spec.md) foi aprovada pelo dono.

## Decisão

- **Expo Router** (versão do SDK do Expo, instalada com `pnpm expo install`), com roteamento por arquivos em `apps/mobile/src/app/`.
- O ponto de entrada do app é `expo-router/entry` (`"main"` no `package.json`). O `App.tsx` e o `index.ts` foram removidos.
- O `app.json` tem `"scheme": "gymvol"` e o plugin `expo-router`.
- **Rotas protegidas por sessão:** o `_layout.tsx` raiz usa `Stack.Protected` com `guard` ligado ao estado da sessão. As telas protegidas saem da pilha quando a sessão acaba, então o "voltar" do Android não reabre uma tela de quem saiu.
- Código que não é tela (sessão, cliente, formulários) fica fora de `src/app/`, para não virar rota.

## Alternativas consideradas

- **React Navigation configurado à mão:** é a base do Expo Router, mas exige declarar a árvore de navegação e os deep links manualmente. O Expo recomenda o Router para projetos novos.
- **Trocar de tela com estado local** (sem biblioteca): basta para duas telas, mas não escala para os próximos slices (catálogo, registro, semana, gráficos) e não trata o botão "voltar".

## Consequências

- Cada tela nova é um arquivo em `src/app/`.
- O app depende de `react-native-screens` e `react-native-safe-area-context`, que vêm no Expo Go.
