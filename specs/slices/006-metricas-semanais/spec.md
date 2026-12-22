# Slice 006 — Métricas semanais + visão "Semana"

- **Status:** em andamento
- **Aprovação da spec:** aprovada em 22/12/2026, com as recomendações de D1 a D7
- **Histórias do PRD:** US-4.1, US-5.1 sem o status de tendência (RF-D1 a RF-D4, RF-D7, RF-E1; o recálculo após excluir da US-2.4)
- **Depende de:** slice 005; ADR-0001, ADR-0002, ADR-0003, ADR-0004, ADR-0009, ADR-0010, ADR-0014, ADR-0015, ADR-0016

## Objetivo

O dono abre a visão "Semana" no app e vê, para cada um dos 13 músculos, as séries fracionadas e a tonelagem da semana corrente e da anterior, e o mesmo resumo por exercício. O backend calcula tudo a partir das séries válidas, na semana ISO do fuso do perfil; o app só exibe.

## Contexto herdado

Do `specs/STATUS.md` e do [handoff do slice 005](../005-repetir-editar-excluir-historico/handoff.md):

- **O app não soma nada a partir do espelho local.** O SQLite guarda aquecimentos (`is_warmup = 1`) e excluídas (`deleted_at`), e o `effective_load_kg` das séries antigas pode ser de um peso de perfil anterior. As métricas vêm da API (ADR-0004).
- **Tombstones podem ter carga inválida** para o perfil (D5 do slice 005). O filtro `deleted_at IS NULL` vem antes de qualquer uso de `weight_kg`.
- **Uma série pode mudar de semana depois de sincronizada**, porque a edição altera o `performed_at`. Vale sempre o valor atual.
- **Dívida herdada da US-2.4:** "as métricas da semana são recalculadas" ao excluir ficou para este slice verificar (nota no PRD).
- **Pronto no backend:**
  - `effective_load_kg` (Python) em `gymvol/sets/rules.py`, já usado no `GET /sets/day`; `day_bounds` e `today` em `gymvol/sets/service.py`, com o fuso do perfil;
  - tipo de saída `LoadKg` (`Decimal` → `number`, ADR-0016) e índice `ix_workout_sets_user_performed_at (user_id, performed_at)`;
  - a consulta de referência do PRD (seção 10), por músculo. Ela não limita o período nem calcula por exercício.
- **Pronto no app:** `useSync()` expõe `summary` (pendentes e com erro), `version` (muda depois de escrita local, push e pull), `ready` e `foreignData`; o catálogo já mostra o padrão "cache no SQLite, depois a API" (`CatalogProvider`); `formatKg` em `src/sets/format.ts`.
- **Dívida do slice 005, tombstone recusado:** a série some do aparelho, mas o servidor não recebeu a exclusão e **continua contando a série nas métricas**. O caso exige o relógio do aparelho mais de 1 h adiantado. Continua como dívida; a tela "Semana" ao menos avisa que há itens com erro (D5).
- **Outras dívidas** (`onChange` do `datetimepicker`, lint `set-state-in-effect`, `openapi-typescript`): não afetam este slice.
- **Ambiente:** o dono testa num Android físico com Expo Go.
- **Lacunas encontradas nos documentos:**
  - a US-5.1 e o RF-E1 pedem o status de tendência, que só é calculado no slice 007 (US-4.3). Aqui, a visão sai sem status (D6);
  - a US-4.1 pede os números "por músculo e por exercício", mas o RF-E1 descreve a visão "Semana" só por músculo. Ver D1;
  - "séries" por exercício não tem definição no PRD (o RF-D2 é só por músculo). Ver D2;
  - a US-5.1 não tem critério de aceite, e nenhum documento diz se músculos sem série aparecem nem o que a tela mostra offline. Ver D3 e D5;
  - o PRD (seção 15, passo 5) pede para confirmar os limiares de tendência "antes de implementar E4", e o `STATUS.md` pede até o slice 007. Vale o `STATUS.md`: este slice não usa os limiares.

## Escopo

**API (backend)**
- Leitura protegida das métricas semanais do usuário: semana corrente e anterior, com as datas de início e fim de cada uma, o fuso usado e, em cada semana:
  - por músculo: séries fracionadas (RF-D2) e tonelagem (RF-D3);
  - por exercício: tonelagem (RF-D3) e número de séries válidas (D2).
