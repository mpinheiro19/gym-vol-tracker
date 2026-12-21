import type { Exercise, SetIn } from '@gymvol/api-client';
import { randomUUID } from 'expo-crypto';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Button,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  type TextInputProps,
  View,
} from 'react-native';

import { useCatalog } from '../../catalog/CatalogProvider';
import { ExerciseList } from '../../components/ExerciseList';
import { useDatabase } from '../../db/DatabaseProvider';
import { recordSet } from '../../local/sets';
import type { SetFieldErrors } from '../../sets/setErrors';
import {
  EMPTY_SET_FORM,
  NOTES_MAX_LENGTH,
  notesLength,
  parseSetForm,
  type SetFormValues,
  toggleSign,
} from '../../sets/setForm';
import { useSync } from '../../sync/SyncProvider';

/** "Registrar série": pick an exercise, then fill in the set (US-2.1, US-2.3, US-2.5). */
export default function NewSetScreen() {
  const [exercise, setExercise] = useState<Exercise | null>(null);
  const [form, setForm] = useState<SetFormValues>(EMPTY_SET_FORM);
  // Kept here, not in SetForm, so they survive "Trocar exercício" (QA round 1, finding 1).
  // One id per set: the outbox sends it with every retry, so the API never stores it twice.
  const [clientId] = useState(() => randomUUID());
  // The set happened at the first "Salvar"; a retry after a local storage error keeps it.
  const performedAt = useRef<string | null>(null);

  function stampPerformedAt(): string {
    performedAt.current ??= new Date().toISOString();
    return performedAt.current;
  }

  if (!exercise) {
    return <ExercisePicker onSelect={setExercise} />;
  }
  return (
    <SetForm
      exercise={exercise}
      form={form}
      onChange={setForm}
      clientId={clientId}
      stampPerformedAt={stampPerformedAt}
      onChangeExercise={() => setExercise(null)}
    />
  );
}

function ExercisePicker({ onSelect }: { onSelect(exercise: Exercise): void }) {
  const { status, exercises, reload } = useCatalog();

  useEffect(() => {
    // Every time the picker opens: a cached list stays on the screen while it refreshes, and
    // offline the cache is used without an error (slice 004). "Tentar novamente" covers the rest.
    void reload();
  }, [reload]);

  if (status.kind === 'error') {
    return (
      <View style={styles.center}>
        <Text style={styles.error}>{status.message}</Text>
        <Button title="Tentar novamente" onPress={reload} />
      </View>
    );
  }
  if (status.kind !== 'loaded' && exercises.length === 0) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }
  return (
    <View style={styles.screen}>
      <Text style={styles.step}>Escolha o exercício</Text>
      <ExerciseList exercises={exercises} onSelect={onSelect} />
    </View>
  );
}

function SetForm({
  exercise,
  form,
  onChange,
  onChangeExercise,
  clientId,
  stampPerformedAt,
}: {
  exercise: Exercise;
  form: SetFormValues;
  onChange(form: SetFormValues): void;
  onChangeExercise(): void;
  clientId: string;
  stampPerformedAt(): string;
}) {
  const db = useDatabase();
  const sync = useSync();
  const [errors, setErrors] = useState<SetFieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const bodyweight = exercise.load_type === 'bodyweight';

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
      await recordSet(db, item, exercise);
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
          <Button title="Trocar exercício" onPress={onChangeExercise} disabled={saving} />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>{bodyweight ? 'Sobrecarga (kg)' : 'Carga (kg)'}</Text>
          <View style={styles.weightRow}>
            {bodyweight && (
              <Pressable
                style={({ pressed }) => [styles.signButton, pressed && styles.pressed]}
                onPress={() => update({ weight: toggleSign(form.weight) })}
                accessibilityRole="button"
                accessibilityLabel="Trocar o sinal da sobrecarga"
              >
                <Text style={styles.signText}>±</Text>
              </Pressable>
            )}
            <TextInput
              style={[styles.input, styles.flex, errors.weight_kg ? styles.inputError : null]}
              value={form.weight}
              onChangeText={(weight) => update({ weight })}
              keyboardType="decimal-pad"
              placeholder={bodyweight ? '0' : 'ex.: 22,5'}
              accessibilityLabel={bodyweight ? 'Sobrecarga em kg' : 'Carga em kg'}
            />
          </View>
          <Text style={styles.hint}>
            {bodyweight
              ? '0 = só o corpo · positivo = lastro · negativo = assistência.'
              : 'Halteres e unilaterais: o peso de um lado.'}
          </Text>
          {errors.weight_kg && <Text style={styles.fieldError}>{errors.weight_kg}</Text>}
        </View>

        <Field
          label="Repetições"
          value={form.reps}
          onChangeText={(reps) => update({ reps })}
          error={errors.reps}
          keyboardType="number-pad"
        />

        <View style={styles.switchRow}>
          <Text style={styles.label}>Aquecimento</Text>
          <Switch
            value={form.isWarmup}
            onValueChange={(isWarmup) => update({ isWarmup })}
            accessibilityLabel="Aquecimento"
          />
        </View>

        <Field
          label={`Nota (opcional) · ${notesLength(form.notes)}/${NOTES_MAX_LENGTH}`}
          value={form.notes}
          onChangeText={(notes) => update({ notes })}
          error={errors.notes}
          multiline
          maxLength={NOTES_MAX_LENGTH}
          style={[styles.input, styles.notes, errors.notes ? styles.inputError : null]}
        />

        {message && <Text style={styles.error}>{message}</Text>}
        <Button title={saving ? 'Salvando…' : 'Salvar'} onPress={save} disabled={saving} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Field({
  label,
  error,
  style,
  ...input
}: { label: string; error?: string } & TextInputProps) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput style={style ?? [styles.input, error ? styles.inputError : null]} {...input} />
      {error && <Text style={styles.fieldError}>{error}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 },
  step: { fontSize: 14, color: '#555', paddingHorizontal: 16, paddingTop: 16 },
  form: { padding: 24, gap: 16 },
  exerciseRow: { gap: 8 },
  exerciseName: { fontSize: 18, fontWeight: '600', color: '#111' },
  field: { gap: 4 },
  label: { fontSize: 14, color: '#333' },
  hint: { fontSize: 13, color: '#555' },
  weightRow: { flexDirection: 'row', gap: 8 },
  signButton: {
    width: 48,
    borderWidth: 1,
    borderColor: '#bbb',
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  signText: { fontSize: 20, color: '#1565c0' },
  pressed: { backgroundColor: '#eee' },
  input: {
    borderWidth: 1,
    borderColor: '#bbb',
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
  },
  notes: { minHeight: 80, textAlignVertical: 'top' },
  inputError: { borderColor: '#b00020' },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  fieldError: { fontSize: 13, color: '#b00020' },
  error: { fontSize: 15, color: '#b00020', textAlign: 'center' },
});
