/**
 * Throwaway screen for the owner: does a backup-sized file survive the way out of the phone and
 * back, and does the engine of the app know the time zones? It never opens the app database.
 * How to run it: ../README.md, "Teste do arquivo e do fuso".
 */
import { CryptoDigestAlgorithm, digest, getRandomBytes } from 'expo-crypto';
import { getDocumentAsync } from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import { shareAsync } from 'expo-sharing';
import { useState } from 'react';
import { Button, ScrollView, Text } from 'react-native';

import { midnight } from '../deviceCheckZone';

const MEGABYTE = 1024 * 1024;
const HEADER = 32;

async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  return new Uint8Array(await digest(CryptoDigestAlgorithm.SHA256, bytes));
}

/** 10 MB of noise after its own SHA-256, so the check needs nothing kept on the phone. */
async function createAndShare(): Promise<string> {
  const chunk = getRandomBytes(1024);
  const body = new Uint8Array(10 * MEGABYTE);
  for (let at = 0; at < body.length; at += chunk.length) {
    body.set(chunk, at);
    body[at] = (at / chunk.length) & 255;
    body[at + 1] = (at / chunk.length) >> 8;
  }
  const bytes = new Uint8Array(HEADER + body.length);
  bytes.set(await sha256(body));
  bytes.set(body, HEADER);
  const file = new File(Paths.cache, `teste-backup-${Date.now()}.gymvol`);
  file.create();
  file.write(bytes);
  await shareAsync(file.uri, { mimeType: 'application/octet-stream' });
  return `Criado: ${file.name}, ${file.size} bytes`;
}

async function pickAndCheck(): Promise<string> {
  const picked = await getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
  if (picked.canceled) return 'Nenhum arquivo escolhido';
  const start = Date.now();
  const bytes = new Uint8Array(await new File(picked.assets[0].uri).arrayBuffer());
  const body = bytes.slice(HEADER);
  const hash = await sha256(body);
  const same = body.length === 10 * MEGABYTE && hash.every((byte, i) => byte === bytes[i]);
  const result = same ? 'PASSOU: arquivo igual' : 'FALHOU: arquivo diferente';
  return `${result} (${bytes.length} bytes, ${Date.now() - start} ms)`;
}

function checkZones(): string {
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
  const result = wrong.length === 0 ? 'PASSOU' : `FALHOU: ${JSON.stringify(wrong)}`;
  return `${result} (${Date.now() - start} ms)`;
}

export default function DeviceCheck() {
  const [log, setLog] = useState<string[]>([]);
  async function run(name: string, step: () => string | Promise<string>) {
    let line: string;
    try {
      line = await step();
    } catch (err) {
      line = `FALHOU: ${String(err)}`;
    }
    setLog((lines) => [...lines, `${name}: ${line}`]);
  }
  return (
    <ScrollView contentContainerStyle={{ padding: 24, gap: 16 }}>
      <Button title="1. Criar e compartilhar" onPress={() => void run('1', createAndShare)} />
      <Button title="2. Escolher e conferir" onPress={() => void run('2', pickAndCheck)} />
      <Button title="3. Conferir o fuso" onPress={() => void run('3', checkZones)} />
      {log.map((line, i) => (
        <Text key={i}>{line}</Text>
      ))}
    </ScrollView>
  );
}
