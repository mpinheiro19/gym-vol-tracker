import type { ErrorKind } from './errors';

/** Why a request did not succeed: an answer from the API, or no usable answer at all. */
export type RequestFailure =
  { kind: 'status'; status: number; retryAfter: string | null } | { kind: ErrorKind };

export function failureFromResponse(response: Response): RequestFailure {
  return {
    kind: 'status',
    status: response.status,
    retryAfter: response.headers.get('Retry-After'),
  };
}

function minutesUntil(retryAfter: string | null): number {
  const seconds = Number(retryAfter);
  return Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds / 60) : 15;
}

export function connectionMessage(kind: ErrorKind, apiUrl: string): string {
  switch (kind) {
    case 'network':
      return `Não foi possível conectar à API em ${apiUrl}.`;
    case 'timeout':
      return `A API em ${apiUrl} não respondeu a tempo.`;
    case 'http':
      return `A API em ${apiUrl} respondeu algo inesperado.`;
  }
}

export function loginFailureMessage(failure: RequestFailure, apiUrl: string): string {
  if (failure.kind !== 'status') return connectionMessage(failure.kind, apiUrl);
  switch (failure.status) {
    case 401:
      return 'E-mail ou senha incorretos.';
    case 422:
      return 'Preencha o e-mail e a senha.';
    case 429: {
      const minutes = minutesUntil(failure.retryAfter);
      return `Muitas tentativas. Tente de novo em ${minutes} min.`;
    }
    default:
      return `A API respondeu HTTP ${failure.status}. Tente de novo.`;
  }
}

export function requestFailureMessage(failure: RequestFailure, apiUrl: string): string {
  if (failure.kind !== 'status') return connectionMessage(failure.kind, apiUrl);
  return `A API respondeu HTTP ${failure.status}. Tente de novo.`;
}

export const PROFILE_FIELDS = [
  'name',
  'weight_kg',
  'height_cm',
  'birth_date',
  'trend_threshold_percent',
] as const;
export type ProfileField = (typeof PROFILE_FIELDS)[number];

export const PROFILE_FIELD_MESSAGES: Record<ProfileField, string> = {
  name: 'Informe o nome (até 100 caracteres).',
  weight_kg: 'Peso deve estar entre 20 e 400 kg, com até 2 casas decimais.',
  height_cm: 'Altura deve estar entre 50 e 272 cm, com até 1 casa decimal.',
  birth_date: 'Data de nascimento não pode ser futura nem anterior a 1900.',
  trend_threshold_percent: 'O limiar deve ser um número inteiro de 5 a 20.',
};

interface ValidationItem {
  loc: (string | number)[];
}

function isProfileField(value: unknown): value is ProfileField {
  return (PROFILE_FIELDS as readonly unknown[]).includes(value);
}

/** Maps a FastAPI 422 body to one fixed message per profile field. */
export function profileFieldErrors(body: unknown): Partial<Record<ProfileField, string>> {
  const detail = (body as { detail?: unknown } | null)?.detail;
  const errors: Partial<Record<ProfileField, string>> = {};
  if (!Array.isArray(detail)) return errors;
  for (const item of detail as ValidationItem[]) {
    const field = Array.isArray(item?.loc) ? item.loc[item.loc.length - 1] : undefined;
    if (isProfileField(field)) errors[field] = PROFILE_FIELD_MESSAGES[field];
  }
  return errors;
}
