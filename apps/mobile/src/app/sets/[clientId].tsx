import type { Exercise } from '@gymvol/api-client';
import DateTimePicker, {
  DateTimePickerAndroid,
  type DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Button,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { ExercisePicker } from '../../components/ExercisePicker';
import { ForeignDataNotice } from '../../components/ForeignDataNotice';
import { formStyles, SetFields } from '../../components/SetFields';
import { deleteSet, editSet, getSet } from '../../local/sets';
import type { LocalSet, SetExerciseCopy } from '../../local/types';
import { formatClock, formatDate } from '../../sets/format';
import { PERFORMED_AT_MIN, performedAtError, withDate, withTime } from '../../sets/performedAt';
import { exerciseCopy, exerciseCopyOf, formFromSet, isUnchanged } from '../../sets/prefill';
import { type SetFieldErrors, setErrorMessage } from '../../sets/setErrors';
import { parseSetForm, type SetFormValues } from '../../sets/setForm';
import { useSync } from '../../sync/SyncProvider';

type Loaded = { kind: 'loading' } | { kind: 'missing' } | { kind: 'loaded'; set: LocalSet };

/**
 * "Editar série" (US-2.4): every field of the set, including the exercise and the date and time
 * (D3), and "Excluir" (D4). Saved on the device first as a new version of the same set.
 */
export default function EditSetScreen() {
  const { clientId } = useLocalSearchParams<{ clientId: string }>();
  const { userDb: db, foreignData } = useSync();
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' });

  useEffect(() => {
    let active = true;
    getSet(db, clientId).then(
      (set) => {
        if (!active) return;
        setLoaded(set && set.deleted_at === null ? { kind: 'loaded', set } : { kind: 'missing' });
      },
      () => active && setLoaded({ kind: 'missing' }),
    );
    return () => {
      active = false;
    };
  }, [db, clientId]);

  if (foreignData) return <ForeignDataNotice />;
  if (loaded.kind === 'loading') {
    return (
      <View style={formStyles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }
  if (loaded.kind === 'missing') {
    return <Missing message="Série não encontrada." />;
  }
  return <EditForm set={loaded.set} />;
}

function Missing({ message }: { message: string }) {
  return (
    <View style={formStyles.center}>
      <Text style={formStyles.text}>{message}</Text>
      <Button title="Voltar" onPress={goBack} />
    </View>
  );
}

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

function EditForm({ set }: { set: LocalSet }) {
  const sync = useSync();
  const [exercise, setExercise] = useState<SetExerciseCopy>(() => exerciseCopyOf(set));
  const [picking, setPicking] = useState(false);
  const [form, setForm] = useState<SetFormValues>(() => formFromSet(set));
  const [performedAt, setPerformedAt] = useState(() => new Date(set.performed_at));
  const [errors, setErrors] = useState<SetFieldErrors>({});
  const [dateError, setDateError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [gone, setGone] = useState(false);

  if (gone) return <Missing message="Esta série foi excluída." />;
  if (picking) {
    return (
      <ExercisePicker
        onSelect={(chosen: Exercise) => {
          setExercise(exerciseCopy(chosen));
          setPicking(false);
          setMessage(null);
        }}
      />
    );
  }

  function update(values: Partial<SetFormValues>) {
    setForm((current) => ({ ...current, ...values }));
    setMessage(null);
  }

  function pick(mode: 'date' | 'time') {
    const onChange = (event: DateTimePickerEvent, picked?: Date) => {
      if (event.type !== 'set' || !picked) return;
      setPerformedAt((current) =>
        mode === 'date' ? withDate(current, picked) : withTime(current, picked),
      );
      setDateError(null);
      setMessage(null);
    };
    DateTimePickerAndroid.open({
      value: performedAt,
      mode,
      is24Hour: true,
      onChange,
      ...(mode === 'date' ? { maximumDate: new Date(), minimumDate: PERFORMED_AT_MIN } : {}),
    });
  }

  async function save() {
    const parsed = parseSetForm(form, exercise.load_type);
    const timeError = performedAtError(performedAt, new Date());
    setErrors(parsed.ok ? {} : parsed.errors);
    setDateError(timeError);
    if (!parsed.ok || timeError) {
      setMessage('Corrija os campos destacados.');
      return;
    }
    const performed = performedAt.toISOString();
    if (isUnchanged(set, exercise, parsed.input, performed)) {
      // Nothing changed: no new version, no push (plan P7).
      goBack();
      return;
    }
    setBusy(true);
    setMessage(null);
    let saved: LocalSet | null;
    try {
      saved = await editSet(sync.userDb, set.client_id, {
        exercise,
        input: parsed.input,
        performed_at: performed,
      });
    } catch {
      setBusy(false);
      setMessage('Não foi possível salvar no aparelho.');
      return;
    }
    if (!saved) {
      setGone(true);
      return;
    }
    sync.changed();
    sync.request('saved');
    goBack();
  }

  function confirmDelete() {
    Alert.alert('Excluir série?', 'Ela sai de "Hoje" e do histórico.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Excluir', style: 'destructive', onPress: () => void remove() },
    ]);
  }

  async function remove() {
    setBusy(true);
    setMessage(null);
    try {
      await deleteSet(sync.userDb, set.client_id);
    } catch {
      setBusy(false);
      setMessage('Não foi possível excluir no aparelho.');
      return;
    }
    sync.changed();
    sync.request('saved');
    goBack();
  }

  return (
    <KeyboardAvoidingView
      style={formStyles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={formStyles.form} keyboardShouldPersistTaps="handled">
        {set.sync_state === 'error' && (
          <Text style={styles.rejected}>Não enviada · {setErrorMessage(set.error_code)}</Text>
        )}
        <View style={formStyles.exerciseRow}>
          <Text style={formStyles.exerciseName}>{exercise.name}</Text>
          {!exercise.is_active && <Text style={formStyles.source}>Exercício desativado.</Text>}
          <Text
            style={formStyles.link}
            onPress={() => router.push(`/exercises/${exercise.id}`)}
            accessibilityRole="link"
          >
            Ver histórico
          </Text>
          <Button title="Trocar exercício" onPress={() => setPicking(true)} disabled={busy} />
        </View>

        <SetFields loadType={exercise.load_type} form={form} errors={errors} onChange={update} />

        <View style={styles.dateField}>
          <Text style={styles.label}>Data e hora</Text>
          {Platform.OS === 'android' ? (
            <View style={styles.dateRow}>
              <View style={styles.flex}>
                <Button
                  title={`Data: ${formatDate(performedAt)}`}
                  onPress={() => pick('date')}
                  disabled={busy}
                />
              </View>
              <View style={styles.flex}>
                <Button
                  title={`Hora: ${formatClock(performedAt)}`}
                  onPress={() => pick('time')}
                  disabled={busy}
                />
              </View>
            </View>
          ) : (
            <DateTimePicker
              value={performedAt}
              mode="datetime"
              maximumDate={new Date()}
              minimumDate={PERFORMED_AT_MIN}
              onChange={(_, picked) => picked && setPerformedAt(picked)}
            />
          )}
          {dateError && <Text style={formStyles.fieldError}>{dateError}</Text>}
        </View>

        {message && <Text style={formStyles.error}>{message}</Text>}
        <Button title={busy ? 'Salvando…' : 'Salvar'} onPress={save} disabled={busy} />
        <View style={styles.delete}>
          <Button title="Excluir" color="#b00020" onPress={confirmDelete} disabled={busy} />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  rejected: { fontSize: 14, color: '#b00020' },
  label: { fontSize: 14, color: '#333' },
  dateField: { gap: 6 },
  dateRow: { flexDirection: 'row', gap: 8 },
  delete: { marginTop: 24 },
});
