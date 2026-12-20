# ADR-0010 — Armazenamento local no mobile

- **Status:** Aceito
- **Data:** 2026-12-20

## Contexto

O app precisa:
- de uma outbox durável, que sobreviva a fechar o app ou reiniciar o aparelho ([ADR-0006](0006-sincronizacao-offline.md));
- de listar as séries do dia e o histórico por exercício mesmo offline;
- de cache das métricas vindas do servidor.

## Decisão

- **`expo-sqlite`** como armazenamento local, com duas tabelas:
  - `sets`: espelho local das séries do usuário, com os mesmos campos de controle do servidor;
  - `outbox`: operações pendentes, em ordem, com contagem de tentativas.
- A gravação local e a entrada na outbox acontecem **na mesma transação**.
- O catálogo de exercícios é cacheado no SQLite para o seletor funcionar offline.
- **TanStack Query** guarda só os dados derivados do servidor, como métricas e tendências. Ele não é a fonte das séries.

## Alternativas consideradas

- **Cache persistido do TanStack Query com mutações pausadas:** dá menos código, mas a durabilidade e a ordem da fila são menos explícitas, e não há consulta local do histórico.
- **WatermelonDB:** traz sync pronto, mas é excessivo para o caso e tem protocolo próprio.
- **MMKV / AsyncStorage:** chave-valor sem consultas, inadequado para histórico.

## Consequências

- Exige migrations do esquema local do SQLite, versionadas no app.
- Os testes do fluxo offline precisam simular falha de rede e o encerramento do app no meio do sync.
