import { StatusBar } from 'expo-status-bar';
import { Button, StyleSheet, Text, View } from 'react-native';

import { API_URL } from './src/config';
import { type HealthState, useHealth } from './src/useHealth';

export default function App() {
  return (
    <View style={styles.container}>
      {API_URL ? (
        <HealthStatus apiUrl={API_URL} />
      ) : (
        <Text style={styles.error}>
          EXPO_PUBLIC_API_URL não configurada. Copie apps/mobile/.env.example para apps/mobile/.env.
        </Text>
      )}
      <StatusBar style="auto" />
    </View>
  );
}

function HealthStatus({ apiUrl }: { apiUrl: string }) {
  const { state, refresh } = useHealth(apiUrl);

  return (
    <>
      <Text style={state.kind === 'error' ? styles.error : styles.status}>{describe(state)}</Text>
      {state.kind !== 'loading' && <Button title="Tentar novamente" onPress={refresh} />}
    </>
  );
}

function describe(state: HealthState): string {
  switch (state.kind) {
    case 'loading':
      return 'Carregando…';
    case 'ok':
    case 'degraded':
      return `API: ${state.health.status} · Banco: ${state.health.database}`;
    case 'error':
      return state.reason === 'network'
        ? `Erro: não foi possível conectar à API em ${state.url} (${state.message})`
        : `Erro: a API em ${state.url} respondeu ${state.message}`;
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    padding: 24,
  },
  status: { fontSize: 18 },
  error: { fontSize: 16, color: '#b00020', textAlign: 'center' },
});
