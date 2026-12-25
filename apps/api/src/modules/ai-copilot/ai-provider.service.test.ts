import { afterEach, describe, expect, it, vi } from 'vitest';
import { AiProviderService, cooldownFor, isRetryableStatus } from './ai-provider.service';
import { maskAiSecrets, mergeAiSecrets, resolveAiConfig } from '../../common/config/ai-config';

const okResponse = (text: string) =>
  new Response(JSON.stringify({ choices: [{ message: { content: text } }] }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
const errorResponse = (status: number, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify({ error: { message: `status ${status}` } }), { status, headers });

function serviceWithKeys(keys: Array<{ id: string; label: string; apiKey: string; enabled?: boolean }>) {
  const service = new AiProviderService();
  vi.spyOn(service, 'getConfig').mockImplementation(async () => {
    const pool = keys.map((k) => ({
      provider: 'openai_compatible' as const,
      baseUrl: 'https://api.arena.ai/v1',
      model: 'arena-auto',
      ...k,
      enabled: k.enabled ?? true,
    }));
    return {
      provider: 'openai_compatible',
      baseUrl: 'https://api.arena.ai/v1',
      model: 'arena-auto',
      enabledForSeo: true,
      enabledForSearch: true,
      apiKey: pool[0]?.apiKey,
      keys: pool,
      keyPool: pool,
    } as Awaited<ReturnType<AiProviderService['getConfig']>>;
  });
  return service;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('AI key pool failover', () => {
  it('switches to the next key when the first one is rate-limited', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(errorResponse(429, { 'retry-after': '120' }))
      .mockResolvedValueOnce(okResponse('سلام'));
    vi.stubGlobal('fetch', fetchMock);
    const service = serviceWithKeys([
      { id: 'a', label: 'کلید اول', apiKey: 'sk-first-0001' },
      { id: 'b', label: 'کلید دوم', apiKey: 'sk-second-0002' },
    ]);

    const res = await service.complete('سلام');
    expect(res?.text).toBe('سلام');
    expect(res?.keyLabel).toBe('کلید دوم');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe('Bearer sk-second-0002');

    const status = service.describeKeys(await service.getConfig());
    expect(status[0]).toMatchObject({ id: 'a', status: 'cooling' });
    expect(status[1]).toMatchObject({ id: 'b', status: 'ready' });
  });

  it('skips a cooling key on the next request without calling it again', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(errorResponse(429))
      .mockResolvedValueOnce(okResponse('اول'))
      .mockResolvedValueOnce(okResponse('دوم'));
    vi.stubGlobal('fetch', fetchMock);
    const service = serviceWithKeys([
      { id: 'a', label: 'A', apiKey: 'sk-aaaa-1111' },
      { id: 'b', label: 'B', apiKey: 'sk-bbbb-2222' },
    ]);
    await service.complete('x');
    await service.complete('y');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[2][1].headers.Authorization).toBe('Bearer sk-bbbb-2222');
  });

  it('does not rotate on a request error (bad model) and falls back to the local engine', async () => {
    const fetchMock = vi.fn().mockResolvedValue(errorResponse(400));
    vi.stubGlobal('fetch', fetchMock);
    const service = serviceWithKeys([
      { id: 'a', label: 'A', apiKey: 'sk-aaaa-1111' },
      { id: 'b', label: 'B', apiKey: 'sk-bbbb-2222' },
    ]);
    expect(await service.complete('x')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('never uses disabled keys and returns null when every key is exhausted', async () => {
    const fetchMock = vi.fn().mockResolvedValue(errorResponse(402));
    vi.stubGlobal('fetch', fetchMock);
    const service = serviceWithKeys([
      { id: 'off', label: 'خاموش', apiKey: 'sk-off-0000', enabled: false },
      { id: 'a', label: 'A', apiKey: 'sk-aaaa-1111' },
    ]);
    expect(await service.complete('x')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer sk-aaaa-1111');

    const status = service.describeKeys(await service.getConfig());
    expect(status[0].status).toBe('disabled');
    expect(status[1].status).toBe('cooling');
    expect(JSON.stringify(status)).not.toContain('sk-aaaa-1111');
  });
});

describe('mixed providers in one pool', () => {
  it('fails over from Gemini to Arena when Gemini is rate-limited', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(errorResponse(429))
      .mockResolvedValueOnce(okResponse('از آرنا'));
    vi.stubGlobal('fetch', fetchMock);
    const service = new AiProviderService();
    vi.spyOn(service, 'getConfig').mockResolvedValue({
      provider: 'openai_compatible',
      enabledForSeo: true,
      enabledForSearch: true,
      keyPool: [
        { id: 'g', label: 'Gemini رایگان', apiKey: 'AIza-gemini-0001', enabled: true, provider: 'gemini', model: 'gemini-1.5-flash' },
        { id: 'a', label: 'Arena', apiKey: 'sk-arena-0002', enabled: true, provider: 'openai_compatible', baseUrl: 'https://api.arena.ai/v1', model: 'arena-auto' },
      ],
    } as Awaited<ReturnType<AiProviderService['getConfig']>>);

    const res = await service.complete('سلام');
    expect(res).toMatchObject({ text: 'از آرنا', keyLabel: 'Arena', provider: 'openai_compatible' });
    expect(String(fetchMock.mock.calls[0][0])).toContain('generativelanguage.googleapis.com');
    expect(String(fetchMock.mock.calls[1][0])).toBe('https://api.arena.ai/v1/chat/completions');
  });
});

describe('retry classification', () => {
  it('treats quota, rate-limit, auth and server errors as rotatable', () => {
    for (const status of [401, 402, 403, 408, 429, 500, 503, undefined]) expect(isRetryableStatus(status)).toBe(true);
    expect(isRetryableStatus(400)).toBe(false);
    expect(isRetryableStatus(404)).toBe(false);
  });

  it('uses Retry-After for 429 cooldowns and longer cooldowns for invalid or exhausted keys', () => {
    expect(cooldownFor({ status: 429, retryAfterMs: 5000, message: '', retryable: true })).toBe(5000);
    expect(cooldownFor({ status: 402, message: '', retryable: true })).toBe(60 * 60_000);
    expect(cooldownFor({ status: 400, message: '', retryable: false })).toBe(0);
  });
});

describe('AI key storage', () => {
  it('masks every stored key in responses', () => {
    const masked = maskAiSecrets({
      provider: 'openai_compatible',
      keys: [{ id: 'a', label: 'A', apiKey: 'sk-secret-abcd', enabled: true }],
    });
    expect(masked.keys?.[0].apiKey).toBe('••••abcd');
    expect(JSON.stringify(masked)).not.toContain('sk-secret');
  });

  it('keeps the stored secret when the admin panel sends back the masked value', () => {
    const existing = { provider: 'openai_compatible', keys: [{ id: 'a', label: 'A', apiKey: 'sk-real-key-1234', enabled: true }] };
    const merged = mergeAiSecrets(
      { provider: 'openai_compatible', keys: [{ id: 'a', label: 'اصلی', apiKey: '••••1234', enabled: false }] },
      existing,
    );
    expect(merged.keys).toEqual([{ id: 'a', label: 'اصلی', apiKey: 'sk-real-key-1234', enabled: false }]);
  });

  it('drops a masked key that no longer exists and accepts a newly typed key', () => {
    const merged = mergeAiSecrets(
      {
        provider: 'openai_compatible',
        keys: [
          { id: 'ghost', label: 'گم‌شده', apiKey: '••••9999', enabled: true },
          { id: 'new', label: 'جدید', apiKey: 'sk-brand-new-5555', enabled: true },
        ],
      },
      {},
    );
    expect(merged.keys?.map((k) => k.id)).toEqual(['new']);
  });

  it('orders keys from the panel first and then the legacy/env key, without duplicates', async () => {
    const settings = {
      findUnique: async () => ({
        value: { provider: 'openai_compatible', keys: [{ id: 'a', label: 'A', apiKey: 'sk-panel-1', enabled: true }] },
      }),
    };
    const config = await resolveAiConfig(settings, { AI_API_KEY: 'sk-env-2' } as NodeJS.ProcessEnv);
    expect(config.keyPool.map((k) => k.apiKey)).toEqual(['sk-panel-1', 'sk-env-2']);
  });
});
