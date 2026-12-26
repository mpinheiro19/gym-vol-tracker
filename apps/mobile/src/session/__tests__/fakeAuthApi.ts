/** Helpers for tests that need several users, tokens and answers held back. */

/** An access token in the format of the API (unsigned): `sub` is the user id. */
export function accessToken(userId: string, serial = 1): string {
  const part = (value: object) =>
    btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${part({ alg: 'HS256' })}.${part({ sub: userId, serial })}.signature`;
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** Waits until every step already possible has run. */
export async function settle(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await new Promise<void>((r) => setImmediate(() => r()));
}

interface Held {
  request: Request;
  release(): void;
}

/**
 * The auth routes for any number of users: the e-mail is the user id. Other routes go to
 * `routes`, with the user of the token, or answer 401. Like some React Native fetch
 * implementations, it ignores the abort signal, so late answers do arrive.
 */
export class FakeAuthApi {
  /** Current access and refresh serial of each user. */
  private serials = new Map<string, number>();
  private revoked = new Set<string>();
  private holds: { path: string; held: Held[]; after: boolean }[] = [];
  requests: { path: string; userId: string | null }[] = [];

  constructor(
    private routes: (path: string, userId: string, request: Request) => Promise<Response>,
  ) {}

  /**
   * Holds the next answer of `path`: `after` processes the request first and holds only the
   * answer; otherwise the request itself is held.
   */
  hold(path: string, after = true): { arrived(): boolean; release(): void } {
    const hold = { path, held: [] as Held[], after };
    this.holds.push(hold);
    return {
      arrived: () => hold.held.length > 0,
      release: () => {
        for (const item of hold.held) item.release();
      },
    };
  }

  /** The access token of the user stops working; the refresh token still does. */
  expireAccess(userId: string) {
    this.serials.set(userId, (this.serials.get(userId) ?? 0) + 1);
  }

  /** The next refresh of the user is refused. */
  revoke(userId: string) {
    this.revoked.add(userId);
  }

  private tokens(userId: string) {
    const serial = (this.serials.get(userId) ?? 0) + 1;
    this.serials.set(userId, serial);
    return { access_token: accessToken(userId, serial), refresh_token: `r-${userId}` };
  }

  fetch = async (request: Request): Promise<Response> => {
    const path = new URL(request.url).pathname;
    const index = this.holds.findIndex((h) => h.path === path);
    const [hold] = index === -1 ? [] : this.holds.splice(index, 1);
    const wait = () =>
      new Promise<void>((resolve) => hold?.held.push({ request, release: resolve }));
    if (hold && !hold.after) await wait();
    const response = await this.answer(path, request);
    if (hold?.after) await wait();
    return response;
  };

  private async answer(path: string, request: Request): Promise<Response> {
    if (path === '/auth/login') {
      const { email } = (await request.json()) as { email: string };
      this.requests.push({ path, userId: null });
      this.revoked.delete(email);
      return json(this.tokens(email));
    }
    if (path === '/auth/refresh') {
      const { refresh_token } = (await request.json()) as { refresh_token: string };
      this.requests.push({ path, userId: null });
      const userId = refresh_token.slice(2);
      return this.revoked.has(userId)
        ? json({ detail: 'invalid_token' }, 401)
        : json(this.tokens(userId));
    }
    const token = request.headers.get('Authorization')?.replace('Bearer ', '') ?? null;
    const userId =
      [...this.serials].find(([id, serial]) => token === accessToken(id, serial))?.[0] ?? null;
    this.requests.push({ path, userId });
    if (path === '/auth/logout') return new Response(null, { status: 204 });
    if (userId === null) return json({ detail: 'invalid_token' }, 401);
    return this.routes(path, userId, request);
  }
}
