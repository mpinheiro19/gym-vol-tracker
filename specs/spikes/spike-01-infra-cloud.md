# SPIKE-01 — Infraestrutura e cloud

- **Status:** concluído como pesquisa; recomendação no [ADR-0018](../adr/0018-infraestrutura-e-hospedagem.md) (**Proposto**, aguardando o dono)
- **Data:** 21/12/2026
- **Origem:** PRD, seção 14 (Fase 0, atividade técnica); STATUS.md ("Em paralelo"); bloqueia só o slice 009
- **Escopo:** onde hospedar a API, o Postgres e os backups. Não houve criação de conta nem deploy de teste (o "hello world" opcional do PRD fica para o slice 009 ou para a validação do finalista, ver "Próximos passos")

> **Sobre as fontes.** Os preços foram levantados em 21/12/2026 por busca na web. As páginas oficiais dos provedores não puderam ser abertas diretamente nesta sessão (a rede da sessão bloqueou `hetzner.com`, `fly.io` e `neon.com`), então vários números vêm de resumos de busca e de sites de terceiros. Cada número traz a fonte. O que não foi confirmado está marcado **[não confirmado]**. Confirme na página oficial antes de contratar: preços de cloud mudaram várias vezes em 2026.

## 1. Contexto e requisitos extraídos do repositório

**O serviço (hoje):**
- API FastAPI (Python 3.13, `uv`), um processo `uvicorn`, Postgres 17 (`docker-compose.yml` usa `postgres:17.12`; ADR-0008 exige 16+). Migrations com Alembic; seed do catálogo com `gymvol-catalog seed` rodando também em produção (ADR-0017).
- `GET /health` é público e faz `SELECT 1` no banco: `200 ok` ou `503 degraded` (ADR-0014). Serve de health check da infra.
- Segredos: `DATABASE_URL`, `JWT_SECRET` (≥ 32 caracteres, obrigatório para subir). `API_DOCS_ENABLED` em produção é decisão do slice 009 (ADR-0014).
- **O limitador de tentativas de login fica em memória do processo** e vale para uma instância só (ADR-0014). A infra precisa rodar **uma instância** da API, ou o slice 009 precisa rever isso.
- O app Android lê a URL da API de `EXPO_PUBLIC_API_URL`, fixada no build. Mudar de provedor sem mudar a URL exige um **domínio próprio** (ou um subdomínio estável).
- **O app é offline-first** (ADR-0006, slice 004): grava local, sincroniza em lote e lê a tela "Hoje" do aparelho. Latência e cold start afetam o sync em segundo plano, não o registro de séries. Isso reduz muito o peso do critério de latência.

**Requisitos do PRD:**
- Custo: "infra de baixo custo, compatível com uso pessoal", `[Premissa: até algumas dezenas de reais/mês]` (seção 7).
- HTTPS ponta a ponta e API autenticada (seção 7).
- Backup diário do banco **fora do servidor** e um restore testado em ambiente limpo antes do fim da Fase 1 (seção 7, US-6.2, risco "Perda de dados no servidor").
- Critérios do SPIKE-01 (seção 14): custo mensal para 1 usuário; esforço de operação (patches, TLS, monitoramento); backup e restore prontos; cold start e latência a partir do Brasil; portabilidade; valor de aprendizado.
- Critérios desta rodada, em ordem: (1) custo baixo e sustentável, sem free tier que expira sem avisar; (2) poder adicionar outros serviços/containers no mesmo billing, no melhor caso sem custo a mais; (3) backup/restore; (4) HTTPS, domínio, health check e operação simples para uma pessoa; (5) latência a partir do Brasil; (6) lock-in.

**Ordem de grandeza da carga:** 1 usuário, algumas centenas de requisições por dia, banco de poucos MB por ano (séries são linhas pequenas). Qualquer instância com 512 MB a 1 GB de RAM roda a API + Postgres. RAM é o recurso que limita "adicionar mais containers".

## 2. Opções avaliadas

Custos em US$ ou € por mês, sem impostos. Câmbio de referência para leitura: ~R$ 5,5–6,5 por US$/€ **[não confirmado; varia]**.

### (a) VPS + Docker Compose + Caddy (proposta do draft)

