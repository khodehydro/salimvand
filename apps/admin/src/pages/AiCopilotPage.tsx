import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { formatPersianNumber, formatRial, toAsciiDigits } from '@salimvand/shared';
import { api } from '../lib/api';
import { PwBadge, PwButton, PwIcon, PwIconButton, PwKpiCard, PwSegmented, type PwIconName, type PwTone } from '../components/products-ui';
import './new-pages-workspace.css';

/* ---------------------------------------------------------------------------
 * Types — mirror the REAL payloads of apps/api/src/modules/ai-copilot/*
 * ------------------------------------------------------------------------- */

type CopilotTab = 'chat' | 'quick-entry' | 'insights' | 'seo';
type ProviderKind = 'local' | 'openai' | 'openai_compatible' | 'gemini';
type Opt = { id: string; name: string };

type ChatMessage = { id: string; role: 'user' | 'assistant'; text: string; bullets?: string[]; tone?: 'error' };

type ChatResponse = {
  answer: string;
  bullets: string[];
  source: 'ai' | 'local';
  stats?: { todaySales?: string; monthSales?: string; lowStockCount?: number; pendingChecksCount?: number; customerDebt?: string };
};

type SearchResult = {
  id: string;
  name: string;
  code: string;
  partNumber?: string | null;
  categoryName?: string;
  inStock: boolean;
  totalQty?: number;
  price?: string | null;
  brands?: string[];
};
type SearchResponse = { query: string; answer: string; results: SearchResult[]; source: string };

type QuickDraft = {
  name: string;
  categoryId: string;
  categoryName: string;
  brandId: string;
  brandName: string;
  compatibilities: Array<{ modelId: string; modelName?: string; trimId?: string | null; trimName?: string | null }>;
  purchasePriceRial: string;
  salePriceRial: string;
  quantity: string;
  partNumber: string;
  locationHint: string;
  seoTitle: string;
  seoDescription: string;
  seoKeywords: string[];
  detectedFields: string[];
};

type InsightsResponse = {
  summary: {
    totalSkus: number;
    deadStockCount: number;
    totalLockedDeadCapital: string;
    totalStockValue: string;
    urgentReorderCount: number;
    lowMarginCount: number;
  };
  deadStock: Array<{
    id: string;
    productId: string;
    name: string;
    code: string;
    brandName: string;
    categoryName: string;
    quantity: number;
    lockedCapital: string;
    daysIdle: number;
    suggestion: string;
  }>;
  fastMovers: Array<{
    id: string;
    productId: string;
    name: string;
    code: string;
    quantity: number;
    minStock: number;
    sold30d: number;
    sold60d: number;
    daysOfCover: number | null;
    suggestedOrder: number;
    urgentReorder: boolean;
  }>;
  marginAlerts: Array<{ id: string; name: string; brandName: string; quantity: number; marginPercent: number }>;
  topBrandsByProfit: Array<{ name: string; soldQty: number; revenue: string; profit: string; marginPercent: number }>;
  topCategoriesByProfit: Array<{ name: string; soldQty: number; revenue: string; profit: string; marginPercent: number }>;
  invoiceAssociations: Array<{ productA: string; productB: string; coPurchasedCount: number; label: string }>;
  restockSuggestions: Array<{ title: string; detail: string; tone: 'warn' | 'info' | 'ok' }>;
};

type SeoRow = {
  id: string;
  name: string;
  code: string;
  slug: string;
  categoryName: string;
  hasSeoTitle: boolean;
  hasSeoDescription: boolean;
  hasDescription: boolean;
  keywordsCount: number;
  score: number;
  grade: 'excellent' | 'good' | 'weak';
  missing: string[];
  passed: string[];
};
type SeoAuditResponse = {
  summary: {
    totalProducts: number;
    averageScore: number;
    excellentCount: number;
    goodCount: number;
    weakCount: number;
    missingMetaCount: number;
  };
  weakest: SeoRow[];
};

type SeoCombosResponse = {
  categoryVehicles: Array<{ categoryName: string; vehicleName: string; productCount: number }>;
  brands: Array<{ brandName: string; productCount: number }>;
};

type SeoPreview = {
  productId: string;
  productName: string;
  source: 'ai' | 'local';
  seoTitle: string;
  seoDescription: string;
  seoKeywords: string[];
  description: string;
  score: number;
};

type KeyProvider = 'gemini' | 'openai_compatible' | 'openai';
type AiKeyRow = {
  id: string;
  label: string;
  apiKey: string;
  enabled: boolean;
  provider: KeyProvider;
  model: string;
  baseUrl: string;
};
type KeyPreset = 'arena' | 'gemini' | 'openai';

const KEY_PROVIDER_LABEL: Record<KeyProvider, string> = {
  gemini: 'Google Gemini',
  openai_compatible: 'Arena / سازگار با OpenAI',
  openai: 'OpenAI',
};
const KEY_PRESETS: Record<KeyPreset, Pick<AiKeyRow, 'label' | 'provider' | 'model' | 'baseUrl'>> = {
  arena: { label: 'Arena API', provider: 'openai_compatible', model: 'arena-auto', baseUrl: 'https://api.arena.ai/v1' },
  gemini: { label: 'Google Gemini', provider: 'gemini', model: 'gemini-1.5-flash', baseUrl: '' },
  openai: { label: 'OpenAI', provider: 'openai', model: 'gpt-4o-mini', baseUrl: '' },
};
const KEY_PRESET_BUTTON: Record<KeyPreset, string> = {
  arena: 'افزودن Arena API',
  gemini: 'افزودن Gemini',
  openai: 'افزودن OpenAI',
};

function normalizeKeyProvider(value: unknown, fallback: unknown): KeyProvider {
  const isKeyProvider = (v: unknown): v is KeyProvider => v === 'gemini' || v === 'openai' || v === 'openai_compatible';
  if (isKeyProvider(value)) return value;
  if (isKeyProvider(fallback)) return fallback;
  return 'openai';
}

type AiSettings = {
  provider: ProviderKind;
  model: string;
  baseUrl: string;
  enabledForSeo: boolean;
  enabledForSearch: boolean;
  keys: AiKeyRow[];
};

type KeyHealth = {
  id: string;
  label: string;
  maskedKey: string;
  enabled: boolean;
  status: 'ready' | 'cooling' | 'disabled' | 'invalid';
  cooldownUntil: string | null;
  lastError: string | null;
};

type AiStatus = {
  provider: ProviderKind;
  isExternalConfigured: boolean;
  model: string | null;
  keys?: KeyHealth[];
};

const KEY_STATUS_LABEL: Record<KeyHealth['status'], string> = {
  ready: 'آماده',
  cooling: 'محدود شده',
  disabled: 'غیرفعال',
  invalid: 'نامعتبر',
};
const KEY_STATUS_TONE: Record<KeyHealth['status'], PwTone> = {
  ready: 'ok',
  cooling: 'warn',
  disabled: 'neutral',
  invalid: 'danger',
};
const MAX_KEYS = 20;
const ARENA_BASE_URL = 'https://api.arena.ai/v1';
const ARENA_MODEL = 'arena-auto';

/* ---------------------------------------------------------------------------
 * Safe helpers — every API number goes through these so `undefined` never crashes
 * ------------------------------------------------------------------------- */

