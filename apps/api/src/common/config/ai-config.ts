/**
 * AI Copilot & SEO Writer provider configuration stored in the `settings`
 * table (key `integrations.ai`) so the operator can connect OpenAI, Gemini,
 * Arena API or any OpenAI-compatible endpoint from the Admin Panel without
 * touching `.env`. Several API keys can be stored; when one is rate-limited or
 * out of quota the provider switches to the next enabled key automatically.
 * When no external provider is configured, every AI feature gracefully uses the
 * built-in offline Persian NLP & smart SEO engine.
 */
export const AI_SETTINGS_KEY = 'integrations.ai';

const SECRET_MASK_PREFIX = '••••';
export const MAX_AI_KEYS = 20;

export type AiProviderKind = 'local' | 'openai' | 'gemini' | 'openai_compatible';

export type AiKeyEntry = {
  id: string;
  label: string;
  apiKey: string;
  enabled: boolean;
};

export type AiConfig = {
  provider?: AiProviderKind;
  apiKey?: string;
  keys?: AiKeyEntry[];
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

function asKeys(value: unknown): AiKeyEntry[] {
  if (!Array.isArray(value)) return [];
  const out: AiKeyEntry[] = [];
  const seenIds = new Set<string>();
  value.forEach((raw, index) => {
    if (out.length >= MAX_AI_KEYS || !raw || typeof raw !== 'object') return;
    const row = raw as Record<string, unknown>;
    const apiKey = asString(row.apiKey);
    if (!apiKey) return;
    let id = asString(row.id) ?? `key-${index + 1}`;
    while (seenIds.has(id)) id = `${id}-${index + 1}`;
    seenIds.add(id);
    out.push({
      id,
      label: asString(row.label) ?? `کلید ${index + 1}`,
      apiKey,
      enabled: typeof row.enabled === 'boolean' ? row.enabled : true,
    });
  });
  return out;
}

export function asAiConfig(value: unknown): AiConfig {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  return {
    provider: asProvider(raw.provider),
    apiKey: asString(raw.apiKey),
    keys: asKeys(raw.keys),
    baseUrl: asString(raw.baseUrl),
    model: asString(raw.model),
    enabledForSeo: typeof raw.enabledForSeo === 'boolean' ? raw.enabledForSeo : true,
    enabledForSearch: typeof raw.enabledForSearch === 'boolean' ? raw.enabledForSearch : false,
  };
}

export function maskKey(apiKey: string): string {
  return apiKey ? `${SECRET_MASK_PREFIX}${apiKey.slice(-4)}` : '';
}

export function maskAiSecrets(value: unknown): AiConfig {
  const config = asAiConfig(value);
  return {
    ...config,
    apiKey: config.apiKey ? maskKey(config.apiKey) : '',
    keys: (config.keys ?? []).map((key) => ({ ...key, apiKey: maskKey(key.apiKey) })),
  };
}

export function mergeAiSecrets(incoming: unknown, existing: unknown): AiConfig {
  const next = asAiConfig(incoming);
  const current = asAiConfig(existing);
  const isMasked = (value?: string) => value !== undefined && value.startsWith(SECRET_MASK_PREFIX);

  // A masked value means "keep the stored secret". Keys are matched by id, so
  // re-ordering or relabelling never leaks or swaps secrets between entries.
  const storedById = new Map((current.keys ?? []).map((key) => [key.id, key.apiKey]));
  const mergedKeys: AiKeyEntry[] = [];
  for (const key of next.keys ?? []) {
    const apiKey = isMasked(key.apiKey) ? storedById.get(key.id) : key.apiKey;
    if (!apiKey) continue;
    mergedKeys.push({ ...key, apiKey });
  }

  return {
    provider: next.provider ?? current.provider ?? 'local',
    apiKey: isMasked(next.apiKey) ? current.apiKey : (next.apiKey ?? current.apiKey),
    keys: mergedKeys,
    baseUrl: next.baseUrl ?? current.baseUrl,
    model: next.model ?? current.model,
    enabledForSeo: next.enabledForSeo ?? current.enabledForSeo ?? true,
    enabledForSearch: next.enabledForSearch ?? current.enabledForSearch ?? false,
  };
}

export type SettingsReader = {
  findUnique: (args: { where: { key: string } }) => Promise<{ value: unknown } | null>;
};

export type ResolvedAiConfig = Required<Pick<AiConfig, 'provider' | 'enabledForSeo' | 'enabledForSearch'>> &
  AiConfig & {
    /** Every usable key in priority order: keys saved in the admin panel first, then the legacy/env key. */
    keyPool: AiKeyEntry[];
  };

export async function resolveAiConfig(
  settings?: SettingsReader,
  baseEnv: NodeJS.ProcessEnv = process.env,
): Promise<ResolvedAiConfig> {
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

  const keyPool: AiKeyEntry[] = [...(stored.keys ?? [])];
  const legacyKey = stored.apiKey ?? envApiKey;
  if (legacyKey && !keyPool.some((key) => key.apiKey === legacyKey)) {
    keyPool.push({
      id: stored.apiKey ? 'primary' : 'env',
      label: stored.apiKey ? 'کلید اصلی' : 'کلید .env',
      apiKey: legacyKey,
      enabled: true,
    });
  }

  return {
    provider,
    apiKey: keyPool[0]?.apiKey,
    keys: stored.keys,
    keyPool,
    baseUrl: stored.baseUrl ?? asString(baseEnv.AI_BASE_URL),
    model: stored.model ?? asString(baseEnv.AI_MODEL),
    enabledForSeo: stored.enabledForSeo ?? true,
    enabledForSearch: stored.enabledForSearch ?? false,
  };
}
