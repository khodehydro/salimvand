import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_STUDIO_SETTINGS,
  STUDIO_FORMATS,
  formatPersianNumber,
  formatRial,
  parseStudioSettings,
  studioFolder,
  studioFrames,
  studioPrice,
  type StudioFilter,
  type StudioFormat,
  type StudioOptions,
  type StudioSettings,
  type StudioSnapshot,
} from '@salimvand/shared';
import { api } from '../lib/api';
import {
  PwBadge,
  PwButton,
  PwIcon,
  PwIconButton,
  PwKpiCard,
} from '../components/products-ui';
import '../products-workspace.css';
import './content-studio.css';

const PREFS = 'salimvand.content-studio.preferences.v1';
const ACCENT_SWATCHES: Record<StudioSettings['accent'], string> = {
  green: '#2bb68b',
  gold: '#cf9b59',
  blue: '#529ee3',
};

const initial = () => {
  try {
    return parseStudioSettings(JSON.parse(localStorage.getItem(PREFS) || 'null'));
  } catch {
    return parseStudioSettings(null);
  }
};

const abortError = (error: unknown) => error instanceof DOMException && error.name === 'AbortError';

export default function ContentStudioPage() {
  const [settings, setSettings] = useState<StudioSettings>(initial);
  const [prefsError, setPrefsError] = useState('');
  const [storeLogoUrl, setStoreLogoUrl] = useState('');

  useEffect(() => {
    try {
      localStorage.setItem(PREFS, JSON.stringify(parseStudioSettings(settings)));
      setPrefsError('');
    } catch {
      setPrefsError(
        'ذخیرهٔ خودکار در این مرورگر در دسترس نیست؛ تنظیمات پس از بستن صفحه حفظ نمی‌شوند.',
      );
    }
  }, [settings]);

  const [options, setOptions] = useState<StudioOptions | null>(null);
  const [filter, setFilter] = useState({
    categoryId: '',
    vehicleMakeId: '',
    vehicleModelId: '',
    brandId: '',
    q: '',
    inStock: false,
  });
  const [snapshot, setSnapshot] = useState<StudioSnapshot | null>(null);
  const [loadedKey, setLoadedKey] = useState('');
  const [order, setOrder] = useState<string[]>([]);
  const [chosen, setChosen] = useState<string[]>([]);
  const [variants, setVariants] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reload, setReload] = useState(0);
  const [optionReload, setOptionReload] = useState(0);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [previewFormat, setPreviewFormat] = useState<StudioFormat>('portrait');
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });

  const preview = useRef<HTMLDivElement>(null);
  const exportAbort = useRef<AbortController>();
  const exporting = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      exportAbort.current?.abort();
    };
  }, []);

  useEffect(() => {
    void api<{ data: Record<string, unknown> }>('/settings')
      .then((res) => {
        const profile = res.data?.['store.profile'] as { logoUrl?: string } | undefined;
        if (profile?.logoUrl) setStoreLogoUrl(profile.logoUrl);
      })
      .catch(() => {});
  }, []);

  const update = <K extends keyof StudioSettings>(key: K, value: StudioSettings[K]) => {
    setSettings((s) => ({ ...s, [key]: value }));
    setNotice('');
  };

  useEffect(() => {
    const controller = new AbortController();
    api<{ data: StudioOptions }>('/content-studio/options', { signal: controller.signal })
      .then((r) => {
        if (!controller.signal.aborted) setOptions(r.data);
      })
      .catch((e: Error) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [optionReload]);

  const request = useMemo<StudioFilter>(
    () => ({
      ...Object.fromEntries(Object.entries(filter).filter(([, value]) => value !== '')),
      showPrices: settings.showPriceInfo && settings.showPrices,
    }),
    [filter, settings.showPrices, settings.showPriceInfo],
  );

  const requestKey = JSON.stringify(request);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    const timer = setTimeout(() => {
      void api<{ data: StudioSnapshot }>('/content-studio/snapshot', {
        method: 'POST',
        body: JSON.stringify(request),
        signal: controller.signal,
      })
        .then((r) => {
          if (controller.signal.aborted) return;
          setSnapshot(r.data);
          setLoadedKey(requestKey);
          setOrder(r.data.products.map((p) => p.id));
          setChosen(r.data.products.map((p) => p.id));
          setVariants({});
          setPreviewIndex(0);
        })
        .catch((e: Error) => {
          if (!controller.signal.aborted) {
            setSnapshot(null);
            setError(e.message);
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 450);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [requestKey, reload]); // requestKey is the full serialized request; avoids identity-driven refetches.

  const category = options?.categories.find((c) => c.id === filter.categoryId)?.name;
  const makes = [
    ...new Map(
      (options?.vehicles || []).filter((v) => v.make.id).map((v) => [v.make.id!, v.make]),
    ).values(),
  ];
  const make = makes.find((m) => m.id === filter.vehicleMakeId);
  const vehicle = options?.vehicles.find((v) => v.id === filter.vehicleModelId);
  const autoTitle =
    category ||
    (vehicle
      ? `قطعات ${vehicle.make.name} ${vehicle.name}`
      : make
        ? `قطعات ${make.name}`
        : 'منتخب قطعات خودرو');

  const resolvedSettings = useMemo(
    () =>
      parseStudioSettings({
        ...settings,
        title: settings.title.trim() || (settings.mode === 'single' ? '' : autoTitle),
      }),
    [settings, autoTitle],
  );

  const ready = !!snapshot && loadedKey === requestKey && !loading;

  const selected = useMemo(() => {
    if (!snapshot) return [];
    const byId = new Map(snapshot.products.map((p) => [p.id, p]));
    const included = new Set(chosen);
    return order.filter((id) => included.has(id) && byId.has(id)).map((id) => byId.get(id)!);
  }, [snapshot, order, chosen]);

  const frames = useMemo(
    () => studioFrames(selected, resolvedSettings),
    [selected, resolvedSettings],
  );

  const frameIndex = Math.min(previewIndex, Math.max(0, frames.length - 1));
  const format = settings.formats.includes(previewFormat) ? previewFormat : settings.formats[0];

  useEffect(() => {
    if (!ready || !snapshot || !frames.length) {
      preview.current?.replaceChildren();
      setPreviewBusy(false);
      setPreviewError('');
      setWarnings([]);
      return;
    }
    const controller = new AbortController();
    let renderer: import('../lib/content-studio/render').StudioRenderer | undefined;
    let canvas: HTMLCanvasElement | undefined;
    setPreviewBusy(true);
    setPreviewError('');
    setWarnings([]);
    const timer = setTimeout(() => {
      void import('../lib/content-studio/render')
        .then(async ({ StudioRenderer }) => {
          if (controller.signal.aborted) return;
          renderer = new StudioRenderer(controller.signal);
          canvas = await renderer.render(
            frames[frameIndex],
            format,
            snapshot,
            resolvedSettings,
            variants,
          );
          if (!controller.signal.aborted) {
            canvas.setAttribute('role', 'img');
            canvas.setAttribute('aria-label', `پیش‌نمایش تصویر ${frameIndex + 1}`);
            preview.current?.replaceChildren(canvas);
            setWarnings([...renderer.warnings]);
          }
        })
        .catch((e: Error) => {
          if (!controller.signal.aborted) setPreviewError(e.message);
        })
        .finally(() => {
          if (!controller.signal.aborted) setPreviewBusy(false);
        });
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
      renderer?.dispose();
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
    };
  }, [ready, frames, frameIndex, format, snapshot, resolvedSettings, variants]);

  const save = () => {
    try {
      localStorage.setItem(PREFS, JSON.stringify(parseStudioSettings(settings)));
      setNotice('تنظیمات طرح در همین مرورگر ذخیره شد؛ محصولات و قیمت‌ها ذخیره نمی‌شوند.');
    } catch {
      setError('ذخیره در مرورگر در دسترس نیست');
    }
  };

  const move = (id: string, delta: number) =>
    setOrder((list) => {
      const result = [...list];
      const from = result.indexOf(id);
      const to = from + delta;
      if (from >= 0 && to >= 0 && to < list.length) [result[from], result[to]] = [result[to], result[from]];
      return result;
    });

  const generate = async () => {
    if (exporting.current || !ready || !selected.length || !snapshot) return;
    exporting.current = true;
    const controller = new AbortController();
    exportAbort.current = controller;
    setBusy(true);
    setError('');
    setNotice('');
    setProgress({ done: 0, total: frames.length * settings.formats.length });
    try {
      // Refresh at export time. Never silently export a deleted/hidden product or stale brand choice.
      const fresh = await api<{ data: StudioSnapshot }>('/content-studio/snapshot', {
        method: 'POST',
        body: JSON.stringify({ ...request, productIds: selected.map((p) => p.id) }),
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      const byId = new Map(fresh.data.products.map((p) => [p.id, p]));
      if (byId.size !== selected.length || selected.some((p) => !byId.has(p.id)))
        throw new Error('بعضی محصولات حذف، مخفی یا ناموجود شده‌اند؛ فهرست را دوباره دریافت کنید.');
      const output = { ...fresh.data, products: selected.map((p) => byId.get(p.id)!) };
      const { exportStudio, saveStudioBlob } = await import('../lib/content-studio/export');
      const result = await exportStudio(
        output,
        resolvedSettings,
        variants,
        category || autoTitle,
        controller.signal,
        (done, total) => {
          if (mounted.current) setProgress({ done, total });
        },
      );
      if (controller.signal.aborted || !mounted.current) return;
      saveStudioBlob(result.blob, result.filename);
      setSnapshot((s) =>
        s
          ? {
              ...s,
              capturedAt: fresh.data.capturedAt,
              branding: fresh.data.branding,
              products: s.products.map((p) => byId.get(p.id) || p),
            }
          : s,
      );
      setNotice(
        `فایل ZIP ساخته شد؛ دانلود مرورگر را بررسی کنید.${result.warnings.length ? ' بعضی تصاویر با جای‌نگهدار ساخته شدند.' : ''}`,
      );
    } catch (e) {
      if (mounted.current) {
        if (controller.signal.aborted || abortError(e))
          setNotice('عملیات لغو شد؛ فایل ناقص دانلود نمی‌شود.');
        else setError(e instanceof Error ? e.message : 'ساخت خروجی انجام نشد');
      }
    } finally {
      exporting.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const booleanFields: [
    keyof Pick<
      StudioSettings,
      | 'cover'
      | 'showCode'
      | 'showBrands'
      | 'showAvailability'
      | 'showVehicles'
      | 'showContacts'
      | 'showAddress'
      | 'showDate'
      | 'allowMissingImages'
      | 'trimImages'
    >,
    string,
  ][] = [
    ['cover', 'جلد شاخص در ابتدای مجموعه'],
    ['showCode', 'کد محصول'],
    ['showBrands', 'برند محصول'],
    ['showAvailability', 'موجودی دوحالته'],
    ['showVehicles', 'نام خودروها و سازگاری محصول'],
    ['showContacts', 'تلفن، سایت و کانال‌ها'],
    ['showAddress', 'آدرس فروشگاه'],
    ['showDate', 'تاریخ دریافت قیمت و اطلاعات'],
    ['trimImages', 'یکسان‌سازی کادر عکس‌ها و حذف حاشیهٔ اضافی، فقط در خروجی'],
    ['allowMissingImages', 'اجازهٔ خروجی با جای‌نگهدارِ تصاویر ناموجود'],
  ];

  const hasActiveFilters = Boolean(
    filter.categoryId ||
      filter.vehicleMakeId ||
      filter.vehicleModelId ||
      filter.brandId ||
      filter.q ||
      filter.inStock,
  );

  const clearFilters = () => {
    setFilter({
      categoryId: '',
      vehicleMakeId: '',
      vehicleModelId: '',
      brandId: '',
      q: '',
      inStock: false,
    });
  };

  const folderName = studioFolder(category || autoTitle);
  const totalOutputs = frames.length * settings.formats.length;
  const isPresetActive = (mode: StudioSettings['mode'], fmt: StudioFormat) =>
    settings.mode === mode && settings.formats.length === 1 && settings.formats[0] === fmt;

  return (
    <section
      className="content-studio content-studio-workspace"
      aria-label="استودیوی تولید محتوا"
    >
      {/* 1) Unified Workspace Header — identical rhythm to Products, Invoices, Labels, Customers, Purchases & Suppliers */}
      <header className="pw-header">
        <div className="pw-header-title">
          <span className={`pw-header-emblem ${storeLogoUrl ? 'has-logo' : ''}`.trim()}>
            {storeLogoUrl ? (
              <img src={storeLogoUrl} alt="فروشگاه سلیم‌وند" />
            ) : (
              <PwIcon name="sparkles" size={20} />
            )}
          </span>
          <div className="pw-header-text">
            <h1>استودیوی محتوا</h1>
            <div className="pw-header-sub">
              <span>طراحی تصاویر آمادهٔ انتشار برای اینستاگرام و تیک‌تاک از کاتالوگ زنده</span>
              <span className="pw-header-dot">·</span>
              <span>
                <b>{formatPersianNumber(totalOutputs)}</b> تصویر آماده
              </span>
            </div>
          </div>
        </div>

        <div className="pw-header-actions">
          <PwBadge tone="brand" icon="camera">
            عکس · بدون انتشار خودکار
          </PwBadge>
          <PwButton
            variant="secondary"
            size="md"
            icon="image"
            onClick={() => {
              window.location.hash = '#/media';
            }}
          >
            کتابخانهٔ رسانه
          </PwButton>
          <PwButton
            variant="secondary"
            size="md"
            icon="refresh"
            disabled={busy || loading}
            onClick={() => setReload((n) => n + 1)}
          >
            {loading ? 'در حال دریافت…' : 'بروزرسانی داده‌ها'}
          </PwButton>
        </div>
      </header>

      {/* 2) Live KPI Strip — identical rhythm to Products, Invoices, Labels, Customers, Purchases & Suppliers */}
      <div className="pw-kpis">
        <PwKpiCard
          icon="package"
          tone="brand"
          label="محصولات انتخاب‌شده"
          value={`${formatPersianNumber(selected.length)} محصول`}
          hint={
            snapshot
              ? `از ${formatPersianNumber(snapshot.products.length)} محصول فیلترشده`
              : 'در انتظار دریافت کاتالوگ'
          }
        />
        <PwKpiCard
          icon="layers"
          tone="ok"
          label="خروجی آمادهٔ دانلود"
          value={`${formatPersianNumber(totalOutputs)} تصویر`}
          hint={`${formatPersianNumber(settings.formats.length)} قالب · ${formatPersianNumber(frames.length)} اسلاید`}
        />
        <PwKpiCard
          icon="sliders"
          tone="brand"
          label="حالت چیدمان"
          value={
            settings.mode === 'single'
              ? 'تک‌محصول مستقل'
              : `${formatPersianNumber(settings.perPage)} محصول در صفحه`
          }
          hint={
            settings.showPriceInfo
              ? settings.showPrices
                ? 'نمایش قیمت فروش'
                : 'عبارت استعلام قیمت'
              : 'بدون نمایش قیمت'
          }
        />
        <PwKpiCard
          icon="eye"
          tone={ready && selected.length ? 'ok' : 'warn'}
          label="وضعیت پیش‌نمایش"
          value={
            loading
              ? 'در حال بارگذاری…'
              : previewBusy
                ? 'در حال رندر…'
                : ready && selected.length
                  ? 'آمادهٔ خروجی'
                  : 'بدون محصول'
          }
          hint={snapshot?.branding.name ? `هویت: ${snapshot.branding.name}` : 'لوگو و تماس از تنظیمات'}
          alert={!loading && (!selected.length || Boolean(error))}
        />
      </div>

      {/* 3) Dismissible Semantic Notice / Alert Banners */}
      {error && (
        <div className="notice is-danger" role="alert">
          <span className="pw-notice-body">
            <PwIcon name="alert" size={16} />
            <span>{error}</span>
          </span>
          <PwButton
            variant="secondary"
            size="xs"
            icon="refresh"
            disabled={busy}
            onClick={() => {
              setReload((n) => n + 1);
              setOptionReload((n) => n + 1);
            }}
          >
            تلاش دوباره
          </PwButton>
        </div>
      )}

      {notice && (
        <div className="notice is-ok" role="status">
          <span className="pw-notice-body">
            <PwIcon name="check-circle" size={16} />
            <span>{notice}</span>
          </span>
          <PwIconButton icon="x" size="xs" label="بستن پیام" onClick={() => setNotice('')} />
        </div>
      )}

      {/* 4) Main 2-Column Studio Grid (controls on RTL-start, preview & selection on RTL-end) */}
      <div className="css-studio-grid">
        {/* Controls Column */}
        <div className="css-controls">
          {/* Step 1: Product Filters */}
          <section className="css-card" aria-label="فیلتر محصولات">
            <div className="css-card-head">
              <div className="css-card-head-title">
                <span className="css-step-badge">۱</span>
                <div className="css-card-head-text">
                  <h2>چه محصولاتی؟</h2>
                </div>
              </div>
              {hasActiveFilters && (
                <PwButton variant="ghost" size="xs" icon="x" disabled={busy} onClick={clearFilters}>
                  پاک کردن فیلترها
                </PwButton>
              )}
            </div>

            <div className="css-card-body">
              <label className="css-field">
                <span className="css-field-label">دسته‌بندی و زیرشاخه‌ها</span>
                <select
                  className="css-select"
                  disabled={busy}
                  value={filter.categoryId}
                  onChange={(e) => setFilter((f) => ({ ...f, categoryId: e.target.value }))}
                >
                  <option value="">همهٔ دسته‌بندی‌ها</option>
                  {options?.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.parentId ? '— ' : ''}
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="css-field">
                <span className="css-field-label">خانواده / سازندهٔ خودرو</span>
                <select
                  className="css-select"
                  disabled={busy}
                  value={filter.vehicleMakeId}
                  onChange={(e) =>
                    setFilter((f) => ({ ...f, vehicleMakeId: e.target.value, vehicleModelId: '' }))
                  }
                >
                  <option value="">همهٔ خانواده‌ها</option>
                  {makes.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="css-field">
                <span className="css-field-label">گروه خودرویی</span>
                <select
                  className="css-select"
                  disabled={busy}
                  value={filter.vehicleModelId}
                  onChange={(e) => setFilter((f) => ({ ...f, vehicleModelId: e.target.value }))}
                >
                  <option value="">همهٔ خودروها</option>
                  {options?.vehicles
                    .filter((v) => !filter.vehicleMakeId || v.make.id === filter.vehicleMakeId)
                    .map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.make.name} · {v.name}
                      </option>
                    ))}
                </select>
              </label>

              <label className="css-field">
                <span className="css-field-label">برند قطعه</span>
                <select
                  className="css-select"
                  disabled={busy}
                  value={filter.brandId}
                  onChange={(e) => setFilter((f) => ({ ...f, brandId: e.target.value }))}
                >
                  <option value="">همهٔ برندها</option>
                  {options?.brands.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="css-field">
                <span className="css-field-label">جست‌وجوی نام، کد یا شمارهٔ فنی</span>
                <input
                  className="css-input"
                  disabled={busy}
                  value={filter.q}
                  maxLength={100}
                  onChange={(e) => setFilter((f) => ({ ...f, q: e.target.value }))}
                  placeholder="مثلاً آبگیر یا کد محصول"
                />
              </label>

              <label className="css-check">
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={filter.inStock}
                  onChange={(e) => setFilter((f) => ({ ...f, inStock: e.target.checked }))}
                />
                فقط محصولات موجود
              </label>

              <p className="css-hint">
                فیلترهای دسته، خودرو و برند با هم ترکیب می‌شوند. هر خروجی حداکثر ۳۰۰ محصول دارد.
              </p>
            </div>
          </section>

          {/* Step 2: Layout & Format */}
          <section className="css-card" aria-label="قالب و اندازه">
            <div className="css-card-head">
              <div className="css-card-head-title">
                <span className="css-step-badge">۲</span>
                <div className="css-card-head-text">
                  <h2>قالب و اندازه</h2>
                </div>
              </div>
            </div>

            <div className="css-card-body">
              <div className="css-presets">
                <button
                  type="button"
                  className={`css-preset-btn ${isPresetActive('carousel', 'portrait') ? 'is-active' : ''}`.trim()}
                  disabled={busy}
                  onClick={() =>
                    setSettings((s) => ({ ...s, mode: 'carousel', formats: ['portrait'] }))
                  }
                >
                  <PwIcon name="layers" size={15} />
                  <span>پست چنداسلایدی</span>
                </button>
                <button
                  type="button"
                  className={`css-preset-btn ${isPresetActive('single', 'story') ? 'is-active' : ''}`.trim()}
                  disabled={busy}
                  onClick={() => setSettings((s) => ({ ...s, mode: 'single', formats: ['story'] }))}
                >
                  <PwIcon name="image" size={15} />
                  <span>استوری تک‌محصول</span>
                </button>
                <button
                  type="button"
                  className={`css-preset-btn ${isPresetActive('carousel', 'story') ? 'is-active' : ''}`.trim()}
                  disabled={busy}
                  onClick={() =>
                    setSettings((s) => ({ ...s, mode: 'carousel', formats: ['story'] }))
                  }
                >
                  <PwIcon name="sparkles" size={15} />
                  <span>استوری دسته / خودرو</span>
                </button>
              </div>

              <label className="css-field">
                <span className="css-field-label">نوع چیدمان</span>
                <select
                  className="css-select"
                  disabled={busy}
                  value={settings.mode}
                  onChange={(e) => update('mode', e.target.value as StudioSettings['mode'])}
                >
                  <option value="carousel">جلد + فهرست محصولات</option>
                  <option value="single">یک تصویر مستقل برای هر محصول</option>
                </select>
              </label>

              <label className="css-field">
                <span className="css-field-label">تعداد اقلام در هر صفحه</span>
                <select
                  className="css-select"
                  disabled={busy || settings.mode === 'single'}
                  value={settings.perPage}
                  onChange={(e) =>
                    update('perPage', Number(e.target.value) as StudioSettings['perPage'])
                  }
                >
                  {[3, 4, 6].map((n) => (
                    <option key={n} value={n}>
                      {formatPersianNumber(n)} محصول
                    </option>
                  ))}
                </select>
              </label>

              <div className="css-sizes">
                {Object.entries(STUDIO_FORMATS).map(([key, size]) => {
                  const checked = settings.formats.includes(key as StudioFormat);
                  return (
                    <div
                      className={`css-format-card ${checked ? 'is-checked' : ''}`.trim()}
                      key={key}
                    >
                      <label className="css-check">
                        <input
                          type="checkbox"
                          disabled={busy}
                          checked={checked}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? [...settings.formats, key as StudioFormat]
                              : settings.formats.filter((f) => f !== key);
                            if (next.length) update('formats', next);
                          }}
                        />
                        <span>{size.label}</span>
                      </label>
                      <small className="css-format-dims" dir="ltr">
                        {size.width} × {size.height}
                      </small>
                    </div>
                  );
                })}
              </div>

              <p className="css-hint">
                قاب ۹:۱۶ برای استوری و پست تصویری تیک‌تاک است؛ خروجی ویدئو نیست. برای مجموعه‌های بزرگ،
                تصاویر را در چند پست منتشر کنید.
              </p>
            </div>
          </section>

          {/* Step 3: Text & Visual Identity */}
          <section className="css-card" aria-label="متن و هویت طرح">
            <div className="css-card-head">
              <div className="css-card-head-title">
                <span className="css-step-badge">۳</span>
                <div className="css-card-head-text">
                  <h2>متن و هویت طرح</h2>
                </div>
              </div>
            </div>

            <div className="css-card-body">
              <label className="css-field">
                <span className="css-field-label">عنوان مجموعه</span>
                <input
                  className="css-input"
                  disabled={busy}
                  value={settings.title}
                  placeholder={autoTitle}
                  maxLength={96}
                  onChange={(e) => update('title', e.target.value)}
                />
              </label>

              <label className="css-field">
                <span className="css-field-label">زیرعنوان</span>
                <input
                  className="css-input"
                  disabled={busy}
                  value={settings.subtitle}
                  maxLength={160}
                  onChange={(e) => update('subtitle', e.target.value)}
                />
              </label>

              <label className="css-field">
                <span className="css-field-label">متن دعوت به ارتباط</span>
                <input
                  className="css-input"
                  disabled={busy}
                  value={settings.cta}
                  maxLength={96}
                  onChange={(e) => update('cta', e.target.value)}
                />
              </label>

              <label className="css-field">
                <span className="css-field-label">نام انگلیسی خودروهای تحت پوشش</span>
                <textarea
                  className="css-textarea"
                  dir="ltr"
                  disabled={busy}
                  value={settings.vehicles}
                  maxLength={240}
                  rows={3}
                  onChange={(e) => update('vehicles', e.target.value)}
                />
              </label>

              <label className="css-field">
                <span className="css-field-label">رنگ تأکیدی</span>
                <div className="css-accent-row">
                  <span
                    className="css-accent-dot"
                    style={{ background: ACCENT_SWATCHES[settings.accent] }}
                    aria-hidden="true"
                  />
                  <select
                    className="css-select"
                    disabled={busy}
                    value={settings.accent}
                    onChange={(e) => update('accent', e.target.value as StudioSettings['accent'])}
                  >
                    <option value="green">سبز</option>
                    <option value="gold">طلایی</option>
                    <option value="blue">آبی</option>
                  </select>
                </div>
              </label>

              <p className="css-hint">
                پایهٔ همهٔ قالب‌ها سرمه‌ای تیره و سفید است. لوگو و تماس‌ها از تنظیمات فعلی فروشگاه
                می‌آیند؛ خودروهای انگلیسی را متناسب با فروشگاه ویرایش کنید.
              </p>
            </div>
          </section>

          {/* Step 4: Output Details */}
          <section className="css-card" aria-label="جزئیات خروجی">
            <div className="css-card-head">
              <div className="css-card-head-title">
                <span className="css-step-badge">۴</span>
                <div className="css-card-head-text">
                  <h2>جزئیات خروجی</h2>
                </div>
              </div>
            </div>

            <div className="css-card-body">
              <div
                className={`css-price-box ${!settings.showPriceInfo ? 'is-neutral' : ''}`.trim()}
              >
                <label className="css-field">
                  <span className="css-field-label">نمایش قیمت در تصاویر</span>
                  <select
                    className="css-select"
                    disabled={busy}
                    value={!settings.showPriceInfo ? 'none' : settings.showPrices ? 'sale' : 'inquiry'}
                    onChange={(e) => {
                      const value = e.target.value;
                      setSettings((s) => ({
                        ...s,
                        showPriceInfo: value !== 'none',
                        showPrices: value === 'sale',
                      }));
                      setNotice('');
                    }}
                  >
                    <option value="inquiry">فقط عبارت استعلام قیمت</option>
                    <option value="sale">قیمت فروش؛ بدون قیمت معتبر، استعلام</option>
                    <option value="none">بدون قیمت و بدون عبارت استعلام</option>
                  </select>
                </label>
                <p className="css-hint">
                  {!settings.showPriceInfo
                    ? 'قیمت و برچسب استعلام از کارت محصولات حذف می‌شوند و API هیچ مبلغی برنمی‌گرداند. متن دلخواه دعوت به ارتباط را می‌توانید جداگانه ویرایش کنید.'
                    : settings.showPrices
                      ? 'انتخاب صریح مدیر: قیمت فروش به ریال در فایل منتشر می‌شود، حتی اگر قیمت سایت مخفی باشد. قیمت خرید هرگز خوانده نمی‌شود.'
                      : 'در همهٔ تصاویر «استعلام قیمت» نمایش داده می‌شود و API هیچ مبلغی برنمی‌گرداند.'}
                </p>
              </div>

              <div className="css-check-grid">
                {booleanFields.map(([key, label]) => {
                  const disabled = busy || (key === 'cover' && settings.mode === 'single');
                  return (
                    <label
                      className={`css-check ${disabled ? 'is-disabled' : ''}`.trim()}
                      key={key}
                    >
                      <input
                        type="checkbox"
                        checked={settings[key]}
                        disabled={disabled}
                        onChange={(e) => update(key, e.target.checked)}
                      />
                      <span>{label}</span>
                    </label>
                  );
                })}
              </div>

              <p className="css-hint">
                تنظیمات طرح به‌صورت خودکار در همین مرورگر ذخیره می‌شوند؛ محصولات و قیمت‌ها ذخیره
                نمی‌شوند.
              </p>

              {prefsError && (
                <div className="notice is-warn" role="alert">
                  <span className="pw-notice-body">
                    <PwIcon name="alert" size={15} />
                    <span>{prefsError}</span>
                  </span>
                </div>
              )}

              <div className="css-actions">
                <PwButton variant="primary" size="sm" icon="check" disabled={busy} onClick={save}>
                  ذخیرهٔ تنظیمات طرح
                </PwButton>
                <PwButton
                  variant="secondary"
                  size="sm"
                  icon="refresh"
                  disabled={busy}
                  onClick={() => setSettings(parseStudioSettings(DEFAULT_STUDIO_SETTINGS))}
                >
                  بازنشانی طرح
                </PwButton>
              </div>
            </div>
          </section>
        </div>

        {/* Preview, Export & Product Ordering Column */}
        <div className="css-output">
          {/* Live Preview Card */}
          <section className="css-card" aria-label="پیش‌نمایش خروجی واقعی">
            <div className="css-card-head">
              <div className="css-card-head-title">
                <span className="css-card-head-icon">
                  <PwIcon name="eye" size={16} />
                </span>
                <div className="css-card-head-text">
                  <small>LIVE PREVIEW</small>
                  <h2>پیش‌نمایش خروجی واقعی</h2>
                </div>
              </div>
              <select
                className="css-select"
                style={{ maxWidth: 220, minHeight: 34 }}
                aria-label="اندازهٔ پیش‌نمایش"
                value={format}
                onChange={(e) => setPreviewFormat(e.target.value as StudioFormat)}
              >
                {settings.formats.map((f) => (
                  <option key={f} value={f}>
                    {STUDIO_FORMATS[f].label}
                  </option>
                ))}
              </select>
            </div>

            <div className="css-card-body">
              <div
                className={`css-preview-stage ${format === 'story' ? 'vertical' : ''}`.trim()}
                aria-busy={previewBusy || !ready}
              >
                <div ref={preview} className="css-canvas" />
                {(loading || previewBusy || !ready) && !error && (
                  <div className="css-preview-loading" role="status">
                    در حال آماده‌سازی پیش‌نمایش…
                  </div>
                )}
                {ready && !frames.length && (
                  <p className="css-preview-empty">برای دیدن طرح، حداقل یک محصول را انتخاب کنید.</p>
                )}
                {previewError && (
                  <div className="notice is-danger" role="alert" style={{ position: 'relative', zIndex: 3 }}>
                    <span className="pw-notice-body">
                      <PwIcon name="alert" size={15} />
                      <span>{previewError}</span>
                    </span>
                  </div>
                )}
              </div>

              <div className="css-preview-nav">
                <PwButton
                  variant="secondary"
                  size="sm"
                  icon="chevron-right"
                  disabled={busy || !frameIndex}
                  onClick={() => setPreviewIndex((i) => Math.max(0, i - 1))}
                >
                  تصویر قبل
                </PwButton>
                <span>
                  تصویر {formatPersianNumber(frames.length ? frameIndex + 1 : 0)} از{' '}
                  {formatPersianNumber(frames.length)}
                </span>
                <PwButton
                  variant="secondary"
                  size="sm"
                  iconEnd="chevron-left"
                  disabled={busy || frameIndex >= frames.length - 1}
                  onClick={() => setPreviewIndex((i) => i + 1)}
                >
                  تصویر بعد
                </PwButton>
              </div>

              {warnings.length > 0 && (
                <div className="css-preview-warnings" role="status">
                  {warnings.map((w) => (
                    <div className="notice is-warn" key={w}>
                      <span className="pw-notice-body">
                        <PwIcon name="alert" size={14} />
                        <span>{w}</span>
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {snapshot && !snapshot.branding.logo && (
                <p className="css-hint">
                  لوگوی فروشگاه تنظیم نشده؛ فعلاً نام فروشگاه نمایش داده می‌شود. لوگو را در تنظیمات
                  فروشگاه ثبت کنید.
                </p>
              )}

              <p className="css-hint">
                تلفن و کانال خالی در تنظیمات، در تصویر نمایش داده نمی‌شود. قاب استوری حاشیهٔ امن بالا
                و پایین دارد؛ قبل از انتشار، پوشانده‌نشدن اطلاعات با رابط کلاینت را بررسی کنید.
              </p>
            </div>
          </section>

          {/* Download & ZIP Export Card */}
          <section className="css-card" aria-label="دانلود خروجی شماره‌گذاری‌شده">
            <div className="css-card-head">
              <div className="css-card-head-title">
                <span className="css-card-head-icon">
                  <PwIcon name="download" size={16} />
                </span>
                <div className="css-card-head-text">
                  <h2>خروجی شماره‌گذاری‌شده</h2>
                </div>
              </div>
              <div className="css-download-chips">
                <PwBadge tone="brand">
                  {formatPersianNumber(selected.length)} محصول
                </PwBadge>
                <PwBadge tone="ok">
                  {formatPersianNumber(totalOutputs)} تصویر
                </PwBadge>
              </div>
            </div>

            <div className="css-card-body">
              <div className="css-download-summary">
                <div className="css-download-meta">
                  <span className="css-folder-tag" title={folderName}>
                    <PwIcon name="folder" size={13} />
                    <span>پوشهٔ {folderName}</span>
                  </span>
                </div>

                {busy ? (
                  <PwButton
                    variant="danger"
                    size="md"
                    icon="x"
                    onClick={() => exportAbort.current?.abort()}
                  >
                    لغو ساخت
                  </PwButton>
                ) : (
                  <button
                    type="button"
                    className="pw-btn pw-btn--primary pw-btn--md css-generate-btn"
                    disabled={!ready || !selected.length || !!previewError}
                    onClick={() => void generate()}
                  >
                    <PwIcon name="download" size={16} />
                    <span>ساخت و دانلود همهٔ تصاویر ZIP</span>
                  </button>
                )}
              </div>

              {busy && (
                <div className="css-progress-wrap">
                  <progress max={Math.max(1, progress.total)} value={progress.done} />
                  <div className="css-progress-row" role="status">
                    <span>
                      ساخت تصویر {formatPersianNumber(progress.done)} از{' '}
                      {formatPersianNumber(progress.total)} — این صفحه را باز نگه دارید.
                    </span>
                  </div>
                </div>
              )}

              <p className="css-hint">
                اطلاعات هنگام خروجی دوباره دریافت می‌شوند. تصاویر مرحله‌ای در مرورگر ساخته می‌شوند؛
                هیچ پیامی خودکار منتشر نمی‌شود و تصاویر اصلی محصولات تغییر نمی‌کنند.
              </p>
            </div>
          </section>

          {/* Product Selection & Ordering Card */}
          <section className="css-card" aria-label="انتخاب و ترتیب محصولات">
            <div className="css-card-head">
              <div className="css-card-head-title">
                <span className="css-card-head-icon">
                  <PwIcon name="package" size={16} />
                </span>
                <div className="css-card-head-text">
                  <h2>انتخاب و ترتیب محصولات</h2>
                </div>
              </div>

              <div className="css-actions">
                <PwButton
                  variant="secondary"
                  size="xs"
                  disabled={busy || !ready}
                  onClick={() => setChosen([...order])}
                >
                  انتخاب همه
                </PwButton>
                <PwButton
                  variant="ghost"
                  size="xs"
                  disabled={busy || !ready}
                  onClick={() => setChosen([])}
                >
                  پاک کردن انتخاب
                </PwButton>
                <PwButton
                  variant="secondary"
                  size="xs"
                  icon="refresh"
                  disabled={busy || loading}
                  onClick={() => setReload((n) => n + 1)}
                >
                  دریافت دوباره
                </PwButton>
              </div>
            </div>

            <div className="css-card-body">
              <p className="css-hint">
                ترتیب این فهرست، ترتیب تصاویر است. برند «خودکار» کمترین قیمت فروش مثبتِ برندهای موجود
                را ترجیح می‌دهد؛ در حالت قیمت فروش، برای چند برند برچسب «از» و بدون قیمت معتبر
                «استعلام» درج می‌شود.
              </p>

              {ready && snapshot && (
                <div className="css-products">
                  {order.map((id, index) => {
                    const p = snapshot.products.find((p) => p.id === id)!;
                    const price = studioPrice(p, variants[id]);
                    const isChosen = chosen.includes(id);
                    return (
                      <div
                        key={id}
                        className={`css-product ${isChosen ? '' : 'is-excluded'}`.trim()}
                      >
                        <input
                          type="checkbox"
                          aria-label={`انتخاب ${p.name}`}
                          disabled={busy}
                          checked={isChosen}
                          onChange={(e) =>
                            setChosen((ids) =>
                              e.target.checked ? [...ids, id] : ids.filter((v) => v !== id),
                            )
                          }
                        />

                        {p.image ? (
                          <span className="css-product-thumb">
                            <img src={p.image} alt="" width={52} height={52} loading="lazy" />
                          </span>
                        ) : (
                          <span className="css-product-thumb">
                            <span className="css-no-image">بدون عکس</span>
                          </span>
                        )}

                        <div className="css-product-copy">
                          <b>{p.name}</b>
                          <small>
                            {p.code} ·{' '}
                            {!settings.showPriceInfo
                              ? 'بدون نمایش قیمت'
                              : settings.showPrices && price.price
                                ? `${price.from ? 'از ' : ''}${formatRial(price.price)}`
                                : 'استعلام قیمت'}
                          </small>
                        </div>

                        <select
                          className="css-select css-product-select"
                          aria-label={`برند ${p.name}`}
                          disabled={busy || !p.variants.length}
                          value={variants[id] || ''}
                          onChange={(e) => setVariants((v) => ({ ...v, [id]: e.target.value }))}
                        >
                          <option value="">خودکار / شروع قیمت</option>
                          {p.variants.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.name}
                              {v.available ? '' : ' · ناموجود'}
                            </option>
                          ))}
                        </select>

                        <div className="css-reorder">
                          <button
                            type="button"
                            className="css-reorder-btn"
                            disabled={busy || index === 0}
                            aria-label={`انتقال ${p.name} به قبل`}
                            onClick={() => move(id, -1)}
                          >
                            <PwIcon name="arrow-up" size={14} />
                          </button>
                          <button
                            type="button"
                            className="css-reorder-btn"
                            disabled={busy || index === order.length - 1}
                            aria-label={`انتقال ${p.name} به بعد`}
                            onClick={() => move(id, 1)}
                          >
                            <PwIcon name="arrow-down" size={14} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  {!snapshot.products.length && (
                    <p className="css-list-empty">محصولی با این فیلترها پیدا نشد.</p>
                  )}
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </section>
  );
}
