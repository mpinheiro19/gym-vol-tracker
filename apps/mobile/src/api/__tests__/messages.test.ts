import { loginFailureMessage, profileFieldErrors, requestFailureMessage } from '../messages';

const URL = 'http://192.168.0.10:8000';
const status = (code: number, retryAfter: string | null = null) =>
  ({ kind: 'status', status: code, retryAfter }) as const;

describe('loginFailureMessage', () => {
  it('explains wrong credentials', () => {
    expect(loginFailureMessage(status(401), URL)).toBe('E-mail ou senha incorretos.');
  });

  it('turns Retry-After into minutes', () => {
    expect(loginFailureMessage(status(429, '600'), URL)).toBe(
      'Muitas tentativas. Tente de novo em 10 min.',
    );
    expect(loginFailureMessage(status(429, '61'), URL)).toContain('2 min');
  });

  it('explains connection problems with the API address', () => {
    expect(loginFailureMessage({ kind: 'network' }, URL)).toBe(
      `Não foi possível conectar à API em ${URL}.`,
    );
    expect(loginFailureMessage({ kind: 'timeout' }, URL)).toContain('não respondeu a tempo');
  });

  it('falls back to the status code', () => {
    expect(requestFailureMessage(status(500), URL)).toContain('HTTP 500');
  });
});

describe('profileFieldErrors', () => {
  it('maps each invalid field to a fixed message', () => {
    const body = {
      detail: [
        { loc: ['body', 'weight_kg'], msg: 'x', type: 'less_than_equal' },
        { loc: ['body', 'birth_date'], msg: 'y', type: 'value_error' },
        { loc: ['body', 'trend_threshold_percent'], msg: 'z', type: 'int_type' },
      ],
    };

    expect(profileFieldErrors(body)).toEqual({
      weight_kg: 'Peso deve estar entre 20 e 400 kg, com até 2 casas decimais.',
      birth_date: 'Data de nascimento não pode ser futura nem anterior a 1900.',
      trend_threshold_percent: 'O limiar deve ser um número inteiro de 5 a 20.',
    });
  });

  it('ignores unknown fields and malformed bodies', () => {
    expect(profileFieldErrors({ detail: [{ loc: ['body', 'email'] }] })).toEqual({});
    expect(profileFieldErrors({ detail: 'invalid_token' })).toEqual({});
    expect(profileFieldErrors(null)).toEqual({});
  });
});
