# Slice 004 — Outbox offline, sync, pull e cache do catálogo

- **Status:** em andamento
- **Aprovação da spec:** aprovada em 20/12/2026, com as recomendações de D1 a D7
- **Histórias do PRD:** US-3.1, US-3.2, US-3.3 (RF-C2, RF-C3, RF-C4; o trecho "mesmo offline" do critério da US-2.1, adiado pelo slice 003)
- **Depende de:** slice 003; ADR-0002, ADR-0003, ADR-0004, ADR-0006, ADR-0009, ADR-0010, ADR-0014, ADR-0015, ADR-0016

## Objetivo

Com ou sem rede, o dono registra uma série e ela aparece na hora em "Hoje". A série fica gravada no SQLite do aparelho junto com a entrada na outbox, sobrevive a fechar o app e é enviada sozinha ao backend quando há conexão, sem duplicar. "Hoje" mostra quantas séries estão pendentes. O backend aplica Last-Write-Wins por `updated_at`, e um pull incremental (`GET /sets/changes`) repõe as séries num aparelho reinstalado. O seletor de exercícios funciona offline a partir do catálogo cacheado no SQLite.

## Contexto herdado

Do `specs/STATUS.md` e do [handoff do slice 003](../003-registro-serie-online/handoff.md):

- **Contrato de gravação atual:** `POST /sets/sync` (`syncSets`), lote de 1 a 100, `INSERT … ON CONFLICT (client_id) DO NOTHING`. A resposta traz `applied`/`ignored` por `client_id`, na ordem do lote. Um `client_id` existente é sempre `ignored`, sem update: o LWW por `updated_at` é deste slice. Qualquer item inválido recusa o lote inteiro com `422`, com `loc = ["body", "sets", i, campo]` e `type` com o código. `client_id` de outro usuário → `409 client_id_conflict`, sem dizer qual item. `performed_at` mais de 1 h no futuro → `422 performed_at_in_future`. Exercício inativo é aceito; exercício inexistente → `422 unknown_exercise`.
- **Item inválido na outbox (pendência explícita do handoff):** com o `422` atômico, uma série offline que a API recusa (ex.: assistência ≥ peso do perfil, que o app não valida) travaria o lote. Ver a decisão D1.
- **Campos do aparelho hoje:** `client_id` (`expo-crypto` `randomUUID`) gerado uma vez por tela; `performed_at` fixo no primeiro "Salvar" (refeito depois de uma recusa por relógio adiantado); `updated_at` = momento de **cada envio**. Tudo só em memória, na tela `src/app/sets/new.tsx`. Com a outbox, o `updated_at` passa a ser o momento da gravação local (ver premissas).
- **Leitura atual:** "Hoje" (`src/app/index.tsx`) chama `GET /sets/day` sem `date` a cada foco; o servidor decide o dia no fuso do perfil e devolve `effective_load_kg` calculada com o peso atual do perfil (decisão D2 do slice 003, ADR-0003, ADR-0004). O app só formata (`src/sets/format.ts`).
- **Índice pronto:** `(user_id, server_updated_at)` em `workout_sets`, para o `GET /sets/changes`. Atenção: hoje o `server_updated_at` só recebe `now()` no insert (padrão da coluna). Com o LWW, ele precisa ser atualizado em cada update aplicado.
- **Coluna `deleted_at`** já existe; a leitura do dia a filtra; nada a preenche ainda. A UI de excluir é do slice 005.
- **Catálogo:** `CatalogProvider` (`src/catalog/CatalogProvider.tsx`) busca `GET /exercises` online, em memória, com `key` ligada à sessão. O cache no SQLite foi adiado para este slice (decisão D2 do slice 002; ADR-0010).
- **Dívida do slice 003 (QA rodada 2, achado 5), que entra neste slice:** `POST /sets/sync` aceita `performed_at` antes do ano 1 (UTC) e `updated_at` depois de 9999, que o psycopg não lê de volta (`GET /sets/day` responde `500`). Limitar a faixa com `422` e teste. Ver a decisão D7.
- **Reenvio com valores editados:** se a 1ª tentativa chegou ao servidor sem a resposta chegar, e o valor mudou antes da nova tentativa, a resposta é `ignored` e fica a versão anterior. O LWW deste slice resolve, desde que o `updated_at` da nova versão seja maior.
- **Sessão:** a abertura do app não faz chamada de rede (`SessionProvider`: o token salvo basta para `signedIn`); uma sessão inválida só é detectada na primeira requisição, que leva ao login. O refresh token vale 60 dias. Ou seja, o app abre offline direto em "Hoje", e um sync com sessão expirada leva ao login (ver a decisão D6).
- **Ambiente:** o dono testa num Android físico com **Expo Go**. Bibliotecas novas (`expo-sqlite`, detecção de rede) precisam funcionar no Expo Go e ser instaladas com `pnpm expo install`. Nos slices anteriores, o dev não tinha Docker (Postgres local) nem acesso ao `api.expo.dev` (`EXPO_OFFLINE=1 pnpm expo install …`).
- **Testes do app:** Jest com `jest-expo/node`, só lógica pura. O `expo-sqlite` não roda nesse ambiente, então a lógica da outbox precisa ficar atrás de uma interface testável com um armazenamento falso (ver riscos).
- **Antes de testar no aparelho:** `make install` (dependências novas no app), `make migrate` e `make seed`.
- **Atrito de UX do slice 003** (repetir a série seguinte do mesmo exercício): é do slice 005 (US-2.2); não entra aqui.
- **Dívida de lint do app** (`react-hooks/set-state-in-effect` em `profile.tsx` e `useHealth.ts`) e **dívida do `openapi-typescript`** com `typescript@6`: não afetam este slice; continuam em aberto.
- **Lacunas encontradas nos documentos** (para o dono decidir na aprovação):
  - o ADR-0006 diz que a resposta do push informa, por item, "aplicado ou ignorado (versão mais antiga)", mas não prevê um item **recusado** (inválido). O `422` atômico foi decisão do slice 003, não do ADR. Ver D1;
  - o ADR-0004 diz que, offline, "o app mostra as séries registradas", mas não diz o que mostrar no lugar da carga efetiva de uma série ainda não sincronizada, que só o backend calcula. Ver D2;
  - o ADR-0006 diz para que serve o pull (reinstalação, troca de aparelho, web), mas não quando o app o chama nem o formato do cursor. Ver D4;
  - a US-3.3 não tem critério de aceite no PRD. Este slice propõe um (ver critérios do app);
  - o `409 client_id_conflict` não identifica o item do lote, o que impede a outbox de isolar o culpado sem reenviar item por item (ver premissas).

