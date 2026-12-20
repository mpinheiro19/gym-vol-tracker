import type { DaySets, WorkoutSet } from '@gymvol/api-client';
import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Button, FlatList, StyleSheet, Text, View } from 'react-native';

import { classifyError } from '../api/errors';
import { failureFromResponse, requestFailureMessage } from '../api/messages';
import { useSession } from '../session/SessionProvider';
import { formatClock, formatDayTitle, formatSetLoad } from '../sets/format';

type Load = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'loaded' };

/** "Hoje": the sets of the current day in the profile time zone, read from the API. */
export default function TodayScreen() {
  const { client, apiUrl } = useSession();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [day, setDay] = useState<DaySets | null>(null);
  // Only the latest request may update the state.
  const latest = useRef(0);

  const fetchDay = useCallback(async () => {
    const request = ++latest.current;
    try {
      // No date: the server decides "today" in the profile time zone (ADR-0004).
      const { data, response } = await client.GET('/sets/day');
      if (request !== latest.current) return;
      if (data) {
        setDay(data);
        setLoad({ kind: 'loaded' });
      } else if (response.status !== 401) {
        // On 401 the session has ended and the layout already moved to the login screen.
        setLoad({
          kind: 'error',
          message: requestFailureMessage(failureFromResponse(response), apiUrl),
        });
      }
    } catch (err) {
      if (request !== latest.current) return;
      setLoad({
        kind: 'error',
        message: requestFailureMessage({ kind: classifyError(err) }, apiUrl),
      });
    }
  }, [client, apiUrl]);

  // On every focus: when the app opens and when coming back from "Registrar série".
  useFocusEffect(
    useCallback(() => {
      void fetchDay();
    }, [fetchDay]),
  );

  function retry() {
    setLoad({ kind: 'loading' });
    void fetchDay();
  }

  return (
    <View style={styles.screen}>
      {day && <Stack.Screen options={{ title: formatDayTitle(day.date) }} />}
      <View style={styles.action}>
        <Button title="Registrar série" onPress={() => router.push('/sets/new')} />
      </View>
      {load.kind === 'error' && (
        <View style={styles.message}>
          <Text style={styles.error}>{load.message}</Text>
          <Button title="Tentar novamente" onPress={retry} />
        </View>
      )}
      {/* Spinner only before the first answer; on refocus the previous list stays visible. */}
      {load.kind === 'loading' && !day ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" />
        </View>
      ) : (
        day && (
          <FlatList
            data={day.sets}
            keyExtractor={(item) => item.client_id}
            renderItem={({ item }) => <SetRow set={item} />}
            ItemSeparatorComponent={() => <View style={styles.separator} />}
            ListEmptyComponent={<Text style={styles.empty}>Nenhuma série hoje.</Text>}
          />
        )
      )}
    </View>
  );
}

function SetRow({ set }: { set: WorkoutSet }) {
  return (
    <View style={styles.row}>
      <View style={styles.rowHeader}>
        <Text style={styles.exercise}>{set.exercise.name}</Text>
        <Text style={styles.time}>{formatClock(new Date(set.performed_at))}</Text>
      </View>
      <Text style={styles.load}>{formatSetLoad(set)}</Text>
      {set.is_warmup && <Text style={styles.warmup}>Aquecimento</Text>}
      {set.notes && <Text style={styles.notes}>{set.notes}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  action: { padding: 16 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  message: { paddingHorizontal: 16, paddingBottom: 16, gap: 12 },
  error: { fontSize: 15, color: '#b00020', textAlign: 'center' },
  empty: { fontSize: 15, color: '#555', textAlign: 'center', padding: 24 },
  row: { paddingHorizontal: 16, paddingVertical: 12, gap: 2 },
  rowHeader: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  exercise: { fontSize: 16, color: '#111', flexShrink: 1 },
  time: { fontSize: 13, color: '#555' },
  load: { fontSize: 15, color: '#222' },
  warmup: { fontSize: 13, color: '#8a5a00', fontWeight: '600' },
  notes: { fontSize: 13, color: '#555', fontStyle: 'italic' },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: '#ccc', marginLeft: 16 },
});
