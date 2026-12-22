# ADR-0018 — Infraestrutura e hospedagem (API, Postgres e backups)

- **Status:** Proposto (resultado do [SPIKE-01](../spikes/spike-01-infra-cloud.md), aguardando o aceite do dono)
- **Data:** 2026-12-21

## Contexto

A decisão de infra e cloud (T1) foi adiada para o SPIKE-01 (PRD, seções 11 e 14) e bloqueia só o slice 009. O que a infra precisa atender:
- uma API FastAPI (um processo) e um Postgres 17, para um usuário só ([ADR-0008](0008-stack-do-backend.md));
- **uma instância** da API, porque o limitador de login fica em memória ([ADR-0014](0014-autenticacao-e-rotas-publicas.md));
- `GET /health` público como health check ([ADR-0014](0014-autenticacao-e-rotas-publicas.md));
- HTTPS ponta a ponta; backup diário **fora do servidor** e restore testado em ambiente limpo (PRD, seção 7; US-6.2);
- custo de uso pessoal, "até algumas dezenas de reais/mês" (premissa do PRD);
- de preferência, poder rodar outros containers do dono na mesma conta sem aumentar o custo.

O app é offline-first ([ADR-0006](0006-sincronizacao-offline.md)), então latência e cold start afetam só o sync em segundo plano. A URL da API é fixada no build do APK (`EXPO_PUBLIC_API_URL`).

O levantamento de preços e limites (dezembro de 2026, com fontes) está no [SPIKE-01](../spikes/spike-01-infra-cloud.md).

## Decisão

**Arquitetura (independente do provedor):**
- Uma VM Linux com Docker Compose, com os serviços:
  - `db`: Postgres 17, volume nomeado, sem porta exposta;
  - `api`: imagem da API (multi-arch `amd64`/`arm64`), 1 worker, segredos num `.env` fora do git;
  - `caddy`: proxy reverso com TLS automático (Let's Encrypt) em 80/443;
  - `backup`: `pg_dump -Fc` diário, enviado para um bucket S3 compatível **de outro provedor** (Cloudflare R2 ou Backblaze B2, ambos com 10 GB grátis).
- A API fica num **domínio próprio**. Trocar de provedor é restaurar o último backup em outra VM e mudar o DNS, sem novo APK.
- Firewall com só 22 (chave SSH), 80 e 443; atualizações de segurança automáticas do SO.
- Retenção de backup sugerida: 7 diários, 4 semanais e 6 mensais.
- Procedimento de restore: Postgres vazio → `pg_restore --clean --if-exists --no-owner` do dump do dia anterior → `alembic current` no head → API no ar → `/health` `ok` → conferir os dados pelo app. Executado pelo menos uma vez antes do fim da Fase 1.

**Provedor recomendado:** **Oracle Cloud Always Free, região São Paulo** (Ampere A1, ARM), com a conta convertida para Pay As You Go e alerta de orçamento. Custo de US$ 0/mês e folga (2 OCPU / 12 GB / 200 GB) para outros containers sem custo a mais.

**Plano B, já aceito por este ADR:** uma VPS paga pequena com o mesmo Compose: Hetzner CX23 (≈ €6/mês, 4 GB, Ashburn ou Europa) se estiver disponível para pedido; senão Akamai/Linode Nanode em São Paulo (US$ 7/mês, 1 GB). A troca é acionada se a Oracle não liberar a instância na criação, recuperar a VM ou reduzir os limites abaixo do necessário.

**Fica para o slice 009:** Dockerfile e `docker-compose.prod.yml`, mecanismo de alerta de falha do backup, criptografia do dump, `API_DOCS_ENABLED` em produção, domínio e documentação de deploy e restore no README.

## Alternativas consideradas

- **Cloud Run (São Paulo) + Neon Free (São Paulo):** também custa US$ 0 e dispensa administrar servidor. Perde por: cold start da API e do banco; dois provedores; containers extras só sem estado; um monitor do `/health` a cada ≤ 5 min impede o Neon de suspender e estoura as 100 CU-h do plano Free. É a alternativa preferida se o dono não quiser manter uma VM.
- **Fly.io:** a região de São Paulo (`gru`) está na lista de fechamento de 2027; o Postgres gerenciado útil começa em US$ 38/mês, e cada máquina extra é cobrada.
- **Railway:** US$ 5/mês com US$ 5 de uso; cada container extra consome desse uso.
- **Render:** o Postgres gratuito expira em 30 dias e não tem backup; os serviços pagos são cobrados um a um.
- **Supabase Free:** pausa após uma semana sem uso e não tem backup automático.
- **AWS / Azure:** o gratuito expira (6 meses de créditos na AWS; 12 meses na Azure), e depois o custo em São Paulo fica fora do orçamento.
- **Hostinger e outras VPS com fidelidade:** baratas só com 24 meses pagos à vista, e o preço dobra na renovação.
- **Painel autogerenciado (Coolify, Dokploy):** útil com vários serviços, mas consome 0,3–1,2 GB de RAM e adiciona uma camada a entender. Pode entrar depois, sem mudar este ADR.

## Consequências

- O dono administra uma VM: atualizações do SO, Docker e firewall. O Compose e o Caddy mantêm isso pequeno.
- A imagem da API precisa ser construída para `arm64` (Oracle) e `amd64` (plano B).
- A disponibilidade depende de uma oferta gratuita que a Oracle já mudou em 2026. O risco de perder dados é coberto pelo backup diário externo; o de ficar fora do ar, pelo plano B e pelo domínio próprio.
- Uma instância da API mantém válido o limitador de login em memória do ADR-0014.
- O custo recorrente esperado é só o domínio (e o bucket, se passar de 10 GB). Com o plano B, ≈ US$ 6–7/mês.
- Outros containers do dono podem rodar na mesma VM sem custo a mais, desde que não disputem recursos com o Postgres da API.
