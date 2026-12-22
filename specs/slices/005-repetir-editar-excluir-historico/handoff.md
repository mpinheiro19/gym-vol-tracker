# Handoff — Slice 005 — Repetir série, editar e excluir + histórico por exercício

- **Concluído em:** 22/12/2026, depois de 1 rodada de QA ([qa.md](qa.md)), "aprovado com ressalvas" e sem bloqueantes
- **Commits/PR:** [#8](https://github.com/mpinheiro19/gym-vol-tracker/pull/8) (branch `claude/modest-lamport-d6lcex`), CI verde (`check` e `test`), merge na `main` em 22/12/2026

## Entregue

- **Backend, tombstone sem a regra da carga (D5):** em `gymvol/sets/service.py` (`_validate`), a regra da carga (`load_error`) só vale para itens sem `deleted_at`. Um tombstone continua passando pela existência do exercício (`unknown_exercise`), pelos tipos e limites do Pydantic, pela faixa das três datas e pelo `duplicate_client_id`. Uma versão mais nova sem `deleted_at` (restauração) passa por todas as regras. O `GET /sets/changes` devolve esse tombstone com `effective_load_kg` = 0. Sem migration e sem mudança no contrato (`packages/api-client/` intocado; a explicação fica na docstring do serviço, não na da rota; plan P9).
- **App, camada de banco:**
  - `src/db/transaction.ts` (`runTransaction`), usado pelos dois drivers: um `ROLLBACK` que falha não esconde mais o erro original (dívida do slice 004, QA rodada 2, achado 4). No `nodeDriver`, `BEGIN`/`COMMIT`/`ROLLBACK` passam pelo `failNext`.
  - Migration local v2: coluna `sets.pushed` (alguma versão da série chegou ao servidor), preenchida a partir de `server_id IS NOT NULL OR sync_state = 'synced'`, e o índice `ix_sets_exercise_performed (exercise_id, performed_at)`.
  - `pushed` é gravado pelo `markSynced` (inclusive quando uma versão mais nova continua na fila), pela leitura do servidor (`fromServer`) e pelo `keepLocal` do merge.
- **App, repositório (`src/local/sets.ts`):**
  - `editSet(driver, clientId, { exercise, input, performed_at }, now)`: nova versão da mesma série (mesmo `client_id`), `updated_at = nextVersionAt(anterior, now)`, `pending`, recusa e carga efetiva limpas, e a outbox (mesma posição) na mesma transação. Devolve `null` sem gravar se a série não existe ou foi excluída.
  - `deleteSet(driver, clientId, now)`: sempre tombstone (`deleted_at = updated_at`), com os valores atuais; a linha fica no aparelho com `deleted_at`.
  - `discardRejected`: só com `server_id IS NULL AND pushed = 0` (plan P3, O1 na opção a).
  - `lastSetForPrefill` (D2, P4): última série de trabalho, senão o último aquecimento; sem excluídas e sem recusadas.
  - `exerciseHistory` (D6, P5): sem excluídas, com pendentes e recusadas, `performed_at DESC, client_id DESC`, paginação por chave em páginas de 50.
- **App, lógica pura (`src/sets/`):** `versioning.ts` (`nextVersionAt`), `prefill.ts` (`formFromSet`, `repeatForm`, `prefillForm`, `isUntouched`, `isUnchanged`, `exerciseCopy`, `exerciseCopyOf`), `performedAt.ts` (`performedAtError`, `withDate`, `withTime`), `history.ts` (`groupByDay`, `historyDayTitle`) e `format.ts` (`formatLoggedLoad`, `formatShortDate`, `formatDate`).
- **App, telas:**
  - Componentes extraídos de "Registrar série": `src/components/ExercisePicker.tsx` e `src/components/SetFields.tsx` (com `formStyles`).
  - "Hoje": tocar numa linha abre "Editar série"; o botão "Repetir" (fora das recusadas) abre `/sets/new?repeat=<client_id>`; "Descartar" só para recusadas com `server_id` nulo e `pushed` falso.
  - "Registrar série" (`sets/new.tsx`): pré-preenchimento ao escolher o exercício, com a linha "Última: …" (só sobrescreve campos não editados); com `repeat`, abre direto no formulário com os valores da série e a dica "Valores da série das HH:MM. Ajuste o que quiser e toque em Salvar." Nada é gravado sem "Salvar" (D1, alternativa A). Atalho "Ver histórico".
  - "Editar série" (`sets/[clientId].tsx`, rota nova): todos os campos, "Trocar exercício", data e hora pelo `DateTimePickerAndroid` (data com máximo hoje e mínimo 01/01/2000; hora em 24 h), "Ver histórico", "Salvar" (sem mudança não grava; P7) e "Excluir" com confirmação. Série recusada mostra "Não enviada · <motivo>" no topo.
  - Detalhe do exercício (`exercises/[id].tsx`): `SectionList` com o cabeçalho do catálogo e o histórico por dia ("Hoje · 21/12", "Ontem · 20/12", "sex · 18/12/2026"), carga como registrada (D7), aquecimento, nota, pendente e recusada; tocar abre a edição. O carregamento e o erro do catálogo só afetam o cabeçalho.
- **Dependência nova:** `@react-native-community/datetimepicker` 9.2.1, instalada com `EXPO_OFFLINE=1 pnpm expo install` (é a versão que o `expo/bundledNativeModules.json` do SDK 58 lista). O `expo install` acrescentou o plugin no `app.json`; o Expo Go não precisa dele, mas um build nativo usa.
- **Documentos:** PRD v1.9 (RF-B2, RF-B3, RF-B4, US-2.2, US-2.4), README (seção "Repetir, editar, excluir e histórico", "Descartar", estrutura, stack), `STATUS.md`.
- **Testes:** 323 no backend (8 novos) e 210 no JS (54 novos).

## Critérios de aceite

Evidência do dev, do QA e do dono.

**API**
- [x] D5: tombstone com `−85` sobre barra fixa com `−20` (perfil 80) → `applied`, sai do `GET /sets/day`; sem `deleted_at` → `422 assistance_exceeds_body_weight`, nada gravado; `exercise_id` inexistente e datas fora da faixa → `422`. Testes em `backend/tests/test_sets_lww.py` e roteiro de API abaixo executado com `curl` pelo dev.
- [x] Testes de LWW, tombstone e pull do 004 passando; `make check-client` sem diferença.

**App**
- [x] Repetir, Repetir offline, pré-preenchimento, editar, data e hora, trocar exercício, excluir, excluir offline, editar antes do sync, corrigir recusada, edição recusada (D5), histórico e reinstalação: verificados pelo dono num Android físico com o roteiro abaixo ("Validado", 22/12/2026). A lógica por trás de cada um também está coberta pelos testes Jest listados abaixo.
- [x] Testes Jest com SQL real: transação da edição/exclusão com a outbox (`local/__tests__/edits.test.ts`), entrada na mesma posição, recusa limpa, `nextVersionAt`, `repeatForm` (D1), `lastSetForPrefill` (D2), histórico (ordem, sem excluídas, com pendentes, paginação com empate), `groupByDay`, `ROLLBACK` relançando o erro original (`db/__tests__/transaction.test.ts`), migration v2.
- [x] Merge mantém edição e exclusão locais pendentes diante de versão mais antiga do servidor (`sync/__tests__/engine.test.ts`).
- [x] Verificação do dono num Android físico: ok (22/12/2026), inclusive o seletor de data e hora no Expo Go (risco da D3).

**Qualidade**
- [x] `make lint`, `make test` e `make check-client` passando localmente, num clone limpo (QA) e no CI do PR #8.

## Roteiro de verificação

Antes: `make install` (dependência nova; reinicie o `make mobile` depois), `make db-up`, `make migrate` (sem migration nova), `make seed`, `make api` e o peso do perfil em 80 kg. "Modo avião" pode ser trocado por "parar a API" quando o Expo Go precisa da rede para servir o bundle.

**API (feito pelo dev com `curl`, 21/12/2026)**
1. Push de uma barra fixa com `−20`; depois, o mesmo `client_id` com `updated_at` 1 min maior, `deleted_at` e `−85` → `applied`. O `GET /sets/day` não a devolve, e o `GET /sets/changes` a devolve com `deleted_at` e `effective_load_kg` 0. **ok**
2. Versão mais nova sem `deleted_at` e com `−85` → `422 assistance_exceeds_body_weight`; com `−20` → `applied`, e a série volta ao dia. **ok**
3. Tombstone com `exercise_id` 999999 → `422 unknown_exercise`. **ok**

**App (dono, Android físico com Expo Go)**
1. **Seletor de data e hora:** numa série de "Hoje", tocar na linha → "Editar série" → "Data" abre o calendário, e "Hora" abre o relógio. Se não abrir, parar e avisar (a D3 volta ao dono).
2. **Repetir (US-2.2):** com uma série de supino `60 × 8` em "Hoje", tocar em "Repetir" → o formulário vem com supino, `60`, `8` e o aquecimento igual ao da linha, com nota vazia e a dica "Valores da série das …". Voltar sem salvar → nada novo em "Hoje". "Repetir" de novo, mudar para `10` e "Salvar" → `60 × 10` aparece no fim, "Pendente", e sincroniza. Sem mudar nada: "Repetir" e "Salvar" (2 toques), cronometrado em ≤ 10 s.
3. **Repetir offline:** modo avião → "Repetir" e "Salvar" → "Pendente". Desligar o modo avião → sincroniza. No `psql`: `SELECT client_id, count(*) FROM workout_sets GROUP BY 1 HAVING count(*) > 1;` vazio.
4. **Pré-preenchimento (RF-B2):** com uma rosca `12 × 10` de outro dia (registrar e mudar a data na edição, passo 6), "Registrar série" → rosca → `12` e `10`, com "Última: 12 kg × 10 · <data>". Com um aquecimento `6 × 15` registrado depois, a rosca continua vindo com `12 × 10`. Um exercício nunca registrado vem vazio. "Trocar exercício" sem ter editado → os valores do exercício novo; depois de editar a carga → a carga digitada fica.
5. **Editar:** tocar numa série → mudar carga, repetições, aquecimento e nota → "Salvar" → "Hoje" com os valores novos, "Pendente" → sincroniza. No `psql`, a mesma linha (mesmo `client_id`) com os valores novos. Numa barra fixa, a carga efetiva volta depois do sync.
6. **Editar data e hora (D3):** mudar uma série para ontem às 19h → sai de "Hoje" e aparece no histórico do exercício em "Ontem · …", às 19:00; o `performed_at` no `psql` corresponde (em UTC). Hora de agora + 1 h no dia de hoje → "A data e a hora não podem estar no futuro." bloqueia o "Salvar".
7. **Trocar o exercício:** editar uma série de supino → "Trocar exercício" → barra fixa → o campo vira "Sobrecarga (kg)" com o "±". Com `−20` → sincroniza. Editar de novo para `−85` → "Não enviada · A assistência precisa ser menor…", sem "Descartar".
8. **Edição recusada de série sincronizada (D5):** com a série do passo 7, tocar → editar para `−20` → sincroniza. Repetir o passo 7 até a recusa e, desta vez, "Excluir" → confirmar → a série some. No `psql`, `deleted_at` preenchido.
9. **Excluir (US-2.4):** numa série sincronizada, "Excluir" → "Cancelar" → nada muda. "Excluir" → confirmar → some de "Hoje" e do histórico. No `psql`, `deleted_at` na mesma linha, e o `GET /sets/day` não a devolve.
10. **Excluir offline:** modo avião → excluir uma série sincronizada → some → com rede, o `deleted_at` chega ao banco. Modo avião → registrar uma série e excluí-la → com rede, uma linha só no banco, já excluída.
11. **Editar antes do sync:** API parada → registrar uma série e editá-la duas vezes → subir a API → uma linha só, com a última versão.
12. **Corrigir uma série recusada:** offline, barra fixa com `−80` → com rede, "Não enviada", com "Descartar" (nunca chegou ao servidor). Tocar → editar para `−20` → sincroniza e o indicador volta a "Tudo sincronizado".
13. **Histórico (RF-B4):** "Exercícios" → supino → abaixo dos músculos, as séries de todos os dias, da mais recente para a mais antiga, agrupadas por dia, com horário, carga como registrada (sem "kg efetivos" na barra fixa), repetições, "Aquecimento" e nota. Pendentes e recusadas marcadas; excluídas não aparecem. Em modo avião, igual. Exercício sem séries: "Nenhuma série registrada neste exercício." Tocar numa série abre a edição. "Ver histórico" no registro e na edição abre o mesmo histórico, e voltar mantém o formulário.
14. **Exercício desativado:** com uma série de um exercício marcado `active = false` no seed (`make seed`), a edição da série → "Ver histórico" abre o histórico dele, com "Exercício desativado."
15. **Reinstalação:** depois de editar e excluir séries, limpar os dados do Expo Go e entrar → "Hoje" e o histórico com as versões editadas, sem as excluídas.
16. **Regressão do 004:** passos 1, 2, 5 e 7 do roteiro do slice 004 (no 7, o "Descartar" continua para a série que nunca chegou ao servidor).

## Desvios do plano

- **`markSynced` grava `pushed = 1` também quando a entrada continua na fila** (uma versão mais nova foi salva durante o push). O plan só citava o caso em que a entrada sai da fila; a versão enviada chegou ao servidor nos dois casos, e sem isso um "Descartar" posterior apagaria só no aparelho uma série que o servidor tem (o risco da P3).
- **`isUnchanged` em `src/sets/prefill.ts`** implementa a P7 (salvar sem mudança não grava); o plan não nomeava a função.
- **Fallback fora do Android** na edição: o componente `DateTimePicker` em modo `datetime` quando a plataforma não é Android. O MVP é só Android; é só para não quebrar outra plataforma.
- **Cabeçalho do detalhe sem o exercício no catálogo:** mostra "Exercício fora do catálogo." quando o catálogo carregou e o exercício não está nele (o plan só citava o nome da série mais recente ou "Exercício").

## Dívidas técnicas criadas

- Um tombstone recusado pela API (na prática, `updated_at_in_future` com o relógio do aparelho mais de 1 h adiantado) some de "Hoje" e do histórico, mas deixa o indicador em "1 com erro" sem tela para resolver: a entrada recusada não volta à fila, e com `pushed = 1` o "Descartar" não a apaga. Corrigir mostrando as exclusões recusadas com uma ação ("Tentar de novo" ou "Descartar"), ou tratando a exclusão de uma série recusada com `pushed = 0` como "Descartar" (QA do slice 005, rodada 1, achado 1). Também no `STATUS.md`. Resposta do dev ao achado 1 do QA: o caso depende do relógio adiantado, risco já aceito no plan ("`updated_at` anterior muito no futuro"), e a correção pede uma tela nova; fica como dívida, sem mudança de código nesta rodada.
- O `@react-native-community/datetimepicker` 9.2.1 avisa no `make mobile`: "`onChange` is deprecated. Use `onValueChange`, `onDismiss`, and `onNeutralButtonPress` instead." Trocar o `onChange` por `onValueChange` nos dois usos de `src/app/sets/[clientId].tsx` (o `DateTimePickerAndroid.open` e o fallback fora do Android). Só um aviso; o seletor funciona (relato do dono, 22/12/2026). Também no `STATUS.md`.
- Resolvida: a dívida do `ROLLBACK` do slice 004 (sai da tabela do `STATUS.md` no fechamento).

## Para o próximo slice (006 — métricas semanais)

- **Séries excluídas e aquecimentos ficam no espelho local:** tombstones com `deleted_at` e aquecimentos com `is_warmup = 1`. As métricas são só do backend (ADR-0004, RF-D4: série válida = `is_warmup = false` e `deleted_at IS NULL`); o app não deve somar nada a partir do espelho.
- **O backend agora aceita tombstones com carga inválida** para o perfil (D5). Uma métrica que leia `weight_kg` precisa filtrar `deleted_at IS NULL` antes; o `effective_load_kg` de um tombstone pode ser 0.
- **O histórico mostra a carga como registrada** e não depende da carga efetiva (D7). O cache `effective_load_kg` do aparelho só é renovado para o dia corrente (`GET /sets/day`); séries antigas podem ter o valor de um peso de perfil anterior. A tonelagem e os gráficos devem vir da API.
- **`sets.pushed`** existe no SQLite do app (migration local v2): alguma versão da série chegou ao servidor.
- **Edição muda `performed_at`:** uma série pode mudar de semana depois de sincronizada; o cálculo semanal precisa considerar o `performed_at` atual.

## Checklist do DoD (ADR-0012 + ADR-0013)

- [x] QA aprovado, sem bloqueantes abertos ([qa.md](qa.md))
- [x] Critérios de aceite verificados
- [x] Testes e lint passando (local + CI)
- [x] `specs/STATUS.md` atualizado
- [x] `README.md` atualizado
- [x] ADRs novos para decisões de arquitetura (se houver): nenhum (P10)
- [x] PRD atualizado (v1.9)
