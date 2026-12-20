import { createTokenStore, SESSION_KEY } from '../tokenStore';
import { memoryStorage } from './memoryStorage';

const TOKENS = { accessToken: 'a1', refreshToken: 'r1' };

describe('tokenStore', () => {
  it('saves both tokens in a single entry and reads them back', async () => {
    const storage = memoryStorage();

    await createTokenStore(storage).save(TOKENS);

    expect(storage.setItemAsync).toHaveBeenCalledTimes(1);
    expect(await createTokenStore(storage).load()).toEqual(TOKENS);
  });

  it('clears the session', async () => {
    const storage = memoryStorage();
    const store = createTokenStore(storage);
    await store.save(TOKENS);

    await store.clear();

    expect(await store.load()).toBeNull();
    expect(storage.data.has(SESSION_KEY)).toBe(false);
  });

  it('treats a corrupted entry as no session', async () => {
    for (const raw of ['{not json', '{"accessToken":1}', 'null']) {
      const store = createTokenStore(memoryStorage({ [SESSION_KEY]: raw }));
      expect(await store.load()).toBeNull();
    }
  });

  it('reads the secure store only once', async () => {
    const storage = memoryStorage({ [SESSION_KEY]: JSON.stringify(TOKENS) });
    const store = createTokenStore(storage);

    await store.load();
    await store.load();

    expect(storage.getItemAsync).toHaveBeenCalledTimes(1);
  });
});
