# Slice 007 — Deload + tendência + lista "Atenção"

- **Status:** em andamento
- **Aprovação da spec:** aprovada em 25/12/2026, com as recomendações de D1 a D9
- **Histórias do PRD:** US-4.2, US-4.3, US-5.3; o status de tendência da US-5.1 (RF-D5, RF-D6, RF-E1, RF-E4; RF-F2 com o limiar no perfil)
- **Depende de:** slice 006; ADR-0001, ADR-0002, ADR-0004, ADR-0005 (será substituído, ver "Decisões já tomadas"), ADR-0006, ADR-0009, ADR-0010, ADR-0014, ADR-0015, ADR-0016

## Objetivo

O dono abre "Semana" e vê, para cada músculo e exercício, se ele está progredindo, estável ou regredindo, com uma lista "Atenção" do que regride e de quanto. Ele marca semanas de deload, que ficam fora do cálculo, e ajusta o limiar no "Perfil". Além disso, trocar de conta no aparelho deixa de misturar séries de dois usuários.

## Contexto herdado

Do `specs/STATUS.md` e do [handoff do slice 006](../006-metricas-semanais/handoff.md):

- **Reuso da agregação:** `weekly_totals` (`gymvol/metrics/service.py`) aceita qualquer lista de segundas-feiras. Uma semana sem séries não tem chave, então a tendência precisa preencher o zero.
- **Limites de semana** sempre com `week_start` e `week_end`, nunca somando 168 horas nem com `AT TIME ZONE` no fuso do perfil.
- **Cache da "Semana":** o app guarda a última resposta em `week_metrics` (SQLite). Mudar o formato da resposta exige limpar essa tabela na migration local v4.
- **Buscas de dados derivados:** seguem o padrão do `weekQuery.ts`, com o `completedCycles` como gatilho.
- **Perfil:** `PATCH /profile` é parcial, e a tela "Perfil" só salva com rede. A tabela `deload_weeks` do PRD (seção 10) ainda não existe.
- **Dívida prioritária do sync** (slice 004), agora no escopo: o `pull` só confere a sessão no início do ciclo, e a página seguinte vai com o token do novo usuário. O QA reproduziu o problema: 1.500 séries de outro usuário no aparelho e parte do histórico próprio nunca baixada.
- **Ambiente:** o dono testa num Android físico com Expo Go.

### Achados novos sobre a troca de conta

Encontrados por leitura do código nesta spec, **sem reproduzir**. A dívida registrada descreve só o primeiro caminho, mas há outros com o mesmo efeito, e dois deles gravam séries na conta errada **no servidor**:

| Caminho | O que acontece |
|---|---|
| Download (`pull`), já registrado | A página seguinte vem com o token do novo usuário e é gravada no aparelho do primeiro |
| Envio (`push`) | Com mais de um lote na fila, o lote seguinte vai com o token do novo usuário: as séries do primeiro são criadas na conta do segundo |
| Registro no aparelho de outro usuário | "Hoje" só mostra um aviso. O segundo usuário consegue registrar, editar e excluir, e tudo entra na fila do primeiro, que envia como seu no próximo login. Não depende de coincidência de tempo |
| Repetição depois de `401` (`authFetch.ts`) | A requisição do primeiro usuário é repetida com o token guardado no momento, que já pode ser o do segundo |
| Renovação de token em andamento no "Sair" | A resposta atrasada pode gravar os tokens do primeiro por cima dos do segundo, ou encerrar a sessão nova |
| Verificação do dono dos dados (`gate`) | Uma resposta atrasada do `/profile` do primeiro pode liberar o sync para o segundo |
| Atualização de "Hoje" (`GET /sets/day`) | Grava no aparelho sem conferir de quem é a resposta |

### Lacunas e contradições nos documentos

- O ADR-0005 e o PRD ainda trazem ±5% fixo no backend, janela 3 + 3 e mínimo de 4. Valem as decisões do dono no `STATUS.md`; este slice corrige os documentos.
- "O registro mais antigo define o início do histórico" não diz se é o registro mais antigo do usuário ou de cada músculo e exercício. Ver D1.
- "2 semanas com dados" não diz se uma semana sem treino depois do início conta. Ver D2.
- O ADR-0005 não diz o que fazer quando as duas médias são zero. Ver "Regras de cálculo".
- Nenhum documento diz onde o deload é marcado, quais semanas podem ser marcadas nem se funciona offline. Ver D3 e D4.
- A US-4.2 pede o deload "destacado nos gráficos", que são do slice 008. Aqui o destaque aparece em "Semana" e na tela de deloads.
- A métrica norte do PRD (seção 8) fala nas "últimas 6 semanas válidas", mais do que a nova janela. Proposta: usar a classificação vigente.

