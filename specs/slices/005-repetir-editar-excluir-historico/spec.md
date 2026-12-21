# Slice 005 — Repetir série, editar e excluir + histórico por exercício

- **Status:** em andamento
- **Aprovação da spec:** aprovada em 21/12/2026, com a D1 trocada pela alternativa A (o "Repetir" só preenche o formulário; ver D1). D2–D7 aprovadas como recomendadas
- **Histórias do PRD:** US-2.2, US-2.4 (RF-B2, RF-B3, RF-B4; a parte "aparece no histórico" da US-2.3)
- **Depende de:** slice 004; ADR-0002, ADR-0003, ADR-0004, ADR-0006, ADR-0010, ADR-0015

## Objetivo

Na tela "Hoje", o dono repete uma série com um toque, e o registro de uma série nova já vem com a última carga e as repetições do exercício. Ele edita e exclui séries, inclusive offline, e a mudança chega ao backend pela outbox do slice 004 (LWW por `updated_at`, exclusão como tombstone). Cada exercício tem um histórico com as séries de todos os dias, lido do aparelho.

## Contexto herdado

Do `specs/STATUS.md` e do [handoff do slice 004](../004-outbox-sync-offline/handoff.md):

- **Contrato pronto para edição e exclusão:** `POST /sets/sync` faz upsert com LWW por `updated_at` (`applied`/`ignored`). `SetIn` já tem `deleted_at` opcional: uma versão mais nova com `deleted_at` exclui a série, e uma mais nova sem ele a restaura. Um update passa pelas mesmas validações da criação, com o `load_type` do exercício novo, **inclusive um tombstone** (`_validate` em `gymvol/sets/service.py` não distingue exclusão). Faixa de datas `[2000-01-01, agora + 1 h]` para `performed_at`, `updated_at` e `deleted_at`. `GET /sets/day` já filtra as excluídas; `GET /sets/changes` as devolve com `deleted_at`.
- **Caminho de escrita local indicado pelo handoff:** numa `driver.transaction`, atualizar a linha de `sets` (campos novos, `updated_at` = agora, `sync_state = 'pending'`, `effective_load_kg = null`, `deleted_at` para excluir) e chamar `upsertOutbox(tx, payload)` com o payload completo. A outbox mantém uma entrada por série: uma nova versão substitui o payload na mesma posição e limpa a recusa e as tentativas. Depois, `sync.changed()` e `sync.request('saved')`.
- **Última série de um exercício:** no espelho local, `SELECT * FROM sets WHERE exercise_id = ? AND deleted_at IS NULL ORDER BY performed_at DESC LIMIT 1`. O espelho tem o histórico inteiro depois do primeiro pull. Hoje só existe o índice `ix_sets_performed_at`.
- **Carga efetiva:** só o servidor calcula (ADR-0004). No aparelho, `effective_load_kg` é um cache gravado na última leitura do servidor, nulo nas pendentes. "Hoje" renova esse cache a cada foco com o `GET /sets/day`. O pull não renova séries antigas quando o peso do perfil muda (o `server_updated_at` delas não muda). Ver a decisão D7.
- **Série recusada com `server_id` (pendência explícita do handoff):** o "Descartar" do slice 004 só vale para séries que nunca chegaram ao servidor (`discardRejected` recusa as outras). Uma edição recusada de uma série já sincronizada precisa de outro caminho. Ver a decisão D5.
- **Correção de uma série recusada:** a decisão D1 do slice 004 deixou "corrigir o valor" para a edição deste slice.
- **Data e hora da série:** a decisão D4 do slice 003 deixou para a edição (este slice) a escolha de `performed_at`, inclusive registrar um treino passado. Ver a decisão D3.
- **Atrito de UX relatado pelo dono no slice 003** (registrado no handoff do 003): registrar a série seguinte do mesmo exercício exige refazer o fluxo inteiro ("Registrar série", achar o exercício, preencher do zero). Quem treina faz 3 ou 4 séries seguidas de cada exercício. O handoff do 003 pede que a US-2.2 e o pré-preenchimento partam desse relato. Ver D1 e D2.
- **Testes do app com SQL real:** `createTestDriver()` (`src/db/__tests__/nodeDriver.ts`) + `migrate(db)`; `db.failNext('<trecho do SQL>')` força erro para testar rollback. Precisa do Node 24. Dentro de `driver.transaction(async (tx) => …)`, use só o `tx`.
- **Datas:** tudo que entra no SQLite passa por `isoUtc` (ou `normalizePayload`), para comparar como texto.
- **Dívida do slice 004 que entra neste slice:** um `ROLLBACK` que falha esconde o erro original da transação em `src/db/expoDriver.ts` e `src/db/__tests__/nodeDriver.ts`. O QA da rodada 2 do 004 registrou que ela seria corrigida "junto da próxima mudança na camada de banco (slice 005)".
- **Outras dívidas** (lint `react-hooks/set-state-in-effect` em `profile.tsx` e `useHealth.ts`; `openapi-typescript` com `typescript@6`): não afetam este slice; continuam em aberto.
- **Ambiente:** o dono testa num Android físico com Expo Go. Bibliotecas novas precisam funcionar no Expo Go e entrar com `pnpm expo install` dentro de `apps/mobile`.
- **Lacunas encontradas nos documentos** (para o dono decidir na aprovação):
  - a US-2.2 não diz de onde parte a contagem de "≤ 3 toques", nem se "repetir" copia o aquecimento e a nota. Ver D1;
  - o RF-B2 não diz se o pré-preenchimento usa uma série de aquecimento. Ver D2;
  - a US-2.4 diz que, ao excluir, "as métricas da semana são recalculadas", mas as métricas só existem no slice 006. Aqui, o critério verificável é a série excluída sair do `GET /sets/day` e chegar ao pull com `deleted_at`; o RF-D4 (série válida = `deleted_at IS NULL`) é testado no 006;
  - nenhum documento diz o que fazer com uma série cuja edição a API recusou e que já existia no servidor. Ver D5.

