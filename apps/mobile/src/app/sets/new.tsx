import type { Exercise, SetIn } from '@gymvol/api-client';
import { randomUUID } from 'expo-crypto';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Button,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  View,
} from 'react-native';

import { ExercisePicker } from '../../components/ExercisePicker';
import { ForeignDataNotice } from '../../components/ForeignDataNotice';
import { formStyles as styles, SetFields } from '../../components/SetFields';
import { getSet, lastSetForPrefill, recordSet } from '../../local/sets';
import type { SetExerciseCopy } from '../../local/types';
import { formatClock } from '../../sets/format';
import {
  exerciseCopy,
  exerciseCopyOf,
  isUntouched,
  prefillForm,
  repeatForm,
} from '../../sets/prefill';
import type { SetFieldErrors } from '../../sets/setErrors';
import { EMPTY_SET_FORM, parseSetForm, type SetFormValues } from '../../sets/setForm';
import { useSync } from '../../sync/SyncProvider';

/**
 * "Registrar série": pick an exercise, then fill in the set (US-2.1, US-2.3, US-2.5). The form
 * comes with the last set of the exercise (RF-B2, D2). With `repeat=<client_id>` ("Repetir" in
 * "Hoje", US-2.2, D1), it opens on the form with the values of that set; nothing is saved
 * before "Salvar".
 */
export default function NewSetScreen() {
  const { repeat } = useLocalSearchParams<{ repeat?: string }>();
  const { userDb: db, foreignData } = useSync();
  const [exercise, setExercise] = useState<SetExerciseCopy | null>(null);
  const [picking, setPicking] = useState(!repeat);
  const [form, setForm] = useState<SetFormValues>(EMPTY_SET_FORM);
  // What the last prefill put in the form: another exercise may replace it until the user edits.
  const prefilled = useRef<SetFormValues | null>(null);
  const [source, setSource] = useState<string | null>(null);
  // Kept here, not in SetForm, so they survive "Trocar exercício" (QA round 1, finding 1).
  // One id per set: the outbox sends it with every retry, so the API never stores it twice.
  const [clientId] = useState(() => randomUUID());
  // The set happened at the first "Salvar"; a retry after a local storage error keeps it.
  const performedAt = useRef<string | null>(null);

  function stampPerformedAt(): string {
    performedAt.current ??= new Date().toISOString();
    return performedAt.current;
  }

  useEffect(() => {
    if (!repeat) return;
    let active = true;
    getSet(db, repeat).then(
      (set) => {
        if (!active) return;
        if (!set || set.deleted_at !== null) {
          // The set is gone (deleted or unknown): the normal flow, with the picker.
          setPicking(true);
          return;
        }
        const values = repeatForm(set);
        prefilled.current = values;
        setExercise(exerciseCopyOf(set));
        setForm(values);
        setSource(
          `Valores da série das ${formatClock(new Date(set.performed_at))}. ` +
            'Ajuste o que quiser e toque em Salvar.',
        );
      },
      () => active && setPicking(true),
    );
    return () => {
      active = false;
    };
  }, [db, repeat]);

  function choose(chosen: Exercise) {
    setExercise(exerciseCopy(chosen));
    setPicking(false);
    setSource(null);
    lastSetForPrefill(db, chosen.id).then(
      (last) => {
        const prefill = prefillForm(last);
        setSource(prefill.source);
        setForm((current) => {
          if (!isUntouched(current, prefilled.current)) return current;
          prefilled.current = prefill.form;
          return prefill.form;
        });
      },
      () => undefined,
    );
  }

  if (foreignData) return <ForeignDataNotice />;
  if (picking) {
    return <ExercisePicker onSelect={choose} />;
  }
  if (!exercise) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }
  return (
    <SetForm
      exercise={exercise}
      form={form}
      source={source}
      onChange={setForm}
      clientId={clientId}
      stampPerformedAt={stampPerformedAt}
      onChangeExercise={() => setPicking(true)}
    />
  );
}

function SetForm({
  exercise,
  form,
  source,
  onChange,
  onChangeExercise,
  clientId,
  stampPerformedAt,
}: {
  exercise: SetExerciseCopy;
  form: SetFormValues;
  source: string | null;
  onChange(form: SetFormValues): void;
  onChangeExercise(): void;
  clientId: string;
  stampPerformedAt(): string;
}) {
  const sync = useSync();
  const [errors, setErrors] = useState<SetFieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function update(values: Partial<SetFormValues>) {
    onChange({ ...form, ...values });
    setMessage(null);
  }

  async function save() {
    const parsed = parseSetForm(form, exercise.load_type);
    if (!parsed.ok) {
      setErrors(parsed.errors);
      setMessage('Corrija os campos destacados.');
      return;
    }
    const performedAt = stampPerformedAt();
    const item: SetIn = {
      client_id: clientId,
      exercise_id: exercise.id,
      ...parsed.input,
      performed_at: performedAt,
      // Stamped at the local save: the version that last-write-wins compares (ADR-0006).
      updated_at: new Date().toISOString(),
    };
    setSaving(true);
    setErrors({});
    setMessage(null);
    try {
      // Local first, online or not (D3): the set is on the device before anything is sent.
      // The API's verdict (e.g. assistance too large) shows on the set in "Hoje" (D1).
      await recordSet(sync.userDb, item, exercise);
    } catch {
      setSaving(false);
      setMessage('Não foi possível salvar no aparelho.');
      return;
    }
    sync.changed();
    sync.request('saved');
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
        <View style={styles.exerciseRow}>
          <Text style={styles.exerciseName}>{exercise.name}</Text>
          {source && <Text style={styles.source}>{source}</Text>}
          <Text
            style={styles.link}
            onPress={() => router.push(`/exercises/${exercise.id}`)}
            accessibilityRole="link"
          >
            Ver histórico
          </Text>
          <Button title="Trocar exercício" onPress={onChangeExercise} disabled={saving} />
        </View>

        <SetFields loadType={exercise.load_type} form={form} errors={errors} onChange={update} />

        {message && <Text style={styles.error}>{message}</Text>}
        <Button title={saving ? 'Salvando…' : 'Salvar'} onPress={save} disabled={saving} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