## Decisões já tomadas pelo dono (25/12/2026)

Registradas no [`STATUS.md`](../../STATUS.md). Não estão em aberto:

- **Limiar:** ±5% por padrão, configurável de 5 a 20% no "Perfil". Um só valor para músculos e exercícios.
- **Janela:** as 4 semanas completas e não-deload mais recentes, em 2 + 2. A semana corrente nunca entra.
- **Mínimo:** 2 semanas com dados. Com 2, compara 1 com 1; com 3, a média das 2 mais recentes com a mais antiga; com 4, 2 com 2. O status pode oscilar mais até completar 4 semanas.
- **A dívida prioritária do sync entra neste slice.**

Um **ADR novo substitui o ADR-0005** com esses valores, o limiar por usuário e as regras aprovadas em D1 e D2.

## Escopo

**API (backend)**
- Migration: tabela `deload_weeks` e limiar de tendência em `users`, com 5 para os usuários existentes.
- Marcar, desmarcar e listar semanas de deload do usuário.
- Limiar no `GET /profile` e no `PATCH /profile`.
- Classificação de tendência por músculo (séries fracionadas) e por exercício (tonelagem), com a variação percentual e as duas médias comparadas.
- Leitura de "Semana" com o status em cada linha, a indicação de deload das duas semanas e a lista "Atenção".
- Cliente TS regenerado (`make gen-client`).

**App: tendência e deload**
- Status e variação em cada músculo e exercício de "Semana".
- Lista "Atenção" (D5 e D6).
- Tela "Semanas de deload" (D3 e D4) e destaque do deload nas colunas de "Semana".
- Campo "Limiar de tendência (%)" no "Perfil".
- Migration local v4, que limpa a cópia antiga de "Semana".

**App: troca de conta**
- Fechar todos os caminhos da tabela de achados, com a regra: **toda requisição e toda gravação pertencem à sessão que as iniciou**.
- Bloqueio de registro no aparelho com dados de outro usuário (D7).
- Limpeza dos aparelhos que já podem ter dados misturados (D8).

**Documentação**
- ADR novo no lugar do ADR-0005, com o índice atualizado.
- PRD: RF-D5, RF-D6, RF-E1, RF-E4, RF-F1, US-4.2, US-4.3, US-5.1, US-5.3, H3, seções 0, 4, 8, 9, 10, 12, 13, 15 e 16, e uma linha no histórico.
- README: "tendência de 4–6 semanas" e as telas novas.

## Fora de escopo

- **Gráficos, melhor série e telas de músculo e exercício** (RF-E2, RF-E3): slice 008.
- **Configurar a janela ou o mínimo** no app, e limiares diferentes por músculo ou exercício.
- **Detecção automática de deload** (rejeitada no ADR-0005) e **agendar deload em semanas futuras**.
- **Notificações** e **sugestão de ajuste de treino** (Fase 3).
- **Marcar um alerta como falso no app.** A validação da H3 continua manual (PRD, seção 15).
- **Vários usuários usando o mesmo aparelho.** O slice impede a mistura, mas não guarda dados separados por usuário.
- **Corrigir séries já gravadas na conta errada no servidor.** O banco não permite identificá-las.
- **Dívidas não listadas na D9.**

## Regras de cálculo

Valem com as recomendações de D1 e D2.

1. **Início do histórico:** a semana da primeira série válida daquele músculo ou exercício.
2. **Janela:** a partir da semana anterior à corrente, andar para trás, pulando deloads, até juntar 4 semanas ou chegar ao início do histórico.
3. **Semanas sem séries** dentro da janela valem zero.
4. **Dados insuficientes:** menos de 2 semanas da janela com série válida.
5. **Variação:** `(média recente − média anterior) / média anterior`. Progredindo se for ≥ +limiar; regredindo se for ≤ −limiar; estável entre os dois.
6. **Média anterior zero:** se a recente for maior que zero, progredindo, sem percentual. Se as duas forem zero (ex.: só séries com carga 0), dados insuficientes.
7. A comparação usa o valor exato, nunca o arredondado para exibição.