## Escopo

**Mobile**
- **Repetir (US-2.2, D1):** botão "Repetir" em cada série de "Hoje" (exceto as recusadas), que **só abre o formulário de registro preenchido** com os valores da linha (regras na D1). Nada é gravado até o dono, depois de ajustar o que quiser (ex.: mais repetições, outra carga), tocar em "Salvar"; aí a série nova é gravada local-first e o sync é disparado.
- **Pré-preenchimento (RF-B2, D2):** em "Registrar série", ao escolher o exercício, carga e repetições vêm da última série do exercício no aparelho, com a indicação de onde vieram (ex.: "Última: 60 kg × 8 · 18/12").
- **Editar (US-2.4, D3):** tocar numa série (em "Hoje" ou no histórico) abre a tela de edição, com o mesmo formulário do registro preenchido. Grava local-first uma nova versão da série (mesmo `client_id`, `updated_at` novo) e a põe na outbox. Corrigir uma série recusada (D1 do slice 004) é editar.
- **Excluir (US-2.4, D4):** botão "Excluir" na tela de edição, com confirmação. Grava local-first um tombstone (`deleted_at`) e o põe na outbox. A série some de "Hoje" e do histórico na hora.
- **Série recusada (D5):** "Editar" e "Excluir" funcionam para qualquer série recusada; "Descartar" continua para as que nunca chegaram ao servidor.
- **Histórico por exercício (RF-B4, D6, D7):** lista das séries de um exercício, da mais recente para a mais antiga, agrupadas por dia, lida do espelho local (funciona offline, inclui as pendentes e as recusadas com a marcação, mostra "Aquecimento" e a nota). Tocar numa série abre a edição.
- Funções de repositório local (editar, excluir, repetir, última série, histórico) e a lógica pura (montagem da cópia, escolha da série do pré-preenchimento, `updated_at` da nova versão, agrupamento por dia) com testes Jest sobre SQL real.
- Correção da dívida do `ROLLBACK` nos dois drivers, com teste.