| Provedor / plano | Recursos | Custo/mês | Região mais próxima | Observações |
|---|---|---|---|---|
| **Oracle Cloud Always Free** (Ampere A1, ARM) | Hoje 2 OCPU / 12 GB por conta (era 4 / 24 GB; cortado em 2026) + até 200 GB de bloco | **US$ 0** | São Paulo (`sa-saopaulo-1`) e Vinhedo | Sem prazo de expiração. Riscos: capacidade ARM esgotada na região, recuperação de instâncias ociosas, corte recente de limites. Ver seção 4 |
| **Hetzner CX23** (x86, cost-optimized) | 2 vCPU / 4 GB / 40 GB, 20 TB de tráfego **[tráfego não confirmado]** | €5,49 + €0,50 IPv4 ≈ **€6** | Ashburn (EUA) ou Europa; não há região na América do Sul | Melhor RAM por euro, mas **indisponível para pedido** desde jun–out/2026 segundo relatos. Backup do provedor: 20% do plano **[não confirmado]** |
| **Hetzner CAX11** (ARM) | 2 vCPU / 4 GB | €5,99 + €0,50 IPv4 ≈ **€6,50** | só Europa **[não confirmado]** | Mesma linha cost-optimized, mesma indisponibilidade relatada |
| **Hetzner CPX22** (alternativa disponível) | maior | ≈ **€20** com IPv4 | Ashburn/Europa | Fora do orçamento para o ganho que traz |
| **Akamai (Linode) Nanode 1 GB** | 1 vCPU / 1 GB / 25 GB / 1 TB | **US$ 7** (preço de São Paulo; US$ 5 nos EUA) | **São Paulo** | Cobrança por hora, sem fidelidade. 1 GB limita containers extras |
| **Vultr** (São Paulo) | 1 vCPU / 1 GB (High Performance) | ≈ **US$ 9** **[plano regular de 1 GB não confirmado]** | **São Paulo** | Cobrança por hora |
| **Hostinger KVM 1** | 1 vCPU / 4 GB / 50 GB **[recursos não confirmados]** | US$ 6,49 com 24 meses pagos à vista; **renova a US$ 11,99** | **São Paulo** | Barato só com fidelidade longa. O custo real a partir do 3º ano dobra |
| **UltaHost VPS Basic** | 1 vCPU / 1 GB / 30 GB | US$ 5,52 com 24 meses à vista | São Paulo | Provedor pequeno; só agregador como fonte |
| **GCP e2-micro (Always Free)** | 2 vCPU compartilhadas / 1 GB / 30 GB de disco padrão | **US$ 0** | só regiões dos EUA (`us-east1`, `us-central1`, `us-west1`) | 1 GB de saída/mês grátis. Pouca RAM para Postgres + API + extras, mas cabe o mínimo |