Exemplos com um músculo, em séries por semana, da mais antiga para a mais recente, com limiar de 5%:

| Semanas completas | Comparação | Resultado |
|---|---|---|
| 10 | — | dados insuficientes |
| 10, 9 | 10 → 9 | regredindo, −10% |
| 10, 12, 10 | 10 → 11 | progredindo, +10% |
| 10, 10, 11, 10,5 | 10 → 10,75 | progredindo, +7,5% (com limiar de 10%: estável) |
| 10, 10, 10, 11 | 10 → 10,5 | progredindo, +5% (o limite conta) |
| 10, 10, 10, 10,5 | 10 → 10,25 | estável, +2,5% |
| 10, 10, 10, 9 | 10 → 9,5 | regredindo, −5% (o limite conta) |
| 10, 10, 5 (deload), 10, 10 | 10 → 10 | estável, 0% |
| 10, 10, 0, 0 | 10 → 0 | regredindo, −100% |
| 10, 0, 0, 0 | — | dados insuficientes (só 1 semana com séries) |
| 10 (mais antiga), 0, 0, 10, 10 | 0 → 10 | progredindo, sem percentual |

## Critérios de aceite

**API: tendência**, com testes automatizados

- [ ] **Exemplos (US-4.3):** dadas as semanas de cada linha da tabela acima, então o status e a variação são os da tabela, para um músculo (séries) e para um exercício (tonelagem).
- [ ] **Semana corrente:** dada qualquer série na semana corrente, então nenhum status muda até ela terminar, no fuso do perfil.
- [ ] **Métrica certa:** dado um exercício com o mesmo número de séries e carga 10% maior nas 2 semanas recentes, então o exercício está progredindo e o músculo, estável.
- [ ] **Séries não válidas:** aquecimentos e excluídas não contam nos valores, no início do histórico nem nas semanas com dados.
- [ ] **Recálculo:** depois de editar, excluir ou restaurar uma série de uma semana passada, a leitura seguinte traz o status novo.
- [ ] **Fronteiras:** uma série de domingo às 23h30 no fuso do perfil conta na semana que termina naquele domingo, inclusive na virada do ano e numa semana com mudança de horário de verão.
- [ ] **Atenção (US-5.3):** dado um item em "regredindo", então ele está na lista com a variação e as duas médias, inclusive um exercício sem séries nas duas semanas da tela. Itens com outro status não aparecem.

**API: deload e limiar**, com testes automatizados

- [ ] **Marcar e desmarcar (US-4.2):** marcar tira a semana da janela, e o cálculo busca uma mais antiga; desmarcar devolve o status anterior. Repetir a mesma operação não dá erro.
- [ ] **Números preservados:** marcar um deload não muda as séries nem a tonelagem de nenhuma semana, e a resposta indica quais das duas semanas são deload.
- [ ] **Validação:** uma semana futura ou uma data que não é segunda-feira responde `422`.
- [ ] **Limiar:** `GET /profile` traz 5 para um usuário existente. `PATCH /profile` aceita inteiros de 5 a 20 e responde `422` para 4, 21, 7,5 e `null`. A leitura seguinte de "Semana" já usa o valor novo.
- [ ] **Acesso:** sem token, `401`. Deloads, limiar e séries de um usuário não afetam outro.

**App: tendência e deload**, verificados pelo dono com um roteiro no handoff

- [ ] **Status em "Semana" (US-5.1):** cada um dos 13 músculos e cada exercício mostra o status em texto, sem depender só de cor, e a variação quando houver.
- [ ] **Atenção:** com um músculo e um exercício regredindo, os dois aparecem com a variação. Sem nenhum, a lista diz "Nada regredindo", ou que ainda faltam dados quando nenhum item tem status.
- [ ] **Deload:** marco uma semana passada, volto a "Semana" e o status muda; a coluna dessa semana mostra "Deload", com os mesmos números. Desmarco e tudo volta.
- [ ] **Limiar:** com uma variação de +7,5%, mudo o limiar para 10% no "Perfil" e volto a "Semana" → o item passa de progredindo para estável. Um valor fora de 5 a 20 mostra erro no campo, e nada é salvo.
- [ ] **Offline:** sem rede, "Semana" mostra os últimos status e a lista "Atenção", com "Atualizado em …", inclusive depois de reabrir o app. Tentar marcar um deload mostra um erro, e a marcação não muda.
- [ ] **Atualização do app:** com a cópia de "Semana" da versão anterior no aparelho, a tela abre sem travar. Coberto por teste Jest.