const num = (value: unknown): number => {
  const parsed = typeof value === 'number' ? value : Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};
const countText = (value: unknown): string => formatPersianNumber(num(value));
const rialText = (value: unknown): string => formatRial(String(value ?? '0').replace(/[^\d-]/g, '') || '0');
const percentText = (value: unknown): string => `${formatPersianNumber(num(value))}٪`;
const uid = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

const GRADE_LABEL: Record<SeoRow['grade'], string> = { excellent: 'عالی', good: 'خوب', weak: 'نیازمند بهبود' };
const GRADE_TONE: Record<SeoRow['grade'], PwTone> = { excellent: 'ok', good: 'brand', weak: 'danger' };

const TABS: Array<{ value: CopilotTab; label: string; icon: PwIconName }> = [
  { value: 'chat', label: 'دستیار و گفت‌وگو', icon: 'chart' },
  { value: 'quick-entry', label: 'ورود صوتی و متنی محصول', icon: 'send' },
  { value: 'insights', label: 'تحلیل هوشمند انبار', icon: 'trend-up' },
  { value: 'seo', label: 'اتوماسیون سئو و هوش مصنوعی', icon: 'sparkles' },
];

const CHAT_PROMPTS = [
  'چه کالاهایی در انبار خوابیده‌اند؟',
  'پرفروش‌ترین قطعات و برندهای پرسودتر کدامند؟',
  'کالاهای رو به اتمام و نیازمند سفارش',
  'چک‌های سررسید نزدیک و بدهکاران',
];

type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: any) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

type Props = { canManage: boolean };

