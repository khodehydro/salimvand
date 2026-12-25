import { Injectable, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '../../prisma.service';
import {
  maskKey,
  resolveAiConfig,
  type AiKeyEntry,
  type AiProviderKind,
  type ResolvedAiConfig,
} from '../../common/config/ai-config';

const DEFAULT_SYSTEM_PROMPT =
  'تو دستیار تخصصی فروشگاه لوازم یدکی خودرو سلیم وند هستی. همیشه فارسی روان، دقیق، کوتاه و حرفه‌ای پاسخ بده.';

const HOUR_MS = 60 * 60_000;

export type AiFailure = {
  status?: number;
  retryAfterMs?: number;
  message: string;
  /** false = the request itself is wrong (bad model, bad payload); rotating keys cannot fix it. */
  retryable: boolean;
};

type KeyState = { cooldownUntil: number; lastStatus?: number; lastError?: string; lastOkAt?: number };

/**
 * In-memory health of every API key. A rate-limited or exhausted key is parked
 * for a cooldown and the next enabled key takes over. State is per-process,
 * which is fine for this single API instance; it resets on restart.
 */
export class AiKeyPool {
  private readonly states = new Map<string, KeyState>();

  constructor(private readonly now: () => number = () => Date.now()) {}

  /** Identity includes the key tail so replacing a key's secret resets its state. */
  private stateKey(key: AiKeyEntry): string {
    return `${key.id}:${key.apiKey.length}:${key.apiKey.slice(-4)}`;
  }

  private state(key: AiKeyEntry): KeyState {
    const id = this.stateKey(key);
    let state = this.states.get(id);
    if (!state) {
      state = { cooldownUntil: 0 };
      this.states.set(id, state);
    }
    return state;
  }

  isCoolingDown(key: AiKeyEntry): boolean {
    return this.state(key).cooldownUntil > this.now();
  }

  usable<T extends AiKeyEntry>(keys: T[]): T[] {
    return keys.filter((key) => key.enabled && !this.isCoolingDown(key));
  }

  markSuccess(key: AiKeyEntry): void {
    const state = this.state(key);
    state.cooldownUntil = 0;
    state.lastStatus = undefined;
    state.lastError = undefined;
    state.lastOkAt = this.now();
  }

  markFailure(key: AiKeyEntry, failure: AiFailure): void {
    const state = this.state(key);
    state.lastStatus = failure.status;
    state.lastError = failure.message;
    state.cooldownUntil = this.now() + cooldownFor(failure);
  }

  peek(key: AiKeyEntry): Readonly<KeyState> & { cooling: boolean } {
    const state = this.state(key);
    return { ...state, cooling: state.cooldownUntil > this.now() };
  }
}

export function isRetryableStatus(status?: number): boolean {
  return status === undefined || status === 401 || status === 402 || status === 403 || status === 408 || status === 429 || status >= 500;
}

export function cooldownFor(failure: AiFailure): number {
  if (!failure.retryable) return 0;
  if (failure.status === 429) return failure.retryAfterMs ?? 60_000;
  if (failure.status === 401 || failure.status === 402 || failure.status === 403) return HOUR_MS;
  return 30_000;
}

function parseRetryAfterMs(header: string | null): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header);
  if (!Number.isFinite(seconds) || seconds <= 0) return undefined;
  return Math.min(seconds * 1000, 6 * HOUR_MS);
}

async function readErrorMessage(response: Response): Promise<string> {
  const text = await response.text().catch(() => '');
  try {
    const body = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
    const message = typeof body.error === 'string' ? body.error : body.error?.message ?? body.message;
    if (message) return `HTTP ${response.status}: ${message.slice(0, 160)}`;
  } catch {
    // Not JSON; fall through.
  }
  return `HTTP ${response.status}`;
}

type CompletionOptions = { systemPrompt?: string; jsonMode?: boolean; timeoutMs?: number };
type CompletionResult = { text: string; source: 'ai'; model?: string; keyLabel: string; provider: AiProviderKind };

@Injectable()
export class AiProviderService {
  private readonly logger = new Logger(AiProviderService.name);
  private readonly pool = new AiKeyPool();

  constructor(@Optional() private readonly prisma?: PrismaService) {}

  async getConfig(): Promise<ResolvedAiConfig> {
    return resolveAiConfig(this.prisma?.setting);
  }

  isExternalConfigured(config: Pick<ResolvedAiConfig, 'keyPool'>): boolean {
    return config.keyPool.some((key) => key.enabled && key.provider !== 'local');
  }

  /** Per-key health for the admin panel. Never returns the raw secret. */
  describeKeys(config: Pick<ResolvedAiConfig, 'keyPool'>) {
    return config.keyPool.map((key) => {
      const state = this.pool.peek(key);
      let status: 'ready' | 'cooling' | 'disabled' | 'invalid' = 'ready';
      if (!key.enabled) status = 'disabled';
      else if (state.cooling) status = state.lastStatus === 401 || state.lastStatus === 403 ? 'invalid' : 'cooling';
      else if (state.lastStatus === 401 || state.lastStatus === 403) status = 'invalid';
      return {
        id: key.id,
        label: key.label,
        provider: key.provider,
        model: key.model ?? null,
        maskedKey: maskKey(key.apiKey),
        enabled: key.enabled,
        status,
        cooldownUntil: state.cooling ? new Date(state.cooldownUntil).toISOString() : null,
        lastError: state.lastError ?? null,
        lastOkAt: state.lastOkAt ? new Date(state.lastOkAt).toISOString() : null,
      };
    });
  }