**API (backend)**
- Só se a D5 for aprovada como recomendada: um tombstone (`deleted_at` preenchido) deixa de passar pela regra da carga (`load_error`); continuam valendo a existência do exercício, os tipos e a faixa de datas. Sem mudança no esquema do contrato (o cliente gerado não muda).

**Documentação**
- PRD: critério da US-2.2 detalhado (D1), RF-B2 (D2), nota na US-2.4 sobre as métricas (slice 006); linha no histórico.
- README: o que o app faz agora e o que mudar na estrutura.

## Fora de escopo

- **Métricas** (séries fracionadas, tonelagem, tendência) e a verificação de que séries excluídas e aquecimentos não contam nelas: slice 006 (RF-D4).
- **Desfazer uma exclusão** ou uma repetição na UI (ex.: "Desfazer" num aviso). O backend já restaura um tombstone com uma versão mais nova, mas a UI não oferece isso neste slice. Uma repetição por engano é excluída como qualquer série.
- **"Desfazer edição"** que traz de volta a versão do servidor (ver D5, alternativa A).
- **Gráficos e "melhor série" por exercício** (RF-E3, slice 008). O histórico deste slice é uma lista.
- **Lista de exercícios do dia, treino fixo ou exercícios recentes no seletor.** O seletor continua como no slice 004.
- **Escolher data e hora no registro de uma série nova** (só na edição, D3).
- **Edição em lote** (várias séries de uma vez) e mover séries entre exercícios em massa.
- **Limpeza de tombstones antigos** (ADR-0006).
- **Sync em segundo plano com o app fechado.**
- Polimento visual: UI funcional com componentes padrão (PRD, seção 14).

## Critérios de aceite

**API (backend)**
- [ ] Se aprovada a D5: dado o perfil com 80 kg e uma barra fixa sincronizada com `−20`, um tombstone (`deleted_at` e `updated_at` maior) com `weight_kg` `−85` é `applied`, e a série sai do `GET /sets/day`. A mesma versão **sem** `deleted_at` continua `422 assistance_exceeds_body_weight`, sem gravar nada. Um tombstone com `exercise_id` inexistente ou datas fora da faixa continua `422`. Coberto por teste.
- [ ] Os testes de LWW, tombstone e pull do slice 004 continuam passando, e `make check-client` passa sem mudança em `packages/api-client/`.

