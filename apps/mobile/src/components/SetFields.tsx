import type { LoadType } from '@gymvol/api-client';
import {
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  type TextInputProps,
  View,
} from 'react-native';

import type { SetFieldErrors } from '../sets/setErrors';
import { NOTES_MAX_LENGTH, notesLength, type SetFormValues, toggleSign } from '../sets/setForm';

/** Load (with "±" for body weight), reps, warm-up and note: the fields of a set form. */
export function SetFields({
  loadType,
  form,
  errors,
  onChange,
}: {
  loadType: LoadType;
  form: SetFormValues;
  errors: SetFieldErrors;
  onChange(values: Partial<SetFormValues>): void;
}) {
  const bodyweight = loadType === 'bodyweight';
  return (
    <>
      <View style={styles.field}>
        <Text style={styles.label}>{bodyweight ? 'Sobrecarga (kg)' : 'Carga (kg)'}</Text>
        <View style={styles.weightRow}>
          {bodyweight && (
            <Pressable
              style={({ pressed }) => [styles.signButton, pressed && styles.pressed]}
              onPress={() => onChange({ weight: toggleSign(form.weight) })}
              accessibilityRole="button"
              accessibilityLabel="Trocar o sinal da sobrecarga"
            >
              <Text style={styles.signText}>±</Text>
            </Pressable>
          )}
          <TextInput
            style={[formStyles.input, styles.flex, errors.weight_kg ? formStyles.inputError : null]}
            value={form.weight}
            onChangeText={(weight) => onChange({ weight })}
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
        {errors.weight_kg && <Text style={formStyles.fieldError}>{errors.weight_kg}</Text>}
      </View>

      <Field
        label="Repetições"
        value={form.reps}
        onChangeText={(reps) => onChange({ reps })}
        error={errors.reps}
        keyboardType="number-pad"
      />

      <View style={styles.switchRow}>
        <Text style={styles.label}>Aquecimento</Text>
        <Switch
          value={form.isWarmup}
          onValueChange={(isWarmup) => onChange({ isWarmup })}
          accessibilityLabel="Aquecimento"
        />
      </View>

      <Field
        label={`Nota (opcional) · ${notesLength(form.notes)}/${NOTES_MAX_LENGTH}`}
        value={form.notes}
        onChangeText={(notes) => onChange({ notes })}
        error={errors.notes}
        multiline
        maxLength={NOTES_MAX_LENGTH}
        style={[formStyles.input, styles.notes, errors.notes ? formStyles.inputError : null]}
      />
    </>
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
      <TextInput
        style={style ?? [formStyles.input, error ? formStyles.inputError : null]}
        {...input}
      />
      {error && <Text style={formStyles.fieldError}>{error}</Text>}
    </View>
  );
}

/** Styles shared by the set forms ("Registrar série" and "Editar série"). */
export const formStyles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 },
  form: { padding: 24, gap: 16 },
  exerciseRow: { gap: 8 },
  exerciseName: { fontSize: 18, fontWeight: '600', color: '#111' },
  source: { fontSize: 13, color: '#555' },
  link: { fontSize: 15, color: '#1565c0', paddingVertical: 4 },
  input: {
    borderWidth: 1,
    borderColor: '#bbb',
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
  },
  inputError: { borderColor: '#b00020' },
  fieldError: { fontSize: 13, color: '#b00020' },
  error: { fontSize: 15, color: '#b00020', textAlign: 'center' },
  text: { fontSize: 16, color: '#111' },
});

const styles = StyleSheet.create({
  flex: { flex: 1 },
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
  notes: { minHeight: 80, textAlignVertical: 'top' },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