**App: troca de conta**, com testes Jest; o que o dono verifica está indicado

- [ ] **Download:** dado o usuário A baixando o histórico, quando B entra entre duas páginas ou com uma página em trânsito, então nenhuma série de B é gravada nos dados de A, e o cursor de A não avança por uma página de B.
- [ ] **Retomada:** quando A entra de novo, o download continua, e no fim o aparelho tem todas as séries de A e nenhuma de B.
- [ ] **Envio:** dado A com mais de um lote na fila, quando B entra entre dois lotes, então nenhuma série de A é enviada com o token de B. Elas continuam pendentes e são enviadas quando A volta.
- [ ] **Respostas atrasadas:** uma resposta de A que chega depois do login de B não libera o sync para B, não altera os tokens de B, não encerra a sessão de B nem é repetida com o token de B. Isso vale para o `/profile`, a renovação de token, "Hoje" e "Semana".
- [ ] **Aparelho sem séries:** quando B assume um aparelho sem dados locais, o download começa do início, e não do cursor de A.
- [ ] **Mesmo usuário:** A sai e entra de novo no meio de um ciclo → o sync da nova sessão começa sozinho e termina, sem reabrir o app.
- [ ] **Registro no aparelho de outro usuário (D7; dono):** com dados de A no aparelho, entro como B → vejo o aviso e não consigo registrar, repetir, editar, excluir nem descartar séries, com ou sem rede. Volto como A → tudo funciona, e nenhuma série mudou.
- [ ] **Limpeza (D8; dono):** depois de atualizar o app, o histórico é baixado de novo, e as séries pendentes ou com erro continuam no aparelho.

**Qualidade e processo**
- [ ] `make lint`, `make test` e `make check-client` passam localmente e no CI.
- [ ] DoD do ADR-0012/0013, com o ADR novo aceito e o ADR-0005 marcado como substituído.

## Decisões e premissas do slice

### Decisões do dono (aprovadas em 25/12/2026: vale a recomendação em todas)

- **D1 — Onde começa o histórico de um músculo ou exercício.**
  - **Recomendação:** na primeira série válida **daquele** músculo ou exercício. Um exercício novo começa em "dados insuficientes" e ganha status depois de 2 semanas completas.
  - Alternativa: na primeira série do usuário, para tudo. Mais simples, mas um exercício que entra no treino depois de meses de uso já apareceria "progredindo" só por ser novo.
- **D2 — O que conta como "2 semanas com dados".**
  - **Recomendação:** 2 semanas da janela com pelo menos uma série válida daquele item. Um exercício testado uma única vez não vira alerta de −100%. Em troca, um músculo abandonado fica 2 semanas em "Atenção" (−50% e depois −100%, se o volume era constante) e então passa a "dados insuficientes"; em "Semana" ele continua visível com zero séries.
  - Alternativa: 2 semanas decorridas desde o início do histórico, com ou sem treino. O músculo abandonado fica cerca de 1 semana a mais em "Atenção", mas qualquer exercício feito uma vez só também aparece lá.
- **D3 — Onde marcar o deload e em quais semanas.**
  - **Recomendação:** uma tela "Semanas de deload", aberta a partir de "Semana", com a semana corrente e as 12 anteriores, cada uma com um botão de ligar e desligar. Permite corrigir um esquecimento e marcar uma semana de viagem.
  - Alternativa: um botão em cada coluna de "Semana". Menos código e menos toques, mas uma semana esquecida há mais de 2 semanas não pode mais ser marcada, embora ainda afete o cálculo.
- **D4 — Marcar deload sem rede.**
  - **Recomendação:** exigir rede, como no "Perfil". É uma ação rara, e o resultado (a tendência) só vem da API.
  - Alternativa: fila local como a das séries. Funciona na academia sem sinal, mas exige outro sync com conflitos próprios.
- **D5 — Onde fica a lista "Atenção".**
  - **Recomendação:** no topo de "Semana", antes dos músculos. O alerta aparece sem outro toque e usa a mesma resposta e a mesma cópia offline.
  - Alternativa: uma tela própria, com um botão em "Hoje" ou "Semana". "Semana" fica mais curta, mas a lista é fácil de esquecer.
