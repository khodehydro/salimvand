import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Icon } from '@salimvand/ui';
import { formatRial, toAsciiDigits } from '@salimvand/shared';
import { api } from '../lib/api';

type CopilotTab = 'chat' | 'quick-entry' | 'insights' | 'seo';

type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  actionHref?: string;
  actionLabel?: string;
};

type ParsedQuickProduct = {
  name: string;
  categoryId: string;
  categoryName: string;
  brandId: string;
  brandName: string;
  compatibilities: Array<{ modelId: string; modelName: string; trimId?: string | null; trimName?: string | null }>;
  purchasePriceRial: number;
  salePriceRial: number;
  quantity: number;
  partNumber: string;
  locationHint: string;
  seoTitle: string;
  seoDescription: string;
  seoKeywords: string[];
  confidence: number;
};

type InventoryInsights = {
  summary: {
    totalProducts: number;
    deadstockCount: number;
    deadstockCapitalRial: number;
    lowStockCount: number;
    outOfStockCount: number;
  };
  deadstock: Array<{
    productId: string;
    name: string;
    code: string;
    categoryName: string;
    quantity: number;
    idleDays: number;
    tiedCapitalRial: number;
    suggestedAction: string;
  }>;
  bestsellers: Array<{
    productId: string;
    name: string;
    code: string;
    soldQty: number;
    revenueRial: number;
    grossProfitRial: number;
  }>;
  lowStock: Array<{
    productId: string;
    name: string;
    code: string;
    quantity: number;
    minStock: number;
  }>;
  complementaryPairs: Array<{ aId: string; aName: string; bId: string; bName: string; count: number }>;
  profitableBrands: Array<{
    brandName: string;
    soldQty: number;
    revenueRial: number;
    grossProfitRial: number;
    marginPercent: number;
  }>;
};

type SeoAuditRow = {
  id: string;
  name: string;
  code: string;
  slug: string;
  categoryName: string;
  brandName: string;
  hasDescription: boolean;
  hasSeoTitle: boolean;
  hasSeoDescription: boolean;
  score: {
    score: number;
    grade: 'excellent' | 'good' | 'weak';
    missing: string[];
    passed: string[];
  };
};

type SeoAuditPayload = {
  summary: {
    total: number;
    averageScore: number;
    needsWorkCount: number;
    missingMetaCount: number;
  };
  items: SeoAuditRow[];
};

type AiConfigData = {
  provider: 'local' | 'openai' | 'openai_compatible' | 'gemini';
  apiKey: string;
  hasApiKey?: boolean;
  model: string;
  baseUrl: string;
  enabledForSeo: boolean;
  enabledForSearch: boolean;
  isExternalConfigured?: boolean;
};

type SeoCombinationsPayload = {
  categoryVehicles: Array<{
    categoryName: string;
    categorySlug: string;
    vehicleName: string;
    vehicleSlug: string;
    vehicleHref: string;
    count: number;
    path: string;
  }>;
  brands: Array<{ name: string; slug: string; count: number; path: string }>;
};

type FilterOption = { id: string; name: string };

function scoreTone(score: number): { bg: string; color: string; border: string } {
  if (score >= 75) return { bg: 'rgba(22, 163, 74, 0.12)', color: '#15803d', border: 'rgba(22, 163, 74, 0.28)' };
  if (score >= 45) return { bg: 'rgba(217, 119, 6, 0.12)', color: '#b45309', border: 'rgba(217, 119, 6, 0.28)' };
  return { bg: 'rgba(220, 38, 38, 0.12)', color: '#b91c1c', border: 'rgba(220, 38, 38, 0.28)' };
}

