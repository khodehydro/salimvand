import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { formatPersianNumber } from '@salimvand/shared';
import { api } from '../lib/api';
import { MediaPicker, type PickerItem } from '../components/MediaPicker';
import { MediaImage } from '../components/MediaImage';
import {
  PwBadge,
  PwButton,
  PwIcon,
  PwIconButton,
  PwKpiCard,
  PwModalBackdrop,
  PwSegmented,
} from '../components/products-ui';
import '../products-workspace.css';
import '../media-workspace.css';

type Product = { id: string; name: string; code: string };
type Media = {
  id: string;
  path: string;
  alt?: string | null;
  isPrimary: boolean;
  product: { id: string; name: string; slug?: string; code?: string } | null;
  kind?: 'product' | 'site';
  label?: string;
  /** File size on the server; null for external links or missing files. */
  sizeBytes?: number | null;
};

function sizeLabel(item: { path: string; sizeBytes?: number | null }): string {
  if (item.sizeBytes == null) return item.path.startsWith('/uploads/') ? 'حجم نامشخص' : 'لینک خارجی';
  return formatFileSize(item.sizeBytes);
}

type NoticeTone = 'ok' | 'warn' | 'danger' | 'info';

type CompressJob = {
  status: 'idle' | 'running' | 'done' | 'failed';
  total: number;
  done: number;
  compressed: number;
  skipped: number;
  failed: number;
  savedBytes: number;
  error: string | null;
};
type MediaTab = 'all' | 'products' | 'site' | 'primary';
type ViewMode = 'grid' | 'list';

