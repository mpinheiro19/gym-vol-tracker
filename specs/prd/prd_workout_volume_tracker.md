# PRD — Workout Volume Tracker

**Status:** Finalizado — discovery de produto (v1.11)
**Data:** 20/12/2026
**Substitui:** [`draft_de_produto_e_arquitetura_workout_volume_tracker.md`](draft_de_produto_e_arquitetura_workout_volume_tracker.md) (v0.1)
**Escopo deste documento:** produto, regras de negócio, MVP, roadmap e backlog das Fases 0 e 1. As decisões técnicas estão em [`specs/adr/`](../adr/README.md) (seção 11). Infraestrutura e cloud serão decididas na atividade técnica **SPIKE-01**.

**Legenda:** `[Premissa]` = assumido para avançar, validar depois · `[Em aberto]` = precisa de decisão.

---

## 0. Resumo do discovery

### Entendimento
- App pessoal para registrar séries de musculação no celular (Android) e acompanhar a evolução do volume de treino.
- O valor central é **progressive overload**: mostrar onde o treino está progredindo, estável ou regredindo em volume, por **músculo** e por **exercício**, com métricas da literatura de hipertrofia.
- Usuário único no MVP (o próprio dono do produto).

### Decisões tomadas no discovery (20/12/2026)

| Tema | Decisão | Origem |
|---|---|---|
| Usuários do MVP | Só o dono (1 usuário) | Entrevista |
| Métricas de progresso | **Séries semanais por músculo** (dose de volume) + **tonelagem semanal** (kg × reps) por exercício e por músculo | Entrevista |
| Exercícios compostos | **Atribuição fracionada:** músculo primário = 1,0 série; secundário = 0,5 | Entrevista (antes era roadmap no draft) |
| Sinal de progresso | **Tendência das últimas 4 semanas completas** (2 + 2), com **semanas de deload** marcadas e fora do cálculo | Entrevista (substitui o "semana vs semana anterior" do draft) |
| Linguagem do backend | Python | Entrevista anterior |
| Infra e cloud | Adiada para a atividade técnica SPIKE-01 | Revisão (20/12/2026) |
| Convenção de carga | Halteres e unilaterais: peso de 1 lado. Peso corporal: registra a sobrecarga (0, positiva ou negativa para assistido); carga total = 100% do BW + sobrecarga | Revisão ([ADR-0002](../adr/0002-convencao-de-carga.md)) |
| Grupos musculares | 13 grupos; deltoide dividido em anterior + lateral (push) e posterior (pull); adutores como grupo próprio | Revisão ([ADR-0001](../adr/0001-grupos-musculares-e-atribuicao-fracionada.md)) |
| Perfil do usuário | Nome, peso, altura e data de nascimento; o peso do perfil alimenta a carga dos exercícios de peso corporal | Revisão ([ADR-0003](../adr/0003-perfil-do-usuario-e-peso-corporal.md)) |
| Demais decisões técnicas | ADRs 0007–0011 aceitos pelo dono | Revisão |
| Design, UI e UX | Fase 1: UI funcional, focada em provar valor e usabilidade (H1), sem polimento visual. Fase 2: **overhaul completo de design, UI e UX**, junto com o dashboard web, conduzido pelo próprio dono, com Figma recomendado (opcional) | Revisão (20/12/2026) |

### Mapa de lacunas

| Item | Status |
|---|---|
| Problema e proposta de valor | Claro |
| Usuários / personas | Claro (usuário único) |
| Funcionalidades de registro e sync | Claro |
| Regras de métrica | Claro nos conceitos; a janela de tendência é `[Premissa]`, a validar com o uso |
| Métricas de sucesso | Inferido (seção 8) |
| Restrições (prazo, orçamento) | Ausente: estimativas relativas; custo baixo é `[Premissa]` |
| Arquitetura | ADRs aceitos e propostos; infra no SPIKE-01 |
| Modelo de negócio | Não se aplica (uso pessoal) |

---

## 1. Visão em uma frase

Para quem treina musculação buscando hipertrofia, o Workout Volume Tracker transforma o registro de séries em um retrato semanal de **onde o volume de treino está progredindo e onde está estagnado**, para que o treino evolua de forma intencional ao longo dos meses.

## 2. Problema

- **Descrição:** progressive overload exige aumentar o estímulo aos poucos. Sem dados agregados, é difícil saber se cada músculo está recebendo mais, o mesmo ou menos volume ao longo das semanas, principalmente com exercícios compostos que treinam vários músculos.
- **Evidências na entrada:** o objetivo declarado do produto ("dar ao usuário uma ideia de onde ele está progredindo e onde não"); a necessidade de métricas semanais de tonelagem por exercício e músculo; o treino em academia com quedas de conexão.
- **Impacto de não resolver:** estagnação sem perceber, músculos negligenciados, e decisões de treino baseadas em sensação em vez de dados.

## 3. Usuários e personas

### Persona única (MVP): o praticante intermediário autodirigido
- **Contexto:** treina com regularidade, monta o próprio treino e conhece os conceitos de volume e overload. Registra as séries no celular entre uma série e outra, às vezes sem sinal. `[Premissa: nível intermediário, 3–6 treinos/semana]`
- **Objetivo:** hipertrofia com progressão de volume sustentável.
- **Dores:** planilhas e apps genéricos não agregam volume por músculo nem tratam compostos de forma fracionada; deltas semana a semana são ruidosos e alarmistas.
- **JTBD:** *Quando* termino uma semana (ou um bloco) de treinos, *quero* ver quais músculos e exercícios estão em tendência de alta, estáveis ou de queda, *para* ajustar séries e cargas do próximo bloco.
- **JTBD secundário:** *Quando* estou entre séries na academia, *quero* registrar a série em poucos toques, mesmo offline, *para* não interromper o treino.

## 4. Proposta de valor e diferenciais

- **Volume por músculo com atribuição fracionada:** supino conta 1 série para peito e 0,5 para tríceps e deltoide anterior, como na literatura.
- **Duas lentes complementares:**
  - **séries semanais por músculo**: a dose de volume para hipertrofia;
  - **tonelagem por exercício**: a progressão de carga × reps dentro do mesmo movimento.
