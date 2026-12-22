import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Button,
  Pressable,
  SectionList,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { useCatalog } from '../../catalog/CatalogProvider';
import { loadTypeLabel, primaryMuscle, secondaryMuscles } from '../../catalog/search';
import { useDatabase } from '../../db/DatabaseProvider';
import { exerciseHistory, HISTORY_PAGE } from '../../local/sets';
import type { LocalSet } from '../../local/types';
import { formatClock, formatLoggedLoad } from '../../sets/format';
import { groupByDay, type HistoryDay } from '../../sets/history';
import { setErrorMessage } from '../../sets/setErrors';
import { useSync } from '../../sync/SyncProvider';

interface History {
  days: HistoryDay[];
  /** Rows loaded so far: a reload reads as many again (plan P5). */
  count: number;
  last: LocalSet | null;
  done: boolean;
}

const EMPTY: History = { days: [], count: 0, last: null, done: false };

/**
 * Exercise detail: the catalog data, then the history of the exercise (RF-B4, D6), read from the
 * device (offline, with pending and refused sets) and loaded page by page. Loads as logged (D7).
 */
export default function ExerciseDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const exerciseId = Number(id);
  const db = useDatabase();
  const { version } = useSync();
  const [history, setHistory] = useState<History | null>(null);
  const loading = useRef(false);
  const latest = useRef(0);
  const current = useRef<History>(EMPTY);

  const reload = useCallback(async () => {
    const request = ++latest.current;
    const limit = Math.max(HISTORY_PAGE, current.current.count);
    const rows = await exerciseHistory(db, exerciseId, { limit });
    if (request !== latest.current) return;
    const next: History = {
      days: groupByDay(rows, new Date()),
      count: rows.length,
      last: rows[rows.length - 1] ?? null,
      done: rows.length < limit,
    };
    current.current = next;
    setHistory(next);
  }, [db, exerciseId]);

  const loadMore = useCallback(async () => {
    const shown = current.current;
    if (loading.current || shown.done || !shown.last) return;
    loading.current = true;
    const request = latest.current;
    try {
      const rows = await exerciseHistory(db, exerciseId, {
        before: { performed_at: shown.last.performed_at, client_id: shown.last.client_id },
      });
      if (request !== latest.current) return;
      const next: History = {
        days: groupByDay(rows, new Date(), shown.days),
        count: shown.count + rows.length,
        last: rows[rows.length - 1] ?? shown.last,
        done: rows.length < HISTORY_PAGE,
      };
      current.current = next;
      setHistory(next);
    } finally {
      loading.current = false;
    }
  }, [db, exerciseId]);

  // Edits, deletes, pushes and pulls bump `version`; coming back from an edit is a focus.
  useEffect(() => {
    void reload();
  }, [reload, version]);
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  return (
    <SectionList
      style={styles.screen}
      sections={history?.days ?? []}
      keyExtractor={(item) => item.client_id}
      ListHeaderComponent={
        <Header id={id} fallbackName={history?.days[0]?.data[0]?.exercise_name} />
      }
      renderSectionHeader={({ section }) => <Text style={styles.day}>{section.title}</Text>}
      renderItem={({ item }) => <HistoryRow set={item} />}
      ItemSeparatorComponent={() => <View style={styles.separator} />}
      ListEmptyComponent={
        history ? (
          <Text style={styles.empty}>Nenhuma série registrada neste exercício.</Text>
        ) : (
          <ActivityIndicator style={styles.empty} />
        )
      }
      onEndReached={() => void loadMore()}
      onEndReachedThreshold={0.5}
      stickySectionHeadersEnabled={false}
    />
  );
}

/** Catalog data. Its loading and errors stay here: the history below always shows. */
function Header({ id, fallbackName }: { id: string; fallbackName?: string }) {
  const { status, exercises, reload } = useCatalog();
  const exercise = exercises.find((item) => String(item.id) === id);

  useEffect(() => {
    // Opened without the list loaded first (e.g. the app restored this screen).
    if (status.kind === 'idle') void reload();
  }, [status.kind, reload]);

  if (!exercise) {
    const name = fallbackName ?? 'Exercício';
    return (
      <View style={styles.header}>
        <Stack.Screen options={{ title: name }} />
        <Text style={styles.name}>{name}</Text>
        {status.kind === 'error' ? (
          <>
            <Text style={styles.error}>{status.message}</Text>
            <Button title="Tentar novamente" onPress={reload} />
          </>
        ) : status.kind !== 'loaded' ? (
          <ActivityIndicator />
        ) : (
          <Text style={styles.note}>Exercício fora do catálogo.</Text>
        )}
        <Text style={styles.section}>Histórico</Text>
      </View>
    );
  }

  const primary = primaryMuscle(exercise);
  const secondaries = secondaryMuscles(exercise);
  return (
    <View style={styles.header}>
      <Stack.Screen options={{ title: exercise.name }} />
      <Text style={styles.name}>{exercise.name}</Text>
      <Row label="Tipo de carga" value={loadTypeLabel(exercise.load_type)} />
      <Row label="Primário" value={primary?.name ?? '—'} />
      <Row
        label="Secundários"
        value={secondaries.length ? secondaries.map((m) => m.name).join(', ') : 'Nenhum'}
      />
      {!exercise.is_active && <Text style={styles.note}>Exercício desativado.</Text>}
      <Text style={styles.section}>Histórico</Text>
    </View>
  );
}

function HistoryRow({ set }: { set: LocalSet }) {
  return (
    <Pressable
      onPress={() => router.push(`/sets/${set.client_id}`)}
      accessibilityRole="button"
      accessibilityLabel={`Editar série das ${formatClock(new Date(set.performed_at))}`}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={styles.rowHeader}>
        <Text style={styles.load}>
          {formatLoggedLoad({ ...set, exercise: { load_type: set.load_type } })}
        </Text>
        <Text style={styles.time}>{formatClock(new Date(set.performed_at))}</Text>
      </View>
      {set.is_warmup && <Text style={styles.warmup}>Aquecimento</Text>}
      {set.notes && <Text style={styles.notes}>{set.notes}</Text>}
      {set.sync_state === 'pending' && <Text style={styles.pending}>Pendente</Text>}
      {set.sync_state === 'error' && (
        <Text style={styles.error}>Não enviada · {setErrorMessage(set.error_code)}</Text>
      )}
    </Pressable>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.text}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  header: { padding: 24, paddingBottom: 8, gap: 16 },
  name: { fontSize: 20, fontWeight: '600', color: '#111' },
  field: { gap: 4 },
  label: { fontSize: 14, color: '#555' },
  text: { fontSize: 16, color: '#111' },
  note: { fontSize: 14, color: '#555', fontStyle: 'italic' },
  section: { fontSize: 17, fontWeight: '600', color: '#111', marginTop: 8 },
  day: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
    backgroundColor: '#f2f2f2',
    paddingHorizontal: 24,
    paddingVertical: 6,
  },
  row: { paddingHorizontal: 24, paddingVertical: 10, gap: 2 },
  pressed: { backgroundColor: '#eee' },
  rowHeader: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  load: { fontSize: 15, color: '#222', flexShrink: 1 },
  time: { fontSize: 13, color: '#555' },
  warmup: { fontSize: 13, color: '#8a5a00', fontWeight: '600' },
  notes: { fontSize: 13, color: '#555', fontStyle: 'italic' },
  pending: { fontSize: 13, color: '#8a5a00' },
  error: { fontSize: 13, color: '#b00020' },
  empty: { fontSize: 15, color: '#555', textAlign: 'center', padding: 24 },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: '#ccc', marginLeft: 24 },
});