- **D6 — Exercício trocado por outro no treino.** Ele cai a zero e aparece em "Atenção" por cerca de 2 semanas, mesmo que a troca tenha sido intencional.
  - **Recomendação:** manter na lista, com o texto "sem séries nas últimas 2 semanas" no lugar de só "−100%". Segue a US-5.3 à risca, e o texto deixa clara a causa.
  - Alternativa: não listar exercícios sem séries nas semanas recentes, só músculos. Menos alertas a ignorar (H3), mas esconde um exercício esquecido.
- **D7 — O que um usuário pode fazer num aparelho com dados de outro.** Hoje ele registra normalmente, e as séries acabam na conta do outro.
  - **Recomendação:** manter o aviso e bloquear qualquer mudança em séries. Para usar o aparelho com outra conta, é preciso limpar os dados do app.
  - Alternativa: oferecer também "Apagar os dados deste aparelho e continuar". Resolve a troca definitiva, mas pode destruir séries ainda não enviadas e pede confirmações próprias.
- **D8 — Aparelhos que já podem ter séries misturadas.** O aparelho não guarda de quem é cada série, então não dá para apagar só as erradas.
  - **Recomendação:** na atualização, apagar uma vez a cópia local das séries já sincronizadas e baixar tudo de novo; as pendentes e as com erro ficam. "Hoje" e o histórico ficam incompletos até o primeiro sync com rede.
  - Alternativa: só impedir novas misturas. Sem download extra, mas uma mistura antiga continua no aparelho até limpar os dados do app.
- **D9 — Dívidas pequenas nos mesmos arquivos.**
  - **Recomendação:** incluir só o teste do `skipToken` (`weekQuery.test.ts`), uma linha que o QA do 006 sugeriu para este slice. As demais continuam no `STATUS.md`.
  - Alternativa: incluir também a volta da rede com o app aberto offline (`SyncProvider.tsx`) e a "Semana" que espera a gravação local (`weekQuery.ts`). Os arquivos já serão alterados, mas o slice, que já é grande, cresce.

### Premissas (o plan pode detalhar; mudanças relevantes voltam ao dono)

- **O limiar é um número inteiro**, e mudá-lo reclassifica tudo na leitura seguinte. O usuário criado pela CLI começa com 5.
- **Nada é pré-calculado:** a tendência é calculada a cada leitura, com o peso atual do perfil e o catálogo atual, como no slice 006.
- **A data de referência opcional** de "Semana" vale também para a tendência: a semana da data é tratada como a corrente. O formato das rotas é decisão do plan.
- **A semana corrente pode ser marcada como deload.** O efeito no status só aparece depois que ela termina.
- **Mudar o fuso** não muda os deloads marcados, que são datas de segunda-feira.
- **Variação exibida** com até uma casa decimal, sem arredondar para cima do limiar: +4,96% aparece como "+4,9%", e não como "+5%" ao lado de "estável".
- **Ordem em "Atenção":** músculos primeiro, depois exercícios, cada grupo da maior queda para a menor, com as médias por semana (ex.: "de 12 para 9 séries").
- **Exercícios desativados no catálogo** seguem as mesmas regras.
- **A primeira semana de uso conta inteira**, mesmo que o registro tenha começado no meio dela.
- **O dono dos dados do aparelho** pode ser conferido também offline, comparando o usuário da sessão com o id guardado. O mecanismo é decisão do plan.

## Riscos

- **Mais alertas falsos com a janela curta** (H3): com 2 ou 3 semanas, uma semana atípica decide o status. O dono aceitou a oscilação. Mitigações: limiar ajustável, deload marcável depois e recalibração no Marco B.
- **Primeira semana parcial:** quem começa numa quinta-feira tende a ver tudo "progredindo" na semana seguinte. Some quando essa semana sai da janela.
- **Semana de viagem vira regressão geral**, porque as semanas sem treino valem zero. Mitigação: marcar a semana como deload.
- **Slice grande**, com duas entregas quase independentes. Mitigação: o plan separa tendência e troca de conta em etapas com commits próprios.
- **Correção da sessão quebrar o sync normal**, por exemplo tratando uma renovação de token do mesmo usuário como troca de conta. Mitigação: os testes atuais do motor e do `authFetch` continuam passando, com um teste de renovação no meio de um ciclo.
- **Perda de pendências na limpeza da D8.** Mitigação: teste da migration com séries sincronizadas, pendentes e com erro.
- **Tela "Semana" mais longa e carregada**, com "Atenção" e os status. Mitigação: o roteiro do dono confere a leitura; atritos vão para o parking lot.