## Escopo

**API (backend)**
- `POST /sets/sync` passa a fazer upsert com **LWW por `updated_at`** (ADR-0006): uma versão com `updated_at` maior que o armazenado substitui os campos da série e renova o `server_updated_at`; menor ou igual → `ignored`, sem mudança. A resposta continua `applied`/`ignored` por `client_id`.
- O payload ganha `deleted_at` opcional (tombstone), se aprovada a D5. Sem UI neste slice.
- Faixa de datas de `performed_at`, `updated_at` e `deleted_at` limitada, com `422` e código próprio (dívida do slice 003; faixa na D7).
- `GET /sets/changes` (pull, ADR-0006): as séries do usuário do token com `server_updated_at` depois do cursor, **incluindo as excluídas** (tombstones), em ordem estável, paginadas, com o próximo cursor na resposta (formato na D4).
- Cliente TS regenerado.

**Mobile**
- `expo-sqlite` com o esquema local do ADR-0010, versionado com migrations no app:
  - `sets`: espelho local das séries, com os campos de controle do servidor e o estado de sync de cada uma (sincronizada, pendente, com erro);
  - `outbox`: operações pendentes em ordem, com contagem de tentativas e o último erro;
  - cache do catálogo de exercícios (com os músculos, para o detalhe funcionar offline) e o cursor do pull.
