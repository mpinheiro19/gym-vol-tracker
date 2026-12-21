import { signOutWarning, summaryText } from '../summary';

test.each([
  [0, 0, 'Tudo sincronizado'],
  [1, 0, '1 pendente'],
  [5, 0, '5 pendentes'],
  [0, 1, '1 com erro'],
  [2, 1, '2 pendentes · 1 com erro'],
])('%i pending, %i errors -> %s', (pending, errors, text) => {
  expect(summaryText({ pending, errors })).toBe(text);
});

test('sign-out warning counts what is still on the device', () => {
  expect(signOutWarning({ pending: 0, errors: 0 })).toBeNull();
  expect(signOutWarning({ pending: 1, errors: 0 })).toBe(
    '1 série ainda não foi enviada. Ela será enviada quando você entrar de novo.',
  );
  expect(signOutWarning({ pending: 2, errors: 0 })).toBe(
    '2 séries ainda não foram enviadas. Elas serão enviadas quando você entrar de novo.',
  );
  // Refused sets are never sent: the warning does not promise it.
  expect(signOutWarning({ pending: 1, errors: 1 })).toBe(
    '1 série ainda não foi enviada. Ela será enviada quando você entrar de novo. ' +
      '1 série foi recusada pela API e continua só no aparelho.',
  );
  expect(signOutWarning({ pending: 0, errors: 2 })).toBe(
    '2 séries foram recusadas pela API e continuam só no aparelho.',
  );
});