**App (Android)**
- [ ] **Repetir (US-2.2):** com uma série de supino em "Hoje", toco em "Repetir" → abre o formulário de registro com o exercício, a carga e as repetições da linha (e as demais regras da D1), sem gravar nada (voltar sem salvar não cria série). Altero as repetições de `8` para `10` e toco em "Salvar" → a série nova, com `10`, aparece no fim da lista, marcada "Pendente", e sincroniza. Sem alterar nada, do app aberto em "Hoje" até a série salva: 2 toques ("Repetir" e "Salvar"), medido pelo dono em ≤ 10 s (H1).
- [ ] **Repetir offline:** em modo avião, "Repetir" e "Salvar" gravam a série, que aparece "Pendente" e é enviada quando a rede volta, sem duplicar (conferido no `psql`).
- [ ] **Pré-preenchimento (RF-B2):** com uma série de rosca de `12` × `10` em outro dia, "Registrar série" → rosca → os campos vêm com `12` e `10`, com a linha "Última: …" (regras da D2). Um exercício nunca registrado vem com os campos vazios, como antes.
- [ ] **Editar:** toco numa série de "Hoje", mudo carga, repetições, aquecimento e nota e salvo → volto a "Hoje" com os valores novos na hora, marcada "Pendente"; depois do sync, o `psql` mostra a mesma linha (mesmo `client_id`, nenhuma nova) com os valores novos, e numa barra fixa a carga efetiva volta a aparecer.
- [ ] **Editar data e hora (se aprovada a D3):** mudo a série para ontem às 19h → ela sai de "Hoje" e aparece no histórico do exercício no dia de ontem; o `performed_at` no banco corresponde. Uma data no futuro é bloqueada no formulário com mensagem.
- [ ] **Trocar o exercício na edição:** troco de supino para barra fixa com `−20` → a série passa a "Sobrecarga (kg)" e é aceita; com `−85` (perfil 80), a API recusa e a série fica em "Hoje" com o erro (D1 do slice 004).
- [ ] **Excluir (US-2.4):** na edição, "Excluir" pede confirmação; confirmo → a série some de "Hoje" e do histórico na hora; depois do sync, o `psql` mostra `deleted_at` preenchido na mesma linha e o `GET /sets/day` não a devolve. "Cancelar" não muda nada.
- [ ] **Excluir offline:** em modo avião, excluo uma série já sincronizada → ela some; com rede, o tombstone chega ao banco. Uma série excluída antes de ser enviada vira, no banco, uma linha só, já excluída.
- [ ] **Editar antes do sync:** com a API parada, registro uma série e a edito duas vezes → ao subir a API, o banco tem uma linha só, com a última versão.
- [ ] **Corrigir uma série recusada:** offline, registro uma barra fixa com `−80` (perfil 80) → com rede, ela fica "Não enviada"; edito para `−20` e salvo → ela sincroniza e o indicador volta a "Tudo sincronizado".
- [ ] **Edição recusada de série já sincronizada (D5):** edito uma barra fixa sincronizada para `−85` → ela fica "Não enviada"; consigo editá-la de novo para um valor válido (sincroniza) ou excluí-la (o tombstone é aceito e a série some do banco e do app). Ela não oferece "Descartar".
- [ ] **Histórico (RF-B4):** "Exercícios" → um exercício → vejo as séries de todos os dias, da mais recente para a mais antiga, agrupadas por dia, com horário, carga como registrada (D7), repetições, "Aquecimento" (US-2.3) e nota; as pendentes e recusadas aparecem marcadas; as excluídas não aparecem. Funciona em modo avião. Um exercício sem séries mostra uma mensagem de lista vazia. O histórico de um exercício desativado abre pelo atalho "Ver histórico" na edição de uma série dele (D6), porque a lista de "Exercícios" só mostra os ativos.
- [ ] **Reinstalação:** depois de editar e excluir séries, limpo os dados do Expo Go e entro de novo → "Hoje" e o histórico mostram as versões editadas, sem as excluídas (pull com tombstones do slice 004).
- [ ] Testes Jest (SQL real sobre `node:sqlite`) cobrem: edição e exclusão na mesma transação da outbox (falha na outbox não deixa a série alterada sozinha), edição de série pendente substituindo a entrada na mesma posição, edição de série recusada limpando a recusa, `updated_at` da nova versão sempre maior que o anterior, cópia do "Repetir" (D1), escolha da série do pré-preenchimento (D2), histórico (ordem, agrupamento por dia, sem excluídas, com pendentes), e o `ROLLBACK` que falha relançando o erro original.
- [ ] O merge do pull e do `GET /sets/day` mantém uma edição ou exclusão local pendente diante de uma versão mais antiga do servidor (teste do motor com a API falsa).
- [ ] Os itens acima foram verificados pelo dono num aparelho Android físico com Expo Go, com um roteiro no handoff.

**Qualidade e processo**
- [ ] `make lint`, `make test` e `make check-client` passam localmente e no CI.
- [ ] DoD do ADR-0012/0013: README, `STATUS.md` (a dívida do `ROLLBACK` sai da tabela), PRD, ADR novo se houver decisão de arquitetura, e `handoff.md` com as instruções para o slice 006 (séries excluídas e aquecimentos no espelho; o que o histórico já mostra; o cache da carga efetiva).

