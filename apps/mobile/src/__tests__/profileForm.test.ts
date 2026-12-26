import {
  brDateToIso,
  isoDateToBr,
  parseDecimal,
  parseProfileForm,
  profileToForm,
} from '../profileForm';

describe('parseDecimal', () => {
  it('accepts comma or dot', () => {
    expect(parseDecimal('72,5')).toBe(72.5);
    expect(parseDecimal(' 72.35 ')).toBe(72.35);
    expect(parseDecimal('80')).toBe(80);
  });

  it('refuses anything else', () => {
    for (const text of ['', 'abc', '72,5,1', '-5', '1e3', '72,']) {
      expect(parseDecimal(text)).toBeNull();
    }
  });
});

describe('dates', () => {
  it('converts DD/MM/AAAA to ISO and back', () => {
    expect(brDateToIso('01/05/1990')).toBe('1990-05-01');
    expect(isoDateToBr('1990-05-01')).toBe('01/05/1990');
    expect(isoDateToBr(null)).toBe('');
  });

  it('refuses impossible or malformed dates', () => {
    for (const text of ['31/02/1990', '29/02/2023', '1/5/1990', '1990-05-01', '00/01/1990']) {
      expect(brDateToIso(text)).toBeNull();
    }
    expect(brDateToIso('29/02/2024')).toBe('2024-02-29');
  });
});

describe('profile form', () => {
  const profile = {
    id: 1,
    email: 'dono@example.com',
    name: 'Dono',
    weight_kg: 72.5,
    height_cm: null,
    birth_date: '1990-05-01',
    timezone: 'America/Sao_Paulo',
    trend_threshold_percent: 5,
  };

  it('fills the form from the profile', () => {
    expect(profileToForm(profile)).toEqual({
      name: 'Dono',
      weight: '72,5',
      height: '',
      birthDate: '01/05/1990',
      trendThreshold: '5',
    });
  });

  it('builds the update, with empty optional fields as null', () => {
    const parsed = parseProfileForm({
      name: ' Dono ',
      weight: '72,5',
      height: '',
      birthDate: '',
      trendThreshold: ' 12 ',
    });

    expect(parsed).toEqual({
      ok: true,
      update: {
        name: 'Dono',
        weight_kg: 72.5,
        height_cm: null,
        birth_date: null,
        trend_threshold_percent: 12,
      },
    });
  });

  it('round-trips the profile without changes', () => {
    const parsed = parseProfileForm(profileToForm(profile));

    expect(parsed).toEqual({
      ok: true,
      update: {
        name: 'Dono',
        weight_kg: 72.5,
        height_cm: null,
        birth_date: '1990-05-01',
        trend_threshold_percent: 5,
      },
    });
  });

  it('reports format errors per field', () => {
    const parsed = parseProfileForm({
      name: 'Dono',
      weight: '',
      height: 'x',
      birthDate: '31/02/1990',
      trendThreshold: '7,5',
    });

    expect(parsed.ok).toBe(false);
    expect(Object.keys(parsed.ok ? {} : parsed.errors).sort()).toEqual([
      'birth_date',
      'height_cm',
      'trend_threshold_percent',
      'weight_kg',
    ]);
  });

  it('takes only whole numbers as the trend threshold; the API checks the range', () => {
    const parse = (trendThreshold: string) =>
      parseProfileForm({ ...profileToForm(profile), trendThreshold });

    for (const text of ['', '7,5', '7.5', '-5', 'x']) expect(parse(text).ok).toBe(false);
    for (const text of ['4', '20', '21']) expect(parse(text).ok).toBe(true);
  });
});
