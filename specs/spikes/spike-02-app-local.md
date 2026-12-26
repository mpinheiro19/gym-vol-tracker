# SPIKE-02 — App 100% local, sem servidor

- **Status:** concluído como pesquisa; aguarda a decisão do dono e o teste no Android dele
- **Data:** 26/12/2026
- **Origem:** ideia do dono ([parking lot](../parking-lot/2026-12-26-app-100-por-cento-local.md), com as respostas dele, medições e fontes). O dono pediu o spike, então aqui o parking lot é a entrada, e não um requisito
- **Bloqueia:** slice 008 (gráficos) e, se a resposta for "local", o deploy do slice 009

## Consolidação (spike + avaliação independente)

> Dois agentes em sessão nova: um fez o spike (seção "Resultado"), e outro o avaliou sem ter participado (seção "Avaliação independente"). Esta seção reúne os dois e vale onde houver diferença.

**Recomendação: seguir com o app 100% local, se o teste do arquivo passar no seu celular.** Os dois agentes concordam. O ganho é não operar um servidor e poder passar o app a amigos sem criar contas. O preço é perder, com o celular, o que foi registrado desde o último backup.

**Onde discordaram, e o que fica:**

| Tema | Spike | Avaliação | Fica |
|---|---|---|---|
| O que bloqueia o início | Auto Backup e fuso (35 min, com Android SDK) | O arquivo ir e voltar, que o roteiro não testava | **Arquivo e fuso**, no Expo Go: [roteiro](spike-02/README.md#teste-do-arquivo-e-do-fuso). O Auto Backup passa para o slice 009 |
| Slices | 5 | 3 | **3** |
| Fim do backend | Slice próprio | Final do 009 | Fim do 009, só **depois de 2 semanas de uso real** no APK e de um backup restaurado; antes, uma tag no git e um `pg_dump` |

**Slices propostos:**

| # | Conteúdo | Tamanho |
|---|---|---|
| 008 | App local: banco, catálogo embutido, primeiro acesso, perfil, deload e métricas; saem login e sync | L |
| 009 | Exportar e importar, APK com nome e chave definitivos, Auto Backup, migração do histórico; no fim, aposentar o backend | M/L |
| 010 | Gráficos (US-5.2) | M |

Até o fim da migração, o uso diário continua na versão com servidor.

**A spec precisa cobrir** (achados da avaliação):
1. **Celular novo:** o Auto Backup só volta se a pessoa escolher o backup do aparelho antigo na configuração inicial. A proteção real é o arquivo guardado fora do celular, e o app deve lembrar de exportar.
2. **"Exportar" pode gerar um arquivo que o "Importar" recusa**, se uma série for salva entre a cópia e a contagem (reproduzido; confirmado no código do protótipo). Contar na própria cópia e validar o arquivo logo após exportar.
3. **Importar um backup antigo desfaz o catálogo** (reproduzido). O catálogo vem do app e é reaplicado depois de importar.
4. **Primeiro acesso:** o peso é obrigatório e hoje é pedido pela linha de comando. Sem uma tela, um amigo não consegue começar.
5. **Gabarito das métricas:** salvar algumas centenas de casos com as respostas do backend como teste do app, antes de remover o backend.
6. **Detalhes:** outro nome para o arquivo do banco novo; cópias de segurança fora das pastas do Auto Backup, por causa dos 25 MB; não reusar a consulta do gráfico de 52 semanas para o histórico inteiro (1,6 s com 10 anos).
7. **Chave de assinatura** do APK guardada em dois lugares antes da primeira instalação.

**O que faria mudar de ideia:** o teste do arquivo falhar, a web ou um segundo aparelho voltarem a importar, ou você não aceitar perder o que registrou desde o último backup. Nesse caso, a avaliação sugere Cloud Run + Neon (finalista B do [SPIKE-01](spike-01-infra-cloud.md)), que não exige administrar uma VM.

**Decisões do dono:** (1) rodar o teste do arquivo; (2) se passar, aceitar um ADR do app local, que substitui os citados no item 4 do "Resultado" e recusa o 0018.

## Pergunta

Dá para guardar e calcular tudo no aparelho, sem API nem banco hospedado, sem perder a confiança nos dados nem nas métricas? O público é o dono e, no máximo, alguns amigos.

## O que precisa ser respondido

1. **Backup e restauração.** Exportar para um arquivo e importar de volta devolve tudo? E com arquivo corrompido, de versão mais nova ou de versão antiga? O Auto Backup do Android cobre o banco com a configuração atual do app (inclusive com o `expo-secure-store`) e com um APK de fora da loja? **É o critério de parada:** sem um backup confiável, a resposta é não.
2. **Métricas em TypeScript.** Semana, séries fracionadas, tonelagem, tendência, "Atenção" e deload, calculados sobre o SQLite, iguais aos do backend nos mesmos históricos aleatórios. **Critério: zero divergências**, inclusive em fusos, mudança de horário, decimais e truncamento. Medir também o tempo com 5 e 10 anos de dados.
3. **Migração.** Como o histórico atual do dono passa do servidor (e do Expo Go) para o app local, sem perda.
4. **Custo da mudança.** O que sai, o que entra e o que é reescrito, por arquivo ou módulo; ADRs e PRD afetados; tamanho relativo (S/M/L) e uma proposta de slices no lugar do 008 e do 009.
5. **Distribuição.** O que a verificação de desenvolvedor do Android exige para o dono e alguns amigos, e quantos aparelhos a conta de distribuição limitada permite.

## Regras

- O protótipo é descartável e fica em `specs/spikes/spike-02/`, com instruções para repetir os testes. O código do app e do backend não muda.
- Distinguir o que foi **testado** do que foi **lido** e do que é **suposição**. O que só um aparelho Android responde vira um roteiro curto para o dono.
- O resultado inclui uma recomendação (seguir, não seguir ou seguir com condições) e o que a faria mudar. Nenhum ADR é aceito aqui: a decisão é do dono.

## Resultado

**Recomendação: seguir com o app local, com três condições.** Nada no protótipo impede a mudança. O que falta só um Android responde.

1. **Antes de começar:** o [roteiro no Android](spike-02/README.md) passa (cerca de 35 min, com o app atual).
2. **O app tem "Exportar" e "Importar"** e avisa quando o último arquivo ficou velho. O Auto Backup é a segunda rede, não a primeira.
3. **O servidor só é aposentado depois** de o histórico estar no APK, conferido, e de um backup ter sido restaurado no aparelho. Guarde um `pg_dump` final.

**O que mudaria a recomendação:**
- exportar e importar não funcionar no aparelho: **não seguir**;
- só o Auto Backup falhar: a proteção passa a depender de você lembrar de exportar. Eu só seguiria se você aceitar esse risco;
- a web ou o uso em dois aparelhos voltarem a importar: manter o servidor.

### 1. Backup: o arquivo funciona no protótipo; o Auto Backup hoje não cobre o banco

**Arquivo (testado no computador, com o SQLite do Node):**

| Caso | Resultado |
|---|---|
| Exportar, apagar e importar | Todas as linhas de todas as tabelas voltam iguais |
| 300 arquivos cortados e 300 com um bit trocado | Todos recusados, e os dados atuais não mudam |
| Versão mais nova que o app | Recusada, com motivo próprio |
| Versão antiga | Importada e migrada |
| App morto no meio da importação (12 vezes) | Sempre o histórico antigo inteiro ou o novo inteiro |

- O arquivo é o próprio banco com um resumo SHA-256 na frente. O resumo é necessário: a checagem do SQLite deixou passar 86 de 200 arquivos danificados.
- 10 anos (65 mil séries) dão 16 MB, ou 5 MB compactados.
- **Não testado:** gravar, compartilhar e escolher o arquivo no celular. As funções existem nos pacotes do Expo (lido).

**Auto Backup do Android:**
- **Na configuração atual, o banco fica fora.** O manifesto gerado pelo `expo prebuild` usa as regras do `expo-secure-store`, que só incluem as preferências (testado). Pela [documentação](https://developer.android.com/identity/data/autobackup), havendo um `include`, só ele é copiado. O banco fica em outra pasta (lido no código do `expo-sqlite`).
- **A correção é pequena:** com `configureAndroidBackup: false`, ou sem o plugin, as regras somem do manifesto (testado). Sem login, o pacote sai do app. Vale o padrão, que inclui essa pasta (lido).
- **APK de fora da loja:** a documentação diz que a restauração ocorre em qualquer instalação e cita o `adb install`. O código do Android exige a **mesma chave de assinatura** e, por padrão, uma versão igual ou mais nova (lido). Falta testar.
- **Limites (lido):** 25 MB por app, só a última cópia, cerca de uma vez por dia. O app não sabe se ela ocorreu.

### 2. Métricas em TypeScript: zero divergências

- **1.200 históricos aleatórios (37 mil séries) e 3.600 semanas consultadas**, comparados com as rotas reais do backend: semana, séries, tonelagem, tendência, "Atenção", deload, carga efetiva e ordem das listas (testado).
- Os históricos forçam viradas de semana, mudanças de horário, decimais, assistência maior que o peso e variações no limiar ou a um centavo dele. Sete erros propositais foram todos detectados.
- **Fusos:** 1,2 milhão de meias-noites, em todos os fusos aceitos pelo perfil, iguais às do Python. A exceção é Cuba, entre novembro de 2026 e março de 2027: os dois lados têm versões diferentes da base de fusos. No celular vale a base do aparelho.
- **Tempo da "Semana" no computador:** 13 ms com 5 anos e 27 ms com 10. Um índice a mais baixa para 3 e 5 ms. Um gráfico de 52 semanas leva 6 ms. No celular será mais lento, mas há folga (suposição).
- **Não testado:** o fuso no Hermes, o motor do app no Android. O código dele aceita fusos (lido), e o roteiro confere. A conta da tendência deu o mesmo resultado num Hermes antigo, de Linux (testado).

### 3. Migração: pelo mesmo "Importar"

Um script lê o Postgres, sem gravar nada, e gera um arquivo de backup. Os 1.200 históricos do item 2 passaram por esse caminho, com exclusões e notas, sem perder nada (testado). Não rodei com o seu banco. O passo a passo:

1. No app atual, sincronizar até o indicador mostrar **0 pendentes e 0 com erro**. O que não chegou ao servidor não vai no arquivo.
2. Parar de registrar, gerar o arquivo e fazer o `pg_dump`.
3. Importar no app novo e conferir o total de séries e a "Semana".

O Expo Go e o APK não dividem dados. Passar de um para o outro é outro "Exportar" e "Importar".

### 4. Custo: um slice grande a mais, e um projeto bem menor

| | Módulos | Tamanho |
|---|---|---|
| **Sai do app** | `session/`, `sync/`, `api/`, login, outbox, dono dos dados, cópia da "Semana", cópia do catálogo: ~2.000 das 5.500 linhas, mais ~2.600 de teste | M |
| **Sai do repositório** | `backend/` (~3.300 linhas e ~4.400 de teste), `packages/api-client`, Docker e CI do backend | S |
| **Entra** | Métricas e backup (o protótipo tem ~600 linhas), catálogo embutido no app, validação do perfil, telas de backup | M |
| **Reescreve** | `db/migrations.ts`, `local/sets.ts`, `local/types.ts`, `profile.tsx`, `deloads.tsx`, `week.tsx`, `index.tsx`, `_layout.tsx`; ajustes nas telas de série e exercício | M |

**ADRs:**
- substituir o 0004, o 0006, o 0010, o 0014 e o 0017; recusar o 0018;
- deixam de valer com o fim do servidor: 0008, 0009, 0016 e 0020;
- ajustes menores no 0002, 0003, 0007 e 0019, que citam a API ou o backend.

**PRD:** RF-C, RF-D7, RF-E5, US-3.1 a 3.3, US-6.1 a 6.3, requisitos não funcionais, modelo de dados e Fase 2. Muda também a regra das métricas no `CLAUDE.md`.

**Slices propostos, no lugar do 008 e do 009:**

| # | Slice | Tamanho |
|---|---|---|
| 008 | App local: banco novo, catálogo, perfil, deload e métricas no aparelho; saem login e sync | L |
| 009 | Backup e migração: exportar, importar, aviso, Auto Backup e script do servidor | M |
| 010 | APK: nome do pacote, chave de assinatura, versões e registro | S |
| 011 | Gráficos (US-5.2) | M |
| 012 | Aposentar o servidor | S |

Até o fim do 010, o seu uso diário continua na versão com servidor.

### 5. Distribuição: até 50 aparelhos, sem custo

- A [conta de distribuição limitada](https://developer.android.com/developer-verification/guides/limited-distribution) é gratuita, não pede documento e permite **50 aparelhos** autorizados. Exige conta Google com verificação em duas etapas e perfil de pagamentos. Cada amigo aceita um convite por link ou QR code (lido). Uma busca ainda trouxe o número 20; as páginas oficiais que abri dizem 50.
- **As páginas do Google se contradizem sobre hoje.** O [FAQ](https://developer.android.com/developer-verification/guides/faq) diz que, desde 30/09/2026, a exigência vale só para as lojas participantes, e que instalar o APK direto continua igual até a expansão de 2027. A página da conta limitada diz que pacotes sem registro já não instalam no Brasil. Registrar resolve nos dois casos.
- Sem registro, restam o `adb` e o "fluxo avançado", com espera de 24 h (lido).
- **A chave de assinatura vira dado crítico:** sem ela não há atualização, restauração do Auto Backup nem registro. Hoje o projeto gerado assina com a chave de teste e usa o nome `com.anonymous.gymvoltracker` (testado). Os dois precisam mudar antes do primeiro APK de uso real.

Tudo isso vale também se o servidor ficar.

### Riscos que ficam

- Perder o celular custa o que foi registrado desde o último backup. Hoje, com sync, custa quase nada, desde que o servidor tenha backup.
- Desinstalar o app apaga os dados. Um defeito numa migração local atinge o único exemplar: o app deve exportar uma cópia antes de migrar e antes de importar.
- Quem corrigir uma métrica precisa distribuir um APK novo.

### Como foi testado

Num computador Linux, com Node 24 e Postgres 16. O container do projeto (Postgres 17) estava parado, então usei um servidor próprio, já removido. Instruções no [README do protótipo](spike-02/README.md).

## Avaliação independente

- **Commit avaliado:** `74aaf2c`
- **Veredito:** relatório confiável; recomendação certa para este dono; plano a mudar (ver "Consolidação"). Nenhuma afirmação central foi refutada.

**Confirmado por testes próprios** (Node 24, Postgres 17):
- Métricas: 800 históricos novos e 2.400 semanas, zero diferenças. De 9 alterações próprias no código, 8 foram detectadas; a nona não muda o resultado.
- Fusos: 1,2 milhão de meias-noites iguais, com exceção de Cuba.
- Backup: os 7 testes passam. O SQLite sozinho deixa passar 86 de 200 arquivos danificados.
- Tempo (26 ms com 10 anos), tamanho (16 MB) e contagem de linhas batem.

**Confirmado na fonte:** as regras do `expo-secure-store` deixam o banco fora do Auto Backup; limite de 25 MB e só a última cópia; restauração com a mesma assinatura; conta limitada com 50 aparelhos, grátis e sem documento; a contradição entre as páginas do Google sobre instalar APK direto no Brasil.

**Não verificado:** qualquer coisa num Android e a migração com o banco real do dono.

**Achados:**

| Gravidade | Achado |
|---|---|
| Alta | O critério de parada (arquivo no aparelho) não estava no roteiro |
| Alta | O roteiro testa reinstalar no mesmo celular, e não perder o celular |
| Média | Corrida entre a cópia e a contagem no "Exportar" |
| Média | Backup antigo desfaz o catálogo |
| Média | Falta a tela de primeiro acesso |
| Média | A comparação com o backend acaba quando ele for removido |
| Baixa | Nome do banco novo; cópias dentro do Auto Backup; gráfico do histórico inteiro lento |

**Crítica ao spike:** sobrou rigor nos fusos do mundo todo e faltou nos cenários comuns: celular novo, amigo começando do zero e backup antigo num app atualizado.