- **Tendência, não ruído:** classifica músculos e exercícios em progredindo, estável ou regredindo com base nas últimas 4 semanas completas, ignorando deloads planejados.
- **Registro rápido e confiável offline:** a fila local garante que nenhuma série se perca.

## 5. Hipóteses a validar

| # | Hipótese | Sinal de validação | Risco |
|---|---|---|---|
| H1 | Acreditamos que o registro de séries será rápido o bastante para que eu registre praticamente todos os treinos. | ≥ 90% das sessões das primeiras 6 semanas registradas; registrar uma série repetida leva ≤ 10 s. | **Mais arriscada:** sem dados consistentes, nenhuma métrica funciona |
| H2 | Acreditamos que a classificação por tendência (séries fracionadas/semana por músculo) vai gerar ajustes concretos no treino. | Pelo menos 1 ajuste de séries motivado pelo app por bloco de 4–6 semanas, registrado em nota. | Alto |
| H3 | Acreditamos que a tendência de 2 + 2 semanas com deload excluído é mais útil que o delta semana a semana. | Nas primeiras 8 semanas, nenhum alerta de "regredindo" considerado falso pelo usuário (ex.: causado só por deload ou semana atípica). | Médio |
| H4 | Acreditamos que a tonelagem por exercício reflete bem a progressão de carga e reps no mesmo movimento. | A tendência de tonelagem concorda com a percepção de progresso em ≥ 80% dos exercícios principais. | Médio |

## 6. Escopo

### Dentro do escopo (produto, considerando todas as fases)
- Registro de séries: exercício, carga (kg), repetições, data/hora, flag de aquecimento e anotação opcional.
- Catálogo pré-cadastrado de exercícios com contribuição muscular (primário/secundário).
- Fila offline com sincronização idempotente.
- Métricas semanais por músculo e por exercício, classificação por tendência e marcação de deload.
- Dashboard no app Android; dashboard web (Fase 2).
- Overhaul de design, UI e UX do app, com design system compartilhado com a web (Fase 2).

### Fora do escopo (agora)
- **Multiusuário, cadastro aberto, compartilhamento social:** o MVP tem um usuário só.
- **Exercícios personalizados criados pelo usuário na UI:** novos exercícios entram por seed/script de admin.
- **RPE/RIR e contagem de "séries duras" por proximidade da falha:** Fase 3.
- **Faixas-alvo de volume (ex.: 10–20 séries/músculo) e e1RM:** não escolhidos como métricas do MVP; Fase 3.
- **Detecção de estagnação por exercício com sugestão automática de ajuste:** Fase 3.
- **iOS, planos/rotinas de treino prescritos, timer de descanso, integrações (Health Connect, wearables).**
- **Monetização.**
- **Identidade visual, design system e polimento visual na Fase 1:** ficam para o overhaul da Fase 2. Na Fase 1, a UI só precisa ser clara e rápida de usar.

## 7. Requisitos

### 7.1 Requisitos funcionais

**RF-A — Catálogo de exercícios**
- RF-A1: Catálogo global pré-cadastrado (seed) com nome, status ativo, `load_type` (`external` | `bodyweight`, ver [ADR-0002](../adr/0002-convencao-de-carga.md)) e uma ou mais contribuições musculares.
- RF-A2: Cada exercício tem exatamente 1 músculo **primário** (peso 1,0) e 0..n **secundários** (peso 0,5). Os pesos são fixos no MVP, mas ficam armazenados por linha para permitir ajuste futuro.
- RF-A3: Lista fixa de 13 grupos ([ADR-0001](../adr/0001-grupos-musculares-e-atribuicao-fracionada.md)): peito, costas/dorsais, deltoide anterior + lateral, deltoide posterior, bíceps, tríceps, antebraço, quadríceps, posteriores de coxa, glúteos, adutores, panturrilhas e abdômen.

**RF-B — Registro de séries (mobile)**
- RF-B1: Registrar uma série com exercício, `weight_kg` (decimal), `reps` (inteiro ≥ 1), `performed_at` (padrão: agora), `is_warmup` (padrão: falso) e `notes` opcional (≤ 300 caracteres `[Premissa]`). O significado de `weight_kg` depende do exercício:
  - **externo:** a carga, ≥ 0. Para halteres e unilaterais, é o peso de **um lado**, e as reps também são de um lado.
  - **peso corporal:** a **sobrecarga**. `0` = só o corpo; positivo = lastro; negativo = assistência, que deve ser menor que o peso corporal.
- RF-B2: "Repetir" uma série e pré-preenchimento com a última carga e reps do exercício (slice 005):
  - "Repetir" preenche o formulário de registro com o exercício, a carga, as reps e o aquecimento da série, com a nota vazia; nada é salvo antes de "Salvar" (decisão D1 do slice 005);
  - ao escolher um exercício, carga e reps vêm da **última série de trabalho** dele no aparelho, de qualquer dia; sem nenhuma, da última de aquecimento; sem nenhuma, os campos ficam vazios. O aquecimento vem desligado e a nota vazia. Séries excluídas e recusadas pela API não contam (decisão D2 do slice 005).
- RF-B3: Editar e excluir séries; a exclusão é *soft delete* (`deleted_at`) para propagar pelo sync. A edição muda carga, reps, aquecimento, nota, exercício, data e hora (slice 005).
- RF-B4: Listar as séries do dia e o histórico por exercício. A lista do dia foi entregue no slice 003, e o histórico por exercício no slice 005, no detalhe do exercício, com a carga como registrada (decisões D6 e D7 do slice 005).

**RF-C — Sincronização offline**
- RF-C1: Toda série recebe um `client_id` (UUID v4) gerado no dispositivo.
- RF-C2: Online, o envio é imediato. Offline, a série vai para uma fila local (outbox) e é reenviada automaticamente quando a rede volta.
- RF-C3: `POST /sets/sync` é idempotente por `client_id`. Conflitos são resolvidos por Last-Write-Wins usando `updated_at`.
- RF-C4: Indicador visível de séries pendentes de sincronização.