## Decisões e premissas do slice

### Decisões que precisam do dono na aprovação desta spec

- **D1 — Como funciona o "Repetir" (US-2.2).** O atrito relatado no slice 003 é registrar 3 ou 4 séries seguidas do mesmo exercício.
  - **Decisão do dono (21/12/2026): alternativa A.** O "Repetir" apenas carrega os dados da linha no formulário de registro (mesmo exercício, `weight_kg`, `reps` e `is_warmup`; `notes` vazia; `performed_at` = agora no momento de salvar; `client_id` novo). O dono pode editar qualquer campo antes de comprometer, e a série só é gravada ao tocar em "Salvar". Fica escondido nas séries recusadas. São 2 toques a partir de "Hoje" para uma série igual. A recomendação abaixo (gravar na hora) foi **rejeitada**.
  - **Recomendação:** um botão **"Repetir"** em cada série de "Hoje" (não só na última de cada exercício), que grava na hora, sem formulário nem confirmação, uma série nova com: o mesmo exercício, `weight_kg`, `reps` e `is_warmup`; `notes` vazia; `performed_at` = agora; `client_id` novo. Fica escondido nas séries recusadas (repetiria um valor que a API não aceita). Conta como **1 toque** a partir de "Hoje", que já é a tela inicial (decisão D3 do slice 003). Para uma série com outra carga, o caminho é o registro com pré-preenchimento (D2) ou repetir e editar.
  - Alternativa A: "Repetir" abre o formulário já preenchido, e o dono toca em "Salvar" (2 toques). Permite ajustar antes de gravar, mas dobra os toques no caso mais comum (série igual).
  - Alternativa B: além do "Repetir", um segundo botão por série, **"Nova série"**, que abre o formulário com o exercício já escolhido e os valores da linha, pulando o seletor. Ataca também a série seguinte com carga diferente (pirâmide), ao custo de mais um botão em cada linha de "Hoje".
  - Variações da recomendação para o dono escolher: copiar também a nota; não copiar o aquecimento.
- **D2 — Pré-preenchimento (RF-B2).** O RF-B2 não diz se uma série de aquecimento serve de base.
  - **Recomendação:** ao escolher o exercício em "Registrar série", carga e repetições vêm da **última série de trabalho** (`is_warmup = false`, não excluída) desse exercício no aparelho, de qualquer dia; sem nenhuma, da última série de aquecimento; sem nenhuma, os campos vazios. Aquecimento desligado e nota vazia, sempre. Uma linha "Última: 60 kg × 8 · 18/12" mostra de onde vieram os valores. Os campos continuam editáveis. Depois de "Trocar exercício", os valores vêm do exercício novo (só se o dono ainda não tiver editado os campos; detalhe no plan).
  - Alternativa: a última série, seja ela de aquecimento ou não. Mais simples, mas depois de um aquecimento a primeira série de trabalho vem com a carga do aquecimento.
- **D3 — O que a edição permite mudar.** A decisão D4 do slice 003 deixou a data e a hora para a edição.
  - **Recomendação:** carga, repetições, aquecimento, nota, **exercício** ("Trocar exercício", seletor só com ativos, como no registro) e **data e hora** (`performed_at`), com o seletor nativo de data e hora do Android (`@react-native-community/datetimepicker`, que roda no Expo Go; o plan confirma e instala com `pnpm expo install`). O app recusa uma data no futuro e antes de 2000 (a faixa da API, D7 do slice 004). Isso também permite registrar um treino esquecido: registrar e depois corrigir a data.
  - Alternativa: sem data e hora na edição. Menos uma dependência, mas o dono não consegue corrigir o horário nem registrar um treino passado em nenhum ponto do MVP.