export function AiCopilotPage({ canManage }: { canManage: boolean }) {
  const [tab, setTab] = useState<CopilotTab>('chat');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // --- Chat & Smart Search ---
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'سلام! من دستیار هوشمند فروشگاه سلیم‌وند هستم. درباره کالاهای خوابیده انبار، پرفروش‌ها، مکمل‌ها، برندهای پرسودتر، موجودی کم، چک‌ها یا بدهکاران بپرسید، یا در تب «ورود سریع صوتی/متنی» محصول جدید ثبت کنید.',
    },
  ]);
  const [quickSearchQuery, setQuickSearchQuery] = useState('');
  const [quickSearchRes, setQuickSearchRes] = useState<{
    answer: string;
    parsed: { summaryChips: string[] };
    results: Array<{ id: string; name: string; code: string; inStock: boolean; stockQty: number; locationText: string; brands: Array<{ name: string }> }>;
  } | null>(null);

  // --- Quick Voice/Text Product Entry ---
  const [rawText, setRawText] = useState('');
  const [listening, setListening] = useState(false);
  const [parsed, setParsed] = useState<ParsedQuickProduct | null>(null);
  const [parsing, setParsing] = useState(false);
  const [savingProduct, setSavingProduct] = useState(false);
  const [savedProductInfo, setSavedProductInfo] = useState<{ id: string; name: string; code: string; seoScore: number } | null>(null);
  const [categories, setCategories] = useState<FilterOption[]>([]);
  const [brands, setBrands] = useState<FilterOption[]>([]);
  const recognitionRef = useRef<any>(null);

  // --- Insights ---
  const [insights, setInsights] = useState<InventoryInsights | null>(null);
  const [insightsLoading, setInsightsLoading] = useState(false);

  // --- SEO Audit & AI Config ---
  const [seoAudit, setSeoAudit] = useState<SeoAuditPayload | null>(null);
  const [seoLoading, setSeoLoading] = useState(false);
  const [bulkFilling, setBulkFilling] = useState(false);
  const [useAiForSeo, setUseAiForSeo] = useState(true);
  const [seoPreview, setSeoPreview] = useState<{
    productId: string;
    productName: string;
    source: 'ai' | 'local';
    seoTitle: string;
    seoDescription: string;
    seoKeywords: string[];
    description: string;
    score: number;
  } | null>(null);
  const [combos, setCombos] = useState<SeoCombinationsPayload | null>(null);
  const [aiConfig, setAiConfig] = useState<AiConfigData>({
    provider: 'local',
    apiKey: '',
    model: 'gpt-4o-mini',
    baseUrl: '',
    enabledForSeo: true,
    enabledForSearch: true,
  });
  const [testingAi, setTestingAi] = useState(false);
  const [savingAi, setSavingAi] = useState(false);

  const loadReferences = useCallback(async () => {
    try {
      const res = await api<{ data: { categories?: FilterOption[]; brands?: FilterOption[] } }>('/public/filters');
      setCategories(res.data?.categories ?? []);
      setBrands(res.data?.brands ?? []);
    } catch {
      // ignore
    }
  }, []);

  const loadInsights = useCallback(async () => {
    setInsightsLoading(true);
    try {
      const res = await api<{ data: InventoryInsights }>('/ai-copilot/inventory-insights');
      setInsights(res.data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setInsightsLoading(false);
    }
  }, []);

  const loadSeoData = useCallback(async () => {
    setSeoLoading(true);
    try {
      const [auditRes, combosRes, settingsRes] = await Promise.all([
        api<{ data: SeoAuditPayload }>('/ai-copilot/seo/audit'),
        api<{ data: SeoCombinationsPayload }>('/ai-copilot/seo/combinations'),
        canManage ? api<{ data: Record<string, AiConfigData> }>('/settings') : Promise.resolve(null),
      ]);
      setSeoAudit(auditRes.data);
      setCombos(combosRes.data);
      if (settingsRes?.data?.['integrations.ai']) {
        const cfg = settingsRes.data['integrations.ai'];
        setAiConfig({
          provider: cfg.provider ?? 'local',
          apiKey: cfg.apiKey ?? '',
          hasApiKey: cfg.hasApiKey,
          model: cfg.model ?? 'gpt-4o-mini',
          baseUrl: cfg.baseUrl ?? '',
          enabledForSeo: cfg.enabledForSeo ?? true,
          enabledForSearch: cfg.enabledForSearch ?? true,
        });
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSeoLoading(false);
    }
  }, [canManage]);

  useEffect(() => {
    void loadReferences();
  }, [loadReferences]);

  useEffect(() => {
    if (tab === 'insights') void loadInsights();
    if (tab === 'seo') void loadSeoData();
  }, [tab, loadInsights, loadSeoData]);

  const speak = (text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'fa-IR';
      window.speechSynthesis.speak(utter);
    } catch {
      // ignore
    }
  };

  const handleChatSubmit = async (messageText?: string) => {
    const content = (messageText ?? chatInput).trim();
    if (!content) return;
    setError('');
    setNotice('');
    setChatInput('');
    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: 'user', text: content }]);
    setChatBusy(true);
    try {
      const res = await api<{ data: { answer: string; actionHref?: string; actionLabel?: string } }>('/ai-copilot/chat', {
        method: 'POST',
        body: JSON.stringify({ message: content }),
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: res.data.answer,
          actionHref: res.data.actionHref,
          actionLabel: res.data.actionLabel,
        },
      ]);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setChatBusy(false);
    }
  };

  const handleStockSmartSearch = async (event: FormEvent) => {
    event.preventDefault();
    if (quickSearchQuery.trim().length < 2) return;
    setError('');
    try {
      const res = await api<{ data: NonNullable<typeof quickSearchRes> }>('/ai-copilot/search', {
        method: 'POST',
        body: JSON.stringify({ q: quickSearchQuery.trim(), limit: 10 }),
      });
      setQuickSearchRes(res.data);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const toggleVoiceInput = () => {
    setError('');
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: any; webkitSpeechRecognition?: any }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: any }).webkitSpeechRecognition;
    if (!SpeechRec) {
      setError('مرورگر شما از تشخیص گفتار فارسی پشتیبانی نمی‌کند؛ از کروم اندروید/دسکتاپ استفاده کنید یا متن را تایپ کنید.');
      return;
    }
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const rec = new SpeechRec();
    rec.lang = 'fa-IR';
    rec.interimResults = true;
    rec.continuous = false;
    let finalTranscript = rawText ? `${rawText} ` : '';
    rec.onresult = (e: any) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i += 1) {
        const transcript = String(e.results[i][0]?.transcript ?? '');
        if (e.results[i].isFinal) finalTranscript += `${transcript} `;
        else interim += transcript;
      }
      setRawText(`${finalTranscript}${interim}`.trim());
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const handleParseProduct = async (textValue?: string) => {
    const val = (textValue ?? rawText).trim();
    if (val.length < 3) return;
    setError('');
    setNotice('');
    setParsing(true);
    setSavedProductInfo(null);
    try {
      const res = await api<{ data: ParsedQuickProduct }>('/ai-copilot/parse-product', {
        method: 'POST',
        body: JSON.stringify({ text: val }),
      });
      setParsed(res.data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setParsing(false);
    }
  };

  const handleQuickCreateProduct = async (event: FormEvent) => {
    event.preventDefault();
    if (!parsed) return;
    setError('');
    setNotice('');
    setSavingProduct(true);
    try {
      const res = await api<{ data: { id: string; name: string; code: string; seoScore?: { score: number } } }>(
        '/ai-copilot/quick-product',
        {
          method: 'POST',
          body: JSON.stringify({
            name: parsed.name,
            categoryId: parsed.categoryId,
            brandId: parsed.brandId || undefined,
            brandName: parsed.brandName || undefined,
            compatibilities: parsed.compatibilities.map((c) => ({ modelId: c.modelId, trimId: c.trimId ?? null })),
            purchasePriceRial: parsed.purchasePriceRial,
            salePriceRial: parsed.salePriceRial,
            quantity: parsed.quantity,
            partNumber: parsed.partNumber || undefined,
            locationCode: parsed.locationHint || undefined,
          }),
        },
      );
      setSavedProductInfo({
        id: res.data.id,
        name: res.data.name,
        code: res.data.code,
        seoScore: res.data.seoScore?.score ?? 0,
      });
      setNotice(`محصول «${res.data.name}» با کد ${res.data.code} و موجودی ${parsed.quantity} عدد با موفقیت ثبت شد.`);
      setParsed(null);
      setRawText('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingProduct(false);
    }
  };

  const handleGenerateSingleSeo = async (productId: string, apply: boolean) => {
    setError('');
    setNotice('');
    try {
      const res = await api<{
        data: {
          productId: string;
          productName: string;
          source: 'ai' | 'local';
          seoTitle: string;
          seoDescription: string;
          seoKeywords: string[];
          description: string;
          score: { score: number };
        };
      }>(`/ai-copilot/seo/generate/${productId}`, {
        method: 'POST',
        body: JSON.stringify({ useAi: useAiForSeo, apply }),
      });
      setSeoPreview({
        productId: res.data.productId,
        productName: res.data.productName,
        source: res.data.source,
        seoTitle: res.data.seoTitle,
        seoDescription: res.data.seoDescription,
        seoKeywords: res.data.seoKeywords,
        description: res.data.description,
        score: res.data.score.score,
      });
      if (apply) {
        setNotice(`متا و توضیحات سئوی «${res.data.productName}» با موفقیت ذخیره شد (امتیاز سئو: ${res.data.score.score}).`);
        void loadSeoData();
      }
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleBulkFillSeo = async () => {
    setError('');
    setNotice('');
    setBulkFilling(true);
    try {
      const res = await api<{ data: { updatedCount: number; skippedCount: number; sources: { ai: number; local: number } } }>(
        '/ai-copilot/seo/bulk-fill',
        {
          method: 'POST',
          body: JSON.stringify({ useAi: useAiForSeo, onlyMissing: true, limit: 100 }),
        },
      );
      setNotice(
        `تکمیل هوشمند سئو انجام شد: ${res.data.updatedCount} محصول به‌روزرسانی شد (${res.data.sources.ai} با هوش مصنوعی، ${res.data.sources.local} با موتور هوشمند داخلی).`,
      );
      void loadSeoData();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBulkFilling(false);
    }
  };

  const handleSaveAiConfig = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setNotice('');
    setSavingAi(true);
    try {
      await api('/settings/integrations.ai', {
        method: 'PUT',
        body: JSON.stringify(aiConfig),
      });
      setNotice('تنظیمات اتصال هوش مصنوعی ذخیره شد.');
      void loadSeoData();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingAi(false);
    }
  };

  const handleTestAiConnection = async () => {
    setError('');
    setNotice('');
    setTestingAi(true);
    try {
      const res = await api<{ data: { connected: boolean; message: string } }>('/ai-copilot/test-connection', {
        method: 'POST',
      });
      setNotice(res.data.message);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setTestingAi(false);
    }
  };

  const canVoice = useMemo(
    () =>
      typeof window !== 'undefined' &&
      Boolean(
        (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown }).SpeechRecognition ||
          (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition,
      ),
    [],
  );

  return (
    <div className="page-stack">
      <section className="panel">
        <div className="panel-header">
          <div>
            <span className="eyebrow">هوش مصنوعی و اتوماسیون سئو</span>
            <h2>دستیار هوشمند پنل و سئوی خودکار</h2>
            <p className="muted">
              گفت‌وگوی مدیریتی، ورود صوتی و متنی سریع محصول، تحلیل انبار خوابیده و پرسود، تکمیل یک‌کلیکی متا و صفحات ترکیبی سئو
            </p>
          </div>
          <div className="row-actions" style={{ flexWrap: 'wrap' }}>
            {(
              [
                { id: 'chat', label: 'دستیار و گفت‌وگو', icon: 'message-square' },
                { id: 'quick-entry', label: 'ورود صوتی و متنی محصول', icon: 'mic' },
                { id: 'insights', label: 'تحلیل هوشمند انبار', icon: 'bar-chart' },
                { id: 'seo', label: 'اتوماسیون سئو و هوش مصنوعی', icon: 'globe' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                className={tab === item.id ? 'primary' : 'outline'}
                onClick={() => {
                  setTab(item.id);
                  setNotice('');
                  setError('');
                }}
              >
                <Icon name={item.icon} size={15} /> {item.label}
              </button>
            ))}
          </div>
        </div>

        {notice && <div className="notice success">{notice}</div>}
        {error && <div className="notice danger">{error}</div>}
      </section>

      {/* TAB 1: CHAT COPILOT & SMART STOCK SEARCH */}
      {tab === 'chat' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.5fr) minmax(0, 1fr)', gap: 16 }}>
          <section className="panel">
            <div className="panel-header">
              <div>
                <h3>گفت‌وگو با دستیار مدیریت فروشگاه</h3>
                <p className="muted">پاسخ آنی از داده‌های واقعی انبار، فروش، چک‌ها و مشتریان</p>
              </div>
            </div>

            <div className="row-actions" style={{ flexWrap: 'wrap', marginBottom: 12 }}>
              {[
                'چه کالاهایی در انبار خوابیده‌اند؟',
                'پرفروش‌ترین قطعات و برندهای پرسودتر کدامند؟',
                'کالاهای رو به اتمام و نیازمند سفارش',
                'چک‌های سررسید نزدیک و بدهکاران',
              ].map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="outline"
                  style={{ fontSize: 12 }}
                  onClick={() => void handleChatSubmit(prompt)}
                >
                  {prompt}
                </button>
              ))}
            </div>

            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
                maxHeight: 380,
                overflowY: 'auto',
                padding: 12,
                borderRadius: 12,
                background: 'var(--bg, #f8fafc)',
                border: '1px solid var(--border, #e2e8f0)',
                marginBottom: 12,
              }}
            >
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  style={{
                    alignSelf: msg.role === 'user' ? 'flex-start' : 'stretch',
                    padding: '10px 14px',
                    borderRadius: 12,
                    background: msg.role === 'user' ? '#ea580c' : 'var(--surface, #ffffff)',
                    color: msg.role === 'user' ? '#ffffff' : 'inherit',
                    border: msg.role === 'assistant' ? '1px solid var(--border, #e2e8f0)' : 'none',
                    lineHeight: 1.75,
                    whiteSpace: 'pre-wrap',
                    fontSize: 14,
                  }}
                >
                  <div>{msg.text}</div>
                  {msg.role === 'assistant' && msg.id !== 'welcome' && (
                    <div style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'center' }}>
                      <button
                        type="button"
                        className="row-action"
                        onClick={() => speak(msg.text)}
                        title="خواندن پاسخ"
                      >
                        خواندن صوتی
                      </button>
                      {msg.actionHref && msg.actionLabel && (
                        <a className="row-action" href={msg.actionHref}>
                          {msg.actionLabel}
                        </a>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleChatSubmit();
              }}
              style={{ display: 'flex', gap: 8 }}
            >
              <input
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="مثلاً: کالاهای خوابیده بالای ۳ میلیون تومان یا چک‌های این هفته..."
                style={{ flex: 1 }}
              />
              <button type="submit" className="primary" disabled={chatBusy}>
                <Icon name="send" size={15} /> {chatBusy ? 'در حال بررسی...' : 'ارسال'}
              </button>
            </form>
          </section>

          <section className="panel">
            <div className="panel-header">
              <div>
                <h3>جست‌وجوی هوشمند قطعه در انبار</h3>
                <p className="muted">جست‌وجوی محاوره‌ای با نام عامیانه، خودرو، سمت و رنگ</p>
              </div>
            </div>
            <form onSubmit={handleStockSmartSearch} style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
              <input
                value={quickSearchQuery}
                onChange={(e) => setQuickSearchQuery(e.target.value)}
                placeholder="مثلاً آینه بغل شاگرد ۴۰۵ سفید"
                style={{ flex: 1 }}
              />
              <button type="submit" className="primary">
                <Icon name="search" size={15} /> جست‌وجو
              </button>
            </form>

            {quickSearchRes && (
              <div style={{ display: 'grid', gap: 10 }}>
                <p className="muted" style={{ margin: 0 }}>{quickSearchRes.answer}</p>
                {quickSearchRes.parsed.summaryChips.length > 0 && (
                  <div className="row-actions" style={{ flexWrap: 'wrap' }}>
                    {quickSearchRes.parsed.summaryChips.map((c) => (
                      <span key={c} className="badge">{c}</span>
                    ))}
                  </div>
                )}
                {quickSearchRes.results.map((item) => (
                  <div
                    key={item.id}
                    style={{
                      padding: 10,
                      borderRadius: 10,
                      border: '1px solid var(--border, #e2e8f0)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    <div>
                      <strong style={{ display: 'block' }}>{item.name}</strong>
                      <small className="muted">
                        کد {item.code} · موجودی: {item.stockQty} · {item.locationText}
                        {item.brands.length > 0 ? ` · ${item.brands.map((b) => b.name).join('، ')}` : ''}
                      </small>
                    </div>
                    <span className={`status-pill ${item.inStock ? 'in-stock' : 'out-stock'}`}>
                      {item.inStock ? 'موجود' : 'ناموجود'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: VOICE & TEXT QUICK PRODUCT ENTRY */}
      {tab === 'quick-entry' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.25fr)', gap: 16 }}>
          <section className="panel">
            <div className="panel-header">
              <div>
                <h3>ورود صوتی یا متنی سریع محصول</h3>
                <p className="muted">
                  نام قطعه، خودرو، برند، قیمت خرید/فروش و تعداد موجودی را با زبان ساده بگویید یا بنویسید
                </p>
              </div>
            </div>

            <div className="row-actions" style={{ marginBottom: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                className={listening ? 'danger' : 'primary'}
                onClick={toggleVoiceInput}
              >
                <Icon name="mic" size={16} /> {listening ? 'در حال شنیدن... (توقف)' : 'شروع ضبط صدا (فارسی)'}
              </button>
              <button
                type="button"
                className="outline"
                onClick={() => {
                  const sample = 'لنت ترمز جلو پژو ۲۰۶ تیپ ۵ برند ایساکو خرید 450 فروش 590 موجودی 12 قفسه A3';
                  setRawText(sample);
                  void handleParseProduct(sample);
                }}
              >
                نمونه تست سریع
              </button>
            </div>

            {!canVoice && (
              <p className="muted" style={{ fontSize: 12, marginBottom: 8 }}>
                مرورگر فعلی از ضبط صدا پشتیبانی نمی‌کند؛ متن فارسی را در کادر زیر تایپ کنید.
              </p>
            )}

            <textarea
              rows={4}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="مثال: آینه بغل شاگرد پژو ۴۰۵ SLX سفید برند کبیر خرید ۳۸۰ فروش ۴۹۰ موجودی ۶"
              style={{ width: '100%', marginBottom: 10 }}
            />

            <button
              type="button"
              className="primary"
              disabled={parsing || rawText.trim().length < 3}
              onClick={() => void handleParseProduct()}
            >
              <Icon name="sparkles" size={16} /> {parsing ? 'در حال استخراج مشخصات...' : 'تحلیل هوشمند متن و پر کردن فرم'}
            </button>

            {savedProductInfo && (
              <div className="notice success" style={{ marginTop: 14 }}>
                محصول ثبت‌شده: <strong>{savedProductInfo.name}</strong> (کد {savedProductInfo.code}) · امتیاز سئو: {savedProductInfo.seoScore} از ۱۰۰ ·{' '}
                <a href={`#/products?edit=${savedProductInfo.id}`}>ویرایش در محصولات</a>
              </div>
            )}
          </section>

          <section className="panel">
            <div className="panel-header">
              <div>
                <h3>فرم هوشمند محصول (قابل ویرایش پیش از ثبت)</h3>
                <p className="muted">مشخصات استخراج‌شده را بررسی کنید و با یک کلیک در انبار ثبت نمایید</p>
              </div>
            </div>

            {!parsed ? (
              <p className="muted">پس از گفتن یا نوشتن مشخصات قطعه، فرم آمادهٔ ثبت در این قسمت ظاهر می‌شود.</p>
            ) : (
              <form onSubmit={handleQuickCreateProduct} className="form-grid">
                <label className="span-2">
                  نام محصول
                  <input
                    required
                    value={parsed.name}
                    onChange={(e) => setParsed({ ...parsed, name: e.target.value })}
                  />
                </label>

                <label>
                  دسته‌بندی
                  <select
                    value={parsed.categoryId}
                    onChange={(e) => {
                      const found = categories.find((c) => c.id === e.target.value);
                      setParsed({ ...parsed, categoryId: e.target.value, categoryName: found?.name ?? parsed.categoryName });
                    }}
                    required
                  >
                    <option value="">انتخاب دسته</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </label>

                <label>
                  برند
                  <select
                    value={parsed.brandId}
                    onChange={(e) => {
                      const found = brands.find((b) => b.id === e.target.value);
                      setParsed({ ...parsed, brandId: e.target.value, brandName: found?.name ?? parsed.brandName });
                    }}
                  >
                    <option value="">انتخاب برند</option>
                    {brands.map((b) => (
                      <option key={b.id} value={b.id}>{b.name}</option>
                    ))}
                  </select>
                </label>

                <label>
                  قیمت فروش (ریال)
                  <input
                    value={parsed.salePriceRial ? String(parsed.salePriceRial) : ''}
                    onChange={(e) => setParsed({ ...parsed, salePriceRial: Number(toAsciiDigits(e.target.value).replace(/\D/g, '')) || 0 })}
                  />
                </label>

                <label>
                  تعداد موجودی اولیه
                  <input
                    type="number"
                    min={0}
                    value={parsed.quantity}
                    onChange={(e) => setParsed({ ...parsed, quantity: Math.max(0, Number(e.target.value) || 0) })}
                  />
                </label>

                <label>
                  کد فنی / پارت‌نامبر
                  <input
                    value={parsed.partNumber}
                    onChange={(e) => setParsed({ ...parsed, partNumber: e.target.value })}
                  />
                </label>

                <label>
                  کد قفسه / انبارش
                  <input
                    value={parsed.locationHint}
                    onChange={(e) => setParsed({ ...parsed, locationHint: e.target.value })}
                  />
                </label>

                {parsed.compatibilities.length > 0 && (
                  <div className="span-2">
                    <small className="muted">خودروهای سازگار شناسایی‌شده:</small>
                    <div className="row-actions" style={{ flexWrap: 'wrap', marginTop: 4 }}>
                      {parsed.compatibilities.map((c) => (
                        <span key={c.modelId} className="badge">
                          {c.modelName}{c.trimName ? ` (${c.trimName})` : ''}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="span-2" style={{ padding: 10, borderRadius: 10, background: 'var(--bg, #f8fafc)', border: '1px solid var(--border, #e2e8f0)' }}>
                  <small className="muted" style={{ display: 'block', marginBottom: 4 }}>پیش‌نمایش سئوی خودکار:</small>
                  <strong style={{ display: 'block', fontSize: 13 }}>{parsed.seoTitle}</strong>
                  <p className="muted" style={{ fontSize: 12, margin: '4px 0 0' }}>{parsed.seoDescription}</p>
                </div>

                <div className="span-2 row-actions">
                  <button type="submit" className="primary" disabled={savingProduct}>
                    <Icon name="check" size={16} /> {savingProduct ? 'در حال ثبت...' : 'ثبت آنی محصول در انبار'}
                  </button>
                  <button type="button" className="outline" onClick={() => setParsed(null)}>
                    انصراف
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      )}

      {/* TAB 3: INVENTORY INSIGHTS */}
      {tab === 'insights' && (
        <div className="page-stack">
          {insightsLoading && <p className="muted">در حال تحلیل موجودی و گردش فروش انبار...</p>}
          {insights && (
            <>
              <div className="kpi-grid">
                <div className="kpi-card">
                  <small>ارزش سرمایهٔ خوابیده انبار</small>
                  <strong>{formatRial(insights.summary.deadstockCapitalRial)}</strong>
                  <span>{insights.summary.deadstockCount} کالای کم‌گردش یا بدون فروش ۶۰ روز اخیر</span>
                </div>
                <div className="kpi-card">
                  <small>کالاهای رو به اتمام</small>
                  <strong>{insights.summary.lowStockCount.toLocaleString('fa-IR')} قلم</strong>
                  <span>{insights.summary.outOfStockCount.toLocaleString('fa-IR')} قلم کاملاً ناموجود</span>
                </div>
                <div className="kpi-card">
                  <small>مکمل‌های پرفروش</small>
                  <strong>{insights.complementaryPairs.length.toLocaleString('fa-IR')} جفت</strong>
                  <span>پیشنهاد فروش مکمل روی فاکتور و وب‌سایت</span>
                </div>
                <div className="kpi-card">
                  <small>برندهای سودآور</small>
                  <strong>{insights.profitableBrands.length.toLocaleString('fa-IR')} برند</strong>
                  <span>بر اساس سود ناخالص واقعی فاکتورها</span>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 16 }}>
                <section className="panel">
                  <div className="panel-header">
                    <div>
                      <h3>کالاهای خوابیده انبار (پیشنهاد حراج و تخفیف)</h3>
                      <p className="muted">قطعات موجود در انبار که در ۶۰ روز گذشته فروش نداشته‌اند</p>
                    </div>
                  </div>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>محصول</th>
                          <th>موجودی</th>
                          <th>سرمایه خوابیده</th>
                          <th>پیشنهاد</th>
                        </tr>
                      </thead>
                      <tbody>
                        {insights.deadstock.length === 0 ? (
                          <tr><td colSpan={4} className="muted">موردی ثبت نشده است.</td></tr>
                        ) : (
                          insights.deadstock.map((row) => (
                            <tr key={row.productId}>
                              <td>
                                <strong>{row.name}</strong>
                                <small className="muted" style={{ display: 'block' }}>{row.code} · {row.categoryName}</small>
                              </td>
                              <td>{row.quantity.toLocaleString('fa-IR')}</td>
                              <td>{formatRial(row.tiedCapitalRial)}</td>
                              <td><span className="badge">{row.suggestedAction}</span></td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>

                <section className="panel">
                  <div className="panel-header">
                    <div>
                      <h3>پرفروش‌ترین قطعات و برندهای پرسودتر</h3>
                      <p className="muted">بر اساس فاکتورهای قطعی‌شده</p>
                    </div>
                  </div>
                  <div className="table-wrap" style={{ marginBottom: 14 }}>
                    <table>
                      <thead>
                        <tr>
                          <th>پرفروش</th>
                          <th>تعداد فروش</th>
                          <th>سود ناخالص</th>
                        </tr>
                      </thead>
                      <tbody>
                        {insights.bestsellers.length === 0 ? (
                          <tr><td colSpan={3} className="muted">فروشی ثبت نشده است.</td></tr>
                        ) : (
                          insights.bestsellers.map((row) => (
                            <tr key={row.productId}>
                              <td><strong>{row.name}</strong><small className="muted" style={{ display: 'block' }}>{row.code}</small></td>
                              <td>{row.soldQty.toLocaleString('fa-IR')}</td>
                              <td>{formatRial(row.grossProfitRial)}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  <h4 style={{ margin: '8px 0' }}>برندهای پرسودتر</h4>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>برند</th>
                          <th>فروش</th>
                          <th>سود ناخالص</th>
                          <th>حاشیه سود</th>
                        </tr>
                      </thead>
                      <tbody>
                        {insights.profitableBrands.length === 0 ? (
                          <tr><td colSpan={4} className="muted">داده‌ای ثبت نشده است.</td></tr>
                        ) : (
                          insights.profitableBrands.map((b) => (
                            <tr key={b.brandName}>
                              <td><strong>{b.brandName}</strong></td>
                              <td>{b.soldQty.toLocaleString('fa-IR')}</td>
                              <td>{formatRial(b.grossProfitRial)}</td>
                              <td><span className="badge">{b.marginPercent.toLocaleString('fa-IR')}٪</span></td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 16 }}>
                <section className="panel">
                  <div className="panel-header">
                    <div>
                      <h3>مکمل‌های پرفروش (فروش ترکیبی)</h3>
                      <p className="muted">قطعاتی که مشتریان معمولاً در یک فاکتور با هم می‌خرند</p>
                    </div>
                  </div>
                  {insights.complementaryPairs.length === 0 ? (
                    <p className="muted">هنوز فاکتور ترکیبی کافی برای کشف جفت‌های مکمل ثبت نشده است.</p>
                  ) : (
                    <ul style={{ margin: 0, paddingInlineStart: 18, display: 'grid', gap: 8 }}>
                      {insights.complementaryPairs.map((pair) => (
                        <li key={`${pair.aId}-${pair.bId}`}>
                          <strong>{pair.aName}</strong> + <strong>{pair.bName}</strong>{' '}
                          <span className="badge">{pair.count.toLocaleString('fa-IR')} فاکتور مشترک</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section className="panel">
                  <div className="panel-header">
                    <div>
                      <h3>هشدار کمبود موجودی و نقطه سفارش</h3>
                      <p className="muted">اقلامی که به حداقل موجودی رسیده یا تمام شده‌اند</p>
                    </div>
                  </div>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>محصول</th>
                          <th>موجودی فعلی</th>
                          <th>حداقل</th>
                          <th></th>
                        </tr>
                      </thead>
                      <tbody>
                        {insights.lowStock.length === 0 ? (
                          <tr><td colSpan={4} className="muted">موجودی همهٔ کالاها در وضعیت مناسب است.</td></tr>
                        ) : (
                          insights.lowStock.map((row) => (
                            <tr key={row.productId}>
                              <td><strong>{row.name}</strong><small className="muted" style={{ display: 'block' }}>{row.code}</small></td>
                              <td>{row.quantity.toLocaleString('fa-IR')}</td>
                              <td>{row.minStock.toLocaleString('fa-IR')}</td>
                              <td><a className="row-action" href="#/purchases">ثبت خرید</a></td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 4: SEO AUTOMATION & AI INTEGRATION */}
      {tab === 'seo' && (
        <div className="page-stack">
          <section className="panel">
            <div className="panel-header">
              <div>
                <h3>امتیاز سئو و تکمیل هوشمند یک‌کلیکی متا و توضیحات محصولات</h3>
                <p className="muted">
                  نمایش «امتیاز سئو» هر محصول، پر کردن هوشمند توضیحات و متای فارسی محصولات باقی‌مانده و اتصال به هوش مصنوعی
                </p>
              </div>
              {canManage && (
                <div className="row-actions" style={{ flexWrap: 'wrap' }}>
                  <label className="checkbox-inline" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <input
                      type="checkbox"
                      checked={useAiForSeo}
                      onChange={(e) => setUseAiForSeo(e.target.checked)}
                    />
                    <span>استفاده از هوش مصنوعی خارجی در صورت اتصال</span>
                  </label>
                  <button type="button" className="primary" disabled={bulkFilling} onClick={() => void handleBulkFillSeo()}>
                    <Icon name="sparkles" size={15} />
                    {bulkFilling ? 'در حال تولید سئو...' : 'پر کردن هوشمند یک‌کلیکی محصولات باقی‌مانده'}
                  </button>
                </div>
              )}
            </div>

            {seoLoading && <p className="muted">در حال محاسبه امتیاز سئو...</p>}
            {seoAudit && (
              <>
                <div className="kpi-grid" style={{ marginBottom: 16 }}>
                  <div className="kpi-card">
                    <small>میانگین امتیاز سئو فروشگاه</small>
                    <strong>{seoAudit.summary.averageScore.toLocaleString('fa-IR')} از ۱۰۰</strong>
                    <span>محاسبه‌شده روی {seoAudit.summary.total.toLocaleString('fa-IR')} محصول فعال</span>
                  </div>
                  <div className="kpi-card">
                    <small>محصولات نیازمند بهبود سئو</small>
                    <strong>{seoAudit.summary.needsWorkCount.toLocaleString('fa-IR')} محصول</strong>
                    <span>امتیاز زیر ۷۵ یا فاقد متا</span>
                  </div>
                  <div className="kpi-card">
                    <small>محصولات فاقد متا یا توضیحات</small>
                    <strong>{seoAudit.summary.missingMetaCount.toLocaleString('fa-IR')} محصول</strong>
                    <span>آماده تکمیل یک‌کلیکی</span>
                  </div>
                  <div className="kpi-card">
                    <small>صفحات ترکیبی سئوی فعال</small>
                    <strong>
                      {((combos?.categoryVehicles.length ?? 0) + (combos?.brands.length ?? 0)).toLocaleString('fa-IR')} صفحه
                    </strong>
                    <span>دسته×خودرو و برند بر اساس موجودی واقعی</span>
                  </div>
                </div>

                {seoPreview && (
                  <div
                    style={{
                      padding: 14,
                      borderRadius: 12,
                      border: '1px solid var(--border, #e2e8f0)',
                      background: 'var(--bg, #f8fafc)',
                      marginBottom: 16,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong>پیش‌نمایش متای تولیدشده برای «{seoPreview.productName}»</strong>
                      <div className="row-actions">
                        <span className="badge">{seoPreview.source === 'ai' ? 'تولید با هوش مصنوعی' : 'موتور هوشمند داخلی'}</span>
                        <span className="badge">امتیاز سئو: {seoPreview.score} از ۱۰۰</span>
                        {canManage && (
                          <button
                            type="button"
                            className="primary"
                            onClick={() => void handleGenerateSingleSeo(seoPreview.productId, true)}
                          >
                            تایید و ذخیره روی محصول
                          </button>
                        )}
                      </div>
                    </div>
                    <p style={{ margin: '8px 0 4px' }}><b>عنوان سئو:</b> {seoPreview.seoTitle}</p>
                    <p style={{ margin: '4px 0' }}><b>توضیحات متا:</b> {seoPreview.seoDescription}</p>
                    <p style={{ margin: '4px 0' }}><b>توضیحات محصول:</b> {seoPreview.description}</p>
                    {seoPreview.seoKeywords.length > 0 && (
                      <div className="row-actions" style={{ flexWrap: 'wrap', marginTop: 6 }}>
                        {seoPreview.seoKeywords.map((kw) => <span key={kw} className="badge">{kw}</span>)}
                      </div>
                    )}
                  </div>
                )}

                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>محصول</th>
                        <th>دسته و برند</th>
                        <th>امتیاز سئو</th>
                        <th>وضعیت متا</th>
                        <th>عملیات</th>
                      </tr>
                    </thead>
                    <tbody>
                      {seoAudit.items.slice(0, 40).map((row) => {
                        const tone = scoreTone(row.score.score);
                        return (
                          <tr key={row.id}>
                            <td>
                              <strong>{row.name}</strong>
                              <small className="muted" style={{ display: 'block' }}>{row.code}</small>
                            </td>
                            <td>
                              {row.categoryName}
                              {row.brandName ? ` · ${row.brandName}` : ''}
                            </td>
                            <td>
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 5,
                                  padding: '3px 10px',
                                  borderRadius: 999,
                                  fontWeight: 700,
                                  fontSize: 12,
                                  background: tone.bg,
                                  color: tone.color,
                                  border: `1px solid ${tone.border}`,
                                }}
                              >
                                {row.score.score.toLocaleString('fa-IR')} از ۱۰۰ ({row.score.grade === 'excellent' ? 'عالی' : row.score.grade === 'good' ? 'خوب' : 'نیازمند بهبود'})
                              </span>
                            </td>
                            <td>
                              <small className="muted">
                                {row.hasSeoTitle && row.hasSeoDescription && row.hasDescription
                                  ? 'کامل'
                                  : [
                                      !row.hasSeoTitle ? 'فاقد عنوان سئو' : '',
                                      !row.hasSeoDescription ? 'فاقد متا' : '',
                                      !row.hasDescription ? 'فاقد توضیحات' : '',
                                    ]
                                      .filter(Boolean)
                                      .join('، ')}
                              </small>
                            </td>
                            <td>
                              <div className="row-actions">
                                <button
                                  type="button"
                                  className="row-action"
                                  onClick={() => void handleGenerateSingleSeo(row.id, false)}
                                >
                                  پیش‌نمایش
                                </button>
                                {canManage && (
                                  <button
                                    type="button"
                                    className="row-action"
                                    onClick={() => void handleGenerateSingleSeo(row.id, true)}
                                  >
                                    تولید و ذخیره
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>

          {/* COMBINED SEO PAGES */}
          {combos && (
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 16 }}>
              <section className="panel">
                <div className="panel-header">
                  <div>
                    <h3>صفحات ترکیبی SEO (دسته‌بندی × خودرو)</h3>
                    <p className="muted">به‌صورت خودکار بر اساس موجودی واقعی انبار در سایت و sitemap تولید شده‌اند</p>
                  </div>
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>صفحه</th>
                        <th>تعداد قطعه</th>
                        <th>آدرس سایت</th>
                      </tr>
                    </thead>
                    <tbody>
                      {combos.categoryVehicles.slice(0, 25).map((cv) => (
                        <tr key={cv.path}>
                          <td><strong>{cv.categoryName} {cv.vehicleName}</strong></td>
                          <td>{cv.count.toLocaleString('fa-IR')}</td>
                          <td><code dir="ltr" style={{ fontSize: 11 }}>{cv.path}</code></td>
                        </tr>
                      ))}
                      {combos.categoryVehicles.length === 0 && (
                        <tr><td colSpan={3} className="muted">هنوز ترکیب دارای محصول فعال وجود ندارد.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="panel">
                <div className="panel-header">
                  <div>
                    <h3>صفحه اختصاصی برندها (Brand SEO)</h3>
                    <p className="muted">لینک‌سازی داخلی و ثبت خودکار در نقشه سایت</p>
                  </div>
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>برند</th>
                        <th>تعداد محصول</th>
                        <th>آدرس سایت</th>
                      </tr>
                    </thead>
                    <tbody>
                      {combos.brands.slice(0, 25).map((b) => (
                        <tr key={b.slug}>
                          <td><strong>{b.name}</strong></td>
                          <td>{b.count.toLocaleString('fa-IR')}</td>
                          <td><code dir="ltr" style={{ fontSize: 11 }}>{b.path}</code></td>
                        </tr>
                      ))}
                      {combos.brands.length === 0 && (
                        <tr><td colSpan={3} className="muted">برند فعالی ثبت نشده است.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {/* AI PROVIDER CONFIG */}
          {canManage && (
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h3>اتصال به سرویس هوش مصنوعی (برای نگارش دقیق‌تر متا و توضیحات محصولات)</h3>
                  <p className="muted">
                    می‌توانید OpenAI، Gemini یا هر سازگار با OpenAI را متصل کنید؛ در نبود اتصال، موتور هوشمند داخلی بدون وقفه کار می‌کند
                  </p>
                </div>
              </div>
              <form onSubmit={handleSaveAiConfig} className="form-grid">
                <label>
                  ارائه‌دهنده هوش مصنوعی
                  <select
                    value={aiConfig.provider}
                    onChange={(e) => setAiConfig({ ...aiConfig, provider: e.target.value as AiConfigData['provider'] })}
                  >
                    <option value="local">موتور هوشمند داخلی (بدون کلید API)</option>
                    <option value="openai">OpenAI (ChatGPT)</option>
                    <option value="openai_compatible">سرویس سازگار با OpenAI (Base URL دلخواه)</option>
                    <option value="gemini">Google Gemini</option>
                  </select>
                </label>

                <label>
                  نام مدل (Model)
                  <input
                    dir="ltr"
                    value={aiConfig.model}
                    onChange={(e) => setAiConfig({ ...aiConfig, model: e.target.value })}
                    placeholder="gpt-4o-mini یا gemini-2.0-flash"
                  />
                </label>

                <label>
                  کلید API (در سرور رمزنگاری و ماسک می‌شود)
                  <input
                    dir="ltr"
                    type="password"
                    value={aiConfig.apiKey}
                    onChange={(e) => setAiConfig({ ...aiConfig, apiKey: e.target.value })}
                    placeholder={aiConfig.hasApiKey ? 'کلید ثبت شده است (برای تغییر مقدار جدید وارد کنید)' : 'sk-...'}
                  />
                </label>

                <label>
                  آدرس پایه دلخواه (اختیاری برای openai_compatible)
                  <input
                    dir="ltr"
                    value={aiConfig.baseUrl}
                    onChange={(e) => setAiConfig({ ...aiConfig, baseUrl: e.target.value })}
                    placeholder="https://api.openai.com/v1"
                  />
                </label>

                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <input
                    type="checkbox"
                    checked={aiConfig.enabledForSeo}
                    onChange={(e) => setAiConfig({ ...aiConfig, enabledForSeo: e.target.checked })}
                  />
                  <span>استفاده از هوش مصنوعی برای نگارش متا و توضیحات محصولات</span>
                </label>

                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <input
                    type="checkbox"
                    checked={aiConfig.enabledForSearch}
                    onChange={(e) => setAiConfig({ ...aiConfig, enabledForSearch: e.target.checked })}
                  />
                  <span>استفاده از هوش مصنوعی در پاسخ‌های جست‌وجوی هوشمند</span>
                </label>

                <div className="span-2 row-actions">
                  <button type="submit" className="primary" disabled={savingAi}>
                    <Icon name="check" size={15} /> {savingAi ? 'در حال ذخیره...' : 'ذخیره تنظیمات هوش مصنوعی'}
                  </button>
                  <button type="button" className="outline" disabled={testingAi} onClick={() => void handleTestAiConnection()}>
                    <Icon name="zap" size={15} /> {testingAi ? 'در حال تست...' : 'تست اتصال'}
                  </button>
                </div>
              </form>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
