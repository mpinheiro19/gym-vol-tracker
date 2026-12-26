# SPIKE-02: protótipo

Descartável. O resultado está em [`../spike-02-app-local.md`](../spike-02-app-local.md).

| Arquivo | O que é |
|---|---|
| `src/schema.sql` | Banco local proposto: sem outbox nem colunas de sync; perfil, deloads e catálogo viram tabelas |
| `src/zone.ts`, `src/trend.ts`, `src/metrics.ts` | Semana, séries fracionadas, tonelagem, tendência, "Atenção", deload e carga efetiva |
| `src/backup.ts` | Exportar e importar o arquivo de backup |
| `tools/export_server.py` | Migração: lê um usuário no Postgres (só leitura) e grava um arquivo de backup |
| `tools/make_cases.py` | Históricos aleatórios num Postgres descartável, com as respostas do backend |
| `tools/perf.ts` | Tempo e tamanho com 1, 5 e 10 anos |
| `tools/DeviceCheck.tsx` | Tela para o dono testar o arquivo e o fuso no aparelho |
| `test/` | Testes |

O protótipo reusa do app a interface `SqlDriver`, a fila, a transação, o `migrate` e o `foldText`. O driver daqui é o `node:sqlite`; no aparelho seria o `expo-sqlite`.

## Repetir os testes

Na raiz do repositório, com Node 24, `pnpm install`, `uv` e um Postgres no ar (`make db-up`). O `make_cases.py` cria o banco `gymvol_spike2_<pid>` no servidor do `DATABASE_URL` e o apaga no fim. Ele não toca nos outros bancos.

```bash
export CASES=$(mktemp -d)

# Cerca de 30 s. Mude --seed para outros históricos.
uv run --project backend python specs/spikes/spike-02/tools/make_cases.py --cases 400 --seed 2 --out $CASES

# Métricas e migração, cerca de 15 s
node --no-warnings --test --test-reporter=spec specs/spikes/spike-02/test/metrics.test.ts

# Backup, cerca de 10 s (não usa CASES)
node --no-warnings --test --test-reporter=spec specs/spikes/spike-02/test/backup.test.ts

# Tempo e tamanho, cerca de 20 s
node --no-warnings specs/spikes/spike-02/tools/perf.ts
```

O teste das métricas inclui três erros propositais na fronteira da semana e falha se não os notar. Outros quatro foram feitos à mão em `src/trend.ts` (limiar exclusivo, percentual arredondado, mínimo de 1 semana, divisão 1 + 2), e o teste falhou em todos.

Regras do backup na configuração atual (rode numa **cópia** do repositório, porque o comando cria `android/` e altera o `package.json`):

```bash
cd apps/mobile && npx expo prebuild --platform android --no-install
grep -o 'android:\(allowBackup\|fullBackupContent\|dataExtractionRules\)="[^"]*"' android/app/src/main/AndroidManifest.xml
```

## Teste do arquivo e do fuso

**É o que decide se a ideia segue.** Cerca de 10 min, no Expo Go, sem Android SDK. A tela `tools/DeviceCheck.tsx` não abre o banco do app. Ela compila e empacota, mas ainda não rodou num aparelho.

**Faça só depois do roteiro do slice 007:** esta cópia inclui a migration local v4, que o passo 1 daquele roteiro precisa ver acontecer.

1. Na raiz do seu repositório, crie uma cópia à parte:
   ```bash
   git fetch origin claude/upbeat-knuth-tt36ym && git worktree add --detach ../gymvol-teste origin/claude/upbeat-knuth-tt36ym
   ```
2. Prepare a cópia:
   ```bash
   cp apps/mobile/.env ../gymvol-teste/apps/mobile/.env && cd ../gymvol-teste && pnpm install && cp specs/spikes/spike-02/tools/DeviceCheck.tsx apps/mobile/src/app/index.tsx && cp specs/spikes/spike-02/src/zone.ts apps/mobile/src/deviceCheckZone.ts
   ```
3. Instale os pacotes do teste e abra o app (pare antes o `make mobile`; a API fica no ar):
   ```bash
   cd apps/mobile && pnpm expo install expo-file-system expo-sharing expo-document-picker && pnpm expo start
   ```
4. Já com a sessão aberta, a tela inicial mostra três botões:
   - **1. Criar e compartilhar:** gera 10 MB. Salve no **Google Drive**.
   - **2. Escolher e conferir:** escolha o arquivo **no Drive**, e não na memória do celular. Esperado: "PASSOU: arquivo igual".
   - **3. Conferir o fuso:** esperado "PASSOU".
5. Volte ao repositório original e apague a cópia:
   ```bash
   git worktree remove --force ../gymvol-teste
   ```

**Se o 1 ou o 2 falhar, a ideia para aqui.** Se só o 3 falhar, a saída é usar o fuso do aparelho.

## Roteiro do Auto Backup (slice 009)

Não bloqueia o início: fica para o slice 009, com o APK real. Não foi executado. Precisa de um computador com Android SDK, do celular com depuração USB e da API local no ar. Use uma cópia do repositório.

Cerca de 30 min:

1. No `app.json` da cópia, troque `"expo-secure-store"` por `["expo-secure-store", { "configureAndroidBackup": false }]`.
2. Em `apps/mobile`, rode `npx expo run:android --device` e entre no app.
3. Pare a API e registre uma série. Ela fica pendente, então só existe no aparelho.
4. Feche o app e rode:
   ```bash
   PKG=com.anonymous.gymvoltracker
   adb shell bmgr enabled
   adb shell bmgr backupnow $PKG      # esperado: "result: Success"
   adb shell pm path $PKG             # copie o caminho depois de "package:"
   adb pull <caminho> app.apk
   adb uninstall $PKG
   adb install app.apk
   adb shell run-as $PKG ls -l files/SQLite
   ```
5. Suba a API de novo, abra o app e entre.

**Passa se** o `gymvol.db` já estiver listado antes de abrir o app e a série pendente aparecer em "Hoje". Repita a partir do passo 4 instalando o `app.apk` pelo gerenciador de arquivos do celular, no lugar do `adb install`: é assim que um amigo instalaria.

Com essa configuração, os tokens salvos também entram no backup, mas a chave que os decifra não sai do aparelho. Se o app não abrir a sessão depois de reinstalado, entre de novo. Isso só afeta este teste: sem login, o `expo-secure-store` sai do app.