- **Registro local-first:** "Salvar" grava a série no `sets` e a entrada na `outbox` **na mesma transação** (ADR-0010), volta a "Hoje" e dispara o sync (comportamento na D3). Validação local igual à do slice 003.
- **Motor de sync:** esvazia a outbox em lotes de até 100, na ordem; marca cada série como sincronizada pelo `applied`/`ignored`; trata o item recusado conforme a D1; em falha de rede, `5xx` ou timeout, mantém a fila e tenta de novo com espera crescente; em `401` sem refresh possível, para e preserva tudo (D6). Gatilhos: depois de cada gravação local, na abertura do app e ao voltar ao primeiro plano, quando a rede volta, e por um toque no indicador de pendências. Um sync por vez.
- **Pull:** depois de um push bem-sucedido e na abertura do app, `GET /sets/changes` com o cursor salvo; as séries recebidas entram no espelho, sem sobrescrever uma versão local pendente mais nova (LWW também no aparelho). Com o espelho vazio (app reinstalado ou dados apagados), o primeiro pull traz o histórico inteiro, paginado.
- **"Hoje" lida do espelho local** (fonte e carga efetiva na D2), com o indicador de pendências (US-3.3): "N pendentes" ou "Tudo sincronizado", e a marcação de cada série pendente ou com erro.
- **Catálogo offline:** o `CatalogProvider` lê do cache local e atualiza pela API quando há rede, mantendo o último catálogo bom. O seletor e as telas "Exercícios" funcionam offline depois do primeiro carregamento.
- Lógica da outbox, do lote, da interpretação das respostas, da espera entre tentativas, do merge do pull e das migrations locais como funções puras ou atrás de uma interface de armazenamento, com testes Jest.

**Documentação**
- README: funcionamento offline, o que muda no roteiro de teste, dependências novas e estrutura.
- PRD: critério de aceite da US-3.3, nota no critério da US-2.1, o que mudar nas decisões; linha no histórico.
- ADR novo se a D1 ou a D2 forem para as alternativas que mudam o contrato ou contrariam o ADR-0004.

## Fora de escopo

- **UI de editar e excluir séries, "repetir última série", pré-preenchimento e histórico por exercício** (slice 005, US-2.2, US-2.4, RF-B2, RF-B3, RF-B4). Este slice deixa a outbox e o contrato prontos para update e tombstone (D5), mas a única operação que a UI gera é a criação, além de "Descartar" uma série recusada (D1).
- **Sync em segundo plano com o app fechado** (background fetch, WorkManager). A US-3.1 pede o envio ao reabrir o app; com o app aberto, o sync é automático.
- **Métricas offline e cache de métricas com TanStack Query** (slices 006 a 008, ADR-0010).
- **Limpeza de tombstones antigos** (ADR-0006, "pode ser feita depois").
- **Vários usuários no mesmo aparelho** e troca de conta com dados locais de outro usuário, além da proteção mínima da D6.
- **Corrigir o relógio do aparelho** ou usar o relógio do servidor no `updated_at`: o risco do LWW com relógio errado é aceito pelo ADR-0006.
- Escolher data e hora da série no formulário (decisão D4 do slice 003; vem com a edição no 005).
- Polimento visual: UI funcional com componentes padrão (PRD, seção 14).

## Critérios de aceite

**API (backend)**
- [ ] Dada uma série gravada com `updated_at = T`, quando envio o mesmo `client_id` com `updated_at = T + 1 min` e outra carga, então a resposta é `applied`, a linha tem a carga nova e o `server_updated_at` avança; com `updated_at = T` ou `T − 1 min`, a resposta é `ignored` e nada muda (US-3.2).
- [ ] O mesmo `client_id` enviado 3 vezes com o mesmo payload continua gerando 1 registro (`applied`, `ignored`, `ignored`), como no slice 003.
- [ ] Um update por LWW passa pelas mesmas validações da criação (exercício existente, sinal da carga pelo `load_type` e peso do perfil, `reps`, nota, datas), com o `422` atômico do slice 003 ou o tratamento da D1.
- [ ] Se aprovada a D5: uma versão com `deleted_at` e `updated_at` maior marca a série como excluída (ela some do `GET /sets/day`); uma versão mais nova sem `deleted_at` a restaura; uma versão mais antiga depois da exclusão é `ignored` ("edição depois de exclusão", ADR-0006).
- [ ] `performed_at`, `updated_at` (e `deleted_at`, se a D5 for aprovada) fora da faixa da D7 são recusados com `422`, o código e o campo no `loc`; nada é gravado; `GET /sets/day` nunca responde `500` por causa de uma data gravada pelo push (dívida do slice 003).
- [ ] `GET /sets/changes` sem cursor devolve todas as séries do usuário (inclusive as excluídas, com `deleted_at`), em ordem estável, em páginas, com o próximo cursor; com o cursor devolvido, só as criadas ou alteradas depois; uma série alterada por LWW volta a aparecer. Séries de outro usuário nunca aparecem. Coberto por teste, inclusive com duas séries com o mesmo `server_updated_at` na fronteira de uma página.
- [ ] Cursor inválido → `422`. Sem token ou com token inválido → `401`; o teste de proteção de rotas cobre a rota nova sem mudar `PUBLIC_PATHS`.
- [ ] O cliente TS gerado expõe a rota e os tipos novos (e o `deleted_at`, se aprovada a D5), e `make check-client` passa.

