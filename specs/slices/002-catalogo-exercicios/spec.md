# Slice 002 — Catálogo de exercícios

- **Status:** em andamento
- **Aprovação da spec:** aprovada em 20/12/2026, com as recomendações das decisões D1–D4; na D1, o dono conferiu o anexo A contra a lista de exercícios que usa, e os 5 que faltavam foram incluídos (itens 57–61)
- **Histórias do PRD:** US-1.1, US-1.2 (RF-A1, RF-A2, RF-A3)
- **Depende de:** slice 001; ADR-0001, ADR-0002, ADR-0004, ADR-0008, ADR-0009, ADR-0010, ADR-0014, ADR-0015, ADR-0016

## Objetivo

O banco passa a ter os 13 grupos musculares do ADR-0001 e um catálogo de exercícios mantido por um seed versionado (arquivo de dados + comando), que falha se algum exercício não tiver exatamente um músculo primário. Logado, o dono abre no app Android uma lista dos exercícios ativos, busca pelo nome e vê o `load_type` e os músculos (primário e secundários) de cada um. Essa lista é a base do seletor de exercício do registro de séries (slice 003).

## Contexto herdado

Do `specs/STATUS.md` e do [handoff do slice 001](../001-auth-perfil/handoff.md):

- **Rotas novas são protegidas por padrão** (ADR-0014): o router entra no `protected` de `gymvol.api.routing.build_api_router()`. As rotas do catálogo **não** entram em `PUBLIC_PATHS`. O catálogo é global (RF-A1), então as consultas dele não filtram por `user_id`, mas exigem token como qualquer rota.
- **Fixtures de teste:** `db_engine` migra o banco e faz `TRUNCATE` das tabelas por teste; tabelas novas entram nesse `TRUNCATE`. Atenção: se os 13 grupos musculares forem gravados por migration (premissa abaixo), um `TRUNCATE` deles apagaria dados que nenhum teste recria. O plan define como os testes mantêm os grupos e o catálogo.
- **Decimais:** a `contribution` (`1.0`/`0.5`) é decimal no banco; se aparecer na API, segue o ADR-0016 (`number` no JSON, padrão de `gymvol.profile_rules`).
- **Contrato:** `make gen-client` e commit de `packages/api-client/` a cada rota ou schema novo, com `operation_id` explícito; o CI roda `make check-client`.
- **App:** chamadas protegidas usam `useSession().client` (já renova o token). Telas novas são arquivos em `src/app/`, dentro do `Stack.Protected guard={signedIn}` do `_layout.tsx` (ADR-0015). Lógica pura fica fora de `src/app/`, com testes Jest em `__tests__/`. Hoje a única tela logada é o perfil (`index.tsx`).
- **Ambiente do dev:** o `pnpm expo install` precisou de `EXPO_OFFLINE=1`, e o `docs.expo.dev` não estava acessível. O dono testa num Android físico com **Expo Go**, então qualquer biblioteca nova precisa funcionar no Expo Go.
- **Dívida aberta do slice 001:** um login que falha por erro do servidor conta como tentativa no limitador de força bruta. Não é do catálogo; ver a decisão D4.
- **Dívida aberta do slice 000** (`openapi-typescript` com `typescript@6`): não afeta este slice; continua em aberto.
- **Documentos que este slice toca:**
  - ADR-0001: lista fixa de 13 grupos (slugs e nomes) e "o seed do catálogo falha se um exercício não tiver primário ou tiver mais de um";
  - ADR-0002: o `load_type` define o significado de `weight_kg`, e um exercício não pode trocar de `load_type` depois de ter séries sem migração dos dados;
  - ADR-0008: "o catálogo é mantido por seed versionado (arquivo de dados + script)";
  - ADR-0010: "o catálogo de exercícios é cacheado no SQLite para o seletor funcionar offline". O ADR não diz em que slice; pela decisão D2, o cache entra no slice 004;
  - PRD, seção 10: `muscle_groups (id, slug, name)`, `exercises (id, name, load_type, is_active)` e `exercise_muscles (exercise_id, muscle_group_id, role, contribution)`. A frase sobre `user_id` foi esclarecida no PRD v1.5: vale para as tabelas de dados do usuário, e o catálogo é global (RF-A1), sem `user_id`;
  - PRD, seção 15, próximo passo 2: "montar o seed inicial do catálogo" é responsabilidade do dono. Ver a decisão D1 e o anexo A.

