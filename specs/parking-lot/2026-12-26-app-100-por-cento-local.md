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

## Perguntas para o dono

- O dashboard web ainda importa, ou o celular basta?
- Quem mais usaria: só o dono, alguns amigos ou qualquer pessoa?
- Um backup que depende da conta Google de cada pessoa é aceitável?