**RF-D — Motor de métricas (backend)**
- RF-D1: **Semana** = semana ISO (segunda a domingo) no fuso do usuário (`users.timezone`, padrão `America/Sao_Paulo`).
- RF-D2: **Séries semanais por músculo** = Σ peso de contribuição de cada série válida.
- RF-D3: **Tonelagem semanal:**
  - por exercício = Σ `carga efetiva × reps`;
  - por músculo = Σ `carga efetiva × reps × peso de contribuição`;
  - **carga efetiva** = `weight_kg` para exercícios externos, e `max(peso corporal do perfil + weight_kg, 0)` para exercícios de peso corporal.
- RF-D4: **Série válida** = `is_warmup = false` e `deleted_at IS NULL`.
- RF-D5: **Classificação de tendência** por músculo (sobre séries fracionadas) e por exercício (sobre tonelagem):
  - **Janela:** as últimas 4 semanas **completas** e **não-deload**, a partir da primeira série válida do músculo ou exercício; a semana corrente não entra. Depois do início, uma semana sem séries vale zero.
  - **Dados mínimos:** com menos de 2 semanas da janela com séries, o status é "dados insuficientes".
  - **Cálculo:** compara a média das semanas mais recentes com a das anteriores: 2 com 2, 2 com 1 (3 semanas na janela) ou 1 com 1 (2 semanas). Variação ≥ +limiar = progredindo; ≤ −limiar = regredindo; entre esses valores = estável.
  - **Limiar:** ±5% por padrão, editável no perfil de 5 a 20% (número inteiro), o mesmo para músculos e exercícios. Detalhes no [ADR-0019](../adr/0019-tendencia-com-janela-curta-e-limiar-por-usuario.md). `[Premissa: janela a validar no Marco B; alternativa a avaliar é a inclinação de regressão linear]`
- RF-D6: **Deload:** o usuário marca uma semana ISO como deload. Ela continua visível nos gráficos, mas destacada e excluída da janela de tendência. No app, dá para marcar a semana corrente e as 12 anteriores, com rede.
- RF-D7: As regras de métrica ficam **só no backend**. Os clientes exibem os resultados e não recalculam. Isso evita divergência entre mobile e web.

**RF-E — Visualização de progresso**
- RF-E1: Visão "Semana": por músculo, séries fracionadas e tonelagem da semana corrente e da anterior, com status de tendência.
  - Sempre os 13 músculos, na ordem do ADR-0001, com zero nos não treinados; abaixo, uma seção com os exercícios que têm série válida em pelo menos uma das duas semanas (número de séries válidas e tonelagem). As semanas ficam lado a lado, sem variação nem seta, com a corrente marcada como "em andamento". Cada linha mostra o status de tendência em texto, com a variação, e a coluna de uma semana de deload é identificada.
- RF-E2: Visão "Músculo": gráfico de séries/semana e tonelagem/semana nas últimas 12+ semanas, com deloads destacados.
- RF-E3: Visão "Exercício": tonelagem/semana e melhor série (carga × reps) ao longo do tempo, com status de tendência.
- RF-E4: Lista "Atenção", no topo da visão "Semana", com músculos e exercícios em "regredindo", da maior queda para a menor, com a variação e as duas médias.
- RF-E5 (Fase 2): Dashboard web com as mesmas visões e histórico completo.

**RF-G — Design e experiência (Fase 2)**
- RF-G1: Identidade visual e design system (tokens de cor, tipografia e espaçamento; componentes base), usados pelo app e pela web.
- RF-G2: Redesign dos fluxos do app (registro, Semana, Músculo, Exercício, Atenção, Perfil) a partir dos atritos observados no uso real da Fase 1.
- RF-G3: O redesign não pode piorar o registro: os limites de H1 (≤ 3 toques e ≤ 10 s para repetir uma série) valem como critério de regressão.
- RF-G4: Acessibilidade básica no app e na web: contraste legível, áreas de toque adequadas e status de tendência que não dependem só de cor. `[Premissa: o alvo é WCAG 2.1 AA onde couber]`

**RF-F — Perfil do usuário** ([ADR-0003](../adr/0003-perfil-do-usuario-e-peso-corporal.md))
- RF-F1: O perfil tem nome, peso (kg, obrigatório), altura (cm), data de nascimento, fuso horário (padrão `America/Sao_Paulo`) e limiar de tendência (5 a 20%, padrão 5).
- RF-F2: O perfil é editável no app. Ao mudar o peso, a tonelagem histórica dos exercícios de peso corporal é recalculada com o peso novo. Isso mantém a comparação entre semanas consistente.
- RF-F3 (futuro): medidas corporais com histórico, como bioimpedância e % de gordura.

### 7.2 Requisitos não funcionais
- **Usabilidade:**
  - repetir uma série em ≤ 3 toques e ≤ 10 s (H1);
  - na Fase 1, a UI usa componentes padrão com estilo mínimo. O critério é a usabilidade (H1), não a estética;
  - atritos de uso observados na Fase 1 são anotados no [parking lot](../parking-lot/README.md) e alimentam o overhaul da Fase 2.
- **Confiabilidade:**
  - nenhuma série registrada pode se perder: a outbox é persistida em disco e sobrevive a fechar o app;
  - o sync é idempotente.
- **Correção:**
  - as agregações respeitam o fuso do usuário (um treino de domingo às 23h em `America/Sao_Paulo` fica na semana certa);
  - as métricas têm testes automatizados com casos de fronteira de semana, deload e soft delete.
- **Dados:**
  - backup diário do banco fora do servidor;
  - um restore testado pelo menos uma vez antes de considerar o MVP pronto.
- **Segurança:** HTTPS ponta a ponta e API autenticada, mesmo com um usuário só. (ver [ADR-0014](../adr/0014-autenticacao-e-rotas-publicas.md), que substitui o ADR-0011)
- **Custo:** infra de baixo custo, compatível com uso pessoal. `[Premissa: até algumas dezenas de reais/mês]`

## 8. Métricas de sucesso