**App (Android)**
- [ ] **Offline, na hora (US-2.1):** com o aparelho em modo avião, registro uma série → volto a "Hoje" e ela aparece imediatamente, marcada como pendente, e o indicador mostra "1 pendente".
- [ ] **Sobrevive ao fechamento e envia sozinho (US-3.1):** com 5 séries registradas offline, fecho o app (removendo-o dos recentes), desligo o modo avião e reabro → as 5 chegam ao backend (conferido no `psql` ou em `GET /sets/day`) e o indicador mostra "Tudo sincronizado", sem nenhuma ação minha.
- [ ] **Rede volta com o app aberto (RF-C2):** com séries pendentes e o app em "Hoje", desligo o modo avião → elas são enviadas sem eu tocar em nada, em até alguns segundos.
- [ ] **Sem duplicação (US-3.2):** com a API parada, registro 3 séries e toco no indicador várias vezes; depois subo a API → existem exatamente 3 linhas novas no banco (`SELECT client_id, count(*) FROM workout_sets GROUP BY 1 HAVING count(*) > 1;` não retorna nada).
- [ ] **Indicador (US-3.3):** "Hoje" mostra sempre o número de séries pendentes (ou "Tudo sincronizado"); tocar nele dispara um sync. Com séries recusadas, o indicador as mostra à parte (D1).
- [ ] **Item recusado (D1):** offline, registro uma assistência ≥ peso do perfil numa barra fixa e mais 2 séries válidas → com rede, as 2 válidas sincronizam, e a recusada fica em "Hoje" marcada com erro e a mensagem em português; ela não bloqueia séries registradas depois. Coberto por teste Jest da interpretação do `422`.
- [ ] **Carga efetiva (D2):** séries sincronizadas de peso corporal mostram a carga efetiva calculada pelo backend; uma série pendente não mostra carga efetiva calculada no app (ADR-0004), e passa a mostrá-la depois do sync.
- [ ] **Reinstalação (pull):** com séries no servidor, apago os dados do app (ou reinstalo o Expo Go), entro de novo com rede → "Hoje" mostra as séries do dia; depois, em modo avião e com o app reaberto, elas continuam em "Hoje".
- [ ] **Catálogo offline:** depois de um carregamento online, em modo avião e com o app reaberto, "Registrar série" abre o seletor com a busca funcionando, e "Exercícios" mostra a lista e o detalhe. Na primeira abertura sem cache e sem rede, o app mostra uma mensagem legível e "Tentar novamente".
- [ ] **Sessão (D6):** com séries pendentes, "Sair" pede confirmação informando quantas são; depois de entrar de novo com o mesmo usuário, elas são enviadas. Com a sessão expirada durante um sync, volto ao login e as pendências não se perdem.
- [ ] Testes Jest cobrem: montagem dos lotes em ordem e no limite de 100, interpretação de `applied`/`ignored`/`422`/`409`/`401`/falha de rede, espera entre tentativas, merge do pull com versões locais pendentes (LWW no aparelho), contagem de pendências e as migrations do esquema local.
- [ ] Os itens acima foram verificados pelo dono num aparelho Android físico com Expo Go, com um roteiro no handoff.

