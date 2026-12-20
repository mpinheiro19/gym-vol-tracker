import { summaryText } from '../summary';

test.each([
  [0, 0, 'Tudo sincronizado'],
  [1, 0, '1 pendente'],
  [5, 0, '5 pendentes'],
  [0, 1, '1 com erro'],
  [2, 1, '2 pendentes · 1 com erro'],
])('%i pending, %i errors -> %s', (pending, errors, text) => {
  expect(summaryText({ pending, errors })).toBe(text);
});