| Tipo | Métrica | Meta |
|---|---|---|
| **Norte** | % de grupos musculares treinados com tendência **progredindo ou estável** na classificação vigente (RF-D5) | `[Em aberto]` (medir baseline nas primeiras 6 semanas) |
| Apoio | Aderência de registro: sessões registradas / sessões realizadas | ≥ 90% (H1) |
| Apoio | Tempo para registrar uma série repetida | ≤ 10 s (H1) |
| Apoio | Ajustes de treino motivados pelo app por bloco | ≥ 1 por bloco (H2) |
| Apoio | Séries perdidas ou duplicadas no sync | 0 |

> Nota: "estável" conta como sucesso de propósito. O volume não deve crescer para sempre. Ficar estável num patamar alto é um resultado legítimo, e deloads fazem parte do processo.

## 9. Riscos e dependências

| Risco | Prob. | Impacto | Mitigação |
|---|---|---|---|
| Registro lento ou chato demais e o usuário para de registrar (H1) | Média | Alto | Fazer o fluxo de registro primeiro; "repetir série"; pré-preenchimento; medir o tempo real |
| A métrica incentiva aumentar volume para sempre (excesso de treino) | Média | Médio | "Estável" conta como sucesso; deload explícito; faixas-alvo na Fase 3 |
| Tonelagem distorcida em exercícios com peso corporal ou unilaterais | Média | Baixo | Convenção fixa ([ADR-0002](../adr/0002-convencao-de-carga.md)); comparação sempre dentro do mesmo exercício; séries por músculo (que não dependem de carga) são a métrica principal |
| Pesos de contribuição (1,0/0,5) simplificam demais a biomecânica | Média | Baixo | Pesos guardados por linha, ajustáveis sem migração de esquema |
| Classificação de tendência ruidosa com poucos dados | Média | Médio | Limiar configurável no perfil; o dono aceita a oscilação até completar 4 semanas; validar H3 |
| Bugs de sync (duplicação, LWW com relógio do celular errado) | Média | Alto | Idempotência por `client_id`; testes de integração do sync; `updated_at` do cliente + `server_updated_at` (atribuído pelo servidor) para auditoria |
| Perda de dados no servidor | Baixa | Alto | Backup diário externo e restore testado |
| Escopo de arquitetura grande demais para um dev só (monorepo + 2 frontends + infra) | Alta | Médio | Web adiada para a Fase 2; Fase 0 com decisões enxutas |
| UI crua da Fase 1 desmotiva o uso diário | Baixa | Médio | Usabilidade do registro é Must; o overhaul vem logo depois do marco A |
| O overhaul da Fase 2 piora a velocidade de registro | Média | Alto | Limites de H1 como critério de regressão (RF-G3); redesign guiado pelos atritos anotados na Fase 1 |
| Overhaul e web juntos tornam a Fase 2 grande demais | Média | Médio | Design system antes da web, para a web já nascer nele; T5 e T9 decididas juntas; o dono conduz sozinho, então o redesign se limita aos fluxos que já existem, sem telas novas |

**Dependências:** contas na loja e no build (EAS ou build local) para distribuir o APK; um provedor de hospedagem (SPIKE-01); seed inicial do catálogo.

## 10. Modelo de dados e regras (referência)

Esboço lógico. Nomes em inglês, porque viram código.

- `users`: `id`, `email`, `password_hash`, `name`, `weight_kg`, `height_cm`, `birth_date`, `timezone` (padrão `America/Sao_Paulo`), `trend_threshold_percent` (inteiro de 5 a 20, padrão 5). Ter `user_id` desde já em todas as tabelas de dados do usuário (ex.: `workout_sets`, `deload_weeks`) mantém aberta a porta para multiusuário. O catálogo (`muscle_groups`, `exercises`, `exercise_muscles`) é global (RF-A1) e não tem `user_id`.
- `muscle_groups`: `id`, `slug`, `name` (13 grupos, ADR-0001).
- `exercises`: `id`, `slug` (chave estável e imutável do seed, ADR-0017), `name`, `load_type` (`external` | `bodyweight`), `is_active`.
- `exercise_muscles`: `exercise_id`, `muscle_group_id`, `role` (`primary` | `secondary`), `contribution` (`1.0` | `0.5`). Exatamente 1 `primary` por exercício.
- `workout_sets`: `id`, `client_id` UNIQUE, `user_id`, `exercise_id` (FK `ON DELETE RESTRICT`), `weight_kg`, `reps` (`CHECK (reps >= 1)`), `is_warmup`, `notes` (`CHECK (char_length(notes) <= 300)`), `performed_at`, `updated_at` (relógio do aparelho), `deleted_at`, `server_updated_at` (relógio do servidor, ADR-0006).
- `deload_weeks`: `user_id`, `week_start` (data da segunda-feira ISO), PK composta.

### Agregação semanal por músculo (PostgreSQL, referência)

> Consulta ilustrativa. A implementação (slice 006, `gymvol/metrics/service.py`) calcula os limites das semanas no Python e os passa como parâmetros, porque o PostgreSQL pode não conhecer alguns fusos que o perfil aceita (ex.: `America/Buenos_Aires`), e o `AT TIME ZONE` abaixo falharia com eles.

```sql
WITH valid_sets AS (
  SELECT
    s.exercise_id,
    s.reps,
    date_trunc('week', s.performed_at AT TIME ZONE u.timezone)::date AS week_start,
    CASE e.load_type
      WHEN 'bodyweight' THEN GREATEST(u.weight_kg + s.weight_kg, 0)
      ELSE s.weight_kg
    END AS effective_load_kg
  FROM workout_sets s
  JOIN users u     ON u.id = s.user_id
  JOIN exercises e ON e.id = s.exercise_id
  WHERE s.user_id = :user_id
    AND s.deleted_at IS NULL
    AND NOT s.is_warmup
)
SELECT
  em.muscle_group_id,
  vs.week_start,
  SUM(em.contribution)                                  AS fractional_sets,
  SUM(vs.effective_load_kg * vs.reps * em.contribution) AS tonnage
FROM valid_sets vs
JOIN exercise_muscles em ON em.exercise_id = vs.exercise_id
GROUP BY 1, 2
ORDER BY vs.week_start DESC, em.muscle_group_id;
```

A classificação de tendência (RF-D5) roda em cima desse resultado, com as semanas de `deload_weeks` excluídas da janela.