- **D4 — Como excluir.**
  - **Recomendação:** "Excluir" na tela de edição, com confirmação ("Excluir série?"). Sempre vira um **tombstone** na outbox (`deleted_at` = `updated_at` = agora), inclusive numa série pendente que talvez nunca tenha chegado ao servidor: o backend já aceita criar uma série excluída (`test_deleted_set_can_be_created_as_a_tombstone`), e um caminho só evita o caso "a primeira versão chegou, mas a resposta não". A linha local fica com `deleted_at` (não é apagada), para o merge do pull não trazê-la de volta. A exceção é a série recusada que nunca chegou ao servidor, que continua com o "Descartar" do slice 004.
  - Alternativa: excluir direto na lista (deslizar ou toque longo em "Hoje"). Mais rápido, mas mais fácil de acionar por engano e com mais gestos para testar; pode vir no overhaul da Fase 2.
- **D5 — Série recusada que já existe no servidor** (pendência do handoff do 004). Uma edição recusada (ex.: assistência ≥ peso, depois de trocar o exercício) deixa a série com erro e com `server_id`. Hoje, o tombstone passa pela mesma validação da criação, então excluir essa série mandaria os valores recusados de novo, e a exclusão também seria recusada.
  - **Recomendação:** a série recusada (com ou sem `server_id`) pode ser **editada** para um valor válido ou **excluída**. Para a exclusão funcionar, o backend deixa de aplicar a regra da carga (`load_error`) a um tombstone: uma série excluída não entra em métrica nenhuma, e a carga dela não precisa ser válida. Continuam valendo a existência do exercício (FK), os tipos e a faixa de datas. Não muda o esquema do contrato nem pede ADR (ADR-0006 sem mudança). Sem "Desfazer edição".
  - Alternativa A: "Desfazer edição", que volta à última versão sincronizada. Pede guardar essa versão no aparelho (migration local v2, ex.: uma coluna com o último payload confirmado) ou uma rota nova para ler uma série do servidor. Mais código para um caso raro.
  - Alternativa B: sem mudança no backend. A série recusada só sai do estado de erro por uma edição válida; "Excluir" fica indisponível nela até lá. Mais simples, mas o dono precisa "consertar" uma série que só quer apagar.
- **D6 — Onde fica o histórico por exercício (RF-B4).**
  - **Recomendação:** no detalhe do exercício ("Exercícios" → exercício), abaixo dos músculos, e com um atalho "Ver histórico" no formulário de registro e de edição, que abre o mesmo histórico do exercício escolhido. Os dados vêm do espelho local (offline, com pendentes), da série mais recente para a mais antiga, agrupados por dia no fuso do aparelho (como "Hoje" offline, P7 do slice 004), carregados aos poucos ao rolar (tamanho da página no plan).
  - Alternativa: uma tela "Histórico" própria, aberta só pelo detalhe do exercício, sem o atalho no formulário. Menos navegação para testar, mas o dono não vê as últimas séries enquanto registra.
- **D7 — Carga efetiva no histórico.** O cache `effective_load_kg` das séries antigas não é renovado quando o peso do perfil muda (o pull não as traz de novo, e "Hoje" só renova o dia corrente). Mostrar o cache no histórico exibiria valores velhos, e calcular no app contraria o ADR-0004.
  - **Recomendação:** o histórico mostra a carga **como registrada** ("+10 kg × 8", "−20 kg × 6", "60 kg × 10"), sem "kg efetivos". A carga efetiva por exercício aparece com a tonelagem e os gráficos (slices 006 e 008), calculada no backend. "Hoje" continua como está.
  - Alternativa A: mostrar o cache da carga efetiva, aceitando que fique velho depois de mudar o peso do perfil (até uma reinstalação).
  - Alternativa B: uma rota nova paginada (ex.: `GET /sets?exercise_id=&cursor=`) que o histórico chama com rede para renovar o cache, como "Hoje" faz com o `GET /sets/day`. Correto, mas acrescenta rota, contrato e testes ao slice.

### Premissas (o plan pode detalhar; mudanças relevantes voltam ao dono)

