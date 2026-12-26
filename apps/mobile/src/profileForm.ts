import type { Profile, ProfileUpdate } from '@gymvol/api-client';

import { PROFILE_FIELD_MESSAGES, type ProfileField } from './api/messages';

/** What the user types. The app checks only the format; the API validates the ranges. */
export interface ProfileFormValues {
  name: string;
  weight: string;
  height: string;
  birthDate: string;
  trendThreshold: string;
}

export type FieldErrors = Partial<Record<ProfileField, string>>;

export type ParsedForm = { ok: true; update: ProfileUpdate } | { ok: false; errors: FieldErrors };

const DECIMAL = /^\d+([.,]\d+)?$/;
const INTEGER = /^\d+$/;
const BR_DATE = /^(\d{2})\/(\d{2})\/(\d{4})$/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function decimalToText(value: number | null | undefined): string {
  return value === null || value === undefined ? '' : String(value).replace('.', ',');
}

/** "72,5" or "72.5" -> 72.5; anything else -> null. */
export function parseDecimal(text: string): number | null {
  const trimmed = text.trim();
  return DECIMAL.test(trimmed) ? Number(trimmed.replace(',', '.')) : null;
}

/** "DD/MM/AAAA" -> "AAAA-MM-DD", refusing impossible dates such as 31/02. */
export function brDateToIso(text: string): string | null {
  const match = BR_DATE.exec(text.trim());
  if (!match) return null;
  const [, dd, mm, yyyy] = match;
  const day = Number(dd);
  const month = Number(mm);
  const year = Number(yyyy);
  const date = new Date(Date.UTC(year, month - 1, day));
  const valid =
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return valid ? `${yyyy}-${mm}-${dd}` : null;
}

export function isoDateToBr(iso: string | null | undefined): string {
  const match = iso ? ISO_DATE.exec(iso) : null;
  return match ? `${match[3]}/${match[2]}/${match[1]}` : '';
}

export function profileToForm(profile: Profile): ProfileFormValues {
  return {
    name: profile.name,
    weight: decimalToText(profile.weight_kg),
    height: decimalToText(profile.height_cm),
    birthDate: isoDateToBr(profile.birth_date),
    trendThreshold: String(profile.trend_threshold_percent),
  };
}

export function parseProfileForm(values: ProfileFormValues): ParsedForm {
  const errors: FieldErrors = {};

  const weight = parseDecimal(values.weight);
  if (weight === null) errors.weight_kg = 'Informe o peso em kg (ex.: 72,5).';

  let height: number | null = null;
  if (values.height.trim()) {
    height = parseDecimal(values.height);
    if (height === null) errors.height_cm = 'Informe a altura em cm (ex.: 175) ou deixe vazio.';
  }

  let birthDate: string | null = null;
  if (values.birthDate.trim()) {
    birthDate = brDateToIso(values.birthDate);
    if (birthDate === null)
      errors.birth_date = 'Use DD/MM/AAAA com uma data válida, ou deixe vazio.';
  }

  const threshold = values.trendThreshold.trim();
  if (!INTEGER.test(threshold)) {
    errors.trend_threshold_percent = PROFILE_FIELD_MESSAGES.trend_threshold_percent;
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    update: {
      name: values.name.trim(),
      weight_kg: weight,
      height_cm: height,
      birth_date: birthDate,
      trend_threshold_percent: Number(threshold),
    },
  };
}