### Mudanças em relação ao draft v0.1
- O volume deixou de ser só tonelagem: **séries fracionadas por músculo** passaram a ser a métrica principal de dose, e a tonelagem fica como lente complementar.
- A atribuição fracionada saiu do roadmap e entrou no MVP (tabela `exercise_muscles`).
- O sinal semana vs semana anterior virou **tendência de 2 + 2 semanas com deload**.
- Correções na query do draft:
  - ela agrupava por `muscle_group`, que não existe em `workout_sets`;
  - não filtrava `deleted_at` nem aquecimento;
  - usava um fuso fixo no SQL.
- O soft delete foi confirmado (ponto em aberto 5 do draft).
- Por ser usuário único, a autenticação passa a ser mínima (ponto em aberto 1 do draft, ver 11).

## 11. Decisões técnicas em aberto (Fase 0)

Índice completo em [`specs/adr/README.md`](../adr/README.md). Um ADR com status **Proposto** é recomendação e precisa do aceite do dono antes do código que depende dele.

| # | Decisão | Onde | Status |
|---|---|---|---|
| T1 | Infra / cloud | **SPIKE-01** (seção 14) | Em aberto, por decisão do dono |
| T2 | Stack do backend (FastAPI, SQLAlchemy, Alembic, uv) | [ADR-0008](../adr/0008-stack-do-backend.md) | Aceito |
| T3 | Contrato via OpenAPI e cliente TS gerado | [ADR-0009](../adr/0009-contrato-openapi-e-cliente-gerado.md) | Aceito |
| T4 | Estrutura do repo (monorepo) | [ADR-0007](../adr/0007-estrutura-do-repositorio.md) | Aceito |
| T5 | Stack da web | Início da Fase 2 | Em aberto |
| T9 | Design system e biblioteca de UI compartilhados por app e web | Início da Fase 2, junto com T5 | Em aberto |
| T6 | Armazenamento local no mobile (expo-sqlite) | [ADR-0010](../adr/0010-armazenamento-local-no-mobile.md) | Aceito |
| T7 | Autenticação para usuário único | [ADR-0014](../adr/0014-autenticacao-e-rotas-publicas.md) (substitui o [ADR-0011](../adr/0011-autenticacao-usuario-unico.md)) | Aceito |
| T8 | Convenção de carga | [ADR-0002](../adr/0002-convencao-de-carga.md) | Aceito |
| — | Grupos musculares e atribuição fracionada | [ADR-0001](../adr/0001-grupos-musculares-e-atribuicao-fracionada.md) | Aceito |
| — | Perfil do usuário e peso corporal | [ADR-0003](../adr/0003-perfil-do-usuario-e-peso-corporal.md) | Aceito |
| — | Métricas calculadas só no backend | [ADR-0004](../adr/0004-metricas-de-volume-calculadas-no-backend.md) | Aceito |
| — | Tendência e deload | [ADR-0019](../adr/0019-tendencia-com-janela-curta-e-limiar-por-usuario.md) (substitui o [ADR-0005](../adr/0005-classificacao-de-tendencia-e-deload.md)) | Aceito |
| — | Sincronização offline | [ADR-0006](../adr/0006-sincronizacao-offline.md), complementado pelo [ADR-0020](../adr/0020-requisicoes-e-gravacoes-pertencem-a-sessao.md) | Aceito |

---

## 12. Priorização (MoSCoW) e MVP

Método: **MoSCoW**. Não há dados de alcance e esforço para usar RICE.

| Capacidade | Prioridade | Justificativa |
|---|---|---|
| Registro rápido de séries + repetir/pré-preencher | **Must** | Testa H1, a hipótese mais arriscada. Sem dados, não há produto |
| Flag de aquecimento | **Must** | Sem ela, aquecimentos inflam séries e tonelagem e distorcem a métrica principal |
| Catálogo com contribuição fracionada | **Must** | É a base da métrica de séries por músculo escolhida |
| Fila offline + sync idempotente | **Must** | O treino acontece com conexão instável. Perder séries quebra a confiança |
| Séries fracionadas/semana por músculo + tonelagem | **Must** | São as métricas de valor escolhidas |
| Tendência de 2 + 2 semanas + marcação de deload | **Must** | É o sinal de progresso escolhido (H2, H3) |
| Visões Semana / Músculo / Exercício no app | **Must** | É onde o valor aparece para o usuário |
| Backup diário + restore testado | **Must** | Dados pessoais de meses não podem se perder |
| Edição/exclusão de séries | **Must** | Erros de digitação são inevitáveis e corrompem as métricas |
| Dashboard web | **Should** | É útil para análise longa, mas o celular basta para validar H1–H3 |
| Overhaul de design, UI e UX (identidade visual, design system, redesign dos fluxos) | **Should** (Fase 2) | Polir antes de validar H1 seria otimizar o que talvez mude. O overhaul usa os atritos reais da Fase 1 |
| Melhor série por exercício (gráfico) | **Should** | É um complemento barato à tonelagem por exercício |
| Exportar dados (CSV) | **Could** | Dá portabilidade e segurança extra |
| Faixas-alvo de volume, e1RM, RIR/séries duras | **Won't (agora)** | Não foram escolhidos para o MVP. Ficam na Fase 3 |
| Exercícios personalizados na UI, multiusuário | **Won't (agora)** | Com usuário único, o admin faz seed |

**MVP = Fase 1:** app Android pessoal com registro rápido offline, métricas fracionadas por músculo, tonelagem e tendência com deload. Testa H1 (aderência) e prepara H2–H3, que exigem pelo menos 4 semanas de dados.
**Adiado de propósito:** web, overhaul de design/UI/UX, RIR, faixas-alvo, e1RM, exercícios custom, multiusuário.

## 13. Roadmap de entrega

> A implementação das fases acontece em slices verticais ([ADR-0012](../adr/0012-processo-de-desenvolvimento-por-slices.md)). O mapa de slices e o status de cada um estão em [`specs/STATUS.md`](../STATUS.md).

Estimativas **relativas** (S/M/L), para um dev solo. Não há datas porque não há data-alvo nem capacidade definidas.

