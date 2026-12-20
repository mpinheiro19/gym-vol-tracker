import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { MissingApiUrl } from '../components/MissingApiUrl';
import { API_URL } from '../config';
import { SessionProvider, useSession } from '../session/SessionProvider';

export default function RootLayout() {
  if (!API_URL) {
    return <MissingApiUrl />;
  }
  return (
    <SessionProvider apiUrl={API_URL}>
      <Routes />
      <StatusBar style="auto" />
    </SessionProvider>
  );
}

function Routes() {
  const { status } = useSession();

  if (status === 'loading') {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" />
      </View>
    );
  }
  const signedIn = status === 'signedIn';
  // Screens behind a false guard leave the stack: "back" never reopens them after sign-out.
  return (
    <Stack>
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="index" options={{ title: 'Perfil' }} />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="login" options={{ title: 'Entrar' }} />
      </Stack.Protected>
    </Stack>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