## Escopo

**Banco e seed (backend)**
- Migration com as tabelas `muscle_groups`, `exercises` e `exercise_muscles` (modelo da seção 10 do PRD, mais a chave estável do exercício; ver premissas).
- Os 13 grupos do ADR-0001, com slug e nome em português.
- Arquivo de dados versionado com os exercícios do catálogo (nome, chave estável, `load_type`, ativo, primário e secundários) e um comando de seed, exposto como alvo do `Makefile`, que aplica o arquivo ao banco.
- Validação do arquivo pelo seed, com falha clara e nada gravado (ver critérios).
- Seed idempotente: rodar de novo não duplica nada, e mudanças no arquivo (nome, músculos, ativo) atualizam o banco preservando o `id` do exercício.
- O conteúdo inicial do arquivo, a partir do anexo A, com os ajustes do dono (D1).

**API**
- Rota protegida de leitura do catálogo: cada exercício com `id`, nome, `load_type`, se está ativo e os músculos (slug, nome, papel e contribuição).
- Cliente TS regenerado.

**Mobile**
- Tela "Exercícios", alcançável a partir da área logada, com a lista dos exercícios ativos e busca por nome.
- Detalhe do exercício (na própria lista ou numa tela), com o tipo de carga em português e os músculos primário e secundários.
- Estados de carregamento, erro (API fora, erro HTTP) com opção de tentar de novo, e lista vazia na busca.
- Lógica de busca e de ordenação como funções puras, com testes Jest.

**Documentação**
- README: comando de seed no "Como rodar", como editar o catálogo e rodar o seed de novo, estrutura atualizada.
- PRD, seção 10: acrescentar a chave estável do exercício ao modelo de referência, com uma linha no histórico de revisões.

## Fora de escopo

- Criar, editar ou desativar exercícios pela API ou pelo app (PRD: exercícios personalizados são "Won't (agora)"; o catálogo muda só pelo seed).
- Cache do catálogo no SQLite e uso offline do seletor, se o dono aprovar a recomendação da D2 (fica para o slice 004).
- Registro de séries e a escolha do exercício dentro do formulário de registro (slice 003). Aqui a lista só abre o detalhe.
- Métricas: a verificação de que "1 série de supino reto gera 1,0 de peito e 0,5 em cada secundário" **como métrica** fica para o slice 006 (ADR-0004). Este slice garante os dados que a produzem (critério de aceite abaixo).
- Filtro por grupo muscular, favoritos, "recentes", sinônimos e apelidos na busca, imagens ou instruções de execução.
- Exercícios medidos por tempo ou isométricos (ex.: prancha): o registro do PRD (RF-B1) só tem carga e repetições.
- Mudar os pesos de contribuição 1,0/0,5 ou a lista de 13 grupos (ADR-0001; Fase 3).
- Proteção contra troca de `load_type` de exercício com séries (ADR-0002): ainda não há séries; fica para o slice 003 (ver premissas).
- Polimento visual: UI funcional com componentes padrão (PRD, seção 14).

## Critérios de aceite

