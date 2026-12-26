import type { MarkableWeek } from '@gymvol/api-client';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Button, FlatList, StyleSheet, Switch, Text, View } from 'react-native';

import { requestFailureMessage } from '../api/messages';
import { useDatabase } from '../db/DatabaseProvider';
import { changeDeloadWeek, loadDeloadWeeks } from '../metrics/deloadWeeks';
import { refreshWeek } from '../metrics/weekQuery';
import { formatWeekRange } from '../metrics/weekView';
import { useSession } from '../session/SessionProvider';

/**
 * "Semanas de deload" (US-4.2, D3): the current week and the 12 before it, each with a switch.
 * Needs the network (D4): a switch moves only after the API answers.
 */
export default function DeloadsScreen() {
  const db = useDatabase();
  const queries = useQueryClient();
  const { client, apiUrl, userId } = useSession();
  const [weeks, setWeeks] = useState<MarkableWeek[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Start of the week being saved. */
  const [saving, setSaving] = useState<string | null>(null);
  const mounted = useRef(true);

  const load = useCallback(async () => {
    const result = await loadDeloadWeeks(client);
    if (!mounted.current) return;
    if (result.ok) setWeeks(result.weeks);
    else setError(requestFailureMessage(result.failure, apiUrl));
  }, [client, apiUrl]);

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => {
      mounted.current = false;
    };
  }, [load]);

  async function change(current: MarkableWeek[], start: string, isDeload: boolean) {
    setSaving(start);
    setError(null);
    const result = await changeDeloadWeek(client, current, start, isDeload);
    if (!mounted.current) {
      // The user already went back, and "Semana" may have read the trends before this was saved.
      void refreshWeek({ queries, db, client, userId });
      return;
    }
    setWeeks(result.weeks);
    setSaving(null);
    if (result.failure) {
      setError(`Não foi possível salvar. ${requestFailureMessage(result.failure, apiUrl)}`);
    }
  }

  if (!weeks) {
    return (
      <View style={[styles.screen, styles.centered]}>
        {error ? (
          <>
            <Text style={styles.error}>{error}</Text>
            <Button
              title="Tentar novamente"
              onPress={() => {
                setError(null);
                void load();
              }}
            />
          </>
        ) : (
          <ActivityIndicator size="large" />
        )}
      </View>
    );
  }
  return (
    <View style={styles.screen}>
      <View style={styles.top}>
        <Text style={styles.help}>
          Uma semana de deload fica fora da tendência. As séries e a tonelagem dela não mudam.
        </Text>
        {error && <Text style={styles.error}>{error}</Text>}
      </View>
      <FlatList
        data={weeks}
        keyExtractor={(week) => week.start}
        renderItem={({ item: week, index }) => {
          const range = formatWeekRange(week.start, week.end);
          return (
            <View style={styles.row}>
              <View style={styles.week}>
                <Text style={styles.range}>{range}</Text>
                {index === 0 && <Text style={styles.detail}>semana corrente</Text>}
              </View>
              <Switch
                value={week.is_deload}
                onValueChange={(value) => void change(weeks, week.start, value)}
                disabled={saving !== null}
                accessibilityLabel={`Deload na semana de ${range}`}
              />
            </View>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  centered: { alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 },
  top: { padding: 16, gap: 8 },
  help: { fontSize: 14, color: '#555' },
  error: { fontSize: 14, color: '#b00020' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#ccc',
  },
  week: { flexShrink: 1 },
  range: { fontSize: 16, color: '#111' },
  detail: { fontSize: 13, color: '#555' },
});
