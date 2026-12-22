/**
 * The user id (`sub`) of an access token, or null if it cannot be read. The signature is not
 * checked: use it only to pick what the device shows (e.g. the row of a cache), never to
 * authorize anything. It works offline and with an expired token.
 */
export function tokenUserId(accessToken: string): string | null {
  try {
    const payload = accessToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = payload.padEnd(Math.ceil(payload.length / 4) * 4, '=');
    const claims: unknown = JSON.parse(atob(padded));
    const sub = (claims as { sub?: unknown } | null)?.sub;
    return typeof sub === 'string' && sub !== '' ? sub : null;
  } catch {
    return null;
  }
}
