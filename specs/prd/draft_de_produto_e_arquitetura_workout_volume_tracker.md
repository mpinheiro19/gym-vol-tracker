# Draft de Produto e Arquitetura — Workout Volume Tracker

**Status:** Substituído por [`prd_workout_volume_tracker.md`](prd_workout_volume_tracker.md) (v1.0) — mantido só como histórico  
**Data:** Dezembro de 2026  
**Escopo inicial:** Aplicação para poucos usuários com foco em registro de treinos de musculação (Android + Web) e métricas agregadas de volume semanal por grupo muscular.

---

## 1. Visão Geral do Produto

O objetivo da aplicação é permitir que o usuário registre suas séries de musculação pelo celular (com suporte a cenários offline pontuais) e acompanhe, tanto no app quanto na web, a evolução do seu volume de treino ao longo das semanas — identificando rapidamente se algum grupo muscular recebeu menos volume que na semana anterior.

### Funcionalidades do MVP
- Registro de séries de treino (exercício, carga em kg, repetições, data/hora e anotação opcional).
- Catálogo de exercícios e grupos musculares pré-cadastrado pelo administrador (seeding inicial).
- Funcionamento online como fluxo padrão, com fila de sincronização local para quedas de conexão.
- Visualização de métricas agregadas:
  - Volume total por grupo muscular por semana ISO (`carga × repetições`).
  - Comparativo de volume da semana atual vs. semana anterior (`delta` absoluto e percentual/alerta de queda).
- Acesso via **Android** (cross-platform) e **Web** (dashboard analítico e histórico).

### Fora do escopo do MVP (Roadmap Futuro)
- Módulo para usuários criarem e gerenciarem os próprios exercícios personalizados.
- Cálculo avançado de volume (séries efetivas, RPE/RIR e contribuição fracionada de exercícios compostos).
- Definição final da estratégia de autenticação (e-mail/senha, Magic Link ou OAuth/Google).

---

## 2. Organização de Repositórios

**Decisão:** **1 Monorepo** (ex.: `workout-tracker` usando `pnpm workspaces` + `Turborepo`).

**Justificativa:** Para um produto pequeno com poucos usuários e app cross-platform, o monorepo evita *drift* de contratos (payloads, enums de grupos musculares, limite de caracteres das anotações e fórmula de volume) e reduz o custo de manutenção e CI/CD.

```text
workout-tracker/
├── apps/
│   ├── mobile/          # Expo (React Native) — build Android (+ Web opcional no início)
│   └── web/             # React + Vite ou Next.js — dashboard analítico e histórico
├── packages/
│   ├── shared/          # Schemas Zod, tipos TypeScript, enums e regra de volume (carga × reps)
│   └── api-client/      # Cliente HTTP e hooks (TanStack Query) tipados
├── backend/             # API REST (Python/FastAPI ou Node/Fastify) + migrações SQL
└── docker-compose.yml   # Ambiente local espelhando produção
```

---

## 3. Infraestrutura e Deploy

**Decisão:** **VPS de baixo custo (ex.: Hetzner CX22)** com Docker Compose e reverse proxy.

- **Servidor:** Hetzner CX22 (2 vCPU, 4 GB RAM, 40 GB NVMe). Custo fixo baixo (~€4–5/mês) e capacidade de sobra para poucos usuários.
- **Reverse Proxy & SSL:** **Caddy** (TLS automático via Let's Encrypt) roteando `api.seudominio.com` e `app.seudominio.com`.
- **Backend API:** Container único (FastAPI ou Fastify) com validação estrita e logs estruturados.
- **Banco de Dados:** **PostgreSQL 16/17** em container com volume persistente.
  - **Backups:** Rotina diária de `pg_dump` comprimido enviado para object storage de baixo custo (Cloudflare R2 ou Backblaze B2).
- **Web:** Build estático servido diretamente pelo Caddy.
- **Distribuição Android:** Build via EAS Build (Expo free tier) ou Gradle local, distribuído por APK direto ou Google Play Internal Testing.

*(Alternativa gerenciada sem administrar VPS: Railway/Fly.io para API + Postgres e Cloudflare Pages para o frontend Web.)*

---

## 4. Estratégia Offline e Sincronização

Como o cenário principal é **online com quedas ocasionais na academia** e sem edição colaborativa simultânea:

- **Persistência local no mobile:** SQLite (`expo-sqlite`) ou cache persistente com fila de mutações (`outbox`).
- **Identificação idempotente:** Cada série registrada recebe um `client_id` (`UUID v4`) gerado no dispositivo, além de `performed_at` e `updated_at`.
- **Fluxo de sync:**
  1. Com conexão, o app envia imediatamente para o backend (`POST /workouts/sync`).
  2. Sem conexão, grava na fila local e dispara o envio automaticamente quando a rede retornar.
  3. O endpoint de sync usa `client_id` como chave única para evitar duplicação em retries.
- **Resolução de conflito:** *Last-Write-Wins* baseado em `updated_at`.

---

## 5. Modelo de Dados e Regras de Negócio

### Regras principais
- **Fórmula de volume:** `volume = weight_kg * reps`.
- **Anotações:** Campo textual opcional por série (ou sessão), limitado inicialmente a **250–300 caracteres** (ex.: `CHECK (char_length(notes) <= 300)`).
- **Fuso horário:** Agregações semanais devem respeitar o timezone do usuário (ex.: `America/Sao_Paulo`) para evitar que treinos realizados no domingo à noite caiam na semana ISO errada em UTC.

### Query base de agregação semanal (PostgreSQL)

```sql
WITH weekly_volume AS (
  SELECT
    user_id,
    muscle_group,
    date_trunc('week', performed_at AT TIME ZONE 'America/Sao_Paulo')::date AS week_start,
    SUM(weight_kg * reps) AS total_volume,
    COUNT(*) AS total_sets
  FROM workout_sets
  WHERE user_id = :user_id
  GROUP BY 1, 2, 3
)
SELECT
  muscle_group,
  week_start,
  total_volume,
  LAG(total_volume) OVER (PARTITION BY muscle_group ORDER BY week_start) AS prev_week_volume,
  total_volume - LAG(total_volume) OVER (PARTITION BY muscle_group ORDER BY week_start) AS volume_delta
FROM weekly_volume
ORDER BY week_start DESC, muscle_group;
```

### Esboço das tabelas principais
- `users`: dados básicos e fuso horário padrão (detalhes de credencial/OAuth a definir).
- `exercises`: catálogo global pré-cadastrado (`id`, `name`, `muscle_group`, `is_active`).
- `workout_sets`: registros de séries (`id`, `client_id` UNIQUE, `user_id`, `exercise_id`, `weight_kg`, `reps`, `notes`, `performed_at`, `updated_at`, `deleted_at` para soft delete no sync).

---

## 6. Pontos em Aberto para Próximas Iterações

1. **Autenticação:** Escolher entre e-mail/senha + JWT, Magic Link ou Google OAuth.
2. **Limite exato de anotações:** Fechar entre 200, 300 ou 350 caracteres e decidir se a anotação é por **série**, por **exercício** ou por **sessão de treino**.
3. **Stack do Backend:** Confirmar se prefere **Python (FastAPI)** ou **Node/TypeScript (Fastify)** para o serviço de API.
4. **Critério de alerta de queda:** Definir se qualquer delta negativo (`< 0`) gera destaque na UI ou apenas quedas acima de um limiar (ex.: `-10%`).
5. **Versionamento/exclusão offline:** Confirmar se exclusões no app usam *soft delete* (`deleted_at`) para propagar corretamente entre mobile e web.