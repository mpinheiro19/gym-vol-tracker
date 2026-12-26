import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { daySets, discardRejected, mergeServerSets } from '../local/sets';
import type { LocalSet } from '../local/types';
import { useSession } from '../session/SessionProvider';
import {
  formatClock,
  formatDayTitle,
  formatSetLoad,
  localDayBounds,
  localIsoDate,
} from '../sets/format';
import { setErrorMessage } from '../sets/setErrors';
import { FOREIGN_DATA_TEXT, summaryText } from '../sync/summary';
import { useSync } from '../sync/SyncProvider';

/**
 * "Hoje": the sets of the current day, always read from the device copy (D2), so it works
 * offline. With network, GET /sets/day refreshes that copy (and the effective loads).
 */
export default function TodayScreen() {
  const { client } = useSession();
  const sync = useSync();
  // Only the stable parts in the callbacks below: `sync` itself changes with every summary.
  const { ready, changed, version, foreignData, userDb: db } = sync;
  const [sets, setSets] = useState<LocalSet[] | null>(null);
  const [day, setDay] = useState(() => localIsoDate(new Date()));
  // Only the latest read may update the list.
  const latest = useRef(0);

  const readLocal = useCallback(async () => {
    const request = ++latest.current;
    const now = new Date();
    const rows = await daySets(db, ...localDayBounds(now));
    if (request !== latest.current) return;
    setDay(localIsoDate(now));
    setSets(rows);
  }, [db]);

  // The engine bumps `version` after every push or pull, and the screens after a local write.
  useEffect(() => {
    void readLocal();
  }, [readLocal, version]);

  const refreshFromServer = useCallback(async () => {
    if (!ready) return;
    try {
      // No date: the server decides "today" in the profile time zone (ADR-0004).
      const { data } = await client.GET('/sets/day');
      if (data) {
        await mergeServerSets(db, data.sets);
        changed();
      }
    } catch {
      // Offline: the device copy is already on the screen.
    }
  }, [client, db, ready, changed]);

  // On every focus: when the app opens and when coming back from "Registrar série" or "Perfil"
  // (a new profile weight changes the effective loads).
  useFocusEffect(
    useCallback(() => {
      void readLocal();
      void refreshFromServer();
    }, [readLocal, refreshFromServer]),
  );

  function discard(set: LocalSet) {
    Alert.alert('Descartar série?', 'Ela nunca chegou ao servidor e será apagada do aparelho.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Descartar',
        style: 'destructive',
        onPress: () => {
          discardRejected(db, set.client_id).then(changed, () =>
            Alert.alert('Não foi possível descartar', 'Tente de novo.'),
          );
        },
      },
    ]);
  }

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: formatDayTitle(day) }} />
      <View style={styles.action}>
        <View style={styles.mainAction}>
          <Button
            title="Registrar série"
            onPress={() => router.push('/sets/new')}
            disabled={foreignData}
          />
        </View>
        <Button title="Semana" onPress={() => router.push('/week')} />
      </View>
      {foreignData && <Text style={styles.foreign}>{FOREIGN_DATA_TEXT}</Text>}
      <Pressable
        onPress={() => sync.request('manual')}
        accessibilityRole="button"
        accessibilityLabel={`${summaryText(sync.summary)}. Toque para sincronizar.`}
        style={({ pressed }) => [styles.indicator, pressed && styles.pressed]}
      >
        <Text
          style={[
            styles.indicatorText,
            sync.summary.errors > 0 && styles.indicatorError,
            sync.summary.errors === 0 && sync.summary.pending > 0 && styles.indicatorPending,
          ]}
        >
          {summaryText(sync.summary)}
        </Text>
      </Pressable>
      {sets && (
        <FlatList
          data={sets}
          keyExtractor={(item) => item.client_id}
          renderItem={({ item }) => (
            <SetRow
              set={item}
              readOnly={foreignData}
              onEdit={() => router.push(`/sets/${item.client_id}`)}
              onRepeat={() =>
                router.push({ pathname: '/sets/new', params: { repeat: item.client_id } })
              }
              onDiscard={() => discard(item)}
            />
          )}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          ListEmptyComponent={<Text style={styles.empty}>Nenhuma série hoje.</Text>}
        />
      )}
    </View>
  );
}

