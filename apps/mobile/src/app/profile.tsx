import type { Profile } from '@gymvol/api-client';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Button,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  View,
} from 'react-native';

import { classifyError } from '../api/errors';
import {
  failureFromResponse,
  profileFieldErrors,
  type RequestFailure,
  requestFailureMessage,
} from '../api/messages';
import {
  type FieldErrors,
  parseProfileForm,
  profileToForm,
  type ProfileFormValues,
} from '../profileForm';
import { useSession } from '../session/SessionProvider';
import { signOutWarning } from '../sync/summary';
import { useSync } from '../sync/SyncProvider';

type Load = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'loaded' };

export default function ProfileScreen() {
  const { client, apiUrl, signOut } = useSession();
  const { summary, foreignData } = useSync();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [profile, setProfile] = useState<Profile | null>(null);
  const [form, setForm] = useState<ProfileFormValues | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  const failureMessage = useCallback(
    (failure: RequestFailure) => requestFailureMessage(failure, apiUrl),
    [apiUrl],
  );

  const fetchProfile = useCallback(async () => {
    setLoad({ kind: 'loading' });
    try {
      const { data, response } = await client.GET('/profile');
      if (data) {
        setProfile(data);
        setForm(profileToForm(data));
        setLoad({ kind: 'loaded' });
      } else if (response.status !== 401) {
        // On 401 the session has ended and the layout already moved to the login screen.
        setLoad({ kind: 'error', message: failureMessage(failureFromResponse(response)) });
      }
    } catch (err) {
      setLoad({ kind: 'error', message: failureMessage({ kind: classifyError(err) }) });
    }
  }, [client, failureMessage]);

  useEffect(() => {
    void fetchProfile();
  }, [fetchProfile]);

  function update(field: keyof ProfileFormValues, value: string) {
    setForm((current) => (current ? { ...current, [field]: value } : current));
    setSaveMessage(null);
  }

  async function save() {
    if (!form) return;
    const parsed = parseProfileForm(form);
    if (!parsed.ok) {
      setFieldErrors(parsed.errors);
      setSaveMessage({ ok: false, text: 'Corrija os campos destacados.' });
      return;
    }
    setSaving(true);
    setFieldErrors({});
    setSaveMessage(null);
    try {
      const { data, error, response } = await client.PATCH('/profile', { body: parsed.update });
      if (data) {
        setProfile(data);
        setForm(profileToForm(data));
        setSaveMessage({ ok: true, text: 'Perfil salvo.' });
      } else if (response.status === 422) {
        setFieldErrors(profileFieldErrors(error));
        setSaveMessage({ ok: false, text: 'Corrija os campos destacados. Nada foi salvo.' });
      } else if (response.status !== 401) {
        setSaveMessage({ ok: false, text: failureMessage(failureFromResponse(response)) });
      }
    } catch (err) {
      setSaveMessage({ ok: false, text: failureMessage({ kind: classifyError(err) }) });
    } finally {
      setSaving(false);
    }
  }

  async function doSignOut() {
    setSigningOut(true);
    await signOut();
  }

  function handleSignOut() {
    // The device data are kept (D6): only warn that they wait for the next sign-in.
    // Another user's pending sets are not a reason to warn this one (D7).
    const warning = foreignData ? null : signOutWarning(summary);
    if (!warning) {
      void doSignOut();
      return;
    }
    Alert.alert('Sair?', warning, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Sair', style: 'destructive', onPress: () => void doSignOut() },
    ]);
  }

  if (load.kind === 'loading' || (load.kind === 'loaded' && (!form || !profile))) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }
  if (load.kind === 'error' || !form || !profile) {
    return (
      <View style={styles.center}>
        <Text style={styles.error}>
          {load.kind === 'error' ? load.message : 'Perfil indisponível.'}
        </Text>
        <Button title="Tentar novamente" onPress={fetchProfile} />
        <Button title="Sair" onPress={handleSignOut} disabled={signingOut} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <Text style={styles.email}>{profile.email}</Text>
        <Field
          label="Nome"
          value={form.name}
          onChangeText={(v) => update('name', v)}
          error={fieldErrors.name}
          autoCapitalize="words"
        />
        <Field
          label="Peso (kg)"
          value={form.weight}
          onChangeText={(v) => update('weight', v)}
          error={fieldErrors.weight_kg}
          keyboardType="decimal-pad"
        />
        <Field
          label="Altura (cm, opcional)"
          value={form.height}
          onChangeText={(v) => update('height', v)}
          error={fieldErrors.height_cm}
          keyboardType="decimal-pad"
        />
        <Field
          label="Data de nascimento (DD/MM/AAAA, opcional)"
          value={form.birthDate}
          onChangeText={(v) => update('birthDate', v)}
          error={fieldErrors.birth_date}
          keyboardType="numbers-and-punctuation"
          placeholder="DD/MM/AAAA"
        />
        <Field
          label="Limiar de tendência (%)"
          value={form.trendThreshold}
          onChangeText={(v) => update('trendThreshold', v)}
          error={fieldErrors.trend_threshold_percent}
          keyboardType="number-pad"
        />
        <View style={styles.field}>
          <Text style={styles.label}>Fuso horário</Text>
          <Text style={styles.readOnly}>{profile.timezone}</Text>
        </View>
        {saveMessage && (
          <Text style={saveMessage.ok ? styles.success : styles.error}>{saveMessage.text}</Text>
        )}
        <Button title={saving ? 'Salvando…' : 'Salvar'} onPress={save} disabled={saving} />
        <View style={styles.signOut}>
          <Button
            title={signingOut ? 'Saindo…' : 'Sair'}
            onPress={handleSignOut}
            disabled={signingOut}
            color="#b00020"
          />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Field({ label, error, ...input }: { label: string; error?: string } & TextInputProps) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput style={[styles.input, error ? styles.inputError : null]} {...input} />
      {error && <Text style={styles.fieldError}>{error}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: '#fff' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 },
  container: { padding: 24, gap: 16 },
  email: { fontSize: 14, color: '#555' },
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
  inputError: { borderColor: '#b00020' },
  readOnly: { fontSize: 16, paddingVertical: 10, color: '#333' },
  fieldError: { fontSize: 13, color: '#b00020' },
  error: { fontSize: 15, color: '#b00020', textAlign: 'center' },
  success: { fontSize: 15, color: '#1b7a2e', textAlign: 'center' },
  signOut: { marginTop: 24 },
});
