# App 100% local, sem servidor

- **Origem:** ideia do dono, 26/12/2026, durante a verificação do slice 007
- **Status:** em discussão (parking lot). Não é requisito até ser promovida ao PRD ou a um ADR

## Ideia

Guardar tudo no aparelho de quem baixa o app. Sem API e sem banco hospedado: cada pessoa instala e usa, com os próprios dados.

## O que já ajuda

- As séries já são gravadas primeiro no SQLite do aparelho, e o catálogo tem cópia local. Registrar, editar, repetir e ver o histórico já funcionam sem rede.
- O que ainda depende da API é pequeno: métricas e tendência (~430 linhas em `gymvol/metrics/`), carga efetiva, perfil, deloads e o seed do catálogo.
- Sairiam do app: login, sessão, sync, outbox e a proteção de troca de conta.

## O que se ganha

- Nenhum servidor para manter, atualizar e proteger. O custo pesa pouco: o ADR-0018 (proposto) já prevê US$ 0, ou US$ 6–7/mês no plano B.
- Outras pessoas podem usar o app sem multiusuário, contas nem guarda de dados de terceiros.
- Métricas atualizadas também offline.

## O que se perde

| Perda | Peso | Saída possível |
|---|---|---|
| Backup no servidor (US-6.2, Must) | **Alto:** celular perdido = histórico perdido | Exportar e importar um arquivo, e backup automático no Drive da própria pessoa |
| Dashboard web (Fase 2, Should) | Médio | Abrir mão dele, ou uma página que lê o arquivo exportado |
| Uso em mais de um aparelho | Baixo | Exportar e importar |
| Mudar uma regra sem atualizar o app (ADR-0004) | Baixo | Nova versão do APK |

## Opções

1. **Só local:** a mais simples de operar. Reescreve as métricas em TypeScript, e o backend é aposentado.
2. **Servidor, como hoje:** nada muda. Mantém o backup central e o caminho para a web.
3. **Local, com servidor opcional:** parece o melhor dos dois, mas exige duas implementações das métricas ou manter o sync. É a mais cara para um dev só.

## O que contraria hoje

Promover a opção 1 exige um ADR novo que substitua o 0004 (métricas só no backend), o 0006 (sync) e o 0014 (autenticação), e torna o 0018 (hospedagem) desnecessário. Afeta também os ADRs 0009, 0010, 0017 e 0020 e, no PRD, RF-D7, RF-E5, US-6.1, US-6.2 e a Fase 2.

## Quando decidir

- **Antes do slice 009** (deploy), que só existe por causa do servidor.
- **De preferência antes do 008** (gráficos), que criaria mais uma rota de métricas para reescrever depois.
- O slice 007 fecha como está: as regras de tendência valem nos dois casos, e os testes do backend servem de gabarito para a versão em TypeScript.

## Como validar (spike curto, antes do 008)

1. **Backup:** exportar o banco, apagar os dados do app, importar e conferir que tudo voltou. Verificar se o backup automático do Android funciona com um APK instalado fora da loja. **Se não houver um backup confiável, a ideia para aqui.**
2. **Métricas:** reescrever a semana e a tendência em TypeScript e comparar com o backend nos mesmos históricos aleatórios. Critério: zero divergências, inclusive nas fronteiras de fuso e nos arredondamentos.
3. **Migração:** levar o histórico atual para o novo app. Os dados do Expo Go não passam sozinhos para um APK; hoje quem resolve isso é o servidor.

## Respostas do dono (26/12/2026)

- **Dashboard web:** desejável, mas o celular basta.
- **Quem usaria:** o dono e, no máximo, alguns amigos.
- **Backup na conta Google de cada pessoa:** aceito, se o arquivo for pequeno.

## Tamanho do backup

Medido com o esquema atual do SQLite do app e um histórico sintético de 5 treinos por semana, com 25 séries cada:

| Histórico | Séries | Banco | Compactado (gzip) |
|---|---|---|---|
| 1 ano | 6.500 | 2,1 MB | 0,5 MB |
| 5 anos | 32.500 | 10,3 MB | 2,4 MB |
| 10 anos | 65.000 | 20,7 MB | 5,0 MB |

## Backup automático do Android (Auto Backup)

- Guarda os dados numa pasta privada do Drive da pessoa, com limite de **25 MB por app** e só a cópia mais recente ([documentação](https://developer.android.com/identity/data/autobackup)). Dez anos de histórico cabem.
- Roda mais ou menos uma vez por dia, com o aparelho ocioso e, por padrão, no Wi-Fi. Vem ligado por padrão nos apps Expo ([`android.allowBackup`](https://docs.expo.dev/versions/latest/config/app/)).
- **Não basta sozinho:** não há histórico de versões, e o app não garante quando o backup roda. Por isso o app também precisa de "Exportar" e "Importar" um arquivo.
- **Correção (SPIKE-02):** na configuração atual, as regras do `expo-secure-store` deixam o banco **fora** do backup.
- **A testar:** a restauração com um APK instalado fora da loja, e se o `expo-secure-store` tira o banco do backup com as regras dele (relato de terceiros, não confirmado). Sem login, essa dependência sairia do app.

## Distribuir para amigos (vale também com servidor)

Desde 30/09/2026, no Brasil, apps instalados em aparelhos Android certificados precisam ser registrados por um desenvolvedor verificado ([Google](https://android-developers.googleblog.com/2026/03/android-developer-verification-rolling-out-to-all-developers.html)). Há uma conta de [distribuição limitada](https://developer.android.com/developer-verification/guides) para uso pessoal, sem verificação de identidade, e a instalação por ADB continua possível. Falta confirmar quantos aparelhos essa conta permite. Afeta a US-6.3 e o slice 009 nos dois caminhos.

> **Correção (SPIKE-02):** o FAQ do Google diz que instalar o APK direto continua igual até a expansão de 2027; outra página dele diz o contrário. A conta limitada permite 50 aparelhos.

## Recomendação atual

**Substituída pelo [SPIKE-02](https://github.com/mpinheiro19/gym-vol-tracker/blob/claude/upbeat-knuth-tt36ym/specs/spikes/spike-02-app-local.md).** O texto abaixo é anterior a ele.

**Opção 1 (só local), condicionada ao spike.** As respostas tiram os dois motivos para manter o servidor: a web é dispensável, e o backup pode ficar na conta de cada pessoa. A decisão final é do dono, num ADR, depois do spike.
