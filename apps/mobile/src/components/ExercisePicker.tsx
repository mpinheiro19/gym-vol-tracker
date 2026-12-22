import type { Exercise } from '@gymvol/api-client';
import { useEffect } from 'react';
import { ActivityIndicator, Button, StyleSheet, Text, View } from 'react-native';

import { useCatalog } from '../catalog/CatalogProvider';
import { ExerciseList } from './ExerciseList';

/** The exercise picker of "Registrar série" and of the edit screen: active exercises only. */
export function ExercisePicker({ onSelect }: { onSelect(exercise: Exercise): void }) {
  const { status, exercises, reload } = useCatalog();

  useEffect(() => {
    // Every time the picker opens: a cached list stays on the screen while it refreshes, and
    // offline the cache is used without an error (slice 004). "Tentar novamente" covers the rest.
    void reload();
  }, [reload]);

  if (status.kind === 'error') {
    return (
      <View style={styles.center}>
        <Text style={styles.error}>{status.message}</Text>
        <Button title="Tentar novamente" onPress={reload} />
      </View>
    );
  }
  if (status.kind !== 'loaded' && exercises.length === 0) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }
  return (
    <View style={styles.screen}>
      <Text style={styles.step}>Escolha o exercício</Text>
      <ExerciseList exercises={exercises} onSelect={onSelect} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 },
  step: { fontSize: 14, color: '#555', paddingHorizontal: 16, paddingTop: 16 },
  error: { fontSize: 15, color: '#b00020', textAlign: 'center' },
});
