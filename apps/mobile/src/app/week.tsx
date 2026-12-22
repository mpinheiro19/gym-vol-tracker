import type { ExerciseWeeks, MuscleWeeks, WeekMetrics } from '@gymvol/api-client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo } from 'react';
import { ActivityIndicator, Button, SectionList, StyleSheet, Text, View } from 'react-native';

import { requestFailureMessage } from '../api/messages';
import { useDatabase } from '../db/DatabaseProvider';
import { hydrateWeek, refreshWeek, weekFailure, weekKey } from '../metrics/weekQuery';
import {
  formatSets,
  formatTonnage,
  formatUpdatedAt,
  pendingNotice,
  type WeekTitle,
  weekTitles,
  weekViewState,
} from '../metrics/weekView';
import { useSession } from '../session/SessionProvider';
import { localIsoDate } from '../sets/format';
import { FOREIGN_DATA_TEXT } from '../sync/summary';
import { useSync } from '../sync/SyncProvider';

type Row = { kind: 'muscle'; item: MuscleWeeks } | { kind: 'exercise'; item: ExerciseWeeks };

/**
 * "Semana" (US-5.1): sets and tonnage of the current and the previous week, by muscle and by
 * exercise. Every number comes from the API (ADR-0004); offline it shows the last answer (D5).
 */
export default function WeekScreen() {
  const db = useDatabase();
  const queries = useQueryClient();
  const { client, apiUrl, userId } = useSession();
  const { summary, foreignData, completedCycles } = useSync();

  const source = useMemo(() => ({ queries, db, client, userId }), [queries, db, client, userId]);
  // Read only: the fetches are the ones below.
  const { data, dataUpdatedAt, isFetching, error } = useQuery<WeekMetrics>({
    queryKey: weekKey(userId),
    enabled: false,
  });

  // On every focus and after every finished sync cycle, so the numbers follow what was sent.
  useFocusEffect(
    useCallback(() => {
      // Read here only to run again when it changes.
      void completedCycles;
      void hydrateWeek(source).then(() => refreshWeek(source));
    }, [source, completedCycles]),
  );

  const state = weekViewState({
    data,
    updatedAt: dataUpdatedAt,
    isFetching,
    failure: error ? weekFailure(error) : null,
  });

  if (state.kind === 'loading') {
    return (
      <View style={[styles.screen, styles.centered]}>
        <ActivityIndicator size="large" />
      </View>
    );
  }
  if (state.kind === 'error') {
    return (
      <View style={[styles.screen, styles.centered]}>
        <Text style={styles.error}>{requestFailureMessage(state.failure, apiUrl)}</Text>
        <Button title="Tentar novamente" onPress={() => void refreshWeek(source)} />
      </View>
    );
  }

  const { metrics } = state;
  const titles = weekTitles(metrics, localIsoDate(new Date()));
  // The pending sets of a device with another user's data are not this user's.
  const notice = foreignData ? FOREIGN_DATA_TEXT : pendingNotice(summary);
  const sections: { title: string; data: Row[] }[] = [
    { title: 'Músculos', data: metrics.muscles.map((item) => ({ kind: 'muscle', item })) },
    { title: 'Exercícios', data: metrics.exercises.map((item) => ({ kind: 'exercise', item })) },
  ];

  return (
    <View style={styles.screen}>
      <View style={styles.top}>
        {notice && <Text style={foreignData ? styles.error : styles.notice}>{notice}</Text>}
        <Text style={styles.updated}>{formatUpdatedAt(state.updatedAt, state.refreshFailed)}</Text>
      </View>
      {/* Outside the list, so the columns keep their titles while it scrolls. */}
      <View style={[styles.columns, styles.columnTitles]}>
        <ColumnTitle {...titles.current} />
        <ColumnTitle {...titles.previous} />
      </View>
      <SectionList
        sections={sections}
        keyExtractor={(row) => (row.kind === 'muscle' ? row.item.slug : String(row.item.id))}
        renderSectionHeader={({ section }) => <Text style={styles.section}>{section.title}</Text>}
        renderSectionFooter={({ section }) =>
          section.data.length === 0 ? (
            <Text style={styles.empty}>Nenhuma série de trabalho nestas duas semanas.</Text>
          ) : null
        }
        renderItem={({ item: row }) => (
          <MetricRow row={row} current={titles.current.title} previous={titles.previous.title} />
        )}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        stickySectionHeadersEnabled={false}
      />
    </View>
  );
}

function ColumnTitle({ title, detail }: WeekTitle) {
  return (
    <View style={styles.column}>
      <Text style={styles.columnTitle}>{title}</Text>
      {detail && <Text style={styles.columnDetail}>{detail}</Text>}
    </View>
  );
}

function MetricRow({ row, current, previous }: { row: Row; current: string; previous: string }) {
  // The main lens comes first: sets for a muscle, tonnage for an exercise (ADR-0004).
  const lines = (totals: { sets: number; tonnage_kg: number }) => {
    const sets = formatSets(totals.sets);
    const tonnage = formatTonnage(totals.tonnage_kg);
    return row.kind === 'muscle' ? [sets, tonnage] : [tonnage, sets];
  };
  const now = lines(row.item.current);
  const before = lines(row.item.previous);
  return (
    <View
      style={styles.row}
      accessible
      accessibilityLabel={`${row.item.name}. ${current}: ${now.join(', ')}. ${previous}: ${before.join(', ')}.`}
    >
      <Text style={styles.name}>{row.item.name}</Text>
      <View style={styles.columns}>
        {[now, before].map(([main, secondary], index) => (
          <View key={index} style={styles.column}>
            <Text style={styles.main}>{main}</Text>
            <Text style={styles.secondary}>{secondary}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  centered: { alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 },
  top: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8, gap: 4 },
  notice: { fontSize: 14, color: '#8a5a00' },
  error: { fontSize: 14, color: '#b00020' },
  updated: { fontSize: 13, color: '#555' },
  columns: { flexDirection: 'row', gap: 12 },
  columnTitles: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#ccc',
  },
  column: { flex: 1 },
  columnTitle: { fontSize: 14, fontWeight: '600', color: '#111' },
  columnDetail: { fontSize: 12, color: '#555' },
  section: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
    backgroundColor: '#f2f2f2',
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  row: { paddingHorizontal: 16, paddingVertical: 10, gap: 4 },
  name: { fontSize: 15, color: '#111' },
  main: { fontSize: 16, fontWeight: '600', color: '#111' },
  secondary: { fontSize: 13, color: '#555' },
  empty: { fontSize: 15, color: '#555', textAlign: 'center', padding: 24 },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: '#ccc', marginLeft: 16 },
});