- Agregação em SQL no PostgreSQL (ADR-0004), só com séries válidas (RF-D4), com o peso atual do perfil e as contribuições atuais do catálogo.
- Testes dos casos que o ADR-0004 exige: fronteira de semana com fuso, aquecimento, *soft delete*, séries fracionadas, peso corporal e assistidos.
- Cliente TS regenerado (`make gen-client`).

**Mobile**
- Tela "Semana" (acesso na D4), com uma seção de músculos (D3) e uma de exercícios (D1), cada linha com a semana corrente e a anterior.
- Atualização ao abrir a tela, ao voltar para ela e quando um sync termina com ela aberta.
- Último resultado disponível offline, com a data da atualização, e aviso de séries pendentes ou com erro (D5).
- Estados de carregamento, erro sem dados guardados ("Tentar novamente") e semanas sem séries.
- Formatação dos números e das datas e escolha do estado da tela como funções puras, com testes Jest.

**Documentação**
- PRD: RF-E1, US-4.1 e US-5.1 com o que for aprovado aqui, e uma linha no histórico. README: a visão "Semana".

## Fora de escopo

- **Status de tendência, deload e lista "Atenção":** slice 007.
- **Gráficos, melhor série e semanas mais antigas na tela** (RF-E2, RF-E3): slice 008. Ver D7.
- **Variação percentual ou setas entre as duas semanas** (D6).
- **Total geral da semana.** O PRD não pede, e somar a tonelagem dos músculos contaria a mesma série mais de uma vez.
- **Faixas-alvo de volume** (Fase 3).
- **Tocar num músculo ou exercício para abrir um detalhe.** As telas de músculo e exercício com métricas são do slice 008.
- **Estimar no aparelho as séries pendentes** (ADR-0004).
- **Tabela de métricas pré-calculadas.** O cálculo é feito na leitura.
- **Corrigir a dívida do tombstone recusado.**
- Polimento visual (PRD, seção 14).

## Critérios de aceite

**API (backend)**, com testes automatizados

- [ ] **Exemplo base (US-4.1):** dado o perfil com 80 kg e, na mesma semana, 3 séries de "Supino reto com barra" `60 × 10`, 1 aquecimento de supino `40 × 10` e 1 série de "Barra fixa pronada" `+10 × 8`, então:

  | Item | Séries | Tonelagem (kg) |
  |---|---|---|
  | Peito | 3 | 1800 |
  | Tríceps | 1,5 | 900 |
  | Deltoide anterior + lateral | 1,5 | 900 |
  | Costas / dorsais | 1 | 720 |
  | Bíceps | 0,5 | 360 |
  | Exercício: Supino reto com barra | 3 | 1800 |
  | Exercício: Barra fixa pronada | 1 | 720 |

- [ ] **Fronteira de semana (US-4.1):** em `America/Sao_Paulo`, uma série de domingo 20/12/2026 às 23h30 (21/12 02h30 UTC) conta na semana de 14 a 20/12, e uma de segunda 21/12 às 00h00 conta na de 21 a 27/12. Com o perfil em `UTC`, a primeira passa para a semana de 21 a 27/12.
- [ ] **Virada do ano e horário de verão:** a semana de 28/12/2026 a 03/01/2027 é uma só. Num fuso com horário de verão, uma série no domingo à noite da semana da mudança conta nessa semana.
- [ ] **Séries não válidas:** aquecimentos e excluídas não contam em nenhum número, nem um tombstone com carga inválida para o perfil. Um exercício só com aquecimentos não aparece.
- [ ] **Peso corporal (ADR-0002):** com o perfil em 80 kg, barra fixa `−20 × 10` soma 600 kg. Se o peso do perfil cair para 20 kg ou menos, a tonelagem dessa série é 0, nunca negativa, e a série continua contando.
- [ ] **Recálculo:** depois de editar (carga, repetições, aquecimento, exercício ou data), excluir ou restaurar uma série pelo `POST /sets/sync`, a leitura seguinte traz os números novos. Mudar a data de uma série de uma semana para a outra a tira da primeira e a soma na segunda.
- [ ] **Perfil:** mudar o peso muda a tonelagem de peso corporal das duas semanas e não muda a contagem de séries (RF-F2). Mudar o fuso muda o corte das semanas.
- [ ] **Exercícios desativados** com séries válidas continuam contando.
- [ ] **Sem séries:** os 13 músculos vêm com zero nas duas semanas, e a lista de exercícios vem vazia.
- [ ] **Acesso:** sem token, `401`. As séries de outro usuário não entram nos números.
- [ ] Os valores são `number` no `openapi.json` (ADR-0016), e a soma é feita sem erro de ponto flutuante (ex.: 3 séries de `0,1 × 1` somam `0,3`).

