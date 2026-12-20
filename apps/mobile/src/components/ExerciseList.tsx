import type { Exercise } from '@gymvol/api-client';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { primaryMuscle, visibleExercises } from '../catalog/search';

/** Searchable list of the active exercises; also the exercise picker of slice 003. */
export function ExerciseList({
  exercises,
  onSelect,
}: {
  exercises: readonly Exercise[];
  onSelect(exercise: Exercise): void;
}) {
  const [query, setQuery] = useState('');
  const visible = useMemo(() => visibleExercises(exercises, query), [exercises, query]);

  return (
    <View style={styles.container}>
      <TextInput
        style={styles.search}
        value={query}
        onChangeText={setQuery}
        placeholder="Buscar exercício"
        autoCorrect={false}
        autoCapitalize="none"
        clearButtonMode="while-editing"
        accessibilityLabel="Buscar exercício"
      />
      <FlatList
        data={visible}
        keyExtractor={(item) => String(item.id)}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => (
          <Pressable
            style={({ pressed }) => [styles.item, pressed && styles.pressed]}
            onPress={() => onSelect(item)}
            accessibilityRole="button"
          >
            <Text style={styles.name}>{item.name}</Text>
            <Text style={styles.muscle}>{primaryMuscle(item)?.name ?? ''}</Text>
          </Pressable>
        )}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListEmptyComponent={
          <Text style={styles.empty}>
            {query.trim()
              ? `Nenhum exercício encontrado para "${query.trim()}".`
              : 'Nenhum exercício no catálogo.'}
          </Text>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  search: {
    margin: 16,
    borderWidth: 1,
    borderColor: '#bbb',
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
  },
  item: { paddingHorizontal: 16, paddingVertical: 12 },
  pressed: { backgroundColor: '#eee' },
  name: { fontSize: 16, color: '#111' },
  muscle: { fontSize: 13, color: '#555', marginTop: 2 },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: '#ccc', marginLeft: 16 },
  empty: { fontSize: 15, color: '#555', textAlign: 'center', padding: 24 },
});
