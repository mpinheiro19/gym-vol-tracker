import { router } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, Button, StyleSheet, Text, View } from 'react-native';

import { useCatalog } from '../../catalog/CatalogProvider';
import { ExerciseList } from '../../components/ExerciseList';

export default function ExercisesScreen() {
  const { status, exercises, reload } = useCatalog();

  useEffect(() => {
    // Fresh from the API each time the screen opens (decision D2 of slice 002).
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
  if (status.kind !== 'loaded') {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }
  return (
    <View style={styles.screen}>
      <ExerciseList
        exercises={exercises}
        onSelect={(exercise) =>
          router.push({ pathname: '/exercises/[id]', params: { id: String(exercise.id) } })
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 },
  error: { fontSize: 15, color: '#b00020', textAlign: 'center' },
});
