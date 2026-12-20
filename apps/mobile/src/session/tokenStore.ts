export interface Tokens {
  accessToken: string;
  refreshToken: string;
}

/** The subset of expo-secure-store used here; injected so the logic is testable in Node. */
export interface SecureStorage {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

export interface TokenStore {
  load(): Promise<Tokens | null>;
  save(tokens: Tokens): Promise<void>;
  clear(): Promise<void>;
}

export const SESSION_KEY = 'gymvol.session';

function parse(raw: string | null): Tokens | null {
  if (raw === null) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (
      typeof value === 'object' &&
      value !== null &&
      typeof (value as Tokens).accessToken === 'string' &&
      typeof (value as Tokens).refreshToken === 'string'
    ) {
      return {
        accessToken: (value as Tokens).accessToken,
        refreshToken: (value as Tokens).refreshToken,
      };
    }
  } catch {
    // Corrupted entry: treated as no session.
  }
  return null;
}

/**
 * Both tokens live in one entry, written at once, so a crash never leaves a mismatched pair.
 * Reads are cached in memory after the first load.
 */
export function createTokenStore(storage: SecureStorage): TokenStore {
  let cache: Tokens | null | undefined;

  return {
    async load() {
      if (cache === undefined) {
        cache = parse(await storage.getItemAsync(SESSION_KEY));
      }
      return cache;
    },
    async save(tokens) {
      await storage.setItemAsync(SESSION_KEY, JSON.stringify(tokens));
      cache = tokens;
    },
    async clear() {
      cache = null;
      await storage.deleteItemAsync(SESSION_KEY);
    },
  };
}