**Grupos musculares e seed (backend)**
- [ ] Dado um banco migrado, então existem exatamente os 13 grupos do ADR-0001, com os slugs e os nomes da tabela do ADR, e o `test_migrations` cobre as tabelas novas (upgrade e downgrade).
- [ ] Dado um banco migrado sem exercícios, quando rodo o comando de seed (via `make`) com o arquivo do repositório, então ele termina com código zero e informa quantos exercícios criou, atualizou e manteve; cada exercício tem exatamente 1 músculo `primary` com contribuição `1.0` e os secundários com `0.5`.
- [ ] Quando rodo o seed uma segunda vez sem mudar o arquivo, então nada muda no banco (mesmos `id`, nenhuma linha duplicada) e o comando relata zero criados e zero atualizados.
- [ ] Quando o arquivo tem um exercício **sem primário**, **com mais de um primário**, com um **slug de músculo inexistente**, com o **mesmo músculo repetido** no exercício, com **chave ou nome duplicado**, com nome vazio ou com `load_type` fora de `external`/`bodyweight`, então o seed termina com código diferente de zero, com uma mensagem que identifica o exercício e o problema, e **nada** é gravado (nem os exercícios válidos do mesmo arquivo).
- [ ] Quando mudo no arquivo o nome, os secundários ou o primário de um exercício existente, ou o marco como inativo, e rodo o seed, então o banco reflete a mudança e o `id` do exercício continua o mesmo.
- [ ] Quando um exercício que existe no banco não está mais no arquivo, então o seed falha com uma mensagem que orienta a marcá-lo como inativo, e nada é gravado (o catálogo nunca apaga exercícios, porque séries futuras os referenciam).
- [ ] Dado o arquivo do repositório, então "Supino reto com barra" tem `chest` `1.0`, `triceps` `0.5` e `front_side_delts` `0.5` (exemplo do ADR-0001 e da US-1.2), e cada um dos 13 grupos é primário de pelo menos 1 exercício ativo. Os dois itens são checados por teste automatizado sobre o arquivo.

**API**
- [ ] Dado o seed aplicado e um token válido, quando leio o catálogo, então recebo todos os exercícios com `id`, nome, `load_type`, se está ativo e os músculos (slug, nome, papel e contribuição como `number`).
- [ ] Sem token, ou com token inválido, a rota do catálogo responde `401`; o teste de proteção de rotas do slice 001 cobre a rota nova sem mudar `PUBLIC_PATHS`.
- [ ] O cliente TS gerado expõe a rota e os tipos do catálogo, e `make check-client` passa.

**App (Android)**
- [ ] Dado que estou logado, então chego à tela "Exercícios" a partir da área logada, e o perfil continua acessível.
- [ ] A tela lista só os exercícios **ativos**, em ordem alfabética, cada um com o nome e o grupo primário.
- [ ] Quando digito na busca, então a lista mostra os exercícios cujo nome contém o texto em qualquer posição, sem diferenciar maiúsculas nem acentos ("elevacao" acha "Elevação lateral com halteres"; "SUPINO" acha todos os supinos). Sem resultado, aparece uma mensagem; apagar a busca volta a lista completa. Coberto por teste Jest da função de busca.
- [ ] Quando toco num exercício, então vejo o tipo de carga em português ("Carga externa" ou "Peso corporal") e os músculos, com o primário separado dos secundários.
- [ ] Com a API parada ou com um erro HTTP, vejo uma mensagem legível em português e uma opção de tentar de novo, sem crash. Com a sessão expirada, volto ao login como no slice 001.
- [ ] Os itens acima foram verificados pelo dono num aparelho Android físico com Expo Go.

**Qualidade e processo**
**Dívida do limitador de login (D4)**
- [ ] Um login que termina em `500` (ex.: a sessão do banco levanta erro) não conta para o bloqueio de 5 tentativas, com teste automatizado; a dívida sai do `STATUS.md`.

- [ ] `make lint`, `make test` e `make check-client` passam localmente e no CI.
- [ ] DoD do ADR-0012/0013: README (comando de seed e manutenção do catálogo), `STATUS.md`, PRD (seção 10 e histórico), ADR novo se houver decisão de arquitetura, e `handoff.md` com as instruções para o slice 003 (rota e tipos do catálogo, componente da lista reutilizável como seletor, guarda do `load_type`).

## Decisões e premissas do slice

### Decisões que precisam do dono na aprovação desta spec

> **Resolvidas em 20/12/2026:** o dono aprovou a recomendação de cada uma (D1, D2, D3 e D4). Na D1, o dono conferiu o anexo A contra os exercícios que usa. Os que já tinham equivalente ficaram como estão, e os 5 sem equivalente entraram como itens 57–61 (ver a nota do anexo A). Com a D4 aprovada, a correção do limitador de login entra neste slice, com o critério de aceite correspondente.

