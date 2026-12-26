import { Link, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { CatalogProvider } from '../catalog/CatalogProvider';
import { MissingApiUrl } from '../components/MissingApiUrl';
import { API_URL } from '../config';
import { DatabaseProvider } from '../db/DatabaseProvider';
import { MetricsQueryProvider } from '../metrics/MetricsQueryProvider';
import { SessionProvider, useSession } from '../session/SessionProvider';
import { SyncProvider } from '../sync/SyncProvider';

export default function RootLayout() {
  if (!API_URL) {
    return <MissingApiUrl />;
  }
  return (
    <DatabaseProvider>
      <SessionProvider apiUrl={API_URL}>
        <Routes />
        <StatusBar style="auto" />
      </SessionProvider>
    </DatabaseProvider>
  );
}

function Routes() {
  const { status, sessionKey } = useSession();

  if (status === 'loading') {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" />
      </View>
    );
  }
  const signedIn = status === 'signedIn';
  // Screens behind a false guard leave the stack: "back" never reopens them after sign-out.
  // The catalog, metrics and sync states are dropped with the session (key): nothing of a session
  // is left for the next one (ADR-0020).
  return (
    <CatalogProvider key={sessionKey ?? 'signedOut'}>
      <MetricsQueryProvider>
        <SyncProvider>
          <Stack>
            <Stack.Protected guard={signedIn}>
              <Stack.Screen
                name="index"
                options={{ title: 'Hoje', headerRight: () => <HeaderLinks /> }}
              />
              <Stack.Screen name="sets/new" options={{ title: 'Registrar série' }} />
              <Stack.Screen name="sets/[clientId]" options={{ title: 'Editar série' }} />
              <Stack.Screen
                name="week"
                options={{ title: 'Semana', headerRight: () => <DeloadsLink /> }}
              />
              <Stack.Screen name="deloads" options={{ title: 'Semanas de deload' }} />
              <Stack.Screen name="profile" options={{ title: 'Perfil' }} />
              <Stack.Screen name="exercises/index" options={{ title: 'Exercícios' }} />
              <Stack.Screen name="exercises/[id]" options={{ title: 'Exercício' }} />
            </Stack.Protected>
            <Stack.Protected guard={!signedIn}>
              <Stack.Screen name="login" options={{ title: 'Entrar' }} />
            </Stack.Protected>
          </Stack>
        </SyncProvider>
      </MetricsQueryProvider>
    </CatalogProvider>
  );
}

function HeaderLinks() {
  return (
    <View style={styles.headerLinks}>
      <Link href="/exercises" asChild>
        <Pressable accessibilityRole="button" hitSlop={8}>
          <Text style={styles.headerLink}>Exercícios</Text>
        </Pressable>
      </Link>
      <Link href="/profile" asChild>
        <Pressable accessibilityRole="button" hitSlop={8}>
          <Text style={styles.headerLink}>Perfil</Text>
        </Pressable>
      </Link>
    </View>
  );
}

function DeloadsLink() {
  return (
    <Link href="/deloads" asChild>
      <Pressable accessibilityRole="button" hitSlop={8}>
        <Text style={styles.headerLink}>Deloads</Text>
      </Pressable>
    </Link>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  headerLinks: { flexDirection: 'row', gap: 20 },
  headerLink: { fontSize: 16, color: '#1565c0' },
});
