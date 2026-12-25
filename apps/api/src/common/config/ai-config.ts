/**
 * AI Copilot & SEO Writer provider configuration stored in the `settings`
 * table (key `integrations.ai`) so the operator can connect OpenAI, Gemini,
 * or any OpenAI-compatible endpoint from the Admin Panel without touching `.env`.
 * When no external provider is configured, every AI feature gracefully uses the
 * built-in offline Persian NLP & smart SEO engine.
 */
export const AI_SETTINGS_KEY = 'integrations.ai';

const SECRET_MASK_PREFIX = '••••';

export type AiProviderKind = 'local' | 'openai' | 'gemini' | 'openai_compatible';

export type AiConfig = {
  provider?: AiProviderKind;
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  enabledForSeo?: boolean;
  enabledForSearch?: boolean;
};

function asString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function asProvider(value: unknown): AiProviderKind | undefined {
  const v = asString(value);
  if (v === 'local' || v === 'openai' || v === 'gemini' || v === 'openai_compatible') return v;
  return undefined;
}

export function asAiConfig(value: unknown): AiConfig {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  return {
    provider: asProvider(raw.provider),
    apiKey: asString(raw.apiKey),
    baseUrl: asString(raw.baseUrl),
    model: asString(raw.model),
    enabledForSeo: typeof raw.enabledForSeo === 'boolean' ? raw.enabledForSeo : true,
    enabledForSearch: typeof raw.enabledForSearch === 'boolean' ? raw.enabledForSearch : false,
  };
}

export function maskAiSecrets(value: unknown): AiConfig {
  const config = asAiConfig(value);
  return {
    ...config,
    apiKey: config.apiKey ? `${SECRET_MASK_PREFIX}${config.apiKey.slice(-4)}` : '',
  };
}

export function mergeAiSecrets(incoming: unknown, existing: unknown): AiConfig {
  const next = asAiConfig(incoming);
  const current = asAiConfig(existing);
  const secret = (received?: string, stored?: string) =>
    received === undefined || received.startsWith(SECRET_MASK_PREFIX) ? stored : received;
  return {
    provider: next.provider ?? current.provider ?? 'local',
    apiKey: secret(next.apiKey, current.apiKey),
    baseUrl: next.baseUrl ?? current.baseUrl,
    model: next.model ?? current.model,
    enabledForSeo: next.enabledForSeo ?? current.enabledForSeo ?? true,
    enabledForSearch: next.enabledForSearch ?? current.enabledForSearch ?? false,
  };
}

export type SettingsReader = {
  findUnique: (args: { where: { key: string } }) => Promise<{ value: unknown } | null>;
};

export async function resolveAiConfig(
  settings?: SettingsReader,
  baseEnv: NodeJS.ProcessEnv = process.env,
): Promise<Required<Pick<AiConfig, 'provider' | 'enabledForSeo' | 'enabledForSearch'>> & AiConfig> {
  let stored: AiConfig = {};
  if (settings) {
    try {
      const row = await settings.findUnique({ where: { key: AI_SETTINGS_KEY } });
      stored = asAiConfig(row?.value);
    } catch {
      // Best-effort settings lookup; fallback to env/local
    }
  }
  const envApiKey = asString(baseEnv.AI_API_KEY) ?? asString(baseEnv.OPENAI_API_KEY) ?? asString(baseEnv.GEMINI_API_KEY);
  const envProvider = asProvider(baseEnv.AI_PROVIDER);
  const provider: AiProviderKind =
    stored.provider && stored.provider !== 'local'
      ? stored.provider
      : envProvider ?? (envApiKey ? 'openai' : 'local');
  return {
    provider,
    apiKey: stored.apiKey ?? envApiKey,
    baseUrl: stored.baseUrl ?? asString(baseEnv.AI_BASE_URL),
    model: stored.model ?? asString(baseEnv.AI_MODEL),
    enabledForSeo: stored.enabledForSeo ?? true,
    enabledForSearch: stored.enabledForSearch ?? false,
  };
}
