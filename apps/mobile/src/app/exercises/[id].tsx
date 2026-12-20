import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, Button, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useCatalog } from '../../catalog/CatalogProvider';
import { loadTypeLabel, primaryMuscle, secondaryMuscles } from '../../catalog/search';

export default function ExerciseDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { status, exercises, reload } = useCatalog();
  const exercise = exercises.find((item) => String(item.id) === id);

  useEffect(() => {
    // Opened without the list loaded first (e.g. the app restored this screen).
    if (status.kind === 'idle') void reload();
  }, [status.kind, reload]);

  if (!exercise) {
    if (status.kind === 'error') {
      return (
        <View style={styles.center}>
          <Text style={styles.error}>{status.message}</Text>
          <Button title="Tentar novamente" onPress={reload} />
        </View>
      );
    }
    if (status.kind !== 'loaded') {
      return (
        <View style={styles.center}>
          <ActivityIndicator size="large" />
        </View>
      );
    }
    return (
      <View style={styles.center}>
        <Text style={styles.text}>Exercício não encontrado.</Text>
      </View>
    );
  }

  const primary = primaryMuscle(exercise);
  const secondaries = secondaryMuscles(exercise);
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      <Stack.Screen options={{ title: exercise.name }} />
      <Text style={styles.name}>{exercise.name}</Text>
      <Row label="Tipo de carga" value={loadTypeLabel(exercise.load_type)} />
      <Row label="Primário" value={primary?.name ?? '—'} />
      <Row
        label="Secundários"
        value={secondaries.length ? secondaries.map((m) => m.name).join(', ') : 'Nenhum'}
      />
      {!exercise.is_active && <Text style={styles.note}>Exercício desativado.</Text>}
    </ScrollView>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.text}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  container: { padding: 24, gap: 16 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 },
  name: { fontSize: 20, fontWeight: '600', color: '#111' },
  row: { gap: 4 },
  label: { fontSize: 14, color: '#555' },
  text: { fontSize: 16, color: '#111' },
  note: { fontSize: 14, color: '#555', fontStyle: 'italic' },
  error: { fontSize: 15, color: '#b00020', textAlign: 'center' },
});
