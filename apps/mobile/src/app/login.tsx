import { useState } from 'react';
import {
  Button,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { loginFailureMessage } from '../api/messages';
import { HealthStatus } from '../components/HealthStatus';
import { useSession } from '../session/SessionProvider';

export default function LoginScreen() {
  const { signIn, notice, apiUrl } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setSubmitting(true);
    setError(null);
    const failure = await signIn(email.trim(), password);
    setSubmitting(false);
    if (failure) {
      setError(loginFailureMessage(failure, apiUrl));
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        {notice === 'expired' && (
          <Text style={styles.notice}>Sua sessão expirou. Entre de novo.</Text>
        )}
        <View style={styles.field}>
          <Text style={styles.label}>E-mail</Text>
          <TextInput
            style={styles.input}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            textContentType="username"
            editable={!submitting}
          />
        </View>
        <View style={styles.field}>
          <Text style={styles.label}>Senha</Text>
          <TextInput
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete="current-password"
            textContentType="password"
            editable={!submitting}
            onSubmitEditing={submit}
          />
        </View>
        {error && <Text style={styles.error}>{error}</Text>}
        <Button
          title={submitting ? 'Entrando…' : 'Entrar'}
          onPress={submit}
          disabled={submitting || !email.trim() || !password}
        />
        <View style={styles.health}>
          <HealthStatus apiUrl={apiUrl} />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: '#fff' },
  container: { flexGrow: 1, justifyContent: 'center', padding: 24, gap: 16 },
  field: { gap: 4 },
  label: { fontSize: 14, color: '#333' },
  input: {
    borderWidth: 1,
    borderColor: '#bbb',
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
  },
  notice: { fontSize: 15, color: '#8a5a00', textAlign: 'center' },
  error: { fontSize: 15, color: '#b00020', textAlign: 'center' },
  health: { marginTop: 24 },
});
