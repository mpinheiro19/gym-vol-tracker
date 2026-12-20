import { Button, StyleSheet, Text, View } from 'react-native';

import { type HealthState, useHealth } from '../useHealth';

/** API and database state, from the public /health route (ADR-0014). */
export function HealthStatus({ apiUrl }: { apiUrl: string }) {
  const { state, refresh } = useHealth(apiUrl);

  return (
    <View style={styles.container}>
      <Text style={state.kind === 'error' ? styles.error : styles.status}>{describe(state)}</Text>
      {state.kind !== 'loading' && <Button title="Tentar novamente" onPress={refresh} />}
    </View>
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
  container: { alignItems: 'center', gap: 8 },
  status: { fontSize: 14, color: '#555' },
  error: { fontSize: 14, color: '#b00020', textAlign: 'center' },
});