**Qualidade e processo**
- [ ] `make lint`, `make test` e `make check-client` passam localmente e no CI.
- [ ] Testes de integração do sync no backend cobrem retry, lote parcial (D1), edição depois de exclusão (se D5) e reinstalação via pull (ADR-0006, consequências).
- [ ] DoD do ADR-0012/0013: README, `STATUS.md` (a dívida das datas do push sai da tabela), PRD, ADR novo se houver decisão de arquitetura, e `handoff.md` com as instruções para o slice 005 (como a outbox recebe update e tombstone, como "Hoje" lê o espelho, onde fica a última série de cada exercício no SQLite).

## Decisões e premissas do slice

### Decisões que precisam do dono na aprovação desta spec

> Aprovadas pelo dono em 20/12/2026: valem as recomendações de D1 a D7.

- **D1 — Série recusada pela API dentro da outbox.** O `422` do push é atômico (slice 003): uma série inválida recusa o lote inteiro e travaria a fila. Offline, o app não valida tudo (a assistência depende do peso do perfil, e o exercício pode ter sumido do servidor).
  - **Recomendação:** manter o contrato atual. O app lê os índices do `loc` do `422`, marca essas séries como **com erro** (com a mensagem em português do `setErrors.ts`), tira-as dos lotes seguintes e reenvia o resto na hora. A série com erro fica em "Hoje" com a mensagem e um botão **"Descartar"**, que a apaga do aparelho (ela nunca chegou ao servidor). Corrigir o valor vem com a edição, no slice 005. Sem mudança de contrato e sem ADR novo.
  - Alternativa A: status `rejected` por item na resposta do push, com o código do erro, e o resto do lote aplicado. Muda o contrato e o comportamento atômico do slice 003, e pede ADR (complementa o ADR-0006).
  - Alternativa B: enviar sempre uma série por requisição. Simples, mas uma reconexão depois de um treino inteiro offline vira dezenas de requisições.
- **D2 — Fonte da tela "Hoje" e carga efetiva das séries pendentes.** Offline, só existe o que está no aparelho; e a carga efetiva só pode vir do backend (ADR-0004, decisão D2 do slice 003).
  - **Recomendação:** "Hoje" lê **sempre do espelho local** (`sets` no SQLite). Com rede, o app atualiza o espelho com o `GET /sets/day` (e o pull), guardando a `effective_load_kg` devolvida pelo servidor como **cache** de cada série sincronizada. Uma série pendente mostra só a carga registrada (ex.: "−20 kg × 6"), sem carga efetiva, com a marcação "pendente"; depois do sync, a carga efetiva aparece. Mudou o peso do perfil? O próximo `GET /sets/day` com rede atualiza os valores. O app nunca calcula a carga efetiva.
  - Alternativa A: o app calcula a carga efetiva das pendentes com o peso do perfil em cache. Mostra o número sempre, mas duplica uma regra do backend, o que o ADR-0004 proíbe (pediria um ADR novo).
  - Alternativa B: com rede, "Hoje" continua vindo do `GET /sets/day`, mais as pendentes da outbox somadas por cima; sem rede, do espelho. Dois caminhos de leitura para a mesma tela, mais casos de borda (série que acabou de sincronizar aparecendo duas vezes ou sumindo).
- **D3 — "Salvar" com rede: sai na hora ou espera a resposta da API?** No slice 003, uma recusa da API (ex.: assistência ≥ peso) aparecia no formulário, que continuava aberto.
  - **Recomendação:** **local-first sempre**: "Salvar" grava no SQLite, volta a "Hoje" na hora e o sync roda em seguida. Uma recusa aparece na série em "Hoje" (D1). É um caminho só, segue o ADR-0006 ("gravada primeiro no armazenamento local … online, a fila é esvaziada logo em seguida") e é o mais rápido (H1). O passo 5 do roteiro do slice 003 muda: a mensagem da assistência aparece em "Hoje", não no formulário.
  - Alternativa: com rede, esperar a resposta do push por alguns segundos antes de sair da tela, e manter o formulário aberto num `422`. Preserva o comportamento do slice 003, mas deixa o registro mais lento e cria dois fluxos.