- **D1 — Conteúdo inicial do catálogo.** O PRD (seção 15, passo 2) deixa com o dono montar o seed inicial. O [anexo A](#anexo-a--proposta-de-seed-inicial) traz a lista com 61 exercícios (56 da proposta do agente de spec e 5 incluídos pelo dono), cobrindo os 13 grupos, com `load_type`, primário e secundários.
  - **Recomendação:** o dono revisa o anexo A (incluir, remover, renomear, ajustar músculos) na aprovação desta spec, e o resultado vira o arquivo de seed. Ajustes depois disso são baratos: basta editar o arquivo e rodar o seed, até haver séries registradas.
  - Pontos em que a literatura diverge e a escolha do dono importa mais: o primário do **levantamento terra** (proposta: glúteos) e das **paralelas** (proposta: peito); se **remadas e puxadas** levam `rear_delts` como secundário; e se a **cadeira abdutora** conta para glúteos (não há grupo de abdutores no ADR-0001).
- **D2 — Catálogo offline agora ou no slice 004.** O ADR-0010 diz que o catálogo é cacheado no `expo-sqlite` para o seletor funcionar offline, mas não diz quando. O `expo-sqlite` ainda não existe no app, e o slice 003 é "registro de série **online**".
  - **Recomendação:** neste slice, o app busca o catálogo na API a cada abertura da tela (online), e o cache no SQLite entra no **slice 004**, junto com a outbox, que introduz o `expo-sqlite`, as migrations locais e o fluxo offline de uma vez. Não contraria o ADR-0010.
  - Alternativa: introduzir o `expo-sqlite` aqui, só para o catálogo. Custo: migrations locais e testes de cache num slice pequeno, para um benefício que só aparece quando o registro funcionar offline (slice 004).
- **D3 — Chave estável do exercício.** O seed precisa reconhecer um exercício já gravado para atualizá-lo sem trocar o `id`. O PRD (seção 10) não prevê essa chave.
  - **Recomendação:** um `slug` em inglês, `snake_case`, único e imutável (ex.: `barbell_bench_press`), escrito no arquivo de seed. O nome em português fica livre para ser corrigido. O PRD (seção 10) ganha a coluna no fechamento.
  - Alternativa: usar o nome como chave. Custo: corrigir um nome (acento, grafia) passa a criar um exercício novo e exige desativar o antigo.
- **D4 — Dívida do limitador de login neste slice?** A dívida do slice 001 (login que falha por erro do servidor conta como tentativa) não tem slice definido.
  - **Recomendação:** incluir neste slice, como item separado no plan e com o teste sugerido no handoff do 001 (sessão do banco que levanta erro → a tentativa é liberada). É pequena, já tem a correção descrita, e todo código novo precisa pertencer a um slice.
  - Alternativa: manter no `STATUS.md` para um slice posterior. Se aprovada a inclusão, acrescenta-se um critério de aceite: "um login que termina em `500` não conta para o bloqueio de 5 tentativas".

### Premissas (o plan pode detalhar; mudanças relevantes voltam ao dono)

- **Grupos musculares por migration**, porque a lista é fixa e muda só por ADR novo com migração (ADR-0001). **Exercícios pelo seed**, porque mudam com o uso (ADR-0008).
- **Arquivo de seed** no `backend/` (formato à escolha do plan, de preferência sem dependência nova, ex.: TOML com `tomllib` ou JSON). No arquivo, cada exercício informa o **papel** dos músculos (`primary`/`secondary`); a contribuição é derivada (`1.0`/`0.5`, ADR-0001) e gravada por linha em `exercise_muscles`.
- **O seed é atômico** (uma transação) e não apaga exercícios. Desativar = `is_active = false` no arquivo.
- **Regras no banco** que reforçam o seed: no máximo um `primary` por exercício, um músculo no máximo uma vez por exercício, `role` e `contribution` coerentes, `load_type` restrito aos dois valores, nome e slug únicos. "Pelo menos um primário" é garantido pelo seed.
- **Unicidade do nome** sem diferenciar maiúsculas, para a busca nunca mostrar dois itens iguais.
- **Troca de `load_type`:** neste slice o seed aceita, porque não há séries. O slice 003, que cria as séries, passa a recusar a troca para exercícios com séries (ADR-0002). Fica registrado no handoff.
- **A API devolve todos os exercícios**, ativos e inativos, com o campo de ativo: o histórico de séries (slice 003 em diante) vai precisar do nome de exercícios desativados. O app filtra os ativos na lista. O formato da rota (lista única com os músculos embutidos ou rotas separadas de grupos e exercícios) fica para o plan.
- **Busca no cliente**, sobre a lista já carregada: o catálogo tem dezenas de itens e, no slice 004, passa a vir do cache local. Filtrar por nome não é cálculo de métrica (ADR-0004).
- **Ordenação** alfabética em português (acentos não jogam o item para o fim da lista).
- **Navegação:** o plan escolhe entre abas (Expo Router `Tabs`) ou uma pilha com tela inicial, desde que o catálogo fique a 1 toque da área logada e o perfil continue acessível. Componentes padrão do React Native, textos em português.
- **Nomes dos exercícios** em português, no padrão "movimento + equipamento" (ex.: "Supino reto com barra"), para a busca por equipamento funcionar.

## Riscos

- **Conteúdo do catálogo errado distorce as métricas por músculo.** Um primário ou secundário mal atribuído muda as séries fracionadas de todas as semanas. Mitigação: revisão do anexo A pelo dono (D1); correção barata via seed antes do slice 003; os dados ficam por linha (ADR-0001), e as métricas são recalculadas no backend a cada consulta (ADR-0004).
- **`TRUNCATE` dos testes apagando os grupos da migration** (ver contexto herdado), o que quebraria testes de forma intermitente ou deixaria o catálogo vazio. Mitigação: o plan define as fixtures (ex.: não truncar as tabelas do catálogo, ou recriá-las por fixture).
- **Busca sem acento no Hermes:** a remoção de acentos costuma usar `String.prototype.normalize('NFD')`, que depende do suporte do motor JS. Mitigação: o teste Jest cobre a função, e a verificação no Expo Go inclui buscar "elevacao"; se o `normalize` falhar no aparelho, usar uma tabela de substituição própria.
- **Seed em produção (slice 009):** o comando precisa rodar contra o banco remoto de forma segura. Mitigação: idempotente, atômico e sem exclusão física desde já.
- **Lista longa no Android:** com dezenas de itens e busca a cada tecla, uma `ScrollView` simples pode travar. Mitigação: `FlatList` e filtro em memória.

## Anexo A — Proposta de seed inicial

Proposta do agente de spec para a decisão D1, conferida pelo dono na aprovação. Grupos pelos slugs do ADR-0001. Primário = `1.0`, secundários = `0.5`. `bodyweight` registra só a sobrecarga (ADR-0002). Halteres e unilaterais registram o peso de um lado.

| # | Nome | `load_type` | Primário | Secundários |
|---|---|---|---|---|
| 1 | Supino reto com barra | external | chest | triceps, front_side_delts |
| 2 | Supino inclinado com barra | external | chest | triceps, front_side_delts |
| 3 | Supino reto com halteres | external | chest | triceps, front_side_delts |
| 4 | Supino inclinado com halteres | external | chest | triceps, front_side_delts |
| 5 | Supino na máquina | external | chest | triceps, front_side_delts |
| 6 | Crucifixo com halteres | external | chest | — |
| 7 | Crossover na polia | external | chest | — |
| 8 | Voador (peck deck) | external | chest | — |
| 9 | Flexão de braço | bodyweight | chest | triceps, front_side_delts |
| 10 | Paralelas (mergulho) | bodyweight | chest | triceps, front_side_delts |
| 11 | Barra fixa pronada | bodyweight | back | biceps |
| 12 | Barra fixa supinada | bodyweight | back | biceps |
| 13 | Puxada frontal na polia | external | back | biceps |
| 14 | Remada curvada com barra | external | back | rear_delts, biceps |
| 15 | Remada unilateral com halter | external | back | rear_delts, biceps |
| 16 | Remada baixa na polia | external | back | rear_delts, biceps |
| 17 | Remada cavalinho | external | back | rear_delts, biceps |
| 18 | Pulldown com braços estendidos | external | back | — |
| 19 | Levantamento terra | external | glutes | hamstrings, back |
| 20 | Desenvolvimento com barra | external | front_side_delts | triceps |
| 21 | Desenvolvimento com halteres | external | front_side_delts | triceps |
| 22 | Elevação lateral com halteres | external | front_side_delts | — |
| 23 | Elevação lateral na polia | external | front_side_delts | — |
| 24 | Elevação frontal com halteres | external | front_side_delts | — |
| 25 | Crucifixo invertido com halteres | external | rear_delts | — |
| 26 | Voador invertido | external | rear_delts | — |
| 27 | Face pull na polia | external | rear_delts | — |
| 28 | Rosca direta com barra | external | biceps | forearms |
| 29 | Rosca alternada com halteres | external | biceps | forearms |
| 30 | Rosca martelo com halteres | external | biceps | forearms |
| 31 | Rosca Scott | external | biceps | — |
| 32 | Rosca na polia | external | biceps | — |
| 33 | Tríceps na polia | external | triceps | — |
| 34 | Tríceps testa | external | triceps | — |
| 35 | Tríceps francês | external | triceps | — |
| 36 | Supino fechado | external | triceps | chest, front_side_delts |
| 37 | Rosca de punho | external | forearms | — |
| 38 | Rosca de punho invertida | external | forearms | — |
| 39 | Agachamento livre com barra | external | quads | glutes, adductors |
| 40 | Agachamento hack | external | quads | glutes |
| 41 | Leg press 45° | external | quads | glutes |
| 42 | Cadeira extensora | external | quads | — |
| 43 | Agachamento búlgaro com halteres | external | quads | glutes |
| 44 | Afundo com halteres | external | quads | glutes |
| 45 | Stiff com barra | external | hamstrings | glutes |
| 46 | Mesa flexora | external | hamstrings | — |
| 47 | Cadeira flexora | external | hamstrings | — |
| 48 | Elevação pélvica com barra | external | glutes | hamstrings |
| 49 | Glúteo na polia | external | glutes | — |
| 50 | Cadeira abdutora | external | glutes | — |
| 51 | Cadeira adutora | external | adductors | — |
| 52 | Panturrilha em pé | external | calves | — |
| 53 | Panturrilha sentado | external | calves | — |
| 54 | Abdominal no solo | bodyweight | abs | — |
| 55 | Abdominal na polia | external | abs | — |
| 56 | Elevação de pernas na barra | bodyweight | abs | — |
| 57 | Abdominal na máquina | external | abs | — |
| 58 | Tríceps francês na polia | external | triceps | — |
| 59 | Desenvolvimento na máquina | external | front_side_delts | triceps |
| 60 | Leg press horizontal unilateral | external | quads | glutes |
| 61 | Elevação pélvica na máquina | external | glutes | hamstrings |

**Conferência do dono (20/12/2026).** Exercícios que o dono usa e o item correspondente:

| Exercício do dono | Item |
|---|---|
| Puxada alta na polia | 13 — Puxada frontal na polia |
| Remada curvada na barra | 14 — Remada curvada com barra |
| Pull down com corda | 18 — Pulldown com braços estendidos (a corda é a pegada; mesmo movimento) |
| Crucifixo invertido na máquina | 26 — Voador invertido |
| Abdominal crunch na máquina | 57 — Abdominal na máquina (incluído) |
| Supino vertical na máquina | 5 — Supino na máquina |
| Fly / peck deck | 8 — Voador (peck deck) |
| Tríceps com corda | 33 — Tríceps na polia (a corda é a pegada; mesmo movimento) |
| Tríceps francês com corda | 58 — Tríceps francês na polia (incluído) |
| Elevação lateral na polia | 23 — Elevação lateral na polia |
| Elevação lateral com halteres | 22 — Elevação lateral com halteres |
| Desenvolvimento / press de ombros na máquina | 59 — Desenvolvimento na máquina (incluído) |
| Leg press unilateral horizontal na máquina | 60 — Leg press horizontal unilateral (incluído; registra o peso de um lado, como os unilaterais) |
| Agachamento búlgaro | 43 — Agachamento búlgaro com halteres |
| Adutor de quadril | 51 — Cadeira adutora |
| Abdutor de quadril | 50 — Cadeira abdutora |
| Extensão de quadríceps | 42 — Cadeira extensora |
| Elevação pélvica na máquina | 61 — Elevação pélvica na máquina (incluído) |

Nomes como "puxada alta", "corda" ou "pull down" não aparecem no nome do item correspondente. Sinônimos na busca estão fora de escopo; se a busca por esses termos fizer falta no uso, o dono pode renomear o item no seed (o slug não muda, D3) ou anotar a ideia no parking lot.
