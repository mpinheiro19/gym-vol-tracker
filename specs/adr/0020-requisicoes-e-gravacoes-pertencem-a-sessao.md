# ADR-0020 — Requisições e gravações pertencem à sessão que as iniciou

- **Status:** Aceito
- **Data:** 2026-12-25
- **Complementa:** [ADR-0006](0006-sincronizacao-offline.md) e [ADR-0010](0010-armazenamento-local-no-mobile.md)

## Contexto

O app guarda as séries de um usuário no aparelho e mantém esses dados depois do "Sair". Até o slice 006, havia um só cliente de API para todas as sessões, que lia o token guardado no momento do envio, e as gravações no SQLite não conferiam de quem eram os dados. Ao trocar de conta no aparelho:
- um ciclo de sync iniciado pelo primeiro usuário continuava com o token do segundo, misturando séries no aparelho e, no envio, **na conta errada no servidor**;
- o segundo usuário conseguia registrar séries num aparelho com dados do primeiro, e elas eram enviadas como do primeiro.

## Decisão

**Toda requisição autenticada e toda gravação de séries pertencem à sessão que as iniciou.** São duas barreiras independentes no app.

**1. Um cliente de API por sessão.**
- Cada login, e cada abertura do app com tokens guardados, cria uma sessão com cliente e tokens próprios, em memória. O secure store só serve para reabrir o app.
- O fim da sessão encerra o cliente: requisições em andamento são abortadas, respostas atrasadas são descartadas, e uma renovação de token em andamento não altera nada. A conferência vale até a chegada da resposta: se a sessão termina enquanto o **corpo** ainda é lido, quem pediu recebe os dados, e é a segunda barreira que impede a gravação.
- Renovar o token do mesmo usuário não cria uma sessão nova. Sair e entrar de novo cria, mesmo com o mesmo usuário.
- Os estados ligados à sessão (sync, métricas, catálogo) são desmontados com ela.

**2. O dono dos dados é conferido em cada gravação.**
- O aparelho guarda o id do usuário dono das séries. Um usuário novo só assume um aparelho sem séries, e começa o download do início.
- As gravações de séries passam por um driver que confere o dono **dentro da própria transação** e recusa as de outro usuário ou de ninguém.
- O usuário da sessão vem do `sub` do token de acesso, sem conferir a assinatura e sem rede. Isso só decide o que o aparelho mostra e grava; quem autoriza continua sendo a API.

**Num aparelho com dados de outro usuário,** o app não envia, não baixa e não deixa mudar séries. Para usá-lo com outra conta, é preciso limpar os dados do app.

## Alternativas consideradas

- **Só conferir a sessão em cada passo do sync:** corrige o download, mas deixa abertas a repetição depois de `401`, a renovação de token e as telas que gravam direto.
- **Uma coluna com o usuário em cada série local, ou um banco por usuário:** permitiria várias contas no mesmo aparelho, que não é um requisito (usuário único no MVP), e aumentaria o esquema local.
- **Apagar os dados locais no "Sair":** é simples, mas perde as séries ainda não enviadas.
- **Continuar perguntando o dono à API (`GET /profile`):** não funciona offline, e a própria resposta pode chegar atrasada.

## Consequências

- Código novo que chama rotas protegidas usa o `client` de `useSession()`, e código novo que grava séries usa o `userDb` de `useSync()`. O `useDatabase()` fica para leituras e para dados que não são séries.
- Uma tabela local nova com dados do usuário precisa de uma das duas proteções: gravação pelo `userDb` ou uma chave por usuário, como em `week_metrics`.
- Um envio que o servidor aplicou, mas cuja resposta chegou depois do fim da sessão, é repetido no próximo login. O servidor o ignora (last-write-wins, ADR-0006).
- Se o secure store falhar ao apagar, o "Sair" termina mesmo assim, e os tokens podem restaurar a sessão na próxima abertura do app.
- Se o id do usuário mudar no servidor (banco recriado), o aparelho trata os dados locais como de outro usuário.