**Operação comum a todas as VPS:** você cuida do SO (atualizações automáticas com `unattended-upgrades`), do Docker e do firewall. O Caddy emite e renova o TLS sozinho (Let's Encrypt) para um domínio que aponta para o IP. Health check e alertas: um monitor externo gratuito chamando `/health` **[planos gratuitos de monitores não pesquisados]**.

**Painel opcional (Coolify ou Dokploy):** dão deploy por git, TLS e backups agendados de banco para S3 por interface. Consumo ocioso relatado: Coolify 0,5–1,2 GB, Dokploy 0,3–0,4 GB (fonte única, de fornecedor). Só faz sentido em máquina com ≥ 4 GB (Oracle, Hetzner). Para 1 serviço, `docker compose` + Caddy + um container de backup é mais simples e mais fácil de entender.

### (b) PaaS

| Provedor | Custo/mês para API + Postgres | Mesmo billing com mais containers | Observações |
|---|---|---|---|
| **Fly.io** | 256 MB `shared-cpu-1x` US$ 2,19 + Postgres: plano gerenciado a partir de US$ 4 (voltado a desenvolvimento); o plano "Basic" custa US$ 38 | Cada máquina extra cobra à parte | **A região de São Paulo (`gru`) está na lista de fechamento de 2027, migrando para San José (`sjc`)** (changelog de 10/12/2026). O free allowance antigo (3 VMs) é de planos descontinuados; fontes conflitam sobre o free de hoje |
| **Railway** | US$ 5 de assinatura com US$ 5 de uso incluso; Postgres roda como serviço, cobrado por CPU/RAM/volume | Sim, tudo no mesmo projeto, mas todo container consome do mesmo uso; passar de US$ 5 cobra a diferença | Sem região na América do Sul **[não confirmado]**. Plano gratuito com fontes conflitantes |
| **Render** | Web Starter US$ 7 + Postgres pago **[preço do menor plano pago não confirmado]** | Cada serviço é cobrado à parte | **Postgres gratuito expira em 30 dias** e é apagado após 14 dias de carência; sem backups. Web gratuito dorme após 15 min e leva ~1 min para acordar. **Desclassificado** para o banco |

### (c) Postgres gerenciado + container da API em serverless/PaaS

| Combinação | Custo/mês | Mesmo billing com mais containers | Observações |
|---|---|---|---|
| **Cloud Run (`southamerica-east1`) + Neon Free (`aws-sa-east-1`)** | **US$ 0** dentro das cotas | Sim: mais serviços Cloud Run sem custo enquanto a conta toda ficar na cota gratuita (2 mi de requisições, 180 mil vCPU-s e 360 mil GiB-s/mês, por conta de faturamento). Neon: até 100 projetos grátis | Ambos em São Paulo. Cloud Run escala a zero: **cold start** de alguns segundos para o container Python **[tempo não medido]**; Neon suspende o banco após 5 min ocioso (fixo no plano Free) e acorda em centenas de ms **[não confirmado]**. Neon Free: 100 CU-h/mês e 1 GB por projeto. Só containers **sem estado** cabem no Cloud Run |
| **Cloud Run + Supabase Free** | US$ 0 | Idem Cloud Run; Supabase: 2 projetos ativos | Supabase Free **pausa após 1 semana sem uso** (aviso por e-mail), 500 MB de banco, **sem backups automáticos**. Região São Paulo **[não confirmada]** |
| **Fly.io Machine + Neon** | ≈ US$ 2–3 | cobra por máquina | Sofre com o fechamento da região `gru` |

**Atenção com o Neon e o `/health`:** o `/health` faz `SELECT 1`, então um monitor que chame `/health` a cada ≤ 5 min impede o Neon de suspender. Na menor compute (0,25 CU), 730 h/mês = ~182 CU-h, acima das 100 CU-h do Free. Com Neon, o monitor precisa chamar a cada ≥ 15 min (≈ 60 CU-h/mês) ou usar um endpoint que não toque no banco (o que exigiria mudar o ADR-0014).

**Cloud Run e o ADR-0014:** configurar `max-instances=1` para o limitador de login continuar valendo. A escala a zero zera a contagem (aceitável: o ADR já aceita perder a contagem num reinício).

### (d) Hyperscaler (AWS, GCP, Azure) com VM/banco tradicional

- **AWS:** o free tier mudou: contas novas ganham até US$ 200 em créditos por **até 6 meses**; a conta do plano gratuito expira em 6 meses ou quando os créditos acabam. Depois disso, RDS + EC2 em São Paulo ficam bem acima do orçamento **[preços de São Paulo não pesquisados]**. Algumas ofertas "always free" continuam (30+ serviços). **É o caso de "free que expira": desclassificado como opção de longo prazo.**
- **Azure:** oferta de 12 meses **[não pesquisada em 2026]**. Mesmo problema.
- **GCP:** o que vale é o Always Free (e2-micro nos EUA, Cloud Run) e o crédito de US$ 300 por 90 dias. Já coberto em (a) e (c).

## 3. Tabela comparativa

Notas: ✔ bom, ~ aceitável, ✘ ruim. "Custo extra por container" = o que muda na conta ao subir mais um container pequeno (ex.: um bot, um Grafana, um site estático).

| Opção | Custo/mês estimado | Custo extra por container | Backups | HTTPS / domínio | Cold start | Latência do Brasil (estimada) | Limites | Lock-in | Riscos principais |
|---|---|---|---|---|---|---|---|---|---|
| **Oracle Always Free, SP + Compose + Caddy** | **US$ 0** (+ domínio) | **US$ 0** até ~12 GB RAM / 2 OCPU / 200 GB | Os nossos (`pg_dump` → bucket externo); volume com backup do OCI dentro da cota grátis **[não confirmado]** | Caddy + Let's Encrypt; precisa de domínio (ou DNS gratuito) | ✔ nenhum | ✔ < 10 ms (mesma cidade) | ARM (imagens `arm64`; `postgres` e `python` oficiais têm) | ✔ baixo (Compose roda em qualquer VPS) | ✘ capacidade ARM esgotada; instância ociosa pode ser recuperada (CPU p95 < 20% em 7 dias **[limiar com fontes conflitantes]**); conta inativa 30 dias pode ser suspensa; limites cortados pela metade em 2026 sem aviso amplo |
| **Hetzner CX23 + Compose + Caddy** | ≈ **€6** | **€0** até 4 GB RAM | Os nossos; backup do provedor +20% **[não confirmado]** | Caddy | ✔ nenhum | ~ ~120–150 ms (Ashburn) **[estimativa, não medida]** | Tráfego farto | ✔ baixo | ✘ **plano indisponível para pedido** (relatos de out/2026); dois aumentos de preço em 2026; sem região no Brasil |
| **Akamai Nanode SP + Compose + Caddy** | **US$ 7** | US$ 0 até ~1 GB (na prática, quase nada sobra); o próximo plano (2 GB) **[preço SP não confirmado]** | Os nossos; backup do provedor pago **[preço não pesquisado]** | Caddy | ✔ nenhum | ✔ < 10 ms | 1 GB RAM | ✔ baixo | ~ pouca folga de RAM; custo sobe com o próximo plano |
| **Hostinger KVM 1 SP** | US$ 6,49 (24 meses à vista) → **US$ 11,99** na renovação | US$ 0 até 4 GB | Os nossos | Caddy | ✔ | ✔ < 10 ms | — | ✔ baixo | ✘ fidelidade de 24 meses; preço dobra na renovação |
| **GCP e2-micro (EUA) + Compose** | **US$ 0** | ~ quase nada sobra em 1 GB | Os nossos | Caddy | ✔ | ~ ~120–180 ms **[estimativa]** | 1 GB RAM, 1 GB de saída/mês | ✔ baixo | ~ exige cartão; cobra se sair da cota (IP, disco, região) |
| **Cloud Run SP + Neon Free SP** | **US$ 0** | **US$ 0** para serviços sem estado, dentro da cota da conta | Neon: restauração por histórico **[janela do Free não confirmada]** + os nossos `pg_dump` | ✔ `*.run.app` com TLS grátis; domínio próprio opcional | ✘ segundos (API) + acordar o Neon | ✔ < 20 ms | Neon: 100 CU-h e 1 GB por projeto; Cloud Run: cotas de CPU/RAM/requisições | ~ médio (container padrão, mas deploy, IAM e segredos são do GCP) | ~ exige cartão no GCP (configurar alerta de orçamento); monitor do `/health` pode estourar as CU-h do Neon; dois provedores para operar |
| **Fly.io** | ≈ US$ 6+ (máquina + Postgres de dev) | cobra por máquina | MPG com backups **[detalhes não confirmados]** | ✔ automático | ~ opcional | ✘ `gru` fecha em 2027 → `sjc` | — | ~ médio | ✘ região SP fechando; free incerto |
| **Railway** | US$ 5 (com US$ 5 de uso) | consome dos US$ 5; acima disso, paga | ~ snapshots de volume **[não confirmado]** | ✔ automático | ✔ | ~ EUA **[não confirmado]** | — | ~ médio | ~ conta cresce com cada container |
| **Render** | US$ 7 + Postgres pago | cobra por serviço | Free sem backup | ✔ | ✘ free dorme | ~ EUA/Europa | Free Postgres expira em 30 dias | ~ médio | ✘ banco grátis expira |
| **Supabase Free** | US$ 0 | — | ✘ sem backup no Free | ✔ | ~ pausa após 7 dias sem uso | **[região SP não confirmada]** | 500 MB | ~ médio | ~ pausa; sem backups |
| **AWS / Azure (free tier)** | 0 por 6–12 meses, depois caro | — | ✔ gerenciados | ✔ | ✔ | ✔ SP | — | ✘ alto | ✘ **free expira** |

## 4. Finalistas

### Finalista A — VPS única com Docker Compose + Caddy na Oracle Cloud Always Free (São Paulo)

- **Custo:** US$ 0/mês. Só o domínio é pago (ver "Decisões do dono").
- **Mais containers:** é a única opção em que dá para subir vários serviços (API, Postgres, backup, monitor, outro projeto pessoal, um Grafana) **sem custo a mais**, até 2 OCPU / 12 GB / 200 GB.
- **Latência:** mesma região do usuário.
- **Riscos e mitigação:**
  - **Capacidade ARM esgotada na região:** pode levar dias para conseguir criar a instância. A região "home" é escolhida no cadastro e não muda. Mitigação: tentar no cadastro; se falhar, usar o Finalista C.
  - **Recuperação de instância ociosa:** uma API pessoal fica quase sempre ociosa, então cai na regra. Relatos da comunidade dizem que contas convertidas para **Pay As You Go** (com cartão, mantendo-se dentro dos limites grátis) não sofrem essa recuperação **[não confirmado em fonte oficial]**. Mitigação: converter para PAYG e criar um alerta de orçamento de US$ 1.
  - **Mudança unilateral de limites** (já aconteceu em 2026): por isso a arquitetura não pode depender da Oracle. Tudo em Compose, backups fora da Oracle, URL num domínio próprio. Migrar para outra VPS vira "subir o Compose em outro lugar, restaurar o último backup, trocar o DNS".
  - **Perda de dados:** o servidor é a fonte do histórico. O app guarda no aparelho o que ainda não sincronizou (outbox, ADR-0006/0010), mas não substitui um backup. A proteção é o backup diário fora da Oracle (US-6.2), o mesmo em qualquer finalista.
- **Valor de aprendizado:** alto (Linux, Docker, TLS, DNS, backup).

### Finalista B — Cloud Run (São Paulo) + Neon Free (São Paulo)

- **Custo:** US$ 0/mês dentro das cotas; sem servidor para atualizar.
- **Mais containers:** serviços **sem estado** sem custo extra, enquanto a conta ficar na cota. Bancos extras: novos projetos Neon (até 100 no Free). Algo com estado em disco (Redis persistente, um app com volume) não cabe.
- **Contras:** cold start na primeira chamada após ociosidade (a API e o Neon acordam); dois provedores; exige cartão no GCP; cuidado com a frequência do monitor (seção 2(c)); `max-instances=1`. Backups: o `pg_dump` diário precisa de um executor externo (GitHub Actions agendado ou Cloud Run Job + Cloud Scheduler **[cota grátis do Scheduler não confirmada]**).
- **Lock-in:** médio. A imagem é a mesma do Compose, mas o deploy, os segredos e o IAM são do GCP.

### Finalista C — VPS paga pequena (Hetzner CX23 se disponível; senão Akamai Nanode em São Paulo)

- **Custo:** ≈ €6 (Hetzner, 4 GB) ou US$ 7 (Akamai SP, 1 GB). Ambos cabem em "algumas dezenas de reais".
- **Mais containers:** Hetzner: grátis até 4 GB. Akamai 1 GB: quase nada sobra; o próximo plano dobra o custo **[preço SP não confirmado]**.
- **Prós:** previsível, contrato de provedor comercial sem regra de ociosidade, cobrança por hora, mesma arquitetura do Finalista A (o Compose é o mesmo).
- **Contras:** Hetzner sem região no Brasil (~120–150 ms, irrelevante para o sync em segundo plano) e cost-optimized indisponível em out/2026; Akamai com pouca RAM.

## 5. Recomendação

**Arquitetura: uma VPS com Docker Compose (API + Postgres + backup) atrás do Caddy, num domínio próprio, com backup diário por `pg_dump` para um bucket S3 compatível de outro provedor.**

**Hospedagem: Oracle Cloud Always Free em São Paulo (Finalista A), convertida para Pay As You Go, com o Finalista C como plano B já documentado.** A troca de provedor não muda nada no código nem no Compose, só o DNS.

Por quê, pelos critérios em ordem:
1. **Custo:** US$ 0, sem prazo de expiração. O plano B custa ~US$ 6–7.
2. **Mais containers no mesmo billing sem custo:** só a Oracle (12 GB) e a Hetzner (4 GB) dão folga real sem aumento de conta. O Cloud Run também, mas só para serviços sem estado.
3. **Backup/restore:** igual em todas as opções de VPS e sob nosso controle; testável em ambiente limpo com o mesmo Compose (US-6.2).
4. **HTTPS e operação:** Caddy resolve o TLS sozinho; `/health` já existe para o health check do Compose e para um monitor externo. Atualizações do SO automáticas.
5. **Latência:** mesma cidade.
6. **Lock-in:** baixo; o que é da Oracle é só a VM.

**Se o dono não aceitar o risco da Oracle** (capacidade, regra de ociosidade, mudança de limites), a recomendação passa a ser o **Finalista C** (Hetzner CX23, se voltar a ficar disponível; senão Akamai Nanode SP a US$ 7). **Se o dono preferir não administrar servidor**, o **Finalista B** cumpre os critérios 1 e 3 a 6, mas atende pior o critério 2 e traz cold start.

### Custo de adicionar mais containers

| Opção | Hoje | +1 container pequeno | Quando começa a custar |
|---|---|---|---|
| Oracle Always Free | US$ 0 | US$ 0 | ao passar de 2 OCPU / 12 GB / 200 GB de bloco (aí cobra por uso, PAYG) |
| Hetzner CX23 | ≈ €6 | €0 | ao passar de 4 GB → próximo plano |
| Akamai Nanode SP | US$ 7 | €0 só se couber em 1 GB (dificilmente) | logo; o plano de 2 GB **[preço SP não confirmado]** |
| Cloud Run + Neon | US$ 0 | US$ 0 (sem estado) | ao passar da cota mensal da conta de faturamento |
| Railway | US$ 5 | consome do uso incluso | ao passar de US$ 5 de uso |
| Fly.io / Render | ≈ US$ 6–7+ | + preço de outra máquina/serviço | imediatamente |

### Desenho proposto (para o slice 009 detalhar)

- `docker-compose.prod.yml` com:
  - `db`: `postgres:17` com volume nomeado, **sem porta publicada**;
  - `api`: imagem da API (Dockerfile novo, multi-arch `amd64`/`arm64`), `uvicorn` com 1 worker, `JWT_SECRET` e `DATABASE_URL` vindos de um `.env` fora do git, `API_DOCS_ENABLED` decidido no slice 009, `healthcheck` chamando `/health`;
  - `caddy`: portas 80/443, proxy para a `api`, TLS automático;
  - `backup`: container com `pg_dump` (versão ≥ a do servidor) e cliente S3 (ex.: `rclone`), agendado uma vez por dia.
- Migrations e seed rodando como comando único no deploy (`alembic upgrade head`, `gymvol-catalog seed`).
- Firewall: só 22 (por chave), 80 e 443.

### Backup e restore (rascunho do procedimento do slice 009)

- **Backup:** `pg_dump -Fc` diário, enviado para um bucket de **outro provedor**: Cloudflare R2 (10 GB grátis/mês, sem custo de saída) ou Backblaze B2 (10 GB grátis, depois US$ 6,95/TB). Retenção sugerida: 7 diários + 4 semanais + 6 mensais (cabe com folga em 10 GB). Criptografia do arquivo antes do envio (ex.: `age`) é recomendada, porque o dump tem o hash da senha e os refresh tokens (hashes).
- **Alerta de falha:** o job avisa quando falha, ou um monitor externo confere a data do último arquivo **[mecanismo a definir no slice 009]**.
- **Restore (ambiente limpo, US-6.2):** subir um Postgres vazio (o `docker compose` local serve) → baixar o dump do dia anterior → `pg_restore --clean --if-exists --no-owner` → `alembic current` deve mostrar o head → subir a API → `/health` `ok` → login no app e conferir contagem de séries e a semana atual. Executar pelo menos uma vez antes do fim da Fase 1 e registrar no handoff.

## 6. Decisões que dependem do dono

1. **Aceitar o risco da Oracle Always Free** (Finalista A) ou pagar ~US$ 6–7/mês por previsibilidade (Finalista C). Inclui aceitar cadastrar cartão para converter a conta em Pay As You Go.
2. **Domínio:** comprar um domínio (ex.: `.com.br` no Registro.br, ~R$ 40/ano **[não confirmado]**) ou usar um subdomínio gratuito de DNS dinâmico. O domínio próprio é o que permite trocar de provedor sem novo APK.
3. **Provedor do bucket de backup** (R2 ou B2) e se o dump será criptografado.
4. **Docs da API em produção** (`API_DOCS_ENABLED`): já marcado para o slice 009 pelo ADR-0014.
5. Se aceita painel (Coolify/Dokploy) ou prefere Compose puro (recomendado para começar).

## 7. Próximos passos para o slice 009

1. Dono aceita (ou troca) o [ADR-0018](../adr/0018-infraestrutura-e-hospedagem.md).
2. Confirmar nas páginas oficiais os números marcados **[não confirmado]**, em especial: limites atuais e regra de ociosidade da Oracle; disponibilidade do Hetzner CX23; preços de São Paulo da Akamai.
3. Criar as contas (dono): provedor da VM, bucket de backup, domínio/DNS.
4. Slice 009 (spec/plan pelo processo do ADR-0012): Dockerfile multi-arch da API, `docker-compose.prod.yml`, Caddy, job de backup, procedimento de deploy e de restore documentados no README, restore testado em ambiente limpo, URL de produção no build do APK (US-6.3).
5. Opcional antes do slice 009: um deploy de teste do `/health` no finalista escolhido, para medir cold start/latência reais e validar a criação da instância ARM em São Paulo.

## 8. Fontes (consultadas em 21/12/2026)

Páginas citadas pelos resultados de busca; as oficiais não puderam ser abertas diretamente nesta sessão.

- Hetzner — reajuste de 15/06/2026 (oficial): https://docs.hetzner.com/general/infrastructure-and-availability/price-adjustment/
- Hetzner — preço do IPv4 (oficial): https://docs.hetzner.com/general/infrastructure-and-availability/ipv4-pricing
- Hetzner — localizações (oficial): https://docs.hetzner.com/cloud/general/locations/
- Hetzner — preços e indisponibilidade da linha cost-optimized (terceiros, out/2026): https://www.bitdoze.com/hetzner-cloud-cost-optimized-plans/ · https://betterstack.com/community/guides/web-servers/hetzner-cloud-review/ · https://northflank.com/blog/hetzner-cloud-server-price-increases
- Oracle — Always Free Resources (oficial): https://docs.oracle.com/iaas/Content/FreeTier/resourceref.htm
- Oracle — corte dos limites A1 em 2026: https://infoq.com/news/2026/07/oracle-cloud-free-tier-limits/ · https://www.linuxtoday.com/blog/oracle-quietly-cuts-free-tier-ampere-a1-resources-in-half/
- Oracle — FAQ do modo gratuito (oficial, pt-BR): https://www.oracle.com/br/cloud/free/faq/
- Fly.io — preços e atualização de 2026: https://fly.io/docs/about/pricing/ · https://fly.io/pricing-update/
- Fly.io — Managed Postgres: https://fly.io/docs/mpg · https://community.fly.io/t/minimum-monthly-bill-with-managed-postgres/26367
- Fly.io — consolidação de regiões de 2027 (GRU → SJC), 10/12/2026: https://fly.io/changelog/2027-region-consolidation/
- Neon — plano Free e limites: https://neon.com/docs/introduction/free-plan · https://neon.com/pricing
- Neon — regiões (São Paulo GA em fev/2025): https://neon.com/docs/introduction/regions · https://neon.com/docs/changelog/2025-02-28
- Railway — planos: https://docs.railway.com/pricing/plans
- Render — free tier e Postgres gratuito de 30 dias: https://render.com/docs/free · https://render.com/changelog/free-postgresql-instances-now-expire-after-30-days-previously-90
- Supabase — pausa de projetos e preços: https://supabase.com/docs/guides/platform/free-project-pausing · https://supabase.com/pricing
- Google Cloud Run — preços e cota gratuita: https://cloud.google.com/run/pricing
- GCP Always Free e2-micro (terceiros): https://leanopstech.com/blog/gcp-e2-micro-free-tier/ · https://discuss.google.dev/t/google-compute-engine-pricing/91623
- AWS — free tier com créditos (oficial): https://aws.amazon.com/free/terms · https://aws.amazon.com/start-here/
- Akamai/Linode — preços de São Paulo (oficial): https://www.akamai.com/pt/cloud/pricing/sao-paulo
- VPS em São Paulo (agregador, verificado em 03/11/2026): https://valebyte.com/en/vps/brazil/?city=Sao+Paulo
- Cloudflare R2 — calculadora oficial: https://r2-calculator.cloudflare.com/
- Backblaze B2 — preço de out/2026 (terceiros): https://upstash.com/blog/backblaze-b2-pricing-explained-2026
- Coolify vs Dokploy (terceiros): https://coolify.io/compare/coolify-vs-dokploy · https://www.bluehost.com/blog/coolify-vs-dokploy/

**Não pesquisado ou não confirmado:** latências medidas (os valores são estimativas típicas); preço da Magalu Cloud (não encontrado); preço da Azure; planos gratuitos de monitores externos; preço do domínio `.com.br`; janela de restauração do Neon Free; região de São Paulo no Supabase e no Railway.
