'use client';

import { useState, type FormEvent } from 'react';
import { formatRial } from '@salimvand/shared';
import { UiIcon } from './UiIcon';

type SmartResult = {
  id: string;
  slug: string;
  name: string;
  code: string;
  partNumber?: string | null;
  categoryName?: string | null;
  inStock: boolean;
  price?: string | null;
  brands: Array<{ name: string; inStock?: boolean }>;
  compatibilities: Array<{ makeName: string; modelName: string; trimName?: string | null; href: string }>;
  image?: { path: string; thumbnailPath?: string; alt?: string | null } | null;
  reasons: string[];
};

type SmartSearchResponse = {
  ok: boolean;
  data: {
    query: string;
    parsed: { summaryChips: string[] };
    answer: string;
    results: SmartResult[];
    source: 'ai' | 'local';
  };
};

const EXAMPLE_QUERIES = [
  'آینه بغل شاگرد پژو ۴۰۵ اس‌ال‌ایکس',
  'لنت ترمز جلو پژو ۲۰۶ تیپ ۵ موجود',
  'چراغ خطر عقب پراید ۱۱۱',
  'فیلتر روغن سمند EF7',
];

export function SmartPartSearch({ tel }: { tel: string }) {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [response, setResponse] = useState<SmartSearchResponse['data'] | null>(null);

  const runSearch = async (term: string) => {
    const cleaned = term.trim();
    if (cleaned.length < 2) {
      setError('نام قطعه یا خودروی موردنظر را بنویسید.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/catalog/ai/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: cleaned, limit: 6 }),
      });
      if (!res.ok) throw new Error('پاسخ‌دهی جست‌وجو ممکن نشد');
      const body = (await res.json()) as SmartSearchResponse;
      setResponse(body.data);
    } catch {
      setError('در حال حاضر جست‌وجوی هوشمند در دسترس نیست؛ از فهرست و فیلترهای پایین صفحه استفاده کنید.');
    } finally {
      setLoading(false);
    }
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void runSearch(query);
  };

  return (
    <div className="smart-search-box" aria-label="جست‌وجوی هوشمند قطعه خودرو">
      <div className="smart-search-head">
        <div className="smart-search-title">
          <span className="smart-search-icon" aria-hidden="true">
            <UiIcon name="search" size={18} />
          </span>
          <div>
            <strong>جست‌وجوی هوشمند قطعه به زبان ساده</strong>
            <small>مثلاً بنویسید «آینه بغل شاگرد پژو ۴۰۵ اس‌ال‌ایکس سفید»</small>
          </div>
        </div>
        {response && (
          <button
            type="button"
            className="smart-search-reset"
            onClick={() => {
              setResponse(null);
              setQuery('');
              setError('');
            }}
          >
            <UiIcon name="x" size={14} /> بستن نتایج
          </button>
        )}
      </div>

      <form className="smart-search-form" onSubmit={onSubmit}>
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="نام قطعه + خودرو + سمت یا رنگ (مثلاً لنت جلو پژو ۲۰۶ تیپ ۵)..."
          aria-label="عبارت جست‌وجوی هوشمند قطعه"
        />
        <button type="submit" className="button button-primary" disabled={loading}>
          {loading ? 'در حال جست‌وجو...' : 'پیدا کن'}
          {!loading && <UiIcon name="arrow-left" size={15} />}
        </button>
      </form>

      <div className="smart-search-examples">
        <span>نمونه جست‌وجو:</span>
        {EXAMPLE_QUERIES.map((example) => (
          <button
            key={example}
            type="button"
            className="smart-example-chip"
            onClick={() => {
              setQuery(example);
              void runSearch(example);
            }}
          >
            {example}
          </button>
        ))}
      </div>

      {error && <p className="smart-search-error">{error}</p>}

      {response && (
        <div className="smart-search-results" aria-live="polite">
          <div className="smart-search-summary">
            <p>{response.answer}</p>
            {response.parsed.summaryChips.length > 0 && (
              <div className="smart-chips">
                {response.parsed.summaryChips.map((chip) => (
                  <span key={chip} className="smart-chip">
                    {chip}
                  </span>
                ))}
              </div>
            )}
          </div>

          {response.results.length > 0 ? (
            <div className="smart-results-grid">
              {response.results.map((item) => (
                <a
                  key={item.id}
                  href={`/product/${encodeURIComponent(item.slug)}`}
                  className="smart-result-card"
                >
                  <div className="smart-result-thumb">
                    {item.image ? (
                      <img
                        src={item.image.thumbnailPath ?? item.image.path}
                        alt={item.image.alt ?? item.name}
                        loading="lazy"
                      />
                    ) : (
                      <UiIcon name="package" size={24} />
                    )}
                  </div>
                  <div className="smart-result-body">
                    <div className="smart-result-top">
                      <strong>{item.name}</strong>
                      <span className={`status-badge ${item.inStock ? 'in_stock' : 'out_of_stock'}`}>
                        {item.inStock ? 'موجود' : 'ناموجود'}
                      </span>
                    </div>
                    <div className="smart-result-meta">
                      <code>{item.code}</code>
                      {item.categoryName && <span>{item.categoryName}</span>}
                      {item.brands.length > 0 && (
                        <span>{item.brands.map((b) => b.name).slice(0, 2).join('، ')}</span>
                      )}
                    </div>
                    <div className="smart-result-foot">
                      <span>
                        {item.price ? formatRial(Number(item.price)) : 'استعلام قیمت'}
                      </span>
                      <span className="icon-inline">
                        مشاهده قطعه <UiIcon name="arrow-left" size={13} />
                      </span>
                    </div>
                  </div>
                </a>
              ))}
            </div>
          ) : (
            <div className="smart-empty-cta">
              <span>قطعهٔ مدنظرتان را پیدا نکردید؟ همین حالا با فروشگاه تماس بگیرید.</span>
              <a className="button button-outline" href={tel}>
                <UiIcon name="phone" size={14} /> تماس سریع
              </a>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