| Fase | Objetivo | Entregas | Critério de saída | Dependências / riscos | Esforço |
|---|---|---|---|---|---|
| **0 — Fundação técnica** | Começar sem retrabalho, rodando localmente | Aceite dos ADRs 0007–0011; scaffold do repo; CI com lint e testes; ambiente local (docker-compose com Postgres); **SPIKE-01** (infra) em paralelo | ADRs aceitos; API e app Expo rodando localmente contra o Postgres do compose; SPIKE-01 concluído com ADR de infra | SPIKE-01 não bloqueia o scaffold, só o deploy | S |
| **1 — MVP Android pessoal** | Registrar todos os treinos sem atrito e ver tendências por músculo e exercício | Épicos E1–E6 (seção 14), com UI funcional focada em usabilidade; atritos de UX anotados no parking lot; deploy no ambiente escolhido no SPIKE-01 | Todas as histórias Must aceitas; 2 semanas de uso real sem perda de dados; restore de backup testado | Resultado do SPIKE-01; distribuição do APK; seed do catálogo | L |
| ⟶ **Marco de validação A** | Após ~6 semanas de uso: H1 validada? | | Aderência ≥ 90% e registro ≤ 10 s → seguir. Se não, iterar no fluxo de registro antes de qualquer coisa | | |
| **2 — Dashboard web e overhaul de design, UI e UX** | Análise de longo prazo em tela grande e uma experiência coesa e agradável no app e na web | (1) Overhaul, conduzido pelo dono: revisão dos atritos da Fase 1, identidade visual, design system (T9) e redesign dos fluxos do app (RF-G), com telas desenhadas antes no Figma (recomendado, opcional); (2) dashboard web (T5) construído já no design system, com gráficos de 12+ semanas e export CSV | App redesenhado e web no mesmo design system; H1 sem regressão (≤ 3 toques, ≤ 10 s); visões web equivalentes às do app; dados consistentes entre plataformas | Decisões T5 e T9; atritos anotados na Fase 1 | L |
| ⟶ **Marco de validação B** | Após 2 blocos (~8–12 semanas): H2 e H3 validadas? | | Ajustes motivados pelo app ocorreram e os alertas não foram considerados falsos → seguir. Se não, recalibrar janela e limiar (RF-D5) | | |
| **3 — Refinamento científico** | Aproximar a métrica da literatura | RIR por série e contagem de séries duras; faixas-alvo por músculo; e1RM e estagnação por exercício com sugestão; ajuste dos pesos de contribuição | Métricas novas validadas contra a percepção do usuário | Dados de pelo menos 3 meses | M/L |
| **Depois** | Abrir para amigos | Multiusuário, auth completa, exercícios personalizados na UI | `[Em aberto]` | Revisão de segurança e custo | L |

## 14. Backlog inicial — Fases 0 e 1

> **UI na Fase 1:** não há épico de design. Cada história com tela entrega uma UI funcional (componentes padrão, estilo mínimo) e é aceita pela usabilidade, não pela aparência. O overhaul de design, UI e UX é da Fase 2 (RF-G); os atritos percebidos no uso vão para o [parking lot](../parking-lot/README.md).

Prioridade: todos os itens são Must, exceto onde indicado. Estimativa: S/M/L relativa.

### Fase 0 — Atividade técnica

- **SPIKE-01 (M) — Infraestrutura e cloud.** Comparar e recomendar onde hospedar a API, o Postgres e os backups.
  - **Opções a avaliar:**
    - (a) VPS barata + Docker Compose + Caddy (proposta do draft);
    - (b) PaaS (Railway, Fly.io, Render);
    - (c) Postgres gerenciado (Neon, Supabase) + container da API em PaaS;
    - (d) hyperscaler (AWS, GCP, Azure).
  - **Critérios:**
    - custo mensal para 1 usuário;
    - esforço de operação (patches, TLS, monitoramento);
    - backup e restore prontos;
    - cold start e latência a partir do Brasil;
    - portabilidade (sair sem reescrever);
    - valor de aprendizado.
  - **Entregável:** ADR de infra com a recomendação, o custo estimado e o procedimento de backup e restore. Opcionalmente, um deploy de teste do "hello world".
  - **Critério de pronto:** ADR aceito pelo dono.

### E1 — Catálogo de exercícios com contribuição muscular
**Objetivo:** ter a base para atribuir volume fracionado.

- **US-1.1 (S):** Como usuário, quero escolher exercícios de um catálogo pré-cadastrado, para não digitar nomes e manter as métricas consistentes.
  - Dado o seed aplicado, quando abro o seletor, então vejo os exercícios ativos com busca por nome.
- **US-1.2 (S):** Como admin, quero definir o músculo primário e os secundários de cada exercício via seed, para que as séries fracionadas sejam calculadas corretamente.
  - Dado um exercício sem músculo primário, ou com mais de um, então o seed falha com erro.
  - Dado "Supino reto" com primário peito e secundários tríceps e deltoide anterior, então 1 série gera 1,0 de peito e 0,5 em cada secundário.

### E2 — Registro de séries (mobile)
**Objetivo:** registrar sem atrito entre séries (H1).

- **US-2.1 (M):** Como usuário, quero registrar uma série com carga, reps e nota opcional, para manter meu histórico.
  - Dado reps < 1, ou carga negativa, ou nota com mais de 300 caracteres, então o registro é bloqueado com mensagem.
  - Quando salvo, então a série aparece na lista do dia imediatamente, mesmo offline (o "mesmo offline" foi entregue no slice 004).
- **US-2.2 (S):** Como usuário, quero repetir a última série com um toque, para registrar séries iguais rapidamente.
  - Dado um exercício com uma série registrada, quando toco em "Repetir", então uma nova série com a mesma carga e reps é salva em ≤ 3 toques no total.
  - Detalhe (slice 005, D1): "Repetir" fica em cada série de "Hoje" e abre o formulário preenchido com ela; o usuário pode ajustar os campos antes de "Salvar", e nada é gravado sem "Salvar". Uma série igual leva 2 toques a partir de "Hoje".
- **US-2.3 (S):** Como usuário, quero marcar uma série como aquecimento, para que ela não conte nas métricas.
  - Dada uma série com `is_warmup = true`, então ela aparece no histórico mas não entra em séries nem tonelagem.
