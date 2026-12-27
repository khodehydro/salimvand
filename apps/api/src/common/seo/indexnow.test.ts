import { afterEach, describe, expect, it, vi } from 'vitest';
import { indexNowHost, indexNowKey, submitIndexNow } from './indexnow';

const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
  vi.restoreAllMocks();
});

describe('IndexNow notifications', () => {
  it('is a no-op without a configured key', async () => {
    delete process.env.INDEXNOW_KEY;
    const fetchImpl = vi.fn(async () => new Response(null, { status: 200 }));
    expect(indexNowKey()).toBeNull();
    await expect(submitIndexNow(['some-product'], fetchImpl as never)).resolves.toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('rejects malformed keys', () => {
    process.env.INDEXNOW_KEY = 'short';
    expect(indexNowKey()).toBeNull();
    process.env.INDEXNOW_KEY = 'has spaces in it!';
    expect(indexNowKey()).toBeNull();
  });

  it('submits deduped product URLs with the key location', async () => {
    process.env.INDEXNOW_KEY = 'a1b2c3d4e5f6';
    process.env.PUBLIC_SITE_URL = 'https://salimvand.ir';
    const fetchImpl = vi.fn(async () => new Response(null, { status: 200 }));
    await expect(
      submitIndexNow(['دیسک-ترمز', 'دیسک-ترمز', 'لنت'], fetchImpl as never),
    ).resolves.toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = (fetchImpl as unknown as { mock: { calls: unknown[][] } }).mock.calls[0];
    expect(url).toBe('https://api.indexnow.org/indexnow');
    const body = JSON.parse((init as { body: string }).body);
    expect(body.host).toBe('salimvand.ir');
    expect(body.key).toBe('a1b2c3d4e5f6');
    expect(body.keyLocation).toBe('https://salimvand.ir/a1b2c3d4e5f6.txt');
    expect(body.urlList).toEqual([
      'https://salimvand.ir/product/%D8%AF%DB%8C%D8%B3%DA%A9-%D8%AA%D8%B1%D9%85%D8%B2',
      'https://salimvand.ir/product/%D9%84%D9%86%D8%AA',
    ]);
    expect(indexNowHost()).toBe('salimvand.ir');
  });

  it('swallows engine failures instead of throwing', async () => {
    process.env.INDEXNOW_KEY = 'a1b2c3d4e5f6';
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const failing = vi.fn(async () => {
      throw new Error('network down');
    });
    await expect(submitIndexNow(['x'], failing as never)).resolves.toBe(false);
    const rejected = vi.fn(async () => new Response(null, { status: 403 }));
    await expect(submitIndexNow(['x'], rejected as never)).resolves.toBe(false);
  });
});