- **`updated_at` de uma nova versão** (edição ou exclusão) = o maior entre agora e o `updated_at` guardado + 1 ms. Assim uma edição nunca perde no LWW para a versão anterior da própria série, mesmo com o relógio do aparelho atrasado em relação a ela (ex.: série que veio de um pull). O risco geral do relógio continua o do ADR-0006.
- **Uma escrita local por transação:** editar, excluir e repetir gravam `sets` e `outbox` na mesma `driver.transaction`, como o `recordSet` do slice 004, e terminam com `sync.changed()` e `sync.request('saved')`.
- **"Repetir" usa o caminho do registro** (`recordSet` com um payload novo); a série copiada leva o nome, o `load_type` e o `is_active` do exercício da linha, sem depender do catálogo (funciona com um exercício desativado; a API aceita).
- **Validação na edição igual à do registro** (`parseSetForm` e a regra da assistência só na API). A data e a hora (D3) são validadas também no app.
- **A tela de edição** reaproveita o formulário do registro, com o exercício e os valores da série, uma rota nova no Expo Router (ex.: `sets/[clientId]`; ADR-0015) e o `client_id` da série. Detalhe no plan.
- **Excluídas nunca aparecem** em "Hoje", no histórico nem no pré-preenchimento; continuam no espelho como tombstone.
- **Uma série editada para outro dia** sai de "Hoje" e aparece no histórico no dia novo. "Hoje" continua lendo o dia do aparelho; com rede, o `GET /sets/day` renova o dia corrente.
- **Histórico e pré-preenchimento leem só o espelho local** (sem rota nova, salvo a alternativa B da D7). Um índice local por `(exercise_id, performed_at)` pode entrar numa migration local v2 (decisão do plan).
- **Exercícios desativados:** a lista de "Exercícios" continua só com os ativos (slice 002). O histórico de um desativado é aberto pela edição de uma série dele; o detalhe já funciona para desativados.
- **Ordem em "Hoje"** sem mudança (mais antiga primeiro); a série repetida aparece no fim.
- **Sem ADR novo** se as recomendações forem aprovadas: tudo cabe no ADR-0004, no ADR-0006 e no ADR-0010. A alternativa B da D7 muda o contrato (rota nova), mas também não pede ADR.

## Riscos

- **"Repetir" e "Salvar" por engano** (a série é gravada igual à da linha sem ajuste). Mitigação: com a D1 na alternativa A, nada é gravado sem "Salvar"; a série errada pode ser editada ou excluída; o roteiro do dono confere.
- **Edição perdida no LWW** por relógio atrasado em relação à versão guardada. Mitigação: premissa do `updated_at` = máximo entre agora e o anterior + 1 ms, com teste.
- **Exclusão recusada pela API** (tombstone com carga inválida). Mitigação: D5, com teste no backend.
- **"Descartar" de uma série recusada com `server_id` ainda não conhecido** (a primeira versão foi aplicada, mas o pull ainda não trouxe o `server_id`, e uma edição foi recusada): apagar só no aparelho deixaria a versão antiga no servidor. Mitigação: o pull a traz de volta (o cursor está antes dela); o plan avalia se o "Descartar" deve virar tombstone quando houve um envio aplicado antes.
- **Seletor de data e hora no Expo Go** (biblioteca nativa). Mitigação: conferência no aparelho no começo da implementação; se não funcionar, voltar ao dono (D3, alternativa).
- **Desempenho do histórico** com o espelho crescendo (anos de séries). Mitigação: leitura paginada e índice local por exercício.
- **"Hoje" mais cheia** com o botão "Repetir" em cada linha, e o toque na linha abrindo a edição. Mitigação: componentes padrão, área de toque separada para o botão; atritos anotados no parking lot para a Fase 2.
- **Regressão do sync do slice 004** ao mexer na outbox e nos drivers (dívida do `ROLLBACK`). Mitigação: os testes do 004 continuam rodando; o roteiro do dono repete os passos principais do 004.