**App (Android)**, verificados pelo dono com um roteiro no handoff

- [ ] **Visão da semana (US-5.1):** a partir de "Hoje", abro "Semana" e vejo as datas da semana corrente e da anterior, e os 13 músculos e os exercícios treinados com séries e tonelagem de cada uma. Com os dados do exemplo base, os números são os da tabela.
- [ ] **Registrar e voltar:** registro uma série de trabalho de supino com rede e, depois do envio, "Semana" mostra 1 série a mais em peito e 0,5 a mais em tríceps e em deltoide anterior + lateral. Um aquecimento não muda nada.
- [ ] **Excluir (US-2.4):** excluo essa série e, depois do envio, os números voltam aos anteriores.
- [ ] **Mudar de semana:** edito a data de uma série desta semana para o domingo passado às 23h30 → ela sai da semana corrente e entra na anterior.
- [ ] **Peso do perfil:** mudo o peso no "Perfil" e volto a "Semana" → a tonelagem da barra fixa muda e o número de séries não.
- [ ] **Offline (D5):** em modo avião, "Semana" mostra o último resultado com "Atualizado em …", inclusive depois de fechar e reabrir o app. Registro uma série → os números não mudam e a tela avisa que há 1 pendente. Com a rede de volta e a tela aberta, os números se atualizam sozinhos e o aviso some.
- [ ] **Offline sem dados guardados:** depois de limpar os dados do Expo Go e entrar, derrubo a rede antes de abrir "Semana" → vejo uma mensagem de erro e "Tentar novamente", sem travar.
- [ ] **Virada da semana offline:** com um resultado guardado de uma semana que já terminou, a tela mostra as datas dele e não o chama de "Esta semana". Coberto por teste Jest; não precisa de roteiro no aparelho.
- [ ] **Outro usuário no aparelho:** os números guardados de um usuário nunca aparecem para outro. Coberto por teste Jest.

**Qualidade e processo**
- [ ] `make lint`, `make test` e `make check-client` passam localmente e no CI.
- [ ] DoD do ADR-0012/0013: README, `STATUS.md`, PRD, ADR novo se houver decisão de arquitetura, e `handoff.md` com o que o slice 007 precisa para a tendência (reuso da agregação para 6 ou mais semanas, semanas com zero).

## Decisões e premissas do slice

### Decisões do dono (aprovadas em 22/12/2026: vale a recomendação em todas)

- **D1 — Onde aparecem os números por exercício.**
  - **Recomendação:** numa seção "Exercícios" na própria tela "Semana", abaixo dos músculos, com os exercícios que têm série válida em pelo menos uma das duas semanas, em ordem alfabética. Cumpre a US-4.1 na tela e permite conferir de onde vem o número de cada músculo.
  - Alternativa: só músculos na tela, como descreve o RF-E1. A API calcula por exercício, mas o dono só vê isso nos gráficos do slice 008.
- **D2 — O que mostrar de "séries" por exercício.**
  - **Recomendação:** o número de séries válidas (inteiro), ao lado da tonelagem. O exercício não é fracionado: a fração só existe na divisão entre músculos.
  - Alternativa: só a tonelagem, que é a lente principal por exercício no ADR-0004.
- **D3 — Quais músculos aparecem, e em que ordem.**
  - **Recomendação:** sempre os 13, na ordem do ADR-0001, com "0" nos não treinados. A posição não muda de uma semana para a outra, e um músculo esquecido fica visível.
  - Alternativa A: os 13, do maior para o menor número de séries na semana corrente. Destaca o foco da semana, mas a ordem muda a cada treino.
  - Alternativa B: só os músculos com séries. Tela mais curta, mas esconde o que foi negligenciado.