- **D4 — Pull: formato do cursor e quando o app o chama.**
  - **Recomendação:** `GET /sets/changes?cursor=&limit=` com cursor **opaco** para o app, montado no servidor a partir de `(server_updated_at, id)`, para não perder nem repetir séries com o mesmo `server_updated_at` na fronteira de uma página; página de até 500 séries (detalhe no plan); cada série no formato de leitura (com o exercício e a `effective_load_kg`) mais o `deleted_at`. O app chama o pull na abertura (e no login) e depois de cada push bem-sucedido, a partir do cursor salvo; espelho vazio = pull desde o início.
  - Alternativa: `?since=<timestamp>` cru, como está no texto do ADR-0006, e pull só com o espelho vazio (reinstalação). Mais simples, mas perde séries com timestamp igual na fronteira e não traz mudanças feitas fora do aparelho (a web da Fase 2).
- **D5 — `deleted_at` no contrato do push já neste slice?** A UI de excluir é do slice 005, mas o ADR-0006 pede testes de "edição depois de exclusão", e este slice revisa o contrato do push.
  - **Recomendação:** sim. `SetIn` ganha `deleted_at` opcional (com a mesma faixa de datas da D7), o upsert o trata pelo LWW, e a outbox do app já sabe carregar uma série com `deleted_at`. O slice 005 só acrescenta a UI, sem mudar o contrato de novo.
  - Alternativa: deixar `deleted_at` para o 005 e testar aqui só o LWW de edição.
- **D6 — Sair e sessão expirada com séries pendentes.** Hoje "Sair" limpa só os tokens; nada local existia.
  - **Recomendação:** os dados locais (espelho, outbox, catálogo, cursor) **sobrevivem** a "Sair" e à sessão expirada, guardados com o id do usuário. "Sair" com pendências pede confirmação ("N séries ainda não foram enviadas. Elas serão enviadas quando você entrar de novo."). Depois do login, a outbox só é enviada se for o mesmo usuário; outro usuário no aparelho está fora do escopo do MVP (o app mostra um aviso e não envia nem mistura as séries).
  - Alternativa: bloquear "Sair" enquanto houver pendências. Mais simples, mas prende o dono se a API estiver fora do ar por muito tempo.
- **D7 — Faixa das datas do push (dívida do slice 003).**
  - **Recomendação:** `performed_at`, `updated_at` e `deleted_at` entre `2000-01-01T00:00Z` e "agora + 1 h" no relógio do servidor (a mesma tolerância que já vale para o `performed_at`). Fora disso, `422` com códigos próprios (ex.: `performed_at_out_of_range`, `updated_at_in_future`). Um `updated_at` no futuro venceria todas as edições seguintes no LWW, por isso também é recusado. Uma série com erro por relógio adiantado cai na D1 ("Descartar").
  - Alternativa: só um limite superior largo (ex.: ano 2100) para `updated_at`, para que um aparelho com relógio adiantado não tenha séries recusadas. Resolve o `500`, mas aceita `updated_at` que bloqueiam o LWW (risco do ADR-0006).

### Premissas (o plan pode detalhar; mudanças relevantes voltam ao dono)

