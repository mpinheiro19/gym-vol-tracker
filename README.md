# Workout Volume Tracker

App pessoal de registro de treinos de musculação que mostra **onde o treino está progredindo e onde está estagnado**, com base no princípio de *progressive overload*.

O app registra cada série pelo celular, inclusive offline, e calcula por semana:
- **séries por grupo muscular**, com atribuição fracionada para exercícios compostos;
- **tonelagem** (carga × reps) por exercício e por músculo;
- uma **tendência das últimas 4 semanas completas** (progredindo, estável ou regredindo), que ignora semanas de deload.

## Status

**Fase 1 — MVP Android pessoal.** A Fase 0 está entregue, exceto o SPIKE-01 (infra), que corre em paralelo.
- Slices concluídos:
  - walking skeleton (000);
  - auth de usuário único + perfil (001): o usuário é criado por CLI, faz login no app e edita o próprio perfil;
  - catálogo de exercícios (002): 61 exercícios mantidos por um seed versionado, e uma tela "Exercícios" no app com busca e detalhe;
  - registro de série online (003): a tela "Hoje" e o registro de séries (carga ou sobrecarga, repetições, aquecimento e nota);
  - modo offline (004): as séries ficam no aparelho e são enviadas sozinhas quando há rede, com o indicador de pendências em "Hoje" e o catálogo disponível offline;
  - repetir, editar e excluir (005): "Repetir" preenche o formulário com a série, edição de todos os campos (inclusive data e hora), exclusão e o histórico por exercício;
  - métricas semanais (006): a visão "Semana" mostra as séries fracionadas e a tonelagem da semana corrente e da anterior, por músculo e por exercício.
- Em andamento: deload, tendência e a lista "Atenção" (007), já implementados e em QA.

O estado detalhado, o mapa de slices e as dívidas técnicas estão em [`specs/STATUS.md`](specs/STATUS.md).

## Stack

| Parte | Tecnologia | Status |
|---|---|---|
| Backend | Python 3.13, FastAPI, SQLAlchemy 2, Alembic, PostgreSQL 17 ([ADR-0008](specs/adr/0008-stack-do-backend.md)) | `/health`, auth (login, refresh, logout), perfil, catálogo de exercícios (`GET /exercises`) e séries (`POST /sets/sync` com last-write-wins, `GET /sets/day`, `GET /sets/changes`) e métricas semanais (`GET /metrics/week`) |
| Mobile (Android) | Expo SDK 58 / React Native; expo-sqlite para o modo offline e TanStack Query para as métricas ([ADR-0010](specs/adr/0010-armazenamento-local-no-mobile.md)) | login, "Hoje" com as séries do dia e o indicador de sincronização, registro de série offline (outbox + sync) com "Repetir" e pré-preenchimento, edição e exclusão de séries, "Semana" com séries e tonelagem por músculo e exercício, perfil, exercícios (lista com busca e detalhe com o histórico, também offline) e status da API (Expo Router) |
| Contrato | OpenAPI → cliente TypeScript gerado ([ADR-0009](specs/adr/0009-contrato-openapi-e-cliente-gerado.md)) | ativo, verificado no CI |
| Web | Dashboard (Fase 2, stack a definir) | futuro |
| Design / UI | Fase 1: UI funcional, foco em usabilidade. Fase 2: overhaul com design system compartilhado com a web | futuro |
| Infra | A definir no SPIKE-01 | em aberto |

## Estrutura do repositório

Definida em [ADR-0007](specs/adr/0007-estrutura-do-repositorio.md):

```text
backend/               # API Python (uv): src/gymvol (api/, catalog/, sets/, metrics/, models, cli), alembic/, tests/
apps/mobile/           # App Expo (Android): src/app/ (telas, Expo Router; sets/new, sets/[clientId], week e deloads), src/db/ (SQLite),
                       #   src/local/ (dados do aparelho), src/sync/ (outbox e sync), src/session/, src/catalog/,
                       #   src/sets/ (formulário, formatos, pré-preenchimento, histórico), src/metrics/ (visão "Semana", deloads),
                       #   src/components/, src/api/
packages/api-client/   # openapi.json + cliente TS gerado (commitados)
specs/                 # PRD, ADRs, status, slices e parking lot de ideias
docker-compose.yml     # Postgres local
Makefile               # comandos comuns (tabela abaixo)
```

