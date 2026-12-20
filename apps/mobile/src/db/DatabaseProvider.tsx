import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import type { SqlDriver } from './driver';
import { openExpoDriver } from './expoDriver';
import { migrate } from './migrations';

const DatabaseContext = createContext<SqlDriver | null>(null);

export function useDatabase(): SqlDriver {
  const db = useContext(DatabaseContext);
  if (!db) throw new Error('useDatabase must be used inside <DatabaseProvider>');
  return db;
}

// Opened once per process, outside the session: local data survives sign-out (D6).
let opening: Promise<SqlDriver> | null = null;

function openDatabase(): Promise<SqlDriver> {
  opening ??= openExpoDriver().then(async (driver) => {
    await migrate(driver);
    return driver;
  });
  opening.catch(() => {
    opening = null;
  });
  return opening;
}

export function DatabaseProvider({ children }: { children: ReactNode }) {
  const [db, setDb] = useState<SqlDriver | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    openDatabase().then(
      (driver) => active && setDb(driver),
      () => active && setFailed(true),
    );
    return () => {
      active = false;
    };
  }, []);

  if (failed) {
    // A defect, not a network problem: there is nothing to retry.
    return (
      <View style={styles.center}>
        <Text style={styles.error}>
          Não foi possível abrir os dados do aparelho. Feche e abra o app de novo.
        </Text>
      </View>
    );
  }
  if (!db) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }
  return <DatabaseContext.Provider value={db}>{children}</DatabaseContext.Provider>;
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  error: { fontSize: 15, color: '#b00020', textAlign: 'center' },
});