- **`updated_at` é carimbado na gravação local** (o momento da mudança, ADR-0006), não a cada envio como no slice 003. Reenvios da mesma versão mandam o mesmo `updated_at` e voltam `ignored` se ela já chegou. O `client_id` e o `performed_at` também são fixados na gravação local.
- **Ordem da outbox:** os lotes seguem a ordem de gravação. Uma mesma série pode ter só a versão mais recente na fila (o lote não pode repetir `client_id`, regra do slice 003); colapsar versões é detalhe do plan.
- **Um sync por vez** no aparelho (trava em memória), para dois gatilhos simultâneos não enviarem o mesmo lote em paralelo. Mesmo assim, a idempotência do servidor cobre o caso.
- **Espera entre tentativas:** crescente com teto (ex.: 2 s, 4 s, 8 s… até 5 min), reiniciada quando a rede volta, o app volta ao primeiro plano ou o dono toca no indicador. A contagem de tentativas fica na `outbox` (ADR-0010).
- **Detecção de rede:** uma biblioteca compatível com o Expo Go (ex.: `@react-native-community/netinfo`), instalada com `pnpm expo install`; o plan confirma. Mesmo sem ela, os gatilhos de abertura, primeiro plano e toque no indicador garantem o envio.
- **`409 client_id_conflict`:** não identifica o item. Como é uma colisão de UUID v4 com outro usuário (praticamente impossível com um usuário só), o app reenvia o lote item por item para isolar a série, que fica com erro (D1). Não muda o contrato.
- **Exercício inativo ou removido do catálogo local:** o seletor mostra só os ativos (como no slice 003); uma série de exercício que o servidor não conhece vira erro (D1, `unknown_exercise`).
- **"Hoje" offline:** o dia é calculado no aparelho, no fuso do aparelho, só para filtrar o espelho local. Com rede, o servidor decide o dia no fuso do perfil (`GET /sets/day`), como no slice 003. No uso real (aparelho e perfil em `America/Sao_Paulo`) os dois coincidem; nenhuma métrica é calculada no app (ADR-0004).
- **Cache do catálogo:** a cópia local é substituída inteira a cada `GET /exercises` bem-sucedido (o catálogo tem dezenas de itens); atualizada na abertura do app e ao abrir o seletor, com rede. A busca sem acentos continua no cliente (decisão do slice 002).
- **Migrations locais** versionadas no app (ex.: `PRAGMA user_version`), aplicadas na abertura, antes de qualquer leitura (ADR-0010).
- **`server_updated_at` em cada update aplicado:** o upsert renova o valor no servidor (hoje só o insert o preenche). O plan escolhe como (no SQL do upsert ou com trigger).
- **Contrato da leitura do dia** (`GET /sets/day`) sem mudança, salvo o que o plan precisar para alimentar o espelho.
- **Sem ADR novo** se as recomendações de D1 a D7 forem aprovadas: tudo cabe no ADR-0006 e no ADR-0010. As alternativas A da D1 e A da D2 pedem ADR.

## Riscos

- **Perda de série entre a gravação local e a outbox** (app morto no meio). Mitigação: gravação no `sets` e na `outbox` na mesma transação (ADR-0010); teste da função que monta a transação e passo do roteiro que fecha o app logo depois de salvar.
- **App morto no meio do sync** (o servidor aplicou, a resposta não chegou). Mitigação: a série só sai da outbox com a resposta; o reenvio volta `ignored` (idempotência), sem duplicar.
- **Fila travada por uma série inválida.** Mitigação: D1, com teste Jest do isolamento pelo `loc`.
- **Pull perdendo séries por transações concorrentes:** uma transação que começou antes, com `now()` menor, pode confirmar depois que o pull já avançou o cursor. Com um usuário só, o risco é baixo; o plan avalia uma margem de segurança no cursor ou o uso do horário do commit.
- **Relógio do aparelho errado** decide o LWW (risco aceito no ADR-0006) e pode gerar recusas por data (D7). Mitigação: tolerância de 1 h, `server_updated_at` para auditoria, mensagem clara e "Descartar".
- **Testes limitados no app:** o Jest roda em Node e não executa o `expo-sqlite`. Mitigação: lógica da outbox atrás de uma interface de armazenamento, testada com uma implementação em memória; o comportamento com o SQLite real é conferido no roteiro do dono no aparelho.
- **Compatibilidade com o Expo Go:** `expo-sqlite` e a detecção de rede precisam funcionar no Expo Go do SDK 58. Mitigação: `pnpm expo install` (ou `EXPO_OFFLINE=1`, como no slice 003) e conferência no aparelho no começo da implementação.
- **Migração do comportamento do slice 003** (formulário que esperava a API): o roteiro e os testes do 003 mudam (D3). Mitigação: roteiro novo no handoff; testes de `setErrors` reaproveitados para a mensagem do item com erro.
- **Tamanho do slice:** backend (LWW, pull, faixa de datas) + SQLite, outbox, pull e catálogo no app é o maior slice até aqui. Mitigação: o plan pode ordenar as entregas (backend → esquema local → outbox → pull → catálogo) com commits separados; se ficar grande demais, o cache do catálogo pode virar um slice à parte, com aprovação do dono.
