# Handoff — Slice 007 — Deload + tendência + lista "Atenção"

> **Rascunho.** QA aprovado com ressalvas em 2 rodadas e CI passando no PR. Falta a verificação do dono no Android.

- **Concluído em:** —
- **Commits/PR:** branch `slice/007-deload-tendencia-atencao`, [PR #11](https://github.com/mpinheiro19/gym-vol-tracker/pull/11)

## Entregue

**Parte A: troca de conta (ADR-0020)**
- Cada login cria uma sessão com cliente de API e tokens próprios (`src/session/sessionManager.ts`). O fim da sessão aborta as requisições e descarta respostas atrasadas.
- O motor de sync para quando a sessão termina, e cada gravação de séries confere o dono do aparelho na própria transação (`ownedDriver`, `src/local/owner.ts`).
- Num aparelho com dados de outro usuário, "Hoje", "Registrar série" e "Editar série" mostram um aviso e não deixam mudar séries.
- Migration local v4: apaga as séries já sincronizadas e o cursor, para baixar tudo de novo. As pendentes e as com erro ficam.

**Parte B: tendência, "Atenção" e deload (ADR-0019)**
- `GET /metrics/week` ganhou `trend` em cada músculo e exercício, `attention` e `is_deload` nas duas semanas.
- `GET /deload-weeks` (semana corrente e as 12 anteriores), `PUT` e `DELETE /deload-weeks/{week_start}` (`204`, idempotentes; `422` com `not_a_monday` ou `week_in_future`).
- `trend_threshold_percent` no perfil (migration 0005).
- App: "Semana" com "Atenção" no topo, status em texto e "Deload" no título da coluna; tela "Semanas de deload"; campo "Limiar de tendência (%)" no "Perfil".

## Critérios de aceite

**API** (automatizados)
- [x] Exemplos, semana corrente, métrica certa, séries não válidas, recálculo, fronteiras e "Atenção": `backend/tests/test_trend.py` e `test_metrics_trend.py`
- [x] Marcar e desmarcar, validação e acesso: `test_deload_weeks.py`, `test_route_protection.py`
- [x] Números preservados e isolamento entre usuários: `test_metrics_trend.py`
- [x] Limiar: `test_profile.py`, `test_migrations.py` (usuário existente recebe 5) e `test_metrics_trend.py`
- [x] Conferido também com HTTP real num banco descartável: −25% com 4, 4, 3 e 3 séries; −12,5% com a última semana marcada; volta a −25% ao desmarcar; `422` para terça-feira, semana futura e limiar 21; `401` sem token

**App: tendência e deload** (dono, roteiro abaixo)
- [ ] Status em "Semana", "Atenção", deload, limiar e offline: pendentes do dono. Os textos e a ordem têm testes em `weekView.test.ts`, `deloadWeeks.test.ts` e `profileForm.test.ts`
- [x] Atualização do app com a cópia antiga de "Semana": `db/__tests__` (migration v4)

**App: troca de conta**
- [x] Download, retomada, envio, respostas atrasadas, aparelho sem séries e mesmo usuário: `sync/__tests__/accountSwitch.test.ts`, `session/__tests__/sessionManager.test.ts`, `local/__tests__/owner.test.ts`
- [ ] Registro no aparelho de outro usuário (D7) e limpeza (D8): pendentes do dono

**Prova de que os testes pegam o defeito:** o `accountSwitch.test.ts`, rodado contra o código anterior ao slice (`5741b3e`, com um adaptador que reproduzia a ligação antiga), teve 6 falhas em 8. Os 2 que passaram são de regressão: o mesmo usuário entrando de novo e a renovação de token do mesmo usuário.

## Desvios do plano

- `metrics/deloadWeeks.ts` lê a lista de novo depois de uma falha ao marcar. Se a API gravou e só a resposta se perdeu, a tela mostra a marcação salva em vez de um erro falso.
- O texto do alerta sem séries diz "fora de deload" (muda o P5): a janela pula essas semanas, que podem ter séries.
- O teste da migration v4 precisou de um commit de correção (`d66885e`): a primeira versão dependia da ordem das linhas no SQLite.

## Roteiro de verificação do dono (Android físico, Expo Go)

**Antes de atualizar:** com a versão atual do app e a API parada, registre 1 série, que fica pendente. **Depois:** `make migrate`, reinicie o `make api` e só então o `make mobile`.

Para lançar séries em semanas passadas, registre e mude a data em "Editar série". Use três exercícios nunca registrados.

1. **Limpeza:** abra o app → a série pendente continua. Com rede, "Hoje" e o histórico voltam completos.
2. **Status:** exercício A com `40 × 10` há duas semanas e `43 × 10` na semana passada → "Progredindo +7,5%". Exercício B com `40 × 10` e `36 × 10` → "Regredindo −10%" e em "Atenção", com as médias. Exercício C só na semana passada → "Dados insuficientes".
3. **Atenção com músculo:** se nenhum músculo estiver regredindo, lance mais séries de um músculo há duas semanas até ele aparecer.
4. **Limiar:** "Perfil" → 10 → "Semana" → A fica "Estável +7,5%", e B continua regredindo. Tente 4 → erro no campo e nada salvo. Volte a 5.
5. **Deload:** "Semana" → "Deloads" → marque a semana passada → a coluna mostra "Deload" com os mesmos números, e A e B mudam para "Dados insuficientes". Desmarque → tudo volta.
6. **Offline:** modo avião, feche e reabra → "Semana" com status, "Atenção" e a data da atualização. Com "Deloads" aberta antes de cortar a rede, tente marcar → erro, e a marcação não muda.
7. **Outro usuário:** `make create-user` com um segundo e-mail. Saia e entre como ele → aviso; não dá para registrar, repetir, editar, excluir nem descartar, com e sem rede, inclusive depois de reabrir o app. Volte ao primeiro usuário → tudo funciona, e nenhuma série mudou.
8. **Regressão:** registre, repita, edite e exclua; "Sair" e entre com o mesmo usuário → o sync termina sozinho.
9. **Leitura:** "Semana" dá para ler sem cortes, e os títulos das colunas continuam visíveis ao rolar.

Se o Expo Go precisar da rede para servir o bundle, pare a API em vez de usar o modo avião.

## Dívidas técnicas criadas

- Uma resposta lenta ao salvar o limiar, o peso ou um deload pode deixar a tela antiga até o próximo foco (B7 e B8 do QA).
- Falta um teste para o encerramento do cliente quando a sessão expira (A6 do QA).
- "Sair" com o access token expirado deixa um refresh token válido no servidor (já existia; achado A4 do QA).
- O `eslint` direto acusa `set-state-in-effect` também em `deloads.tsx` e `SyncProvider.tsx` (acrescentado à dívida do slice 003).
- Limitação aceita (ADR-0020): se o secure store falhar ao apagar, a sessão pode voltar na próxima abertura.
- Resolvidas: a troca de conta no download do histórico (slice 004) e o teste do observador da "Semana" (slice 006).

## Para o próximo slice

- **Antes do 008:** o SPIKE-02 (app 100% local) decide se as métricas continuam no backend. O que está abaixo vale se continuarem.
- **008 (gráficos):** a janela, as semanas e a classificação estão em `gymvol.metrics` (`weeks.py`, `trend.py`, `service.py`). A tendência considera só as últimas 4 semanas válidas, e o gráfico de 12 semanas precisa de uma rota própria. Os deloads estão em `deload_weeks`.
- Código novo do app chama a API com o `client` de `useSession()` e grava séries com o `userDb` de `useSync()`, nunca com `useDatabase()` (ADR-0020).
- Uma tabela local nova com dados do usuário precisa de `userDb` ou de uma chave por usuário.
- Ao mudar o formato do `/metrics/week`, lembre que o aparelho guarda a última resposta em `week_metrics`: apague a cópia numa migration local.

## Checklist do DoD (ADR-0012 + ADR-0013)

- [x] QA aprovado, sem bloqueantes abertos ([qa.md](qa.md))
- [ ] Critérios de aceite verificados
- [x] Testes e lint passando (local + CI, com Node 24, em `f444c44`)
- [ ] `specs/STATUS.md` atualizado
- [x] `README.md` atualizado
- [x] ADRs novos para decisões de arquitetura (0019 e 0020)
- [x] PRD atualizado (v1.11)