- **US-2.4 (M):** Como usuário, quero editar e excluir séries, para corrigir erros.
  - Quando excluo, então a série some da UI e é enviada ao backend com `deleted_at` preenchido; as métricas da semana são recalculadas.
  - Nota (slice 005): a exclusão e o envio com `deleted_at` foram entregues no slice 005. As métricas só existem a partir do slice 006, que verifica o recálculo (RF-D4). Uma série excluída não passa pela regra da carga na API, para que uma série cuja edição foi recusada possa ser excluída (decisão D5 do slice 005).
  - Nota (slice 006): as métricas são calculadas a cada leitura, então a exclusão já vale na leitura seguinte ao envio.
- **US-2.5 (S):** Como usuário, quero registrar exercícios de peso corporal informando só a sobrecarga, para não ter que somar meu peso à mão.
  - Dado o perfil com 80 kg e "Barra fixa" com sobrecarga `+10`, então a carga efetiva é 90 kg.
  - Com `0`, a carga efetiva é 80 kg. Com `−20` (assistido), é 60 kg.
  - Uma sobrecarga ≤ −80 é rejeitada.
  - Dada "Rosca com halteres" com `10`, então a carga efetiva é 10 kg (um lado).

### E3 — Sincronização offline
**Objetivo:** nenhuma série perdida ou duplicada.

- **US-3.1 (M):** Como usuário, quero que séries registradas offline sejam enviadas automaticamente quando a conexão voltar, para não ter que lembrar disso.
  - Dadas 5 séries registradas offline e o app fechado, quando reabro com rede, então as 5 chegam ao backend e o indicador de pendências zera.
- **US-3.2 (M):** Como usuário, quero que reenvios não dupliquem séries, para que as métricas fiquem corretas.
  - Dado o mesmo `client_id` enviado 3 vezes, então existe 1 registro no banco.
  - Dadas duas versões com `updated_at` diferente, então prevalece a mais recente.
- **US-3.3 (S):** Como usuário, quero ver quantas séries estão pendentes de sincronização, para confiar no estado dos dados.
  - "Hoje" mostra sempre o número de séries pendentes, ou "Tudo sincronizado" quando não há nenhuma; tocar no indicador dispara um sync.
  - Séries recusadas pela API aparecem à parte no indicador ("N com erro") e marcadas na lista, com a mensagem do motivo.

### E4 — Motor de métricas (backend)
**Objetivo:** calcular séries fracionadas, tonelagem e tendência corretamente.

- **US-4.1 (M):** Como usuário, quero ver as séries fracionadas e a tonelagem semanal por músculo e por exercício, para medir meu volume.
  - Dado um treino domingo às 23h30 em `America/Sao_Paulo`, então ele conta na semana ISO que termina naquele domingo.
  - Séries de aquecimento e excluídas não contam.
  - Dadas 3 séries de supino `60 × 10` na semana, então peito tem 3 séries e 1.800 kg, e tríceps tem 1,5 séries e 900 kg. Por exercício, as séries são o número de séries válidas (3), sem fração.
- **US-4.2 (S):** Como usuário, quero marcar uma semana como deload, para que ela não seja tratada como regressão.
  - Dada uma semana marcada como deload, então ela aparece destacada (na visão "Semana"; nos gráficos, com a US-5.2), fica fora da janela de tendência e mantém as séries e a tonelagem. Desmarcar desfaz.
- **US-4.3 (M):** Como usuário, quero um status de tendência (progredindo, estável, regredindo, dados insuficientes) por músculo e por exercício, para saber onde agir.
  - Dadas menos de 2 semanas da janela com séries, então o status é "dados insuficientes".
  - Dadas 4 semanas com média das 2 últimas 6% acima das 2 anteriores e limiar de 5%, então o status é "progredindo"; com −6%, "regredindo"; com +3%, "estável". Com limiar de 10%, os três são "estável".
  - A semana corrente, ainda incompleta, nunca entra no cálculo.

### E5 — Visualização de progresso (app)
**Objetivo:** mostrar o valor do produto.

- **US-5.1 (M):** Como usuário, quero uma visão da semana com cada músculo, suas séries, tonelagem e status, para ter o retrato rápido.
  - Dado que abro "Semana" a partir de "Hoje", então vejo os 13 músculos e os exercícios treinados, com séries e tonelagem da semana corrente e da anterior.
  - Sem rede, a visão mostra o último resultado da API com a data da atualização, e avisa quando há séries pendentes ou com erro no aparelho.
  - Cada músculo e exercício mostra o status de tendência em texto (US-4.3).
- **US-5.2 (M):** Como usuário, quero gráficos por músculo e por exercício nas últimas 12 semanas, com deloads destacados, para ver a evolução.
- **US-5.3 (S):** Como usuário, quero uma lista "Atenção" com o que está regredindo, para priorizar ajustes.
  - Dado pelo menos 1 músculo ou exercício em "regredindo", então ele aparece na lista com a variação percentual e as duas médias, inclusive um exercício sem séries nas duas semanas da tela.

### E6 — Fundação operacional
**Objetivo:** operar com segurança e sem perda de dados.

- **US-6.1 (S):** Como usuário, quero que a API exija autenticação, para que só eu acesse meus dados (conforme T7).
- **US-6.2 (S):** Como dono, quero backup diário do banco fora do servidor, para não perder meu histórico.
  - Dado o backup do dia anterior, quando executo o procedimento de restore em ambiente limpo, então os dados são recuperados por completo. Isso é executado pelo menos uma vez antes do fim da Fase 1.
- **US-6.3 (S):** Como dono, quero instalar o app Android a partir de um APK ou de um canal de teste interno, para usar no dia a dia.
- **US-6.4 (S):** Como usuário, quero preencher e editar meu perfil (nome, peso, altura, data de nascimento), para que a carga dos exercícios de peso corporal seja calculada.
  - O peso é obrigatório desde a criação do usuário, pela CLI; o perfil nunca fica sem peso.
  - Quando altero o peso, então as tonelagens de peso corporal de todas as semanas passam a usar o valor novo.

## 15. Plano de validação e próximos passos

