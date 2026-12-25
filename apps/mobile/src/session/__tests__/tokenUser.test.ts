import { tokenUserId } from '../tokenUser';

function token(claims: string): string {
  // base64url without padding, like the tokens of the API.
  const part = (text: string) =>
    btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${part('{"alg":"HS256","typ":"JWT"}')}.${part(claims)}.signature`;
}

test('reads the user id of a token in the format of the API, whatever the padding', () => {
  for (const sub of ['1', '42', '123', '1234']) {
    const claims = { sub, type: 'access', iat: 1797962675, exp: 1797963575 };
    expect(tokenUserId(token(JSON.stringify(claims)))).toBe(sub);
  }
});

test('handles the base64url characters', () => {
  const value = token('{"sub":"7","x":"\u00fb\u00ff\u00fe???>>>"}');
  expect(value.split('.')[1]).toMatch(/-/);
  expect(value.split('.')[1]).toMatch(/_/);
  expect(tokenUserId(value)).toBe('7');
});

test('anything else is null', () => {
  for (const value of [
    '',
    'a1',
    'a.b.c',
    'a.%%%.c',
    token('null'),
    token('{}'),
    token('{"sub":7}'),
  ]) {
    expect(tokenUserId(value)).toBeNull();
  }
});
