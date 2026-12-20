import type { Exercise, ExerciseMuscle, LoadType } from '@gymvol/api-client';

// Own table instead of String.prototype.normalize/Intl, which depend on the JS engine: the same
// code then behaves the same in Jest and on the device (Hermes).
const LOWER_ACCENTS: Record<string, string> = {
  á: 'a',
  à: 'a',
  â: 'a',
  ã: 'a',
  ä: 'a',
  é: 'e',
  è: 'e',
  ê: 'e',
  ë: 'e',
  í: 'i',
  ì: 'i',
  î: 'i',
  ï: 'i',
  ó: 'o',
  ò: 'o',
  ô: 'o',
  õ: 'o',
  ö: 'o',
  ú: 'u',
  ù: 'u',
  û: 'u',
  ü: 'u',
  ç: 'c',
  ñ: 'n',
};
// Upper case too, so folding does not rely on the engine's Unicode case mapping.
const ACCENTS: Record<string, string> = { ...LOWER_ACCENTS };
for (const [accented, plain] of Object.entries(LOWER_ACCENTS)) {
  ACCENTS[accented.toUpperCase()] = plain;
}
const ACCENTED = new RegExp(`[${Object.keys(ACCENTS).join('')}]`, 'g');
// Combining marks, for text that arrives already decomposed (e.g. "e" + U+0301).
const COMBINING_MARKS = /[\u0300-\u036f]/g;

/** Lower case, without accents: the key used to search and sort. */
export function foldText(text: string): string {
  return text
    .replace(COMBINING_MARKS, '')
    .replace(ACCENTED, (char) => ACCENTS[char] ?? char)
    .toLowerCase();
}

function words(query: string): string[] {
  return foldText(query).split(/\s+/).filter(Boolean);
}

/** True if the name contains every word of the query, in any order and position. */
export function matchesQuery(name: string, query: string): boolean {
  const folded = foldText(name);
  return words(query).every((word) => folded.includes(word));
}

/** Alphabetical without depending on localeCompare: accented letters sort with the plain one. */
export function compareByName(a: { name: string }, b: { name: string }): number {
  const fa = foldText(a.name);
  const fb = foldText(b.name);
  if (fa !== fb) return fa < fb ? -1 : 1;
  if (a.name === b.name) return 0;
  return a.name < b.name ? -1 : 1;
}

/** The exercises shown in the list: active only, filtered by the query, sorted by name. */
export function visibleExercises(exercises: readonly Exercise[], query: string): Exercise[] {
  return exercises
    .filter((exercise) => exercise.is_active && matchesQuery(exercise.name, query))
    .sort(compareByName);
}

export function primaryMuscle(exercise: Exercise): ExerciseMuscle | undefined {
  return exercise.muscles.find((muscle) => muscle.role === 'primary');
}

export function secondaryMuscles(exercise: Exercise): ExerciseMuscle[] {
  return exercise.muscles.filter((muscle) => muscle.role === 'secondary');
}

const LOAD_TYPE_LABELS: Record<LoadType, string> = {
  external: 'Carga externa',
  bodyweight: 'Peso corporal',
};

export function loadTypeLabel(loadType: LoadType): string {
  return LOAD_TYPE_LABELS[loadType];
}
