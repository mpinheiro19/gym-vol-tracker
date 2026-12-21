import { setErrorMessage, setFieldErrors } from '../setErrors';

const error = (field: string, type = 'value_error') => ({
  loc: ['body', 'sets', 0, field],
  type,
  msg: 'x',
});

describe('setFieldErrors', () => {
  it('maps each field to a message in Portuguese', () => {
    const errors = setFieldErrors({
      detail: [error('reps'), error('notes'), error('weight_kg'), error('exercise_id')],
    });
    expect(errors).toEqual({
      reps: 'Informe as repetições (inteiro de 1 a 1000).',
      notes: 'A nota pode ter até 300 caracteres.',
      weight_kg: 'Carga deve estar entre -400 e 1000 kg, com até 2 casas decimais.',
      exercise_id: 'Exercício inválido. Escolha outro.',
    });
  });

  it('uses the error code when the API gives one', () => {
    expect(
      setFieldErrors({ detail: [error('weight_kg', 'assistance_exceeds_body_weight')] }),
    ).toEqual({ weight_kg: 'A assistência precisa ser menor que o seu peso do perfil.' });
    expect(setFieldErrors({ detail: [error('performed_at', 'performed_at_in_future')] })).toEqual({
      performed_at: 'O relógio do aparelho parece adiantado. Confira a hora e tente de novo.',
    });
    expect(setFieldErrors({ detail: [error('exercise_id', 'unknown_exercise')] })).toEqual({
      exercise_id: 'Exercício não encontrado. Escolha outro.',
    });
  });

  it('ignores unknown fields and bodies without detail', () => {
    expect(setFieldErrors({ detail: [error('color')] })).toEqual({});
    expect(setFieldErrors({ detail: 'invalid_token' })).toEqual({});
    expect(setFieldErrors(null)).toEqual({});
    expect(setFieldErrors({})).toEqual({});
  });
});

describe('setErrorMessage', () => {
  it('explains each refusal code of a queued set', () => {
    expect(setErrorMessage('assistance_exceeds_body_weight')).toBe(
      'A assistência precisa ser menor que o seu peso do perfil.',
    );
    expect(setErrorMessage('client_id_conflict')).toBe(
      'O servidor recusou o identificador desta série.',
    );
    for (const code of [
      'updated_at_in_future',
      'performed_at_out_of_range',
      'deleted_at_in_future',
    ]) {
      expect(setErrorMessage(code)).toMatch(/relógio do aparelho/);
    }
  });

  it('falls back to a generic message', () => {
    expect(setErrorMessage('greater_than_equal')).toBe('A API recusou esta série.');
    expect(setErrorMessage(null)).toBe('A API recusou esta série.');
  });
});