### Validação
- **H1 (aderência e velocidade):**
  - medir o tempo de registro de forma instrumentada, logando o timestamp entre abrir o formulário e salvar;
  - comparar as sessões registradas com as sessões reais, num diário simples nas primeiras 6 semanas;
  - antes do app pronto, dá para fazer um teste "concierge": registrar 2 semanas numa planilha com o mesmo formato e verificar se o hábito se mantém.
- **H2 (ajustes motivados):** ao fim de cada bloco, anotar na nota da sessão qualquer mudança de séries motivada pela tela de tendência.
- **H3 (qualidade do sinal):** a cada semana, marcar os alertas que parecerem falsos. Se mais de 1 em 4 for falso, recalibrar a janela ou os limiares de RF-D5.
- **H4 (tonelagem):** comparar a tendência de tonelagem com a percepção de progresso nos 5 exercícios principais.

### Próximos passos (responsável: dono do produto)
1. ~~Revisar e aceitar os ADRs 0007–0011~~ (aceitos em 20/12/2026).
2. ~~Montar o seed inicial do catálogo: exercícios, `load_type` e contribuições nos 13 grupos~~ (61 exercícios conferidos pelo dono no slice 002, em `backend/src/gymvol/catalog/exercises.toml`).
3. Fazer o scaffold da Fase 0 (repo, CI, Postgres local, API e app "hello world") e executar o SPIKE-01 em paralelo.
4. Começar a Fase 1 por E2 + E3 (registro e sync), que testam a hipótese mais arriscada.
5. ~~Antes de implementar E4, confirmar os limiares de tendência~~ (ajustados pelo dono em 25/12/2026: ±5% configurável, janela 2 + 2, mínimo de 2; ADR-0019).
6. Durante o uso real da Fase 1, anotar no parking lot os atritos de UX percebidos. Eles são a entrada do overhaul da Fase 2.

## 16. Premissas e perguntas em aberto (consolidado)

**Premissas**
- Persona intermediária, 3–6 treinos/semana.
- Notas por série, limite de 300 caracteres.
- Tendência: janela de 4 semanas válidas (2 + 2), mínimo de 2 com séries, limiar de ±5% ajustável no perfil (ADR-0019).
- Infra de baixo custo para uso pessoal.
- Exercícios unilaterais: reps de um lado; 1 série = os dois lados (ADR-0002).

**Em aberto**
1. **T1:** infra e cloud (SPIKE-01).
2. **T5:** stack da web (início da Fase 2).
3. **T9:** design system e biblioteca de UI compartilhados por app e web (início da Fase 2, junto com T5). Ainda sem opções pré-selecionadas.
4. Meta numérica da métrica norte, a definir após o baseline de 6 semanas.
5. Se a nota pode também ser por sessão (hoje: só por série).

## 17. Histórico de revisões

| Versão | Data | Mudanças |
|---|---|---|
| v1.0 | 20/12/2026 | Discovery inicial a partir do draft v0.1 |
| v1.1 | 20/12/2026 | Convenção de carga (halteres de um lado; peso corporal com sobrecarga e assistidos); 13 grupos musculares com deltoide em 2 grupos e adutores; perfil do usuário com peso; infra movida para o SPIKE-01; ADRs 0001–0011 criados |
| v1.2 | 20/12/2026 | ADRs 0007–0011 aceitos; processo por slices (ADR-0012) e mapa de slices em `specs/STATUS.md` |
| v1.3 | 20/12/2026 | UI e UX explícitos no roadmap: Fase 1 com UI funcional focada em usabilidade; Fase 2 passa a incluir o overhaul completo de design, UI e UX (RF-G, decisão T9), conduzido pelo dono com Figma recomendado (opcional); parking lot de ideias em `specs/parking-lot/` |
| v1.4 | 20/12/2026 | US-6.4: o peso passa a ser obrigatório desde a criação do usuário pela CLI, em vez de pedido antes do primeiro registro (decisão D2 do slice 001, alinhada ao ADR-0003 e ao RF-F1); autenticação e rotas públicas no ADR-0014, que substitui o ADR-0011 |
| v1.5 | 20/12/2026 | Seção 10: `user_id` vale para as tabelas de dados do usuário; o catálogo é global e não tem `user_id` (esclarecimento, sem mudança de requisito; lacuna apontada pela spec do slice 002) |
| v1.6 | 20/12/2026 | Seção 10: `exercises` ganha o `slug`, chave estável do seed do catálogo (decisão D3 do slice 002, ADR-0017); seção 15: seed inicial do catálogo feito |
| v1.8 | 20/12/2026 | Slice 004: critério de aceite da US-3.3 (indicador de pendências, com as séries recusadas à parte; decisão D1 do slice); nota no critério da US-2.1 (o "mesmo offline" entregue no 004) |
| v1.9 | 21/12/2026 | Slice 005: RF-B2 com as regras do "Repetir" (preenche o formulário, D1) e do pré-preenchimento (D2); RF-B3 com os campos da edição; RF-B4 com o histórico por exercício entregue; detalhe no critério da US-2.2 e nota na US-2.4 sobre as métricas (slice 006) e o tombstone sem a regra da carga (D5) |
| v1.10 | 22/12/2026 | Slice 006: RF-E1 com os 13 músculos em ordem fixa, a seção de exercícios e a comparação lado a lado (D1–D3, D6); critérios de aceite da US-4.1 e da US-5.1, inclusive o comportamento offline (D5); nota na US-2.4 sobre o recálculo |
| v1.11 | 25/12/2026 | Slice 007: tendência com janela 2 + 2, mínimo de 2 semanas e limiar por usuário (RF-D5, RF-F1, US-4.3; ADR-0019 substitui o 0005); deload e "Atenção" detalhados (RF-D6, RF-E1, RF-E4, US-4.2, US-5.1, US-5.3); métrica norte pela classificação vigente; ADR-0020 sobre sessões e troca de conta |
| v1.7 | 20/12/2026 | Slice 003: seção 10 com `server_updated_at`, `reps >= 1` e a FK `RESTRICT` de `workout_sets`; seção 9 troca o `server_received_at` pelo `server_updated_at` (P8 do plan); RF-B4 dividido entre a lista do dia (003) e o histórico por exercício (005, decisão D5) |