- **D4 — Como chegar à visão "Semana".** O cabeçalho de "Hoje" já tem "Exercícios" e "Perfil", e um terceiro link pode não caber ao lado do título em telas estreitas.
  - **Recomendação:** um botão "Semana" no corpo de "Hoje", junto de "Registrar série". "Hoje" continua como tela inicial, e o registro não ganha toques.
  - Alternativa: abas na parte de baixo ("Hoje", "Semana", "Exercícios", "Perfil"). Navegação melhor quando houver mais telas, mas refaz a estrutura do app agora; cabe melhor no overhaul da Fase 2.
- **D5 — O que a tela mostra offline.** O ADR-0004 aceita que as métricas fiquem desatualizadas até o sync.
  - **Recomendação:** guardar no aparelho o último resultado da API e mostrá-lo com "Atualizado em 22/12 às 19:05". Se houver séries pendentes ou com erro, a tela avisa que os números ainda não refletem essas mudanças. O aviso conta todas as pendências do aparelho, sem separar por semana.
  - Alternativa: exigir rede e mostrar só uma mensagem de erro offline. Menos código, mas a tela fica vazia na academia sem sinal.
- **D6 — Como comparar as duas semanas.** A semana corrente está incompleta até domingo, e o PRD trocou o "semana vs semana anterior" pela tendência.
  - **Recomendação:** os números lado a lado, sem variação percentual, seta ou cor, e com a semana corrente marcada como "em andamento". Sem espaço reservado para o status, que entra no slice 007.
  - Alternativa: mostrar a diferença absoluta (ex.: "−3 séries"). Informa quanto falta para igualar a semana anterior, mas parece queda em toda segunda-feira.
- **D7 — Ver semanas mais antigas.**
  - **Recomendação:** só a corrente e a anterior, como no RF-E1. O histórico vem nos gráficos do slice 008.
  - Alternativa: botões para voltar semana a semana. Útil para conferir dados antigos, mas acrescenta estados à tela (cache por semana, limite do passado) que os gráficos devem tornar dispensáveis.

### Premissas (o plan pode detalhar; mudanças relevantes voltam ao dono)

- **O servidor decide qual é a semana corrente**, pelo relógio dele e pelo fuso do perfil. Se o fuso do aparelho for diferente, "Hoje" offline e "Semana" podem discordar perto da meia-noite, como já acontece em "Hoje".
- **A API aceita uma data de referência opcional**, como o `GET /sets/day`: devolve a semana que contém a data e a anterior. Serve para testes e verificação; o app não a usa. Uma data inválida ou fora do calendário suportado responde `422`. O formato da rota e da resposta é decisão do plan.
- **Nada é gravado no banco:** as métricas são calculadas a cada leitura, sem migration no backend. Mudar a contribuição de um exercício no seed muda também as semanas passadas.
- **Uma definição só de carga efetiva:** a agregação em SQL e o `effective_load_kg` do `GET /sets/day` precisam dar o mesmo valor, e um teste compara os dois.
- **Valores exatos na API, arredondados só na exibição:** séries com até 2 casas, sem zeros à direita ("7,5", "3"); tonelagem em kg inteiros com separador de milhar ("1.800 kg"). Arredondar para exibir não é recalcular (ADR-0004).
- **O cache é do usuário dono dos dados do aparelho** (D6 do slice 004) e pode pedir uma migration local.
- **Sem ADR novo**, se as recomendações forem aprovadas: o cálculo segue o ADR-0004, e o cache, o ADR-0010.

## Riscos

- **Divergência entre o SQL e a regra em Python** da carga efetiva. Mitigação: o teste que compara os dois.
- **Contagem multiplicada pela junção com `exercise_muscles`:** uma série de supino vira 3 linhas, o que inflaria os números por exercício. Mitigação: o exemplo base verifica músculo e exercício com os mesmos dados.
- **Leituras repetidas da API:** o `version` do sync muda várias vezes num mesmo ciclo. Mitigação: o plan define quando buscar de novo, para fazer uma busca por ciclo.
- **Números lidos como definitivos** no meio da semana ou com séries pendentes. Mitigação: "em andamento", a data da atualização e o aviso de pendências.
- **Tela longa** (13 músculos e os exercícios, com 4 números por linha) num celular estreito. Mitigação: o roteiro do dono confere a leitura; atritos vão para o parking lot.
- **Tonelagem por músculo mal interpretada**, porque mistura exercícios de tipos diferentes (ADR-0002). Mitigação: as séries vêm primeiro e com mais destaque nas linhas de músculo.
