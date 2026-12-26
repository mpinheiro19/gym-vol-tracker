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

## Roteiro do dono no Android

Não foi executado. Precisa de um computador com Android SDK, do celular com depuração USB e da API local no ar. Use uma cópia do repositório.

### 1. O Auto Backup devolve o banco? (cerca de 30 min)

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

### 2. O fuso funciona no motor do celular? (5 min)

Numa tela qualquer da cópia, no Expo Go, mostre `check()` num `<Text>`:

```ts
import { midnight } from '<cópia de src/zone.ts>';

export function check(): string {
  const cases: [string, string, string][] = [
    ['2026-12-21', 'America/Sao_Paulo', '2026-12-21T03:00:00.000Z'],
    ['2018-11-04', 'America/Sao_Paulo', '2018-11-04T03:00:00.000Z'], // midnight skipped
    ['2026-03-09', 'America/New_York', '2026-03-09T04:00:00.000Z'],
    ['2026-11-02', 'America/New_York', '2026-11-02T05:00:00.000Z'],
    ['2026-01-05', 'Asia/Kathmandu', '2026-01-04T18:15:00.000Z'],
  ];
  const start = Date.now();
  const wrong = cases.filter(
    ([day, zone, utc]) => new Date(midnight(day, zone)).toISOString() !== utc,
  );
  return `${wrong.length} errados ${JSON.stringify(wrong)} em ${Date.now() - start} ms`;
}
```

**Passa se** mostrar "0 errados". Se falhar, a saída é usar o fuso do próprio aparelho, como "Hoje" já faz.
