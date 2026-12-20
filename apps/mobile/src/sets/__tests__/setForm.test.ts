import {
  EMPTY_SET_FORM,
  notesLength,
  parseSetForm,
  parseSignedDecimal,
  type SetFormValues,
  toggleSign,
} from '../setForm';

describe('parseSignedDecimal', () => {
  it('accepts comma, dot and a sign', () => {
    expect(parseSignedDecimal('22,5')).toBe(22.5);
    expect(parseSignedDecimal('22.5')).toBe(22.5);
    expect(parseSignedDecimal('-20')).toBe(-20);
    expect(parseSignedDecimal('\u221220')).toBe(-20);
    expect(parseSignedDecimal('+10')).toBe(10);
    expect(parseSignedDecimal(' 0 ')).toBe(0);
  });

  it('refuses anything else', () => {
    for (const text of ['', 'abc', '1,2,3', '-', '+', '22,', ',5', '1e3', '--5']) {
      expect(parseSignedDecimal(text)).toBeNull();
    }
  });
});

describe('toggleSign', () => {
  it('adds or removes the minus sign', () => {
    expect(toggleSign('20')).toBe('-20');
    expect(toggleSign('-20')).toBe('20');
    expect(toggleSign('\u221220')).toBe('20');
    expect(toggleSign('+10')).toBe('-10');
    expect(toggleSign('')).toBe('-');
    expect(toggleSign('-')).toBe('');
  });
});

describe('parseSetForm', () => {
  const form = (values: Partial<SetFormValues>): SetFormValues => ({
    ...EMPTY_SET_FORM,
    weight: '60',
    reps: '10',
    ...values,
  });

  it('builds the input of a valid set', () => {
    expect(parseSetForm(form({ weight: '22,5', reps: '12', notes: '  ok ' }), 'external')).toEqual({
      ok: true,
      input: { weight_kg: 22.5, reps: 12, is_warmup: false, notes: 'ok' },
    });
  });

  it('keeps the warm-up flag and turns blank notes into null', () => {
    const parsed = parseSetForm(form({ isWarmup: true, notes: '   ' }), 'external');
    expect(parsed).toEqual({
      ok: true,
      input: { weight_kg: 60, reps: 10, is_warmup: true, notes: null },
    });
  });

  it.each(['', '0', '10,5', '1001', '-3', 'abc'])('refuses reps "%s"', (reps) => {
    const parsed = parseSetForm(form({ reps }), 'external');
    expect(parsed.ok).toBe(false);
    expect(!parsed.ok && parsed.errors.reps).toBeTruthy();
  });

  it('refuses a negative load on an external exercise', () => {
    const parsed = parseSetForm(form({ weight: '-5' }), 'external');
    expect(!parsed.ok && parsed.errors.weight_kg).toBe(
      'Carga não pode ser negativa neste exercício.',
    );
  });

  it('accepts overload and assistance on a bodyweight exercise (the API checks the limit)', () => {
    for (const [weight, expected] of [
      ['10', 10],
      ['0', 0],
      ['-20', -20],
      ['-85', -85],
    ] as const) {
      const parsed = parseSetForm(form({ weight }), 'bodyweight');
      expect(parsed.ok && parsed.input.weight_kg).toBe(expected);
    }
  });

  it.each(['', 'abc', '22,125', '1000,01', '-400,5'])('refuses load "%s"', (weight) => {
    const parsed = parseSetForm(form({ weight }), 'bodyweight');
    expect(!parsed.ok && parsed.errors.weight_kg).toBeTruthy();
  });

  it('refuses notes longer than 300 characters', () => {
    expect(parseSetForm(form({ notes: 'x'.repeat(300) }), 'external').ok).toBe(true);
    const parsed = parseSetForm(form({ notes: 'x'.repeat(301) }), 'external');
    expect(!parsed.ok && parsed.errors.notes).toBeTruthy();
  });

  it('counts notes by code point, as the API does', () => {
    expect(notesLength(' 💪💪 ')).toBe(2);
  });

  it('reports every invalid field at once', () => {
    const parsed = parseSetForm({ weight: '', reps: '', isWarmup: false, notes: '' }, 'external');
    expect(!parsed.ok && Object.keys(parsed.errors).sort()).toEqual(['reps', 'weight_kg']);
  });
});