A web (`apps/web/`) entra na Fase 2.

## Como rodar

### Pré-requisitos

- Docker (com Compose)
- [uv](https://docs.astral.sh/uv/) ≥ 0.14 (`uv self update` se for mais antigo)
- Node 24 (versão exata em `.nvmrc`) e pnpm, ativado com `corepack enable`
- Android: Android Studio com um emulador e o app **Expo Go**, ou um aparelho físico com Expo Go

### Passo a passo

```bash
cp .env.example .env                              # Postgres + backend (inclui JWT_SECRET)
cp apps/mobile/.env.example apps/mobile/.env      # URL da API para o app
make install                                      # dependências Python e JS
make db-up                                        # Postgres no Docker
make migrate                                      # migrations (inclui os 13 grupos musculares)
make seed                                         # catálogo de exercícios
make create-user                                  # cria o seu usuário (pede e-mail, nome, peso e senha)
make api                                          # API em http://localhost:8000 (hot reload)
```

**`JWT_SECRET`:** a API não sobe sem ele (mínimo de 32 caracteres). O `.env.example` traz um valor só para desenvolvimento; troque por um seu com `openssl rand -hex 32`. **Se o seu `.env` é do slice 000**, ele não tem essa variável: acrescente `JWT_SECRET=...` (veja o `.env.example`).

**Usuário:** não há cadastro pela API nem pelo app ([ADR-0014](specs/adr/0014-autenticacao-e-rotas-publicas.md)). O `make create-user` pergunta e-mail, nome e peso (aceita vírgula), e a senha (mínimo de 12 caracteres) duas vezes, sem eco. Esqueceu a senha? `make set-password EMAIL=voce@exemplo.com` define outra e encerra todas as sessões.

Confira a API: `curl localhost:8000/health` deve responder `{"status":"ok","database":"ok"}`. As outras rotas exigem token; a documentação interativa fica em `http://localhost:8000/docs` (desligável com `API_DOCS_ENABLED=false`).

Em outro terminal, rode `make mobile`. No **celular**, leia o QR code com o Expo Go. No **emulador**, pressione `a`. O app abre na tela de login, que também mostra **"API: ok · Banco: ok"**. Entre com o usuário criado: o app vai para a tela **"Hoje"**, com as séries do dia no fuso do perfil, e lembra a sessão ao ser reaberto. **"Registrar série"** abre a escolha do exercício e o formulário: carga (ou sobrecarga, com o botão "±" para assistência, nos exercícios de peso corporal), repetições, aquecimento e nota. Ao salvar, a série aparece em "Hoje" na hora, com ou sem rede (veja "Modo offline" abaixo); a carga efetiva calculada pela API aparece depois do envio. Os links **"Exercícios"** e **"Perfil"** ficam no cabeçalho de "Hoje". O catálogo tem busca por nome (ignora acentos e maiúsculas) e o detalhe de cada exercício. Depois de 5 senhas erradas em 15 minutos, o login fica bloqueado até a janela passar. O bloqueio fica na memória da API: o `make set-password` não o desfaz, mas reiniciar a API, sim.

**Catálogo de exercícios:** fica em `backend/src/gymvol/catalog/exercises.toml` ([ADR-0017](specs/adr/0017-catalogo-de-exercicios-mantido-por-seed.md)). Para mudar o catálogo, edite o arquivo e rode `make seed` de novo. Regras:
- Cada exercício tem um `slug`, um `primary` (exatamente um dos 13 grupos do [ADR-0001](specs/adr/0001-grupos-musculares-e-atribuicao-fracionada.md)) e `secondary` (zero ou mais).
- O `slug` **nunca muda** depois do primeiro seed. O nome pode ser corrigido à vontade.
- Para tirar um exercício da lista, marque `active = false`. O seed nunca apaga exercícios: se um exercício do banco sumir do arquivo, o seed falha.
- O seed é atômico. Se houver qualquer erro no arquivo, ele lista todos os problemas e não grava nada.
- O `load_type` de um exercício que já tem séries registradas (inclusive excluídas) não pode mudar, porque o significado do `weight_kg` mudaria ([ADR-0002](specs/adr/0002-convencao-de-carga.md)). O seed falha e diz qual exercício. Sem séries, a troca é aceita.
- Um exercício não pode receber, na mesma execução, um nome que outro exercício ainda tem no banco. Isso vale para a troca de nomes entre dois exercícios e para a renomeação em cadeia (A recebe o nome de B, e B recebe um nome novo). Faça em duas execuções do seed: primeiro libere o nome, depois aplique-o. Se você esquecer, o seed falha sem gravar nada.

**Modo offline** (slice 004, [ADR-0006](specs/adr/0006-sincronizacao-offline.md) e [ADR-0010](specs/adr/0010-armazenamento-local-no-mobile.md)):
- Cada série é gravada primeiro no SQLite do aparelho, junto com uma entrada numa fila de envio (a *outbox*). "Hoje" lê sempre do aparelho, então funciona em modo avião.
- O app envia a fila sozinho: ao abrir, ao voltar para o primeiro plano, quando a rede volta, logo depois de salvar e ao tocar no indicador. Sem resposta, ele tenta de novo com uma espera que cresce de 2 s até 5 min. Reenvios nunca duplicam séries (o `client_id` de cada série é o mesmo em todas as tentativas).
- O indicador abaixo de "Registrar série" mostra "N pendentes", "Tudo sincronizado" ou "N com erro". Uma série pendente aparece marcada como "Pendente" e sem a carga efetiva, que só a API calcula ([ADR-0004](specs/adr/0004-metricas-de-volume-calculadas-no-backend.md)).
- Uma série recusada pela API (por exemplo, assistência maior que o peso do perfil) fica em "Hoje" como "Não enviada", com o motivo, e não trava as outras. Toque nela para corrigir ou excluir. **"Descartar"** só aparece quando nenhuma versão da série chegou ao servidor, e a apaga do aparelho.
- Depois de cada envio, o app baixa do servidor as séries novas ou alteradas (`GET /sets/changes`). Num aparelho novo, ou depois de limpar os dados do Expo Go, isso repõe o histórico.
- O catálogo de exercícios fica guardado no aparelho depois do primeiro carregamento com rede.
- Os dados do aparelho sobrevivem ao "Sair". Se houver séries não enviadas, "Sair" pede confirmação, e elas são enviadas quando o mesmo usuário entrar de novo. Se outro usuário entrar no mesmo aparelho, o app avisa, não envia nem baixa nada e não deixa mudar séries ([ADR-0020](specs/adr/0020-requisicoes-e-gravacoes-pertencem-a-sessao.md)). Para usar o aparelho com outra conta, limpe os dados do app.
- Depois de atualizar o repositório, rode `make install` e reinicie o `make mobile`: o slice 004 acrescentou `expo-sqlite` e `expo-network`; o slice 005, o `@react-native-community/datetimepicker`; e o slice 006, o `@tanstack/react-query`.

**Repetir, editar, excluir e histórico** (slice 005):
- **"Repetir"**, em cada série de "Hoje", abre "Registrar série" preenchido com o exercício, a carga, as repetições e o aquecimento dela. Ajuste o que quiser e toque em "Salvar": nada é gravado antes disso.
- Ao escolher um exercício em "Registrar série", carga e repetições vêm da última série de trabalho dele (ou do último aquecimento, se não houver), com a linha "Última: …".
- Tocar numa série (em "Hoje" ou no histórico) abre **"Editar série"**: carga, repetições, aquecimento, nota, exercício, data e hora. **"Excluir"** fica na mesma tela, com confirmação. Edições e exclusões são gravadas primeiro no aparelho e enviadas pela fila, como os registros.
- O detalhe de cada exercício ("Exercícios" → exercício, ou "Ver histórico" nos formulários) lista as séries dele, da mais recente para a mais antiga, agrupadas por dia, com a carga como registrada.

**Visão "Semana"** (slice 006), pelo botão "Semana" em "Hoje":
- Mostra a semana corrente (segunda a domingo, no fuso do perfil) ao lado da anterior: séries fracionadas e tonelagem dos 13 músculos, e tonelagem e número de séries de cada exercício treinado. Aquecimentos e séries excluídas não contam.
- Os números vêm sempre da API (`GET /metrics/week`, com `?date=AAAA-MM-DD` opcional para ver outra semana), que os calcula a cada leitura com o peso atual do perfil. O app só exibe ([ADR-0004](specs/adr/0004-metricas-de-volume-calculadas-no-backend.md)).
- A tela busca os números ao abrir, ao voltar para ela e depois de cada sincronização. Sem rede, mostra o último resultado, com "Atualizado em …", e avisa se há séries pendentes ou com erro.

**Tendência, "Atenção" e deload** (slice 007, [ADR-0019](specs/adr/0019-tendencia-com-janela-curta-e-limiar-por-usuario.md)):
- Em "Semana", cada músculo (pelas séries) e cada exercício (pela tonelagem) mostra "Progredindo", "Estável", "Regredindo" ou "Dados insuficientes", com a variação. A conta compara as 2 semanas completas mais recentes com as 2 anteriores e aparece a partir de 2 semanas com séries. A semana corrente só entra quando termina.
- **"Atenção"**, no topo, lista o que está regredindo, da maior queda para a menor, com as duas médias.
- **"Deloads"**, no cabeçalho de "Semana", marca a semana corrente ou uma das 12 anteriores. Uma semana marcada sai da tendência, e os números dela não mudam. Precisa de rede.
- **"Limiar de tendência (%)"**, no "Perfil", define a variação mínima para progredir ou regredir: de 5 a 20, padrão 5.
- **Ao atualizar do slice 006:** rode `make migrate` e reinicie o `make api` antes de abrir o app novo, que não funciona com a API antiga. Na primeira abertura, o app baixa o histórico de novo; as séries não enviadas continuam no aparelho.

**URL da API no app** (`apps/mobile/.env`):
- no emulador Android, use `http://10.0.2.2:8000` (o padrão), que aponta para a sua máquina;
- em aparelho físico, use `http://<IP-da-sua-máquina-na-rede>:8000` (veja com `hostname -I`). O celular precisa estar no mesmo Wi-Fi. O `make api` já escuta em `0.0.0.0`.
- com firewall (`ufw`) ativo, libere para a rede local as portas `8000` (API) e `8081` (Metro). Exemplo: `sudo ufw allow from 192.168.0.0/24 to any port 8000 proto tcp` e o mesmo para a 8081.

### Comandos

| Comando | O que faz |
|---|---|
| `make install` | Instala as dependências do backend (uv) e do JS (pnpm) |
| `make db-up` / `make db-down` | Sobe / para o Postgres |
| `make migrate` | Aplica as migrations do Alembic |
| `make create-user` | Cria o usuário (interativo; a senha é pedida sem eco) |
| `make seed` | Cria ou atualiza o catálogo de exercícios a partir do arquivo de seed |
| `make set-password EMAIL=...` | Redefine a senha e encerra todas as sessões |
| `make api` | Roda a API com hot reload |
| `make mobile` | Inicia o Expo dev server |
| `make test` | Todos os testes: `make test-backend` + `make test-js` |
| `make test-backend` | Testes do backend (precisa do Postgres; usam o banco `<db>_test`, nunca o de dev) |
| `make test-js` | Testes do JS (Jest, só lógica pura: sessão, formulários, erros, busca, banco local e sync; o SQL roda no `node:sqlite` do Node 24) |
| `make lint` | ruff, eslint, prettier e typecheck |
| `make format` | Formata backend e JS |
| `make gen-client` | Exporta o OpenAPI e regenera o cliente TS |
| `make check-client` | Falha se o cliente gerado estiver desatualizado (roda no CI) |

**Mudou a API?** Rode `make gen-client` e commite `packages/api-client/`. Sem isso, o CI falha.

## Documentação

- [PRD](specs/prd/prd_workout_volume_tracker.md): produto, regras de negócio, roadmap e backlog
- [ADRs](specs/adr/README.md): decisões de arquitetura e de produto
- [Status](specs/STATUS.md): estado atual da implementação
- [Parking lot](specs/parking-lot/README.md): ideias e atritos de UX ainda não promovidos a requisito (não é fonte de verdade)

## Como o desenvolvimento funciona

O desenvolvimento acontece em **slices verticais** ([ADR-0012](specs/adr/0012-processo-de-desenvolvimento-por-slices.md)).
- Cada slice tem uma `spec.md`, um `plan.md`, um `qa.md` e um `handoff.md` em `specs/slices/`.
- Spec, plan e QA são feitos por agentes em sessão nova, que só conhecem o repositório. Assim, a documentação é testada a cada slice ([ADR-0013](specs/adr/0013-agentes-em-sessao-nova-para-spec-plan-e-qa.md)).
- Ao fechar um slice, o `STATUS.md` e este README são atualizados, para que o próximo slice parta do estado real do projeto.