function CompressProgressCard({
  job,
  onRestart,
}: {
  job: CompressJob;
  onRestart: () => void;
}) {
  const running = job.status === 'running';
  const percent =
    job.total > 0
      ? Math.round((job.done / job.total) * 100)
      : job.status === 'done'
        ? 100
        : 0;
  const tone = job.status === 'failed' ? 'danger' : running ? 'info' : 'ok';
  const title =
    job.status === 'running'
      ? 'در حال کاهش حجم تصاویر'
      : job.status === 'done'
        ? 'کاهش حجم تصاویر کامل شد'
        : 'کاهش حجم تصاویر با خطا متوقف شد';
  return (
    <section className={`mws-compress-card is-${tone}`} aria-live="polite">
      <div className="mws-compress-head">
        <div>
          <strong>{title}</strong>
          <small>
            هدف: هر تصویر زیر ۳۰ کیلوبایت به‌صورت WebP. آدرس تصاویر ثابت می‌ماند.
          </small>
        </div>
        <span className="mws-compress-percent">{formatPersianNumber(percent)}٪</span>
      </div>
      <div
        className="mws-compress-bar"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-label="پیشرفت کاهش حجم تصاویر"
      >
        <span style={{ width: `${percent}%` }} />
      </div>
      <div className="mws-compress-stats">
        <span>
          {formatPersianNumber(job.done)} از {formatPersianNumber(job.total)} پوشه
        </span>
        <span>کوچک‌شده: {formatPersianNumber(job.compressed)}</span>
        <span>بدون تغییر: {formatPersianNumber(job.skipped)}</span>
        {job.failed > 0 && <span className="is-danger">خطا: {formatPersianNumber(job.failed)}</span>}
        <span>
          صرفه‌جویی: {formatFileSize(job.savedBytes)}
        </span>
        {job.status !== 'running' && (
          <button type="button" className="mws-compress-again" onClick={onRestart}>
            اجرای دوباره
          </button>
        )}
      </div>
      {job.error && <p className="mws-compress-error">{job.error}</p>}
    </section>
  );
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${formatPersianNumber(bytes)} بایت`;
  if (bytes < 1024 * 1024) return `${formatPersianNumber((bytes / 1024).toFixed(0))} کیلوبایت`;
  return `${formatPersianNumber((bytes / (1024 * 1024)).toFixed(1))} مگابایت`;
}

export function MediaPage() {
  const [items, setItems] = useState<Media[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [storeLogoUrl, setStoreLogoUrl] = useState('');
  const [productId, setProductId] = useState('');
  const [alt, setAlt] = useState('');
  const [url, setUrl] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [query, setQuery] = useState('');
  const [productFilter, setProductFilter] = useState('');
  const [tab, setTab] = useState<MediaTab>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [uploadOpen, setUploadOpen] = useState(true);
  const [notice, setNotice] = useState<{ text: string; tone: NoticeTone } | null>(null);
  const [loading, setLoading] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [previewItem, setPreviewItem] = useState<Media | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const notify = (text: string, tone: NoticeTone = 'ok') => {
    setNotice(text ? { text, tone } : null);
  };

  const load = async () => {
    setInitialLoading(true);
    try {
      const [mediaResult, productResult] = await Promise.all([
        api<{ data: Media[] }>('/media'),
        api<{ data: Product[] }>('/products'),
      ]);
      setItems(mediaResult.data);
      setProducts(productResult.data);
    } catch (error) {
      notify((error as Error).message, 'danger');
    } finally {
      setInitialLoading(false);
    }
  };

  useEffect(() => {
    void api<{ data: Record<string, unknown> }>('/settings')
      .then((res) => {
        const profile = res.data?.['store.profile'] as { logoUrl?: string } | undefined;
        if (profile?.logoUrl) setStoreLogoUrl(profile.logoUrl);
      })
      .catch(() => {});
    void load();
  }, []);

  // Image optimisation (shrink existing product images to the 30 KB budget).
  const [compress, setCompress] = useState<CompressJob | null>(null);
  const [compressStarting, setCompressStarting] = useState(false);
  const compressRunning = compress?.status === 'running';

  useEffect(() => {
    void api<{ data: CompressJob }>('/media/compress/status')
      .then((res) => setCompress(res.data))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!compressRunning) return;
    const timer = window.setTimeout(() => {
      api<{ data: CompressJob }>('/media/compress/status')
        .then((res) => setCompress(res.data))
        .catch(() => undefined);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [compress, compressRunning]);

  // When a run finishes, reload the library so the new file sizes show.
  const wasRunning = useRef(false);
  useEffect(() => {
    if (compressRunning) wasRunning.current = true;
    if (wasRunning.current && compress && compress.status !== 'running') {
      wasRunning.current = false;
      void load();
    }
  }, [compress, compressRunning]);

  const startCompression = async () => {
    setCompressStarting(true);
    try {
      const res = await api<{ data: CompressJob }>('/media/compress/apply', { method: 'POST' });
      setCompress(res.data);
      notify('کاهش حجم تصاویر شروع شد.', 'info');
    } catch (error) {
      notify((error as Error).message, 'danger');
    } finally {
      setCompressStarting(false);
    }
  };

  const stats = useMemo(() => {
    const siteCount = items.filter((i) => i.kind === 'site' || !i.product).length;
    const productImages = items.filter((i) => i.product && i.kind !== 'site');
    const primaryCount = productImages.filter((i) => i.isPrimary).length;
    const coveredProductIds = new Set(productImages.map((i) => i.product!.id));
    return {
      total: items.length,
      productImages: productImages.length,
      siteCount,
      primaryCount,
      coveredProducts: coveredProductIds.size,
    };
  }, [items]);

  const productsWithMedia = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of items) {
      if (item.product) map.set(item.product.id, item.product.name);
    }
    return [...map.entries()].map(([id, name]) => ({ id, name }));
  }, [items]);

  const filtered = useMemo(() => {
    const value = query.trim().toLocaleLowerCase('fa');
    return items.filter((item) => {
      const isSite = item.kind === 'site' || !item.product;
      if (tab === 'products' && isSite) return false;
      if (tab === 'site' && !isSite) return false;
      if (tab === 'primary' && !item.isPrimary) return false;
      if (productFilter && item.product?.id !== productFilter) return false;
      if (!value) return true;
      const codeMatch = item.product ? products.find((p) => p.id === item.product!.id)?.code : '';
      return `${item.product?.name ?? ''} ${codeMatch ?? ''} ${item.label ?? ''} ${item.alt ?? ''} ${item.path}`
        .toLocaleLowerCase('fa')
        .includes(value);
    });
  }, [items, query, tab, productFilter, products]);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === productId) ?? null,
    [products, productId],
  );

  const productCodeFor = (item: Media) =>
    item.product?.code ?? products.find((p) => p.id === item.product?.id)?.code ?? '';

  const upload = async () => {
    if (!productId || !file) return notify('محصول و فایل تصویر را انتخاب کنید.', 'warn');
    const data = new FormData();
    data.append('file', file);
    if (alt.trim()) data.append('alt', alt.trim());
    setLoading(true);
    try {
      await api(`/media/products/${productId}/upload`, { method: 'POST', body: data });
      notify('تصویر در دو اندازهٔ بهینه WebP ذخیره شد.', 'ok');
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setAlt('');
      await load();
    } catch (error) {
      notify((error as Error).message, 'danger');
    } finally {
      setLoading(false);
    }
  };

  const addUrl = async () => {
    if (!productId || !url.trim()) return notify('محصول و نشانی HTTPS تصویر را وارد کنید.', 'warn');
    setLoading(true);
    try {
      await api(`/media/products/${productId}/url`, {
        method: 'POST',
        body: JSON.stringify({ url: url.trim(), alt: alt.trim() }),
      });
      notify('تصویر به محصول متصل شد.', 'ok');
      setUrl('');
      setAlt('');
      await load();
    } catch (error) {
      notify((error as Error).message, 'danger');
    } finally {
      setLoading(false);
    }
  };

  // Attach an already-uploaded image to the selected product straight from
  // the media library — no re-upload needed.
  const attachExisting = async (item: PickerItem) => {
    if (!productId) return notify('ابتدا محصول را انتخاب کنید.', 'warn');
    if (item.kind === 'site') return notify('رسانه‌های سایت به محصول متصل نمی‌شوند.', 'warn');
    setLoading(true);
    try {
      await api(`/media/products/${productId}/select`, {
        method: 'POST',
        body: JSON.stringify({ imageId: item.id, alt: alt.trim() || item.alt || undefined }),
      });
      notify('تصویر به محصول متصل شد.', 'ok');
      setAlt('');
      await load();
    } catch (error) {
      notify((error as Error).message, 'danger');
    } finally {
      setLoading(false);
    }
  };

  const makePrimary = async (item: Media) => {
    if (!item.product) return;
    try {
      await api(`/media/products/${item.product.id}/${item.id}/primary`, { method: 'PATCH' });
      notify('تصویر اصلی محصول تغییر کرد.', 'ok');
      await load();
    } catch (error) {
      notify((error as Error).message, 'danger');
    }
  };

  const remove = async (item: Media) => {
    const title = item.product
      ? `تصویر «${item.product.name}»`
      : `«${item.label ?? 'رسانهٔ سایت'}»`;
    if (!window.confirm(`${title} حذف شود؟`)) return;
    try {
      if (item.kind === 'site' || !item.product) {
        await api(`/media/site/${item.id.replace(/^site:/, '')}`, { method: 'DELETE' });
      } else {
        await api(`/media/products/${item.product.id}/${item.id}`, { method: 'DELETE' });
      }
      if (previewItem?.id === item.id) setPreviewItem(null);
      notify('رسانه حذف شد.', 'ok');
      await load();
    } catch (error) {
      notify((error as Error).message, 'danger');
    }
  };

  const copyLink = async (item: Media) => {
    const absolute = new URL(item.path, window.location.origin).href;
    try {
      await navigator.clipboard.writeText(absolute);
      notify(`لینک کپی شد: ${absolute}`, 'ok');
    } catch {
      notify(absolute, 'info');
    }
  };

  const onDropFile = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragOver(false);
    const dropped = event.dataTransfer.files?.[0];
    if (dropped && dropped.type.startsWith('image/')) {
      setFile(dropped);
    } else if (dropped) {
      notify('فقط فایل تصویری (PNG، JPG یا WebP) مجاز است.', 'warn');
    }
  };

  const clearFilters = () => {
    setQuery('');
    setProductFilter('');
    setTab('all');
  };

  const hasActiveFilter = Boolean(query.trim() || productFilter || tab !== 'all');

  return (
    <section className="media-workspace">
      {/* 1) Unified Workspace Header — identical rhythm to Products, Invoices, Labels, Customers, Purchases & Suppliers */}
      <header className="pw-header">
        <div className="pw-header-title">
          <span className={`pw-header-emblem ${storeLogoUrl ? 'has-logo' : ''}`.trim()}>
            {storeLogoUrl ? (
              <img src={storeLogoUrl} alt="فروشگاه سلیم‌وند" />
            ) : (
              <PwIcon name="image" size={20} />
            )}
          </span>
          <div className="pw-header-text">
            <h1>کتابخانهٔ رسانه</h1>
            <div className="pw-header-sub">
              <span>تصاویر محصولات، لوگو، آیکون و فایل‌های سایت</span>
              <span className="pw-header-dot">·</span>
              <span>
                <b>{formatPersianNumber(items.length)}</b> تصویر
              </span>
            </div>
          </div>
        </div>

        <div className="pw-header-actions">
          <PwButton
            variant="secondary"
            size="md"
            icon="refresh"
            disabled={compressRunning || compressStarting}
            onClick={() => void startCompression()}
          >
            {compressRunning ? 'در حال کاهش حجم…' : 'کاهش حجم تصاویر'}
          </PwButton>
          <PwButton
            variant="primary"
            size="md"
            icon={uploadOpen ? 'minus' : 'plus'}
            onClick={() => {
              setUploadOpen((open) => !open);
              if (!uploadOpen) {
                window.setTimeout(() => {
                  document.getElementById('mws-upload-card')?.scrollIntoView({
                    behavior: 'smooth',
                    block: 'nearest',
                  });
                }, 40);
              }
            }}
          >
            {uploadOpen ? 'بستن فرم افزودن' : 'افزودن تصویر به محصول'}
          </PwButton>
          <PwButton
            variant="secondary"
            size="md"
            icon="sparkles"
            onClick={() => {
              window.location.hash = '#/content-studio';
            }}
          >
            استودیوی محتوا
          </PwButton>
          <PwButton
            variant="secondary"
            size="md"
            icon="refresh"
            disabled={initialLoading}
            onClick={() => void load()}
          >
            {initialLoading ? 'در حال بارگذاری…' : 'بروزرسانی'}
          </PwButton>
        </div>
      </header>

      {compress && compress.status !== 'idle' && (
        <CompressProgressCard job={compress} onRestart={() => void startCompression()} />
      )}

      {/* 2) Interactive KPI Strip */}
      <div className="pw-kpis">
        <PwKpiCard
          icon="image"
          tone="brand"
          label="کل رسانه‌های سرور"
          value={`${formatPersianNumber(stats.total)} تصویر`}
          hint="کتابخانهٔ یکپارچهٔ کاتالوگ و سایت"
          active={tab === 'all' && !productFilter && !query.trim()}
          onClick={clearFilters}
        />
        <PwKpiCard
          icon="package"
          tone="ok"
          label="تصاویر محصولات"
          value={`${formatPersianNumber(stats.productImages)} تصویر`}
          hint={`${formatPersianNumber(stats.primaryCount)} تصویر اصلی ثبت‌شده`}
          active={tab === 'products'}
          onClick={() => {
            setTab('products');
            setProductFilter('');
          }}
        />
        <PwKpiCard
          icon="store"
          tone="brand"
          label="رسانه‌های سایت"
          value={`${formatPersianNumber(stats.siteCount)} فایل`}
          hint="لوگو، آیکون و اسلایدر فروشگاه"
          active={tab === 'site'}
          onClick={() => {
            setTab('site');
            setProductFilter('');
          }}
        />
        <PwKpiCard
          icon="check-circle"
          tone={stats.coveredProducts > 0 ? 'ok' : 'warn'}
          label="پوشش تصویری محصولات"
          value={`${formatPersianNumber(stats.coveredProducts)} محصول`}
          hint={
            products.length
              ? `از مجموع ${formatPersianNumber(products.length)} محصول کاتالوگ`
              : 'در انتظار بارگذاری کاتالوگ'
          }
          active={tab === 'primary'}
          onClick={() => {
            setTab('primary');
            setProductFilter('');
          }}
        />
      </div>

      {/* 3) Unified Workspace Tab Bar */}
      <div className="pw-nav-bar">
        <div className="pw-nav-tabs" role="tablist" aria-label="دسته‌بندی رسانه‌ها">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'all'}
            className={`pw-nav-tab ${tab === 'all' ? 'is-active' : ''}`.trim()}
            onClick={() => setTab('all')}
          >
            <PwIcon name="layers" size={15} />
            <span>همهٔ رسانه‌ها</span>
            <span className="pw-nav-count">{formatPersianNumber(stats.total)}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'products'}
            className={`pw-nav-tab ${tab === 'products' ? 'is-active' : ''}`.trim()}
            onClick={() => setTab('products')}
          >
            <PwIcon name="package" size={15} />
            <span>تصاویر محصولات</span>
            <span className="pw-nav-count">{formatPersianNumber(stats.productImages)}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'site'}
            className={`pw-nav-tab ${tab === 'site' ? 'is-active' : ''}`.trim()}
            onClick={() => setTab('site')}
          >
            <PwIcon name="store" size={15} />
            <span>رسانه‌های سایت</span>
            <span className="pw-nav-count">{formatPersianNumber(stats.siteCount)}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'primary'}
            className={`pw-nav-tab ${tab === 'primary' ? 'is-active' : ''}`.trim()}
            onClick={() => setTab('primary')}
          >
            <PwIcon name="check-circle" size={15} />
            <span>تصاویر اصلی</span>
            <span className="pw-nav-count">{formatPersianNumber(stats.primaryCount)}</span>
          </button>
        </div>

        <div className="pw-nav-meta">
          <span>
            نمایش <b>{formatPersianNumber(filtered.length)}</b> از{' '}
            <b>{formatPersianNumber(items.length)}</b> رسانه
          </span>
        </div>
      </div>

      {/* 4) Dismissible Semantic Notice Banner */}
      {notice && (
        <div
          className={`notice is-${notice.tone}`}
          role={notice.tone === 'danger' ? 'alert' : 'status'}
        >
          <span className="pw-notice-body">
            <PwIcon
              name={
                notice.tone === 'ok'
                  ? 'check-circle'
                  : notice.tone === 'danger' || notice.tone === 'warn'
                    ? 'alert'
                    : 'info'
              }
              size={16}
            />
            <span>{notice.text}</span>
          </span>
          <PwIconButton icon="x" size="xs" label="بستن پیام" onClick={() => setNotice(null)} />
        </div>
      )}

      {/* 5) Add / Attach Media Card — all 3 original channels intact */}
      {uploadOpen && (
        <section className="mws-card" id="mws-upload-card" aria-label="افزودن تصویر به محصول">
          <div className="mws-card-head">
            <div className="mws-card-head-title">
              <span className="mws-card-head-icon">
                <PwIcon name="upload" size={16} />
              </span>
              <div className="mws-card-head-text">
                <h2>افزودن و اتصال تصویر به محصول</h2>
                <small>بارگذاری مستقیم WebP، اتصال از لینک HTTPS یا انتخاب از کتابخانهٔ موجود</small>
              </div>
            </div>
            {selectedProduct && <PwBadge tone="brand">{selectedProduct.name}</PwBadge>}
          </div>

          <div className="mws-card-body">
            <div className="mws-target-bar">
              <label className="mws-field">
                <span className="mws-field-label">
                  <span>محصول مقصد</span>
                  <small>{formatPersianNumber(products.length)} محصول در کاتالوگ</small>
                </span>
                <select
                  className="mws-select"
                  value={productId}
                  onChange={(event) => setProductId(event.target.value)}
                >
                  <option value="">انتخاب محصول…</option>
                  {products.map((product) => (
                    <option key={product.id} value={product.id}>
                      {product.name} · {product.code}
                    </option>
                  ))}
                </select>
              </label>

              <label className="mws-field">
                <span className="mws-field-label">
                  <span>متن جایگزین تصویر (Alt)</span>
                  <small>اختیاری · توصیه‌شده برای سئو</small>
                </span>
                <input
                  className="mws-input"
                  value={alt}
                  onChange={(event) => setAlt(event.target.value)}
                  placeholder="شرح کوتاه و دقیق تصویر"
                />
              </label>
            </div>

            <div className="mws-methods-grid">
              {/* Method 1: File Upload */}
              <div className="mws-method-box">
                <div style={{ display: 'grid', gap: 10 }}>
                  <div className="mws-method-head">
                    <span className="mws-method-head-icon">
                      <PwIcon name="upload" size={15} />
                    </span>
                    <div>
                      <strong>بارگذاری فایل تصویر</strong>
                      <small>تبدیل خودکار به دو اندازهٔ بهینه WebP</small>
                    </div>
                  </div>

                  <div
                    className={`mws-file-zone ${dragOver ? 'is-dragover' : ''} ${file ? 'has-file' : ''}`.trim()}
                    onDragOver={(event) => {
                      event.preventDefault();
                      setDragOver(true);
                    }}
                    onDragLeave={() => setDragOver(false)}
                    onDrop={onDropFile}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      className="mws-file-input"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                    />
                    {file ? (
                      <div className="mws-file-meta">
                        <span className="mws-file-name" dir="auto">
                          {file.name} · {formatFileSize(file.size)}
                        </span>
                        <button
                          type="button"
                          className="mws-file-clear"
                          onClick={() => {
                            setFile(null);
                            if (fileInputRef.current) fileInputRef.current.value = '';
                          }}
                        >
                          حذف فایل
                        </button>
                      </div>
                    ) : (
                      <p className="mws-method-note">
                        فایل PNG، JPG یا WebP را انتخاب کنید یا همین‌جا رها کنید (حداکثر ۵ مگابایت).
                      </p>
                    )}
                  </div>
                </div>

                <div className="mws-method-action">
                  <PwButton
                    variant="primary"
                    size="md"
                    icon="upload"
                    onClick={() => void upload()}
                    disabled={loading || !productId || !file}
                  >
                    {loading ? 'در حال پردازش…' : 'بارگذاری و بهینه‌سازی'}
                  </PwButton>
                </div>
              </div>

              {/* Method 2: HTTPS URL */}
              <div className="mws-method-box">
                <div style={{ display: 'grid', gap: 10 }}>
                  <div className="mws-method-head">
                    <span className="mws-method-head-icon">
                      <PwIcon name="link" size={15} />
                    </span>
                    <div>
                      <strong>اتصال از نشانی اینترنتی</strong>
                      <small>افزودن مستقیم لینک HTTPS برای محصول</small>
                    </div>
                  </div>

                  <label className="mws-field">
                    <span className="mws-field-label">نشانی HTTPS تصویر</span>
                    <input
                      className="mws-input"
                      dir="ltr"
                      type="url"
                      value={url}
                      onChange={(event) => setUrl(event.target.value)}
                      placeholder="https://example.com/image.webp"
                    />
                  </label>
                </div>

                <div className="mws-method-action">
                  <PwButton
                    variant="secondary"
                    size="md"
                    icon="link"
                    onClick={() => void addUrl()}
                    disabled={loading || !productId || !url.trim()}
                  >
                    اتصال تصویر از نشانی
                  </PwButton>
                </div>
              </div>

              {/* Method 3: Pick from existing library */}
              <div className="mws-method-box">
                <div style={{ display: 'grid', gap: 10 }}>
                  <div className="mws-method-head">
                    <span className="mws-method-head-icon">
                      <PwIcon name="folder" size={15} />
                    </span>
                    <div>
                      <strong>انتخاب از رسانه‌های موجود</strong>
                      <small>استفادهٔ مجدد بدون بارگذاری تکراری</small>
                    </div>
                  </div>

                  <p className="mws-method-note">
                    تصویری که قبلاً روی سرور ذخیره شده (از سایر محصولات یا بخش رسانه‌ها) را به محصول
                    انتخاب‌شده متصل کنید.
                  </p>
                </div>

                <div className="mws-method-action">
                  <PwButton
                    variant="secondary"
                    size="md"
                    icon="image"
                    disabled={loading}
                    onClick={() =>
                      productId ? setPickerOpen(true) : notify('ابتدا محصول را انتخاب کنید.', 'warn')
                    }
                  >
                    انتخاب از رسانه‌های موجود
                  </PwButton>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 6) Search, Product Filter & View Mode Toolbar */}
      <div className="mws-card mws-toolbar">
        <label className="pw-search mws-toolbar-search">
          <PwIcon name="search" size={15} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="جست‌وجو در نام محصول، کد، عنوان سایت یا متن تصویر…"
          />
          {query && (
            <button
              type="button"
              className="pw-search-clear"
              aria-label="پاک کردن جست‌وجو"
              onClick={() => setQuery('')}
            >
              <PwIcon name="x" size={13} />
            </button>
          )}
        </label>

        <div className="mws-toolbar-filters">
          {productsWithMedia.length > 0 && tab !== 'site' && (
            <select
              className="mws-filter-select"
              aria-label="فیلتر بر اساس محصول"
              value={productFilter}
              onChange={(event) => setProductFilter(event.target.value)}
            >
              <option value="">همهٔ محصولات</option>
              {productsWithMedia.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}

          {hasActiveFilter && (
            <PwButton variant="ghost" size="sm" icon="x" onClick={clearFilters}>
              پاک کردن فیلترها
            </PwButton>
          )}

          <PwSegmented<ViewMode>
            size="sm"
            ariaLabel="حالت نمایش رسانه‌ها"
            value={viewMode}
            onChange={setViewMode}
            options={[
              { value: 'grid', label: 'شبکه‌ای', icon: 'grid' },
              { value: 'list', label: 'فهرستی', icon: 'list' },
            ]}
          />
        </div>
      </div>

      {/* 7) Media Collection (Grid or List) */}
      {filtered.length ? (
        viewMode === 'grid' ? (
          <div className="mws-media-grid">
            {filtered.map((item) => {
              const isSite = item.kind === 'site' || !item.product;
              const code = productCodeFor(item);
              const title = item.product ? item.product.name : (item.label ?? 'رسانهٔ سایت');
              return (
                <article
                  className={`mws-media-card ${item.isPrimary ? 'is-primary' : ''}`.trim()}
                  key={item.id}
                >
                  <button
                    type="button"
                    className="mws-media-preview-btn"
                    aria-label={`پیش‌نمایش ${title}`}
                    onClick={() => setPreviewItem(item)}
                  >
                    <div className="mws-preview-badges">
                      <span>
                        {item.isPrimary && <PwBadge tone="ok" dot>تصویر اصلی</PwBadge>}
                      </span>
                      <span>
                        {isSite && <PwBadge tone="brand">رسانهٔ سایت</PwBadge>}
                        {!isSite && item.path.startsWith('https://') && (
                          <PwBadge tone="neutral">لینک خارجی</PwBadge>
                        )}
                      </span>
                    </div>
                    <MediaImage
                      src={item.path}
                      alt={item.alt ?? item.product?.name ?? item.label ?? 'رسانه'}
                    />
                    <span className="mws-preview-hover-hint">
                      <PwIcon name="eye" size={13} />
                      پیش‌نمایش
                    </span>
                  </button>

                  <div className="mws-media-body">
                    <div className="mws-media-title-row">
                      <h3 className="mws-media-title" title={title}>
                        {title}
                      </h3>
                      {code && (
                        <span className="mws-media-code" dir="ltr">
                          {code}
                        </span>
                      )}
                    </div>

                    <p className="mws-media-meta" title={item.alt || item.path}>
                      {item.alt || (isSite ? 'فایل عمومی فروشگاه' : 'بدون متن جایگزین (Alt)')}
                    </p>

                    <code className="mws-media-path" title={item.path}>
                      {item.path}
                    </code>
                    <span className="mws-media-size" title="حجم فایل">
                      {sizeLabel(item)}
                    </span>

                    <div className="mws-media-actions">
                      {item.product && !item.isPrimary && (
                        <PwButton
                          variant="secondary"
                          size="xs"
                          icon="check-circle"
                          className="mws-make-primary-btn"
                          onClick={() => void makePrimary(item)}
                        >
                          انتخاب به‌عنوان اصلی
                        </PwButton>
                      )}
                      <div className="mws-media-actions-row">
                        <PwButton
                          variant="secondary"
                          size="xs"
                          icon="copy"
                          onClick={() => void copyLink(item)}
                        >
                          کپی لینک
                        </PwButton>
                        <PwButton
                          variant="danger-ghost"
                          size="xs"
                          icon="trash"
                          onClick={() => void remove(item)}
                        >
                          حذف
                        </PwButton>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="mws-card mws-list-wrap">
            <table className="mws-list-table">
              <thead>
                <tr>
                  <th>تصویر</th>
                  <th>عنوان و مشخصات</th>
                  <th>نوع</th>
                  <th>نشانی فایل</th>
                  <th>حجم</th>
                  <th>عملیات</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((item) => {
                  const isSite = item.kind === 'site' || !item.product;
                  const code = productCodeFor(item);
                  const title = item.product ? item.product.name : (item.label ?? 'رسانهٔ سایت');
                  return (
                    <tr key={item.id}>
                      <td>
                        <button
                          type="button"
                          className="mws-thumb-btn"
                          aria-label={`پیش‌نمایش ${title}`}
                          onClick={() => setPreviewItem(item)}
                        >
                          <MediaImage src={item.path} alt={item.alt ?? title} />
                        </button>
                      </td>
                      <td>
                        <div className="mws-list-name">
                          <strong>{title}</strong>
                          <small>
                            {code ? `کد ${code} · ` : ''}
                            {item.alt || (isSite ? 'رسانهٔ سایت' : 'بدون Alt')}
                          </small>
                        </div>
                      </td>
                      <td>
                        <div style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
                          {isSite ? (
                            <PwBadge tone="brand">رسانهٔ سایت</PwBadge>
                          ) : item.isPrimary ? (
                            <PwBadge tone="ok" dot>تصویر اصلی</PwBadge>
                          ) : (
                            <PwBadge tone="neutral">تصویر محصول</PwBadge>
                          )}
                        </div>
                      </td>
                      <td>
                        <code className="mws-media-path" style={{ maxWidth: 260 }}>
                          {item.path}
                        </code>
                      </td>
                      <td>
                        <span className="mws-media-size">{sizeLabel(item)}</span>
                      </td>
                      <td>
                        <div className="mws-list-row-actions">
                          <PwButton
                            variant="secondary"
                            size="xs"
                            icon="eye"
                            onClick={() => setPreviewItem(item)}
                          >
                            پیش‌نمایش
                          </PwButton>
                          <PwButton
                            variant="secondary"
                            size="xs"
                            icon="copy"
                            onClick={() => void copyLink(item)}
                          >
                            کپی لینک
                          </PwButton>
                          {item.product && !item.isPrimary && (
                            <PwButton
                              variant="secondary"
                              size="xs"
                              icon="check-circle"
                              onClick={() => void makePrimary(item)}
                            >
                              انتخاب به‌عنوان اصلی
                            </PwButton>
                          )}
                          <PwIconButton
                            icon="trash"
                            tone="danger"
                            size="xs"
                            label={`حذف ${title}`}
                            onClick={() => void remove(item)}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      ) : (
        <div className="pw-empty">
          <span className="pw-empty-icon">
            <PwIcon name="image" size={22} />
          </span>
          <strong>تصویری پیدا نشد</strong>
          <span>یک تصویر بارگذاری کنید یا عبارت جست‌وجو را تغییر دهید.</span>
          {hasActiveFilter && (
            <PwButton variant="secondary" size="sm" icon="x" onClick={clearFilters}>
              نمایش همهٔ رسانه‌ها
            </PwButton>
          )}
          {items.length === 0 && (
            <small className="mws-empty-note">
              اگر لوگو یا تصاویری بارگذاری کرده‌اید و اینجا خالی است، یعنی پنل هنوز روی آخرین نسخهٔ
              منتشرشده نیست — دستور Deploy را روی سرور اجرا کنید (نسخهٔ فعال در پایین منوی کنار
              نمایش داده می‌شود).
            </small>
          )}
        </div>
      )}

      {/* 8) Image Preview Lightbox Modal */}
      {previewItem && (
        <PwModalBackdrop onClose={() => setPreviewItem(null)}>
          <div
            className="pw-modal mws-lightbox-modal"
            role="dialog"
            aria-modal="true"
            aria-label={`پیش‌نمایش ${previewItem.product?.name ?? previewItem.label ?? 'رسانه'}`}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="pw-modal-head">
              <div className="pw-modal-head-main">
                <span className="pw-modal-head-icon">
                  <PwIcon name="image" size={17} />
                </span>
                <div>
                  <h2>{previewItem.product ? previewItem.product.name : (previewItem.label ?? 'رسانهٔ سایت')}</h2>
                  <p>پیش‌نمایش کامل فایل ذخیره‌شده روی سرور</p>
                </div>
              </div>
              <PwIconButton icon="x" label="بستن پیش‌نمایش" onClick={() => setPreviewItem(null)} />
            </div>

            <div className="pw-modal-body">
              <div className="mws-lightbox-stage">
                <MediaImage
                  src={previewItem.path}
                  alt={
                    previewItem.alt ??
                    previewItem.product?.name ??
                    previewItem.label ??
                    'رسانه'
                  }
                />
              </div>
              <div className="mws-lightbox-meta">
                <div className="mws-lightbox-meta-row">
                  <span>
                    <b>نوع:</b>{' '}
                    {previewItem.kind === 'site' || !previewItem.product
                      ? 'رسانهٔ سایت'
                      : previewItem.isPrimary
                        ? 'تصویر اصلی محصول'
                        : 'تصویر محصول'}
                  </span>
                  {productCodeFor(previewItem) && (
                    <span>
                      <b>کد محصول:</b> <code dir="ltr">{productCodeFor(previewItem)}</code>
                    </span>
                  )}
                  <span>
                    <b>متن جایگزین:</b> {previewItem.alt || 'ثبت نشده'}
                  </span>
                </div>
                <code className="mws-lightbox-path">
                  {new URL(previewItem.path, window.location.origin).href}
                </code>
              </div>
            </div>

            <div className="pw-modal-foot">
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <PwButton
                  variant="primary"
                  size="sm"
                  icon="copy"
                  onClick={() => void copyLink(previewItem)}
                >
                  کپی لینک
                </PwButton>
                {previewItem.product && !previewItem.isPrimary && (
                  <PwButton
                    variant="secondary"
                    size="sm"
                    icon="check-circle"
                    onClick={() => void makePrimary(previewItem)}
                  >
                    انتخاب به‌عنوان اصلی
                  </PwButton>
                )}
              </div>
              <PwButton variant="secondary" size="sm" onClick={() => setPreviewItem(null)}>
                بستن
              </PwButton>
            </div>
          </div>
        </PwModalBackdrop>
      )}

      {/* 9) Existing Media Picker Modal */}
      <MediaPicker
        open={pickerOpen}
        title={`انتخاب تصویر برای ${selectedProduct?.name ?? 'محصول'}`}
        onClose={() => setPickerOpen(false)}
        onSelect={(item) => void attachExisting(item)}
      />
    </section>
  );
}