function SetRow({
  set,
  readOnly,
  onEdit,
  onRepeat,
  onDiscard,
}: {
  set: LocalSet;
  /** Another user's set: shown, but it cannot be changed (D7). */
  readOnly: boolean;
  onEdit(): void;
  onRepeat(): void;
  onDiscard(): void;
}) {
  const load = formatSetLoad({ ...set, exercise: { load_type: set.load_type } });
  const refused = set.sync_state === 'error';
  return (
    <Pressable
      onPress={onEdit}
      disabled={readOnly}
      accessibilityRole={readOnly ? undefined : 'button'}
      accessibilityLabel={readOnly ? undefined : `Editar série de ${set.exercise_name}`}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={styles.rowHeader}>
        <Text style={styles.exercise}>{set.exercise_name}</Text>
        <Text style={styles.time}>{formatClock(new Date(set.performed_at))}</Text>
      </View>
      <View style={styles.loadRow}>
        <Text style={styles.load}>{load}</Text>
        {/* Not on refused sets: it would repeat a value the API does not take (D1). */}
        {!refused && !readOnly && (
          <Pressable
            onPress={onRepeat}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`Repetir série de ${set.exercise_name}`}
            style={({ pressed }) => [styles.repeat, pressed && styles.pressed]}
          >
            <Text style={styles.repeatText}>Repetir</Text>
          </Pressable>
        )}
      </View>
      {set.is_warmup && <Text style={styles.warmup}>Aquecimento</Text>}
      {set.notes && <Text style={styles.notes}>{set.notes}</Text>}
      {set.sync_state === 'pending' && <Text style={styles.pending}>Pendente</Text>}
      {refused && (
        <View style={styles.rejected}>
          <Text style={styles.error}>Não enviada · {setErrorMessage(set.error_code)}</Text>
          {/* Only a set that no version of reached the server (plan P3); else edit or delete. */}
          {!readOnly && set.server_id === null && !set.pushed && (
            <Button title="Descartar" onPress={onDiscard} />
          )}
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  action: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 8,
  },
  mainAction: { flex: 1 },
  indicator: { paddingHorizontal: 16, paddingVertical: 8 },
  pressed: { backgroundColor: '#eee' },
  indicatorText: { fontSize: 14, color: '#2e7d32', textAlign: 'center' },
  indicatorPending: { color: '#8a5a00' },
  indicatorError: { color: '#b00020' },
  foreign: { fontSize: 14, color: '#b00020', textAlign: 'center', paddingHorizontal: 16 },
  empty: { fontSize: 15, color: '#555', textAlign: 'center', padding: 24 },
  row: { paddingHorizontal: 16, paddingVertical: 12, gap: 2 },
  rowHeader: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  exercise: { fontSize: 16, color: '#111', flexShrink: 1 },
  time: { fontSize: 13, color: '#555' },
  loadRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  load: { fontSize: 15, color: '#222', flexShrink: 1 },
  repeat: {
    borderWidth: 1,
    borderColor: '#1565c0',
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  repeatText: { fontSize: 14, color: '#1565c0', fontWeight: '600' },
  warmup: { fontSize: 13, color: '#8a5a00', fontWeight: '600' },
  notes: { fontSize: 13, color: '#555', fontStyle: 'italic' },
  pending: { fontSize: 13, color: '#8a5a00' },
  rejected: { gap: 6, alignItems: 'flex-start' },
  error: { fontSize: 13, color: '#b00020' },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: '#ccc', marginLeft: 16 },
});