export function AiCopilotPage({ canManage }: Props) {
  const [tab, setTab] = useState<CopilotTab>('chat');
  const [notice, setNotice] = useState<{ text: string; tone: 'ok' | 'danger' | 'info' } | null>(null);
  const [loading, setLoading] = useState(false);

  // Chat
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'سلام! من دستیار هوشمند فروشگاه سلیم‌وند هستم. درباره کالاهای خوابیده انبار، پرفروش‌ها، مکمل‌ها، برندهای پرسود، موجودی کم، چک‌ها یا بدهکاران بپرسید، یا در تب «ورود صوتی/متنی» محصول جدید ثبت کنید.',
    },
  ]);
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  // Smart search
  const [searchQuery, setSearchQuery] = useState('');
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchRes, setSearchRes] = useState<SearchResponse | null>(null);

  // Quick entry
  const [rawText, setRawText] = useState('');
  const [parsing, setParsing] = useState(false);
  const [listening, setListening] = useState(false);
  const [draft, setDraft] = useState<QuickDraft | null>(null);
  const [savingProduct, setSavingProduct] = useState(false);
  const [categories, setCategories] = useState<Opt[]>([]);
  const [brands, setBrands] = useState<Opt[]>([]);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  // Insights
  const [insights, setInsights] = useState<InsightsResponse | null>(null);

  // SEO & AI settings
  const [seoAudit, setSeoAudit] = useState<SeoAuditResponse | null>(null);
  const [combos, setCombos] = useState<SeoCombosResponse | null>(null);
  const [seoPreview, setSeoPreview] = useState<SeoPreview | null>(null);
  const [useAiForSeo, setUseAiForSeo] = useState(true);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [aiSettings, setAiSettings] = useState<AiSettings>({
    provider: 'local',
    model: '',
    baseUrl: '',
    enabledForSeo: true,
    enabledForSearch: true,
    keys: [],
  });
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null);
  const keyHealthById = useMemo(
    () => new Map((aiStatus?.keys ?? []).map((k) => [k.id, k] as const)),
    [aiStatus],
  );
  const [savingAi, setSavingAi] = useState(false);
  const [testingAi, setTestingAi] = useState(false);

  const canVoice = useMemo(() => getSpeechRecognitionCtor() !== null, []);

  const fail = useCallback((err: unknown) => {
    setNotice({ text: err instanceof Error ? err.message : 'خطای نامشخص', tone: 'danger' });
  }, []);

  /* ---------- loaders ---------- */

  const loadReferences = useCallback(async () => {
    try {
      const res = await api<{ data: { categories?: Opt[]; brands?: Opt[] } }>('/public/filters');
      setCategories(res.data?.categories ?? []);
      setBrands(res.data?.brands ?? []);
    } catch {
      // References are optional for chat; quick-entry shows a hint if empty.
    }
  }, []);

  const loadInsights = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api<{ data: InsightsResponse }>('/ai-copilot/inventory-insights');
      setInsights(res.data);
    } catch (err) {
      fail(err);
    } finally {
      setLoading(false);
    }
  }, [fail]);

  const loadSeo = useCallback(async () => {
    setLoading(true);
    try {
      const [auditRes, comboRes] = await Promise.all([
        api<{ data: SeoAuditResponse }>('/ai-copilot/seo/audit'),
        api<{ data: SeoCombosResponse }>('/ai-copilot/seo/combinations'),
      ]);
      setSeoAudit(auditRes.data);
      setCombos(comboRes.data);
      const statusRes = await api<{ data: AiStatus }>('/ai-copilot/status');
      setAiStatus(statusRes.data);
      if (canManage) {
        const settingsRes = await api<{ data: Record<string, Partial<AiSettings> & { apiKey?: string }> }>('/settings');
        const stored = settingsRes.data?.['integrations.ai'];
        if (stored) {
          const storedKeys = (stored.keys ?? []) as Array<Partial<AiKeyRow>>;
          const keys: AiKeyRow[] = storedKeys.map((k, i) => ({
            id: String(k.id ?? `key-${i + 1}`),
            label: String(k.label ?? `کلید ${i + 1}`),
            apiKey: String(k.apiKey ?? ''),
            enabled: k.enabled ?? true,
            provider: normalizeKeyProvider(k.provider, stored.provider),
            model: String(k.model ?? ''),
            baseUrl: String(k.baseUrl ?? ''),
          }));
          // Legacy single key saved before multi-key support.
          if (keys.length === 0 && stored.apiKey) {
            keys.push({
              id: 'primary',
              label: 'کلید اصلی',
              apiKey: String(stored.apiKey),
              enabled: true,
              provider: normalizeKeyProvider(undefined, stored.provider),
              model: String(stored.model ?? ''),
              baseUrl: String(stored.baseUrl ?? ''),
            });
          }
          setAiSettings({
            provider: stored.provider ?? 'local',
            model: stored.model ?? '',
            baseUrl: stored.baseUrl ?? '',
            enabledForSeo: stored.enabledForSeo ?? true,
            enabledForSearch: stored.enabledForSearch ?? true,
            keys,
          });
        }
      }
    } catch (err) {
      fail(err);
    } finally {
      setLoading(false);
    }
  }, [canManage, fail]);

  useEffect(() => {
    void loadReferences();
  }, [loadReferences]);

  useEffect(() => {
    if (tab === 'insights') void loadInsights();
    if (tab === 'seo') void loadSeo();
  }, [tab, loadInsights, loadSeo]);

  useEffect(() => {
    const el = chatScrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, chatBusy]);

  /* ---------- chat & search ---------- */

  const sendChat = async (text?: string) => {
    const content = (text ?? chatInput).trim();
    if (!content || chatBusy) return;
    setNotice(null);
    setChatInput('');
    setMessages((prev) => [...prev, { id: uid('u'), role: 'user', text: content }]);
    setChatBusy(true);
    try {
      const res = await api<{ data: ChatResponse }>('/ai-copilot/chat', {
        method: 'POST',
        body: JSON.stringify({ message: content }),
      });
      setMessages((prev) => [
        ...prev,
        { id: uid('a'), role: 'assistant', text: res.data.answer, bullets: res.data.bullets ?? [] },
      ]);
    } catch (err) {
      // Errors belong inside the conversation, next to the question, not at the top of the page.
      setMessages((prev) => [
        ...prev,
        {
          id: uid('e'),
          role: 'assistant',
          tone: 'error',
          text: `پاسخ دریافت نشد: ${err instanceof Error ? err.message : 'خطای نامشخص'}. لطفاً دوباره تلاش کنید.`,
        },
      ]);
    } finally {
      setChatBusy(false);
    }
  };

  const runSearch = async (event?: FormEvent) => {
    event?.preventDefault();
    const q = searchQuery.trim();
    if (q.length < 2) return;
    setSearchBusy(true);
    setNotice(null);
    try {
      const res = await api<{ data: SearchResponse }>('/ai-copilot/search', {
        method: 'POST',
        body: JSON.stringify({ q, limit: 10 }),
      });
      setSearchRes(res.data);
    } catch (err) {
      fail(err);
    } finally {
      setSearchBusy(false);
    }
  };

  /* ---------- quick entry ---------- */

  const toggleVoice = () => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setNotice({ text: 'مرورگر شما تشخیص گفتار فارسی را پشتیبانی نمی‌کند؛ از کروم دسکتاپ یا اندروید استفاده کنید یا متن را تایپ کنید.', tone: 'info' });
      return;
    }
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const rec = new Ctor();
    rec.lang = 'fa-IR';
    rec.interimResults = true;
    rec.continuous = false;
    let finalText = rawText ? `${rawText} ` : '';
    rec.onresult = (e: any) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i += 1) {
        const transcript = String(e.results[i][0]?.transcript ?? '');
        if (e.results[i].isFinal) finalText += `${transcript} `;
        else interim += transcript;
      }
      setRawText(`${finalText}${interim}`.trim());
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const parseProduct = async () => {
    const text = rawText.trim();
    if (text.length < 3) {
      setNotice({ text: 'متن محصول را کامل‌تر بنویسید (حداقل ۳ نویسه).', tone: 'info' });
      return;
    }
    setParsing(true);
    setNotice(null);
    try {
      const res = await api<{ data: Record<string, any> }>('/ai-copilot/parse-product', {
        method: 'POST',
        body: JSON.stringify({ text }),
      });
      const d = res.data;
      setDraft({
        name: String(d.name ?? ''),
        categoryId: String(d.categoryId ?? ''),
        categoryName: String(d.categoryName ?? ''),
        brandId: String(d.brandId ?? ''),
        brandName: String(d.brandName ?? ''),
        compatibilities: Array.isArray(d.compatibilities) ? d.compatibilities : [],
        purchasePriceRial: d.purchasePriceRial ? String(d.purchasePriceRial) : '',
        salePriceRial: d.salePriceRial ? String(d.salePriceRial) : '',
        quantity: String(d.quantity ?? 1),
        partNumber: String(d.partNumber ?? ''),
        locationHint: String(d.locationCode ?? d.locationHint ?? ''),
        seoTitle: String(d.seoTitle ?? ''),
        seoDescription: String(d.seoDescription ?? ''),
        seoKeywords: Array.isArray(d.seoKeywords) ? d.seoKeywords : [],
        detectedFields: Array.isArray(d.detectedFields) ? d.detectedFields : [],
      });
    } catch (err) {
      fail(err);
    } finally {
      setParsing(false);
    }
  };

  const saveDraft = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    if (!draft.categoryId) {
      setNotice({ text: 'دسته‌بندی محصول را انتخاب کنید.', tone: 'danger' });
      return;
    }
    setSavingProduct(true);
    setNotice(null);
    try {
      const res = await api<{ data: { id: string; name: string; code: string } }>('/ai-copilot/quick-product', {
        method: 'POST',
        body: JSON.stringify({
          name: draft.name,
          categoryId: draft.categoryId,
          brandId: draft.brandId || undefined,
          brandName: draft.brandName || undefined,
          compatibilities: draft.compatibilities.map((c) => ({ modelId: c.modelId, trimId: c.trimId ?? null })),
          purchasePriceRial: toAsciiDigits(draft.purchasePriceRial).replace(/\D/g, '') || 0,
          salePriceRial: toAsciiDigits(draft.salePriceRial).replace(/\D/g, '') || 0,
          quantity: Number(toAsciiDigits(draft.quantity).replace(/\D/g, '')) || 0,
          partNumber: draft.partNumber || undefined,
          locationCode: draft.locationHint || undefined,
        }),
      });
      setNotice({
        text: `محصول «${res.data.name}» با کد ${res.data.code} در انبار ثبت شد.`,
        tone: 'ok',
      });
      setDraft(null);
      setRawText('');
    } catch (err) {
      fail(err);
    } finally {
      setSavingProduct(false);
    }
  };

  /* ---------- SEO ---------- */

  const generateSeo = async (productId: string, apply: boolean) => {
    setNotice(null);
    try {
      const res = await api<{ data: Record<string, any> }>(`/ai-copilot/seo/generate/${productId}`, {
        method: 'POST',
        body: JSON.stringify({ useAi: useAiForSeo, apply }),
      });
      const d = res.data;
      const score = num(d.score?.score ?? d.score);
      setSeoPreview({
        productId: String(d.productId),
        productName: String(d.productName ?? ''),
        source: d.source === 'ai' ? 'ai' : 'local',
        seoTitle: String(d.seoTitle ?? ''),
        seoDescription: String(d.seoDescription ?? ''),
        seoKeywords: Array.isArray(d.seoKeywords) ? d.seoKeywords : [],
        description: String(d.description ?? ''),
        score,
      });
      if (apply) {
        setNotice({ text: `متا و توضیحات سئوی «${d.productName}» ذخیره شد (امتیاز ${countText(score)} از ۱۰۰).`, tone: 'ok' });
        void loadSeo();
      }
    } catch (err) {
      fail(err);
    }
  };

  const bulkFillSeo = async () => {
    setBulkBusy(true);
    setNotice(null);
    try {
      const res = await api<{ data: { processed: number; updatedCount: number; aiUsedCount: number } }>(
        '/ai-copilot/seo/bulk-fill',
        { method: 'POST', body: JSON.stringify({ useAi: useAiForSeo, onlyMissing: true, limit: 100 }) },
      );
      setNotice({
        text: `تکمیل هوشمند سئو: ${countText(res.data.updatedCount)} محصول به‌روزرسانی شد (${countText(res.data.aiUsedCount)} با هوش مصنوعی، بقیه با موتور داخلی).`,
        tone: 'ok',
      });
      void loadSeo();
    } catch (err) {
      fail(err);
    } finally {
      setBulkBusy(false);
    }
  };

  const addKey = (preset: KeyPreset) => {
    setAiSettings((cur) => ({
      ...cur,
      keys: [
        ...cur.keys,
        { id: `key-${Date.now().toString(36)}`, apiKey: '', enabled: true, ...KEY_PRESETS[preset] },
      ],
    }));
  };

  const moveKey = (id: string, direction: -1 | 1) => {
    setAiSettings((cur) => {
      const from = cur.keys.findIndex((k) => k.id === id);
      const to = from + direction;
      if (from < 0 || to < 0 || to >= cur.keys.length) return cur;
      const keys = [...cur.keys];
      [keys[from], keys[to]] = [keys[to], keys[from]];
      return { ...cur, keys };
    });
  };

  const patchKey = (id: string, patch: Partial<AiKeyRow>) => {
    setAiSettings((cur) => ({ ...cur, keys: cur.keys.map((k) => (k.id === id ? { ...k, ...patch } : k)) }));
  };

  const removeKey = (id: string) => {
    setAiSettings((cur) => ({ ...cur, keys: cur.keys.filter((k) => k.id !== id) }));
  };

  const saveAiSettings = async (event: FormEvent) => {
    event.preventDefault();
    if (aiSettings.keys.some((k) => !k.apiKey.trim())) {
      setNotice({ text: 'برای همه کلیدها مقدار وارد کنید یا کلید خالی را حذف کنید.', tone: 'danger' });
      return;
    }
    if (aiSettings.keys.some((k) => k.provider === 'openai_compatible' && !k.baseUrl.trim())) {
      setNotice({ text: 'برای کلیدهای Arena / سازگار با OpenAI آدرس سرویس را وارد کنید.', tone: 'danger' });
      return;
    }
    setSavingAi(true);
    setNotice(null);
    try {
      // The settings endpoint is PUT /settings with a { key: value } body.
      await api('/settings', {
        method: 'PUT',
        body: JSON.stringify({
          'integrations.ai': {
            ...aiSettings,
            keys: aiSettings.keys.map((k) => ({
              ...k,
              model: k.model.trim() || undefined,
              baseUrl: k.baseUrl.trim() || undefined,
            })),
          },
        }),
      });
      setNotice({ text: 'تنظیمات اتصال هوش مصنوعی ذخیره شد.', tone: 'ok' });
      void loadSeo();
    } catch (err) {
      fail(err);
    } finally {
      setSavingAi(false);
    }
  };

  const testAi = async () => {
    setTestingAi(true);
    setNotice(null);
    try {
      const res = await api<{ data: { ok: boolean; reply: string } }>('/ai-copilot/test-connection', { method: 'POST' });
      setNotice({ text: res.data.reply, tone: res.data.ok ? 'ok' : 'danger' });
    } catch (err) {
      fail(err);
    } finally {
      setTestingAi(false);
    }
  };

  /* ---------- render ---------- */

  const headerSub = {
    chat: 'گفت‌وگوی مدیریتی، ورود صوتی و متنی سریع محصول، تحلیل انبار خوابیده و پرفروش، تکمیل یک‌کلیکی متا و صفحات ترکیبی سئو',
    'quick-entry': 'ثبت سریع محصول با صدا یا متن فارسی؛ دسته، برند، خودرو و قیمت به‌صورت خودکار تشخیص داده می‌شود',
    insights: 'کالاهای خوابیده، پرفروش‌ها، هشدار حاشیه سود و مکمل‌های پرتکرار بر اساس فاکتورهای واقعی',
    seo: 'امتیاز سئوی محصولات، تکمیل خودکار متا با هوش مصنوعی و صفحات ترکیبی دسته × خودرو و برند',
  }[tab];

  return (
    <section className="cashbox-workspace np-page ai-copilot-page" aria-label="دستیار هوشمند و سئو">
      <header className="pw-header">
        <div className="pw-header-title">
          <span className="pw-header-emblem">
            <PwIcon name="sparkles" size={20} />
          </span>
          <div className="pw-header-text">
            <h1>دستیار هوشمند پنل و سئوی خودکار</h1>
            <div className="pw-header-sub">
              <span>هوش مصنوعی و اتوماسیون سئو</span>
              <span className="pw-header-dot">·</span>
              <span>{headerSub}</span>
            </div>
          </div>
        </div>
      </header>

      <div className="np-tabs">
        <PwSegmented
          ariaLabel="بخش‌های دستیار هوشمند"
          value={tab}
          onChange={(next) => {
            setNotice(null);
            setTab(next);
          }}
          options={TABS.map((t) => ({ value: t.value, label: t.label, icon: t.icon }))}
        />
      </div>

      {notice && (
        <div className={`notice is-${notice.tone}`} role={notice.tone === 'danger' ? 'alert' : 'status'}>
          <span className="pw-notice-body">
            <PwIcon name={notice.tone === 'ok' ? 'check-circle' : notice.tone === 'danger' ? 'alert' : 'info'} size={16} />
            <span>{notice.text}</span>
          </span>
          <PwButton variant="ghost" size="xs" icon="x" onClick={() => setNotice(null)} aria-label="بستن پیام">
            بستن
          </PwButton>
        </div>
      )}

      {/* ===== TAB 1: CHAT + SMART SEARCH ===== */}
      {tab === 'chat' && (
        <div className="np-two-col">
          <section className="pw-panel">
            <div className="pw-panel-head">
              <span className="pw-panel-icon">
                <PwIcon name="chart" size={18} />
              </span>
              <div>
                <h2 className="pw-panel-title">گفت‌وگو با دستیار مدیریت فروشگاه</h2>
                <p className="muted">پاسخ از داده‌های واقعی انبار، فروش، چک‌ها و مشتریان</p>
              </div>
            </div>
            <div className="pw-panel-body">
              <div className="np-chips">
                {CHAT_PROMPTS.map((prompt) => (
                  <PwButton key={prompt} variant="secondary" size="sm" disabled={chatBusy} onClick={() => void sendChat(prompt)}>
                    {prompt}
                  </PwButton>
                ))}
              </div>

              <div className="np-chat-scroll" ref={chatScrollRef} aria-live="polite">
                {messages.map((msg) => (
                  <div key={msg.id} className={`np-bubble is-${msg.role}${msg.tone === 'error' ? ' is-error' : ''}`}>
                    <p>{msg.text}</p>
                    {msg.bullets && msg.bullets.length > 0 && (
                      <ul>
                        {msg.bullets.map((b) => (
                          <li key={b}>{b}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
                {chatBusy && (
                  <div className="np-bubble is-assistant">
                    <p className="muted">در حال بررسی داده‌های فروشگاه…</p>
                  </div>
                )}
              </div>

              <form
                className="np-inline-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendChat();
                }}
              >
                <input
                  className="pw-input"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="مثلاً: کالاهای خوابیده بالای ۳ میلیون تومان یا چک‌های این هفته"
                  aria-label="پرسش از دستیار"
                />
                <PwButton type="submit" variant="primary" size="md" icon="send" disabled={chatBusy || !chatInput.trim()}>
                  ارسال
                </PwButton>
              </form>
            </div>
          </section>

          <section className="pw-panel">
            <div className="pw-panel-head">
              <span className="pw-panel-icon">
                <PwIcon name="search" size={18} />
              </span>
              <div>
                <h2 className="pw-panel-title">جست‌وجوی هوشمند قطعه در انبار</h2>
                <p className="muted">با نام عامیانه، خودرو، سمت و رنگ جست‌وجو کنید</p>
              </div>
            </div>
            <div className="pw-panel-body">
              <form className="np-inline-form" onSubmit={runSearch}>
                <input
                  className="pw-input"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="مثلاً آینه بغل شاگرد ۴۰۵ سفید"
                  aria-label="جست‌وجوی قطعه"
                />
                <PwButton type="submit" variant="primary" size="md" icon="search" disabled={searchBusy}>
                  جست‌وجو
                </PwButton>
              </form>

              {searchRes && (
                <div className="np-stack">
                  <p className="muted">{searchRes.answer}</p>
                  {searchRes.results.length === 0 ? (
                    <p className="muted">موردی پیدا نشد.</p>
                  ) : (
                    searchRes.results.map((r) => (
                      <article key={r.id} className="np-result-card">
                        <div>
                          <strong>{r.name}</strong>
                          <small className="muted">
                            {r.code}
                            {r.categoryName ? ` · ${r.categoryName}` : ''}
                          </small>
                        </div>
                        <div className="np-result-meta">
                          <PwBadge tone={r.inStock ? 'ok' : 'danger'}>{r.inStock ? `موجود (${countText(r.totalQty)})` : 'ناموجود'}</PwBadge>
                          {r.price && <span>{rialText(r.price)}</span>}
                        </div>
                      </article>
                    ))
                  )}
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {/* ===== TAB 2: QUICK ENTRY ===== */}
      {tab === 'quick-entry' && (
        <div className="np-two-col">
          <section className="pw-panel">
            <div className="pw-panel-head">
              <span className="pw-panel-icon">
                <PwIcon name="send" size={18} />
              </span>
              <div>
                <h2 className="pw-panel-title">ورود سریع محصول با صدا یا متن</h2>
                <p className="muted">مثال: «لنت ترمز جلو پراید ۱۰ عدد خرید ۲ میلیون فروش ۲.۵ میلیون قفسه B3»</p>
              </div>
            </div>
            <div className="pw-panel-body np-stack">
              <textarea
                className="pw-input np-textarea"
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder="توضیح کامل محصول را بنویسید یا با دکمه میکروفون بگویید…"
                rows={4}
                aria-label="متن ورود محصول"
              />
              <div className="np-actions">
                <PwButton
                  variant={listening ? 'danger' : 'secondary'}
                  size="md"
                  icon="phone"
                  disabled={!canVoice}
                  onClick={toggleVoice}
                >
                  {listening ? 'توقف ضبط' : canVoice ? 'ورود صوتی' : 'صوتی پشتیبانی نمی‌شود'}
                </PwButton>
                <PwButton variant="primary" size="md" icon="sparkles" disabled={parsing} onClick={() => void parseProduct()}>
                  {parsing ? 'در حال تحلیل…' : 'تحلیل هوشمند متن'}
                </PwButton>
              </div>
              <p className="muted np-hint">
                برای انبارگردانی و ثبت خرید با بارکد از صفحه «انبارگردانی و بارکد» استفاده کنید؛ این بخش برای ورود سریع کالای جدید است.
              </p>
            </div>
          </section>

          <section className="pw-panel">
            <div className="pw-panel-head">
              <span className="pw-panel-icon">
                <PwIcon name="check-square" size={18} />
              </span>
              <div>
                <h2 className="pw-panel-title">پیش‌نویس محصول</h2>
                <p className="muted">قبل از ثبت، اطلاعات را بررسی و در صورت نیاز اصلاح کنید</p>
              </div>
            </div>
            <div className="pw-panel-body">
              {!draft ? (
                <div className="pw-empty">
                  <span className="pw-empty-icon">
                    <PwIcon name="box" size={22} />
                  </span>
                  <p className="muted">متنی را تحلیل کنید تا پیش‌نویس محصول اینجا نمایش داده شود.</p>
                </div>
              ) : (
                <form className="np-form-grid" onSubmit={saveDraft}>
                  <label className="pw-field np-span-2">
                    <span>نام محصول</span>
                    <input className="pw-input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
                  </label>
                  <label className="pw-field">
                    <span>دسته‌بندی</span>
                    <select className="pw-select" value={draft.categoryId} onChange={(e) => setDraft({ ...draft, categoryId: e.target.value })}>
                      <option value="">انتخاب کنید</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="pw-field">
                    <span>برند</span>
                    <select className="pw-select" value={draft.brandId} onChange={(e) => setDraft({ ...draft, brandId: e.target.value })}>
                      <option value="">بدون برند</option>
                      {brands.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="pw-field">
                    <span>قیمت خرید (ریال)</span>
                    <input className="pw-input" inputMode="numeric" value={draft.purchasePriceRial} onChange={(e) => setDraft({ ...draft, purchasePriceRial: e.target.value })} />
                  </label>
                  <label className="pw-field">
                    <span>قیمت فروش (ریال)</span>
                    <input className="pw-input" inputMode="numeric" value={draft.salePriceRial} onChange={(e) => setDraft({ ...draft, salePriceRial: e.target.value })} />
                  </label>
                  <label className="pw-field">
                    <span>موجودی اولیه</span>
                    <input className="pw-input" inputMode="numeric" value={draft.quantity} onChange={(e) => setDraft({ ...draft, quantity: e.target.value })} />
                  </label>
                  <label className="pw-field">
                    <span>شماره فنی</span>
                    <input className="pw-input" value={draft.partNumber} onChange={(e) => setDraft({ ...draft, partNumber: e.target.value })} />
                  </label>
                  <label className="pw-field">
                    <span>قفسه / محل</span>
                    <input className="pw-input" value={draft.locationHint} onChange={(e) => setDraft({ ...draft, locationHint: e.target.value })} />
                  </label>

                  {draft.compatibilities.length > 0 && (
                    <div className="np-span-2 np-chips">
                      {draft.compatibilities.map((c) => (
                        <PwBadge key={`${c.modelId}-${c.trimId ?? ''}`} tone="brand" icon="link">
                          {[c.modelName, c.trimName].filter(Boolean).join(' ') || 'خودرو'}
                        </PwBadge>
                      ))}
                    </div>
                  )}

                  <div className="np-span-2 np-seo-preview">
                    <small className="muted">پیش‌نمایش سئوی خودکار</small>
                    <strong>{draft.seoTitle || '—'}</strong>
                    <p className="muted">{draft.seoDescription || '—'}</p>
                  </div>

                  <div className="np-span-2 np-actions">
                    <PwButton type="submit" variant="primary" size="md" icon="check" disabled={savingProduct}>
                      {savingProduct ? 'در حال ثبت…' : 'ثبت آنی محصول در انبار'}
                    </PwButton>
                    <PwButton variant="secondary" size="md" icon="x" onClick={() => setDraft(null)}>
                      انصراف
                    </PwButton>
                  </div>
                </form>
              )}
            </div>
          </section>
        </div>
      )}

      {/* ===== TAB 3: INVENTORY INSIGHTS ===== */}
      {tab === 'insights' && (
        <>
          {loading && !insights && <p className="muted">در حال تحلیل موجودی و گردش فروش انبار…</p>}
          {insights && (
            <>
              <div className="pw-kpis">
                <PwKpiCard
                  icon="box"
                  tone="warn"
                  label="سرمایهٔ خوابیده انبار"
                  value={rialText(insights.summary.totalLockedDeadCapital)}
                  hint={`${countText(insights.summary.deadStockCount)} قلم بدون فروش ۶۰ روز اخیر`}
                />
                <PwKpiCard
                  icon="alert"
                  tone="danger"
                  label="نیازمند سفارش فوری"
                  value={`${countText(insights.summary.urgentReorderCount)} قلم`}
                  hint="زیر حداقل موجودی با گردش فروش"
                />
                <PwKpiCard
                  icon="trend-down"
                  tone="neutral"
                  label="حاشیه سود پایین"
                  value={`${countText(insights.summary.lowMarginCount)} قلم`}
                  hint="کمتر از ۱۰٪ حاشیه نسبت به خرید"
                />
                <PwKpiCard
                  icon="warehouse"
                  tone="brand"
                  label="ارزش کل موجودی"
                  value={rialText(insights.summary.totalStockValue)}
                  hint={`${countText(insights.summary.totalSkus)} قلم فعال در انبار`}
                />
              </div>

              {insights.restockSuggestions.length > 0 && (
                <div className="np-stack">
                  {insights.restockSuggestions.map((s) => (
                    <div key={s.title} className={`notice is-${s.tone === 'warn' ? 'warn' : 'info'}`}>
                      <span className="pw-notice-body">
                        <PwIcon name={s.tone === 'warn' ? 'alert' : 'info'} size={16} />
                        <span>
                          <strong>{s.title}</strong> — {s.detail}
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="np-two-col">
                <section className="pw-panel">
                  <div className="pw-panel-head">
                    <span className="pw-panel-icon">
                      <PwIcon name="box" size={18} />
                    </span>
                    <div>
                      <h2 className="pw-panel-title">کالاهای خوابیده (پیشنهاد حراج)</h2>
                      <p className="muted">موجودی دارند اما در ۶۰ روز گذشته فروش نداشته‌اند</p>
                    </div>
                  </div>
                  <div className="pw-table-wrap">
                    <table className="pw-table">
                      <thead>
                        <tr>
                          <th>محصول</th>
                          <th>موجودی</th>
                          <th>سرمایه خوابیده</th>
                          <th>روز بی‌فروشی</th>
                          <th>پیشنهاد</th>
                        </tr>
                      </thead>
                      <tbody>
                        {insights.deadStock.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="muted">
                              کالای خوابیده‌ای ثبت نشده است.
                            </td>
                          </tr>
                        ) : (
                          insights.deadStock.slice(0, 15).map((row) => (
                            <tr key={row.id}>
                              <td>
                                <strong>{row.name}</strong>
                                <small className="muted">
                                  {row.code} · {row.categoryName}
                                </small>
                              </td>
                              <td>{countText(row.quantity)}</td>
                              <td>{rialText(row.lockedCapital)}</td>
                              <td>{countText(row.daysIdle)}</td>
                              <td>
                                <span className="np-note">{row.suggestion}</span>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>

                <section className="pw-panel">
                  <div className="pw-panel-head">
                    <span className="pw-panel-icon">
                      <PwIcon name="trend-up" size={18} />
                    </span>
                    <div>
                      <h2 className="pw-panel-title">پرفروش‌ها و نیاز به تأمین</h2>
                      <p className="muted">بر اساس فاکتورهای قطعی‌شده ۶۰ روز اخیر</p>
                    </div>
                  </div>
                  <div className="pw-table-wrap">
                    <table className="pw-table">
                      <thead>
                        <tr>
                          <th>کالا</th>
                          <th>فروش ۶۰ روز</th>
                          <th>موجودی</th>
                          <th>پیشنهاد سفارش</th>
                        </tr>
                      </thead>
                      <tbody>
                        {insights.fastMovers.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="muted">
                              فروشی ثبت نشده است.
                            </td>
                          </tr>
                        ) : (
                          insights.fastMovers.slice(0, 15).map((row) => (
                            <tr key={row.id}>
                              <td>
                                <strong>{row.name}</strong>
                                {row.urgentReorder && <PwBadge tone="danger">نیاز فوری</PwBadge>}
                              </td>
                              <td>{countText(row.sold60d)}</td>
                              <td>{countText(row.quantity)}</td>
                              <td>{countText(row.suggestedOrder)}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>

                <section className="pw-panel">
                  <div className="pw-panel-head">
                    <span className="pw-panel-icon">
                      <PwIcon name="chart" size={18} />
                    </span>
                    <div>
                      <h2 className="pw-panel-title">برندهای پرسودتر</h2>
                      <p className="muted">سود ناخالص واقعی از فاکتورهای ۹۰ روز اخیر</p>
                    </div>
                  </div>
                  <div className="pw-table-wrap">
                    <table className="pw-table">
                      <thead>
                        <tr>
                          <th>برند</th>
                          <th>تعداد فروش</th>
                          <th>سود ناخالص</th>
                          <th>حاشیه</th>
                        </tr>
                      </thead>
                      <tbody>
                        {insights.topBrandsByProfit.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="muted">
                              داده‌ای برای برندها موجود نیست.
                            </td>
                          </tr>
                        ) : (
                          insights.topBrandsByProfit.map((row) => (
                            <tr key={row.name}>
                              <td>
                                <strong>{row.name}</strong>
                              </td>
                              <td>{countText(row.soldQty)}</td>
                              <td>{rialText(row.profit)}</td>
                              <td>
                                <PwBadge tone="ok">{percentText(row.marginPercent)}</PwBadge>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>

                <section className="pw-panel">
                  <div className="pw-panel-head">
                    <span className="pw-panel-icon">
                      <PwIcon name="link" size={18} />
                    </span>
                    <div>
                      <h2 className="pw-panel-title">مکمل‌های پرتکرار (هم‌خرید)</h2>
                      <p className="muted">کالاهایی که معمولاً در یک فاکتور با هم خریده می‌شوند</p>
                    </div>
                  </div>
                  <div className="np-stack np-body-pad">
                    {insights.invoiceAssociations.length === 0 ? (
                      <p className="muted">هنوز جفت مکملی با تکرار کافی ثبت نشده است.</p>
                    ) : (
                      insights.invoiceAssociations.map((pair) => (
                        <div key={pair.label} className="np-result-card">
                          <span>
                            {pair.productA} + {pair.productB}
                          </span>
                          <PwBadge tone="brand">{countText(pair.coPurchasedCount)} فاکتور مشترک</PwBadge>
                        </div>
                      ))
                    )}
                  </div>
                </section>
              </div>
            </>
          )}
        </>
      )}

      {/* ===== TAB 4: SEO & AI ===== */}
      {tab === 'seo' && (
        <>
          {loading && !seoAudit && <p className="muted">در حال محاسبه امتیاز سئو…</p>}

          {seoAudit && (
            <div className="pw-kpis">
              <PwKpiCard
                icon="award"
                tone="brand"
                label="میانگین امتیاز سئو"
                value={`${countText(seoAudit.summary.averageScore)} از ۱۰۰`}
                hint={`روی ${countText(seoAudit.summary.totalProducts)} محصول فعال`}
              />
              <PwKpiCard
                icon="check-circle"
                tone="ok"
                label="سئوی عالی یا خوب"
                value={`${countText(num(seoAudit.summary.excellentCount) + num(seoAudit.summary.goodCount))} محصول`}
                hint={`${countText(seoAudit.summary.excellentCount)} عالی · ${countText(seoAudit.summary.goodCount)} خوب`}
              />
              <PwKpiCard
                icon="alert"
                tone="danger"
                label="نیازمند بهبود"
                value={`${countText(seoAudit.summary.weakCount)} محصول`}
                hint="امتیاز پایین‌تر از ۴۵"
              />
              <PwKpiCard
                icon="file-text"
                tone="warn"
                label="متا یا توضیحات ناقص"
                value={`${countText(seoAudit.summary.missingMetaCount)} محصول`}
                hint={`${countText(num(combos?.categoryVehicles.length) + num(combos?.brands.length))} صفحه ترکیبی سئو`}
              />
            </div>
          )}

          <div className="np-two-col">
            <section className="pw-panel">
              <div className="pw-panel-head">
                <span className="pw-panel-icon">
                  <PwIcon name="sparkles" size={18} />
                </span>
                <div>
                  <h2 className="pw-panel-title">تکمیل هوشمند متای محصولات</h2>
                  <p className="muted">متای ناقص را با هوش مصنوعی یا موتور فارسی داخلی تکمیل کنید</p>
                </div>
              </div>
              <div className="pw-panel-body np-stack">
                <label className="np-check">
                  <input type="checkbox" checked={useAiForSeo} onChange={(e) => setUseAiForSeo(e.target.checked)} />
                  <span>استفاده از هوش مصنوعی متصل (در صورت تنظیم کلید)</span>
                </label>
                <div className="np-actions">
                  <PwButton variant="primary" size="md" icon="sparkles" disabled={bulkBusy} onClick={() => void bulkFillSeo()}>
                    {bulkBusy ? 'در حال تکمیل…' : 'تکمیل یک‌کلیکی متای ناقص'}
                  </PwButton>
                  <PwButton variant="secondary" size="md" icon="refresh" disabled={loading} onClick={() => void loadSeo()}>
                    بروزرسانی
                  </PwButton>
                </div>
                <p className="muted np-hint">
                  وضعیت هوش مصنوعی:{' '}
                  {aiStatus?.isExternalConfigured
                    ? `متصل (${aiStatus.model ?? aiStatus.provider})`
                    : 'موتور فارسی داخلی فعال است (بدون کلید خارجی)'}
                </p>
              </div>
            </section>

            <section className="pw-panel">
              <div className="pw-panel-head">
                <span className="pw-panel-icon">
                  <PwIcon name="sliders" size={18} />
                </span>
                <div>
                  <h2 className="pw-panel-title">اتصال به هوش مصنوعی</h2>
                  <p className="muted">کلید API را اینجا وارد کنید؛ نیازی به ویرایش فایل .env نیست</p>
                </div>
              </div>
              {canManage ? (
                <form className="pw-panel-body np-stack" onSubmit={saveAiSettings}>
                  <div className="np-stack">
                    <div className="np-actions np-keys-head">
                      <strong>کلیدهای API ({countText(aiSettings.keys.length)} از {countText(MAX_KEYS)})</strong>
                      <div className="np-actions">
                        {(['gemini', 'arena', 'openai'] as KeyPreset[]).map((preset) => (
                          <PwButton
                            key={preset}
                            variant="secondary"
                            size="sm"
                            icon="plus"
                            disabled={aiSettings.keys.length >= MAX_KEYS}
                            onClick={() => addKey(preset)}
                          >
                            {KEY_PRESET_BUTTON[preset]}
                          </PwButton>
                        ))}
                      </div>
                    </div>
                    <p className="muted np-hint">
                      کلیدها به ترتیب فهرست استفاده می‌شوند. کلید رایگان (مثل Gemini) را بالاتر بگذارید تا اول از آن استفاده شود؛ وقتی به سهمیه یا محدودیت نرخ برسد، سیستم خودکار به کلید بعدی (مثلاً Arena) می‌رود و کلید محدود را بعد از مدت انتظار دوباره امتحان می‌کند. توجه: کلیدهای یک حساب سقف مصرف مشترک دارند، پس جابه‌جایی بین کلیدهای یک حساب در برابر محدودیت کمکی نمی‌کند.
                    </p>

                    {aiSettings.keys.length === 0 ? (
                      <p className="muted">هنوز کلیدی ثبت نشده است. با یکی از دکمه‌های بالا کلید اضافه کنید.</p>
                    ) : (
                      aiSettings.keys.map((key, index) => {
                        const health = keyHealthById.get(key.id);
                        const status = health?.status ?? (key.enabled ? 'ready' : 'disabled');
                        const isStoredSecret = key.apiKey.startsWith('••••');
                        return (
                          <div key={key.id} className="np-key-block" title={health?.lastError ?? undefined}>
                            <div className="np-key-row">
                              <input
                                className="pw-input"
                                value={key.label}
                                onChange={(e) => patchKey(key.id, { label: e.target.value })}
                                aria-label="نام کلید"
                              />
                              <select
                                className="pw-select"
                                value={key.provider}
                                onChange={(e) => patchKey(key.id, { provider: e.target.value as KeyProvider })}
                                aria-label="سرویس کلید"
                              >
                                {(Object.keys(KEY_PROVIDER_LABEL) as KeyProvider[]).map((value) => (
                                  <option key={value} value={value}>
                                    {KEY_PROVIDER_LABEL[value]}
                                  </option>
                                ))}
                              </select>
                              <input
                                className="pw-input"
                                dir="ltr"
                                type="password"
                                autoComplete="off"
                                placeholder={isStoredSecret ? `ذخیره شده (${key.apiKey})` : 'کلید API'}
                                value={isStoredSecret ? '' : key.apiKey}
                                onChange={(e) => patchKey(key.id, { apiKey: e.target.value })}
                                aria-label="مقدار کلید API"
                              />
                              <input
                                className="pw-input"
                                dir="ltr"
                                placeholder="مدل"
                                value={key.model}
                                onChange={(e) => patchKey(key.id, { model: e.target.value })}
                                aria-label="مدل"
                              />
                              <label className="np-check">
                                <input
                                  type="checkbox"
                                  checked={key.enabled}
                                  onChange={(e) => patchKey(key.id, { enabled: e.target.checked })}
                                />
                                <span>فعال</span>
                              </label>
                              <PwBadge tone={KEY_STATUS_TONE[status]}>{KEY_STATUS_LABEL[status]}</PwBadge>
                              <div className="np-actions np-key-tools">
                                <PwIconButton
                                  icon="arrow-up"
                                  label="بالا بردن اولویت"
                                  disabled={index === 0}
                                  onClick={() => moveKey(key.id, -1)}
                                />
                                <PwIconButton
                                  icon="arrow-down"
                                  label="پایین بردن اولویت"
                                  disabled={index === aiSettings.keys.length - 1}
                                  onClick={() => moveKey(key.id, 1)}
                                />
                                <PwIconButton icon="trash" label="حذف کلید" tone="danger" onClick={() => removeKey(key.id)} />
                              </div>
                            </div>
                            {key.provider === 'openai_compatible' && (
                              <div className="np-key-extra">
                                <input
                                  className="pw-input"
                                  dir="ltr"
                                  placeholder="https://api.arena.ai/v1"
                                  value={key.baseUrl}
                                  onChange={(e) => patchKey(key.id, { baseUrl: e.target.value })}
                                  aria-label="آدرس سرویس"
                                />
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>

                  <label className="np-check">
                    <input
                      type="checkbox"
                      checked={aiSettings.enabledForSeo}
                      onChange={(e) => setAiSettings({ ...aiSettings, enabledForSeo: e.target.checked })}
                    />
                    <span>استفاده در سئو</span>
                  </label>
                  <label className="np-check">
                    <input
                      type="checkbox"
                      checked={aiSettings.enabledForSearch}
                      onChange={(e) => setAiSettings({ ...aiSettings, enabledForSearch: e.target.checked })}
                    />
                    <span>استفاده در پاسخ دستیار</span>
                  </label>

                  <div className="np-actions">
                    <PwButton type="submit" variant="primary" size="md" icon="check" disabled={savingAi}>
                      {savingAi ? 'در حال ذخیره…' : 'ذخیره تنظیمات'}
                    </PwButton>
                    <PwButton variant="secondary" size="md" icon="sparkles" disabled={testingAi} onClick={() => void testAi()}>
                      {testingAi ? 'در حال آزمایش…' : 'تست اتصال'}
                    </PwButton>
                  </div>
                </form>
              ) : (
                <div className="pw-panel-body">
                  <p className="muted">تنظیم اتصال هوش مصنوعی فقط برای مدیر کل و مدیر فروشگاه در دسترس است.</p>
                </div>
              )}
            </section>
          </div>

          {seoPreview && (
            <section className="pw-panel">
              <div className="pw-panel-head">
                <span className="pw-panel-icon">
                  <PwIcon name="file-text" size={18} />
                </span>
                <div>
                  <h2 className="pw-panel-title">پیش‌نمایش سئوی «{seoPreview.productName}»</h2>
                  <p className="muted">
                    منبع: {seoPreview.source === 'ai' ? 'هوش مصنوعی' : 'موتور داخلی'} · امتیاز {countText(seoPreview.score)} از ۱۰۰
                  </p>
                </div>
              </div>
              <div className="pw-panel-body np-stack">
                <div className="np-seo-preview">
                  <small className="muted">عنوان سئو</small>
                  <strong>{seoPreview.seoTitle || '—'}</strong>
                  <small className="muted">توضیحات متا</small>
                  <p>{seoPreview.seoDescription || '—'}</p>
                  <small className="muted">کلیدواژه‌ها</small>
                  <div className="np-chips">
                    {seoPreview.seoKeywords.map((k) => (
                      <PwBadge key={k} tone="neutral">
                        {k}
                      </PwBadge>
                    ))}
                  </div>
                </div>
                <div className="np-actions">
                  <PwButton variant="primary" size="md" icon="check" onClick={() => void generateSeo(seoPreview.productId, true)}>
                    ذخیره در محصول
                  </PwButton>
                  <PwButton variant="secondary" size="md" icon="x" onClick={() => setSeoPreview(null)}>
                    بستن
                  </PwButton>
                </div>
              </div>
            </section>
          )}

          {seoAudit && (
            <section className="pw-panel">
              <div className="pw-panel-head">
                <span className="pw-panel-icon">
                  <PwIcon name="list" size={18} />
                </span>
                <div>
                  <h2 className="pw-panel-title">محصولات با امتیاز سئوی پایین</h2>
                  <p className="muted">برای هر محصول پیش‌نمایش بگیرید یا مستقیم ذخیره کنید</p>
                </div>
              </div>
              <div className="pw-table-wrap">
                <table className="pw-table">
                  <thead>
                    <tr>
                      <th>محصول</th>
                      <th>امتیاز</th>
                      <th>کمبودها</th>
                      <th>عملیات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {seoAudit.weakest.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="muted">
                          محصولی برای بررسی وجود ندارد.
                        </td>
                      </tr>
                    ) : (
                      seoAudit.weakest.slice(0, 40).map((row) => (
                        <tr key={row.id}>
                          <td>
                            <strong>{row.name}</strong>
                            <small className="muted">
                              {row.code} · {row.categoryName}
                            </small>
                          </td>
                          <td>
                            <PwBadge tone={GRADE_TONE[row.grade] ?? 'neutral'}>
                              {countText(row.score)} از ۱۰۰ · {GRADE_LABEL[row.grade] ?? '—'}
                            </PwBadge>
                          </td>
                          <td>
                            <span className="np-note">{(row.missing ?? []).slice(0, 2).join('، ') || 'کامل'}</span>
                          </td>
                          <td>
                            <div className="np-actions">
                              <PwButton variant="secondary" size="xs" icon="eye" onClick={() => void generateSeo(row.id, false)}>
                                پیش‌نمایش
                              </PwButton>
                              <PwButton variant="primary" size="xs" icon="check" onClick={() => void generateSeo(row.id, true)}>
                                ذخیره
                              </PwButton>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {combos && (
            <div className="np-two-col">
              <section className="pw-panel">
                <div className="pw-panel-head">
                  <span className="pw-panel-icon">
                    <PwIcon name="link" size={18} />
                  </span>
                  <div>
                    <h2 className="pw-panel-title">صفحات ترکیبی دسته × خودرو</h2>
                    <p className="muted">صفحات سئو با محصولات واقعی ساخته می‌شوند</p>
                  </div>
                </div>
                <div className="pw-table-wrap">
                  <table className="pw-table">
                    <thead>
                      <tr>
                        <th>دسته</th>
                        <th>خودرو</th>
                        <th>تعداد</th>
                      </tr>
                    </thead>
                    <tbody>
                      {combos.categoryVehicles.length === 0 ? (
                        <tr>
                          <td colSpan={3} className="muted">
                            صفحه‌ای ساخته نشده است.
                          </td>
                        </tr>
                      ) : (
                        combos.categoryVehicles.slice(0, 30).map((cv) => (
                          <tr key={`${cv.categoryName}-${cv.vehicleName}`}>
                            <td>{cv.categoryName}</td>
                            <td>{cv.vehicleName}</td>
                            <td>{countText(cv.productCount)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="pw-panel">
                <div className="pw-panel-head">
                  <span className="pw-panel-icon">
                    <PwIcon name="award" size={18} />
                  </span>
                  <div>
                    <h2 className="pw-panel-title">صفحات برند</h2>
                    <p className="muted">برندهایی که محصول فعال دارند</p>
                  </div>
                </div>
                <div className="pw-table-wrap">
                  <table className="pw-table">
                    <thead>
                      <tr>
                        <th>برند</th>
                        <th>تعداد محصول</th>
                      </tr>
                    </thead>
                    <tbody>
                      {combos.brands.length === 0 ? (
                        <tr>
                          <td colSpan={2} className="muted">
                            برندی ثبت نشده است.
                          </td>
                        </tr>
                      ) : (
                        combos.brands.slice(0, 30).map((b) => (
                          <tr key={b.brandName}>
                            <td>{b.brandName}</td>
                            <td>{countText(b.productCount)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}
        </>
      )}
    </section>
  );
}