  /**
   * Generate a completion through the key pool. Keys are tried in priority order;
   * a rate-limited, exhausted, invalid or unreachable key is parked and the next one
   * is used. Returns null when every key fails, so callers fall back to the local engine.
   */
  async complete(prompt: string, options?: CompletionOptions): Promise<CompletionResult | null> {
    const config = await this.getConfig();
    if (!this.isExternalConfigured(config)) return null;

    for (const key of this.pool.usable(config.keyPool)) {
      // Every key carries its own provider, model and endpoint, so one pool can mix providers.
      const outcome = await this.callOnce(
        key.provider,
        { baseUrl: key.baseUrl, model: key.model },
        key.apiKey,
        prompt,
        options,
      );
      if (outcome.ok) {
        this.pool.markSuccess(key);
        return { text: outcome.text, source: 'ai', model: outcome.model, keyLabel: key.label, provider: key.provider };
      }
      this.pool.markFailure(key, outcome.failure);
      this.logger.warn(
        `AI key "${key.label}" failed (${outcome.failure.status ?? 'network'}); ${outcome.failure.retryable ? 'switching to next key' : 'request error, stopping'}`,
      );
      if (!outcome.failure.retryable) break;
    }
    return null;
  }

  private async callOnce(
    provider: AiProviderKind,
    config: Pick<ResolvedAiConfig, 'baseUrl' | 'model'>,
    apiKey: string,
    prompt: string,
    options?: CompletionOptions,
  ): Promise<{ ok: true; text: string; model?: string } | { ok: false; failure: AiFailure }> {
    const timeoutMs = options?.timeoutMs ?? 12_000;
    const systemPrompt = options?.systemPrompt ?? DEFAULT_SYSTEM_PROMPT;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      let response: Response;
      let model: string;
      if (provider === 'gemini') {
        model = config.model || 'gemini-1.5-flash';
        const baseUrl = (config.baseUrl || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
        const url = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
        response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: `${systemPrompt}\n\n${prompt}` }] }],
            generationConfig: {
              temperature: 0.4,
              maxOutputTokens: 800,
              ...(options?.jsonMode ? { responseMimeType: 'application/json' } : {}),
            },
          }),
        });
      } else {
        // OpenAI, OpenAI-compatible (Arena API, AvalAI, OpenRouter, vLLM, …).
        model = config.model || 'gpt-4o-mini';
        const baseUrl = (config.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
        response = await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
          signal: controller.signal,
          body: JSON.stringify({
            model,
            temperature: 0.4,
            max_tokens: 800,
            ...(options?.jsonMode ? { response_format: { type: 'json_object' } } : {}),
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: prompt },
            ],
          }),
        });
      }

      if (!response.ok) {
        const message = await readErrorMessage(response);
        return {
          ok: false,
          failure: {
            status: response.status,
            retryAfterMs: parseRetryAfterMs(response.headers.get('retry-after')),
            message,
            retryable: isRetryableStatus(response.status),
          },
        };
      }

      const body = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text =
        provider === 'gemini'
          ? body.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('').trim()
          : body.choices?.[0]?.message?.content?.trim();
      if (!text) return { ok: false, failure: { message: 'پاسخ خالی از سرویس', retryable: true } };
      return { ok: true, text, model };
    } catch (error) {
      const aborted = error instanceof Error && error.name === 'AbortError';
      return {
        ok: false,
        failure: { message: aborted ? 'زمان پاسخ‌گویی تمام شد' : 'ارتباط با سرویس برقرار نشد', retryable: true },
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /** Probe the configured AI provider from Settings so the operator gets instant feedback. */
  async testConnection(): Promise<{
    ok: boolean;
    provider: string;
    mode: 'ai' | 'local';
    model?: string;
    keyLabel?: string;
    reply: string;
  }> {
    const config = await this.getConfig();
    if (!this.isExternalConfigured(config)) {
      return {
        ok: true,
        provider: 'local',
        mode: 'local',
        reply: 'موتور هوشمند داخلی فارسی فعال و آماده است (بدون نیاز به کلید خارجی).',
      };
    }
    const res = await this.complete('فقط بنویس: اتصال موفق', {
      timeoutMs: 8_000,
      systemPrompt: 'یک کلمه فارسی کوتاه در پاسخ به تست اتصال بنویس.',
    });
    if (!res) {
      return {
        ok: false,
        provider: config.keyPool.find((k) => k.enabled)?.provider ?? 'local',
        mode: 'local',
        reply:
          'هیچ‌یک از کلیدهای فعال پاسخ نداد (سهمیه تمام‌شده، محدودیت نرخ یا کلید نامعتبر). وضعیت هر کلید را ببینید؛ سیستم تا زمان رفع مشکل با موتور داخلی کار می‌کند.',
      };
    }
    return {
      ok: true,
      provider: res.provider,
      mode: 'ai',
      model: res.model,
      keyLabel: res.keyLabel,
      reply: `اتصال با موفقیت برقرار شد (${res.model ?? res.provider} از «${res.keyLabel}»). پاسخ آزمایشی: ${res.text.slice(0, 80)}`,
    };
  }
}
