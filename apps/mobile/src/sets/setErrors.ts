/** Messages for a 422 from POST /sets/sync (FastAPI shape: loc + type per error). */

export type SetErrorField = 'weight_kg' | 'reps' | 'notes' | 'exercise_id' | 'performed_at';
export type SetFieldErrors = Partial<Record<SetErrorField, string>>;

interface ValidationItem {
  loc?: unknown;
  type?: unknown;
}

const BY_TYPE: Record<string, string> = {
  assistance_exceeds_body_weight: 'A assistência precisa ser menor que o seu peso do perfil.',
  negative_external_load: 'Carga não pode ser negativa neste exercício.',
  performed_at_in_future: 'O relógio do aparelho parece adiantado. Confira a hora e tente de novo.',
  unknown_exercise: 'Exercício não encontrado. Escolha outro.',
};

const BY_FIELD: Record<SetErrorField, string> = {
  weight_kg: 'Carga deve estar entre -400 e 1000 kg, com até 2 casas decimais.',
  reps: 'Informe as repetições (inteiro de 1 a 1000).',
  notes: 'A nota pode ter até 300 caracteres.',
  exercise_id: 'Exercício inválido. Escolha outro.',
  performed_at: 'Data e hora da série inválidas.',
};

function isField(value: unknown): value is SetErrorField {
  return typeof value === 'string' && value in BY_FIELD;
}

/** One message per field; the first error of a field wins. Unknown fields are left out. */
export function setFieldErrors(body: unknown): SetFieldErrors {
  const detail = (body as { detail?: unknown } | null)?.detail;
  const errors: SetFieldErrors = {};
  if (!Array.isArray(detail)) return errors;
  for (const item of detail as ValidationItem[]) {
    const loc = Array.isArray(item?.loc) ? item.loc : [];
    const field = loc[loc.length - 1];
    if (!isField(field) || errors[field]) continue;
    const byType = typeof item.type === 'string' ? BY_TYPE[item.type] : undefined;
    errors[field] = byType ?? BY_FIELD[field];
  }
  return errors;
}
