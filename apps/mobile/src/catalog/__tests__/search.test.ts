import type { Exercise, ExerciseMuscle } from '@gymvol/api-client';

import {
  compareByName,
  foldText,
  loadTypeLabel,
  matchesQuery,
  primaryMuscle,
  secondaryMuscles,
  visibleExercises,
} from '../search';

const chest: ExerciseMuscle = { slug: 'chest', name: 'Peito', role: 'primary', contribution: 1 };
const triceps: ExerciseMuscle = {
  slug: 'triceps',
  name: 'Tríceps',
  role: 'secondary',
  contribution: 0.5,
};

let nextId = 1;
function exercise(name: string, fields: Partial<Exercise> = {}): Exercise {
  const id = nextId++;
  return {
    id,
    slug: `exercise_${id}`,
    name,
    load_type: 'external',
    is_active: true,
    muscles: [chest],
    ...fields,
  };
}

const CATALOG = [
  exercise('Supino reto com barra'),
  exercise('Supino inclinado com barra'),
  exercise('Supino reto com halteres'),
  exercise('Supino inclinado com halteres'),
  exercise('Supino na máquina'),
  exercise('Supino fechado'),
  exercise('Elevação lateral com halteres'),
  exercise('Crucifixo com halteres'),
  exercise('Flexão de braço', { load_type: 'bodyweight' }),
];

const names = (list: Exercise[]) => list.map((item) => item.name);

describe('foldText', () => {
  it('lowercases and removes accents', () => {
    expect(foldText('Elevação')).toBe('elevacao');
    expect(foldText('AÇÚCAR')).toBe('acucar');
    expect(foldText('Tríceps francês, Abdômen')).toBe('triceps frances, abdomen');
  });

  it('removes combining marks from decomposed text', () => {
    expect(foldText('e\u0301')).toBe('e');
  });
});

describe('matchesQuery', () => {
  it('ignores accents and case, anywhere in the name', () => {
    expect(matchesQuery('Elevação lateral com halteres', 'elevacao')).toBe(true);
    expect(matchesQuery('Elevação lateral com halteres', 'LATERAL')).toBe(true);
    expect(matchesQuery('Elevação lateral com halteres', 'ção')).toBe(true);
  });

  it('needs every word, in any order', () => {
    expect(matchesQuery('Supino reto com halteres', 'halteres supino')).toBe(true);
    expect(matchesQuery('Supino reto com barra', 'supino halteres')).toBe(false);
  });

  it('matches everything for an empty or blank query', () => {
    expect(matchesQuery('Supino', '')).toBe(true);
    expect(matchesQuery('Supino', '   ')).toBe(true);
  });
});

describe('visibleExercises', () => {
  it('finds every bench press for "SUPINO" and nothing else', () => {
    expect(names(visibleExercises(CATALOG, 'SUPINO'))).toEqual([
      'Supino fechado',
      'Supino inclinado com barra',
      'Supino inclinado com halteres',
      'Supino na máquina',
      'Supino reto com barra',
      'Supino reto com halteres',
    ]);
  });

  it('narrows down with more words', () => {
    expect(names(visibleExercises(CATALOG, 'supino halteres'))).toEqual([
      'Supino inclinado com halteres',
      'Supino reto com halteres',
    ]);
  });

  it('returns nothing when nothing matches', () => {
    expect(visibleExercises(CATALOG, 'xyz')).toEqual([]);
  });

  it('lists the whole active catalog for an empty query', () => {
    expect(visibleExercises(CATALOG, '')).toHaveLength(CATALOG.length);
  });

  it('hides inactive exercises', () => {
    const list = [exercise('Ativo'), exercise('Inativo', { is_active: false })];
    expect(names(visibleExercises(list, ''))).toEqual(['Ativo']);
    expect(visibleExercises(list, 'inativo')).toEqual([]);
  });

  it('sorts accented names with their plain letter, not at the end', () => {
    const list = [exercise('Bola'), exercise('Abdominal'), exercise('Ábaco'), exercise('Zebra')];
    expect(names(visibleExercises(list, ''))).toEqual(['Ábaco', 'Abdominal', 'Bola', 'Zebra']);
  });

  it('does not change the input list', () => {
    const list = [exercise('B'), exercise('A')];
    visibleExercises(list, '');
    expect(names(list)).toEqual(['B', 'A']);
  });
});

describe('compareByName', () => {
  it('is stable for names that differ only in accents', () => {
    expect(compareByName({ name: 'Ab' }, { name: 'Ab' })).toBe(0);
    expect(Math.sign(compareByName({ name: 'Ab' }, { name: 'Áb' }))).toBe(-1);
  });
});

describe('muscles and load type', () => {
  it('splits the primary from the secondaries', () => {
    const bench = exercise('Supino', { muscles: [chest, triceps] });
    expect(primaryMuscle(bench)).toEqual(chest);
    expect(secondaryMuscles(bench)).toEqual([triceps]);
    expect(secondaryMuscles(exercise('Crucifixo'))).toEqual([]);
  });

  it('labels the load type in Portuguese', () => {
    expect(loadTypeLabel('external')).toBe('Carga externa');
    expect(loadTypeLabel('bodyweight')).toBe('Peso corporal');
  });
});
