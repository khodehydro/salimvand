import { useEffect, useMemo, useRef, useState } from 'react';
import { Zip, ZipPassThrough } from 'fflate';
import { formatGroupedPersian, formatPersianNumber } from '@salimvand/shared';
import { api, fetchAllPages } from '../../lib/api';
import { JalaliDateInput } from '../../components/JalaliDateInput';
import {
  PwBadge,
  PwButton,
  PwIcon,
  PwIconButton,
  PwModalBackdrop,
} from '../../components/products-ui';
import { ThermalReceiptModal } from '../../components/ThermalReceiptModal';
import type { ThermalInvoiceData } from '../../lib/thermal-receipt';
import {
  buildArchiveCsv,
  computeExportSummary,
  createDefaultExportOptions,
  datePresetRange,
  DEFAULT_STORE_BRAND,
  defaultExportVisibility,
  EXPORT_FORMAT_META,
  EXPORT_THEME_META,
  EXPORT_VISIBILITY_PRESETS,
  exportFilename,
  filterInvoicesForExport,
  formatJalaliShortDate,
  formatRangeSubtitleFa,
  invoicePrimaryPaymentMethod,
  resolveExportTitleFa,
  type ExportDatePreset,
  type ExportOutputFormat,
  type ExportPaymentFilter,
  type ExportSortOrder,
  type ExportTheme,
  type InvoiceExportOptions,
  type InvoiceExportVisibility,
  type StoreExportBrand,
} from '../../lib/invoice-export';
import {
  canNativeShareFiles,
  ensureVazirmatnFonts,
  loadBrandLogo,
  paginateInvoicesForExport,
  renderAllInvoiceImagePages,
  renderInvoiceExportCanvas,
  renderInvoicesAsArchivePdf,
  shareImageFilesNatively,
  triggerBlobDownload,
} from '../../lib/invoice-export-render';
import {
  invoiceNetAmount,
  type Invoice,
  type PaymentStatusFilter,
} from './InvoiceShared';

export type InvoiceExportStudioModalProps = {
  initialInvoices: Invoice[];
  initialStoreBrand?: Partial<StoreExportBrand>;
  initialDateFrom?: string;
  initialDateTo?: string;
  initialPaymentStatus?: PaymentStatusFilter;
  initialIssuer?: string;
  hasMoreOnServer?: boolean;
  onInvoicesLoaded?: (all: Invoice[]) => void;
  onClose: () => void;
};

type DetailItemMap = Record<string, NonNullable<Invoice['items']>>;

async function packBlobsIntoZip(
  blobs: Blob[],
  baseName: string,
  ext: string,
): Promise<Blob> {
  const chunks: Uint8Array[] = [];
  const zip = new Zip((err, data) => {
    if (!err) chunks.push(new Uint8Array(data));
  });
  for (let i = 0; i < blobs.length; i += 1) {
    const bytes = new Uint8Array(await blobs[i].arrayBuffer());
    const suffix = String(i + 1).padStart(2, '0');
    const file = new ZipPassThrough(`${baseName}-${suffix}.${ext}`);
    zip.add(file);
    file.push(bytes, true);
  }
  zip.end();
  const totalLen = chunks.reduce((acc, c) => acc + c.byteLength, 0);
  const merged = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return new Blob([merged], { type: 'application/zip' });
}

export function InvoiceExportStudioModal({
  initialInvoices,
  initialStoreBrand,
  initialDateFrom = '',
  initialDateTo = '',
  initialPaymentStatus = 'all',
  initialIssuer = '',
  hasMoreOnServer = false,
  onInvoicesLoaded,
  onClose,
}: InvoiceExportStudioModalProps) {
  const [allInvoices, setAllInvoices] = useState<Invoice[]>(initialInvoices);
  const [loadingAll, setLoadingAll] = useState(false);
  const [options, setOptions] = useState<InvoiceExportOptions>(() =>
    createDefaultExportOptions({
      dateFrom: initialDateFrom,
      dateTo: initialDateTo,
      paymentStatus: initialPaymentStatus,
      issuer: initialIssuer,
      preset: initialDateFrom || initialDateTo ? 'custom' : 'all',
    }),
  );
  const [brand, setBrand] = useState<StoreExportBrand>(() => ({
    ...DEFAULT_STORE_BRAND,
    phone: initialStoreBrand?.phone?.trim() ?? '',
    address: initialStoreBrand?.address?.trim() || DEFAULT_STORE_BRAND.address,
    logoUrl: initialStoreBrand?.logoUrl?.trim() ?? '',
    name: initialStoreBrand?.name?.trim() || DEFAULT_STORE_BRAND.name,
    instagram: initialStoreBrand?.instagram?.trim() ?? '',
  }));

  const [logoImage, setLogoImage] = useState<HTMLImageElement | null>(null);
  const [pageIndex, setPageIndex] = useState(0);
  const [showInvoicePicker, setShowInvoicePicker] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [thermalInvoice, setThermalInvoice] = useState<ThermalInvoiceData | null>(null);
  const [progressText, setProgressText] = useState('');
  const [localNotice, setLocalNotice] = useState<{ text: string; tone: 'ok' | 'warn' | 'danger' | 'info' } | null>(null);
  const [fetchedItems, setFetchedItems] = useState<DetailItemMap>({});
  const [itemsLoading, setItemsLoading] = useState(false);
  const [itemsProgress, setItemsProgress] = useState<{ done: number; total: number } | null>(null);

  const previewHostRef = useRef<HTMLDivElement | null>(null);
  const [fontsReady, setFontsReady] = useState(false);
  const [shareSupported, setShareSupported] = useState(false);

  // Load Vazirmatn font & check native Web Share API support once
  useEffect(() => {
    void ensureVazirmatnFonts().then(() => setFontsReady(true));
    const probe = new File([new Uint8Array([0])], 'probe.png', { type: 'image/png' });
    setShareSupported(canNativeShareFiles([probe]));
  }, []);

  // Load store brand metadata from /invoices/options and /settings (catching 403 for sellers)
  useEffect(() => {
    let cancelled = false;
    const pickFuller = (a?: string, b?: string, fallback = '') => {
      const ta = a?.trim() || '';
      const tb = b?.trim() || '';
      if (ta && tb) return ta.length >= tb.length ? ta : tb;
      return ta || tb || fallback;
    };
    const loadBrand = async () => {
      try {
        const optRes = await api<{
          storeAddress?: string;
          storePhone?: string;
          storeLogoUrl?: string;
        }>('/invoices/options');
        if (cancelled) return;
        setBrand((prev) => ({
          ...prev,
          address: pickFuller(optRes.storeAddress, prev.address, DEFAULT_STORE_BRAND.address),
          phone: optRes.storePhone?.trim() || prev.phone,
          logoUrl: optRes.storeLogoUrl?.trim() || prev.logoUrl,
        }));
      } catch {
        /* ignore */
      }
      try {
        const setRes = await api<{
          data?: {
            store?: {
              profile?: { name?: string; instagram?: string; phone?: string; address?: string; logoUrl?: string };
            };
          };
        }>('/settings');
        if (cancelled) return;
        const profile = setRes.data?.store?.profile;
        if (profile) {
          setBrand((prev) => ({
            name: profile.name?.trim() || prev.name,
            phone: profile.phone?.trim() || prev.phone,
            address: pickFuller(profile.address, prev.address, DEFAULT_STORE_BRAND.address),
            logoUrl: profile.logoUrl?.trim() || prev.logoUrl,
            instagram: profile.instagram?.trim() || prev.instagram,
          }));
        }
      } catch {
        /* seller role has no access to /settings — fallback brand already populated */
      }
    };
    void loadBrand();
    return () => {
      cancelled = true;
    };
  }, []);

  // Preload store logo image whenever brand.logoUrl changes
  useEffect(() => {
    let cancelled = false;
    let loaded: HTMLImageElement | null = null;
    if (!brand.logoUrl) {
      setLogoImage(null);
      return;
    }
    void loadBrandLogo(brand.logoUrl).then((img) => {
      if (cancelled) {
        if (img) img.src = '';
        return;
      }
      loaded = img;
      setLogoImage(img);
    });
    return () => {
      cancelled = true;
      if (loaded) loaded.src = '';
    };
  }, [brand.logoUrl]);

  // Merge cached item details whenever lazily fetched
  const enrichedInvoices = useMemo(() => {
    if (!Object.keys(fetchedItems).length) return allInvoices;
    return allInvoices.map((inv) =>
      !inv.items?.length && fetchedItems[inv.id]
        ? { ...inv, items: fetchedItems[inv.id], itemCount: fetchedItems[inv.id].length }
        : inv,
    );
  }, [allInvoices, fetchedItems]);

  const baseFilteredInvoices = useMemo(
    () => filterInvoicesForExport(enrichedInvoices, { ...options, selectedIds: null }),
    [enrichedInvoices, options],
  );

  const filteredInvoices = useMemo(
    () => filterInvoicesForExport(enrichedInvoices, options),
    [enrichedInvoices, options],
  );

  const summary = useMemo(() => computeExportSummary(filteredInvoices), [filteredInvoices]);

  const pages = useMemo(
    () => paginateInvoicesForExport(filteredInvoices, options, brand),
    [filteredInvoices, options, brand],
  );

  const safePageIndex = Math.min(Math.max(0, pageIndex), Math.max(0, pages.length - 1));
  const startRowOffset = useMemo(
    () => pages.slice(0, safePageIndex).reduce((acc, chunk) => acc + chunk.length, 0),
    [pages, safePageIndex],
  );

  const issuers = useMemo(
    () =>
      Array.from(
        new Set(
          enrichedInvoices
            .map((inv) => inv.issuedBy?.name?.trim())
            .filter((name): name is string => Boolean(name)),
        ),
      ).sort((a, b) => a.localeCompare(b, 'fa')),
    [enrichedInvoices],
  );

  // Reset slide index if page count shrinks
  useEffect(() => {
    if (pageIndex >= pages.length) {
      setPageIndex(Math.max(0, pages.length - 1));
    }
  }, [pages.length, pageIndex]);

  // Lazy fetch invoice line items ONLY when visibility.showItems is toggled ON
  useEffect(() => {
    if (!options.visibility.showItems) return;
    const missing = filteredInvoices.filter(
      (inv) => !inv.items?.length && !fetchedItems[inv.id],
    );
    if (!missing.length) return;

    let cancelled = false;
    setItemsLoading(true);
    setItemsProgress({ done: 0, total: missing.length });

    const fetchedBatch: DetailItemMap = {};
    let done = 0;
    const CONCURRENCY = 5;
    let cursor = 0;

    const worker = async () => {
      while (!cancelled && cursor < missing.length) {
        const idx = cursor;
        cursor += 1;
        const inv = missing[idx];
        try {
          const res = await api<{ data: Invoice }>(`/invoices/${inv.id}`);
          const items = (res.data.items ?? []).map((it) => ({
            id: it.id,
            productName: it.productName,
            quantity: it.quantity,
            unitPrice: it.unitPrice,
            lineTotal: it.lineTotal,
          }));
          fetchedBatch[inv.id] = items;
        } catch {
          /* keep invoice even if detail fails */
        }
        done += 1;
        if (!cancelled) setItemsProgress({ done, total: missing.length });
      }
    };

    void Promise.all(Array.from({ length: Math.min(CONCURRENCY, missing.length) }, worker)).then(
      () => {
        if (cancelled) return;
        setFetchedItems((prev) => ({ ...prev, ...fetchedBatch }));
        setItemsLoading(false);
        setItemsProgress(null);
      },
    );

    return () => {
      cancelled = true;
    };
  }, [options.visibility.showItems, filteredInvoices, fetchedItems]);

  // Render live real-time preview canvas whenever options, invoices, brand, or page change
  useEffect(() => {
    const host = previewHostRef.current;
    if (!host || !fontsReady) return;
    try {
      const targetW =
        options.format === 'story'
          ? 440
          : options.format === 'square'
            ? 560
            : options.format === 'landscape'
              ? 720
              : 520;
      const [fullW] = EXPORT_FORMAT_META[options.format].dimensions;
      const previewScale = targetW / fullW;

      const canvas = renderInvoiceExportCanvas({
        invoices: pages[safePageIndex] ?? [],
        allInvoices: filteredInvoices,
        options,
        brand,
        pageIndex: safePageIndex,
        pageCount: pages.length,
        startRowOffset,
        scale: previewScale,
        logoImage,
      });
      canvas.className = 'inv-studio-canvas';
      canvas.setAttribute(
        'aria-label',
        `پیش‌نمایش زنده ${EXPORT_FORMAT_META[options.format].label} — ${EXPORT_FORMAT_META[options.format].unitLabel} ${formatPersianNumber(safePageIndex + 1)}`,
      );
      host.replaceChildren(canvas);
    } catch {
      /* headless/jsdom environments without 2d context */
    }
  }, [fontsReady, pages, safePageIndex, filteredInvoices, options, brand, startRowOffset, logoImage]);

  const patchOptions = (patch: Partial<InvoiceExportOptions>) => {
    setOptions((prev) => ({ ...prev, ...patch }));
  };

  const patchVisibility = <K extends keyof InvoiceExportVisibility>(
    key: K,
    value: InvoiceExportVisibility[K],
  ) => {
    setOptions((prev) => ({
      ...prev,
      visibility: { ...prev.visibility, [key]: value },
    }));
  };

  const applyPresetDate = (preset: Exclude<ExportDatePreset, 'custom'>) => {
    const range = datePresetRange(preset);
    setOptions((prev) => ({
      ...prev,
      preset,
      ...range,
    }));
    setPageIndex(0);
  };

  const applyShiftTime = (timeFrom: string, timeTo: string) => {
    setOptions((prev) => ({
      ...prev,
      timeFrom,
      timeTo,
    }));
    setPageIndex(0);
  };

  const applyVisibilityPreset = (presetValues: Partial<InvoiceExportVisibility>) => {
    setOptions((prev) => ({
      ...prev,
      visibility: { ...defaultExportVisibility(), ...presetValues },
    }));
    setPageIndex(0);
  };

  const loadAllFromServer = async () => {
    setLoadingAll(true);
    try {
      const data = await fetchAllPages<Invoice>('/invoices', { limit: 200, maxPages: 50 });
      setAllInvoices(data);
      onInvoicesLoaded?.(data);
      setLocalNotice({
        text: `${formatPersianNumber(data.length)} فاکتور از سرور دریافت شد.`,
        tone: 'ok',
      });
    } catch (error) {
      setLocalNotice({ text: (error as Error).message, tone: 'danger' });
    } finally {
      setLoadingAll(false);
    }
  };

  const ensureHasData = (): boolean => {
    if (!filteredInvoices.length) {
      setLocalNotice({
        text: 'هیچ فاکتوری در این بازهٔ زمانی و فیلترها وجود ندارد.',
        tone: 'warn',
      });
      return false;
    }
    return true;
  };

  const downloadImages = async (mime: 'image/png' | 'image/jpeg') => {
    if (!ensureHasData()) return;
    const ext = mime === 'image/png' ? 'png' : 'jpg';
    const key = `img-${ext}`;
    setBusyAction(key);
    setProgressText('در حال آماده‌سازی تصویر…');
    setLocalNotice(null);
    try {
      const blobs = await renderAllInvoiceImagePages({
        filteredInvoices,
        options,
        brand,
        mime,
        onProgress: (done, total) =>
          setProgressText(
            total > 1
              ? `در حال ساخت ${formatPersianNumber(done)} از ${formatPersianNumber(total)}…`
              : 'در حال ساخت تصویر باکیفیت…',
          ),
      });
      const baseName = exportFilename(options.format, ext, options).replace(/\.[^.]+$/, '');
      if (blobs.length === 1) {
        triggerBlobDownload(blobs[0], `${baseName}.${ext}`);
      } else {
        const zipBlob = await packBlobsIntoZip(blobs, baseName, ext);
        triggerBlobDownload(zipBlob, `${baseName}.zip`);
      }
      setLocalNotice({
        text:
          blobs.length === 1
            ? `فایل تصویری ${ext.toUpperCase()} آماده و دانلود شد.`
            : `${formatPersianNumber(blobs.length)} اسلاید در فایل ZIP دانلود شد.`,
        tone: 'ok',
      });
    } catch (error) {
      setLocalNotice({ text: (error as Error).message, tone: 'danger' });
    } finally {
      setBusyAction(null);
      setProgressText('');
    }
  };

  const shareToStory = async () => {
    if (!ensureHasData()) return;
    setBusyAction('share');
    setProgressText('در حال آماده‌سازی برای اشتراک‌گذاری…');
    setLocalNotice(null);
    try {
      const blobs = await renderAllInvoiceImagePages({
        filteredInvoices,
        options,
        brand,
        mime: 'image/png',
      });
      const baseName = exportFilename(options.format, 'png', options).replace(/\.png$/, '');
      const files = blobs.map(
        (blob, idx) =>
          new File([blob], blobs.length > 1 ? `${baseName}-${idx + 1}.png` : `${baseName}.png`, {
            type: 'image/png',
          }),
      );
      await shareImageFilesNatively(files, resolveExportTitleFa(options));
      setLocalNotice({ text: 'پنجرهٔ اشتراک‌گذاری سیستم باز شد.', tone: 'ok' });
    } catch (error) {
      if ((error as Error)?.name !== 'AbortError') {
        setLocalNotice({ text: (error as Error).message, tone: 'danger' });
      }
    } finally {
      setBusyAction(null);
      setProgressText('');
    }
  };

  const downloadArchivePdf = async () => {
    if (!ensureHasData()) return;
    setBusyAction('pdf');
    setProgressText('در حال ساخت صفحات PDF بایگانی…');
    setLocalNotice(null);
    try {
      const pdfBlob = await renderInvoicesAsArchivePdf({
        filteredInvoices,
        options,
        brand,
        onProgress: (done, total) =>
          setProgressText(
            total > 1
              ? `ساخت صفحهٔ ${formatPersianNumber(done)} از ${formatPersianNumber(total)}…`
              : 'در حال تولید فایل PDF…',
          ),
      });
      triggerBlobDownload(pdfBlob, exportFilename('pdf', 'pdf', options));
      setLocalNotice({
        text: 'فایل PDF بایگانی با موفقیت دانلود شد.',
        tone: 'ok',
      });
    } catch (error) {
      setLocalNotice({ text: (error as Error).message, tone: 'danger' });
    } finally {
      setBusyAction(null);
      setProgressText('');
    }
  };

  const downloadCsvArchive = () => {
    if (!ensureHasData()) return;
    const csv = buildArchiveCsv(filteredInvoices, options, brand);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    triggerBlobDownload(blob, exportFilename(options.format, 'csv', options));
    setLocalNotice({ text: 'فایل اکسل / CSV بایگانی دانلود شد.', tone: 'ok' });
  };

  const printExportPages = async () => {
    if (!ensureHasData()) return;
    const printWin = window.open('', '_blank', 'noopener,noreferrer');
    if (!printWin) {
      setLocalNotice({
        text: 'مرورگر پنجرهٔ چاپ را مسدود کرد؛ لطفاً اجازهٔ پاپ‌آپ بدهید یا ابتدا PDF را دانلود کنید.',
        tone: 'warn',
      });
      return;
    }
    setBusyAction('print');
    setProgressText('در حال آماده‌سازی برای چاپ…');
    setLocalNotice(null);
    try {
      const blobs = await renderAllInvoiceImagePages({
        filteredInvoices,
        options: { ...options, format: 'pdf', theme: options.theme === 'archive' ? 'archive' : options.theme },
        brand,
        mime: 'image/jpeg',
      });
      const urls = blobs.map((b) => URL.createObjectURL(b));
      const title = resolveExportTitleFa(options);
      printWin.document.write(`<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8" />
<title>${title}</title>
<style>
  body { margin: 0; padding: 0; background: #fff; text-align: center; }
  img { display: block; width: 100%; max-width: 190mm; margin: 0 auto; page-break-after: always; }
  img:last-child { page-break-after: auto; }
  @page { size: A4 portrait; margin: 8mm; }
</style>
</head>
<body>${urls.map((u) => `<img src="${u}" alt="" />`).join('')}</body>
</html>`);
      printWin.document.close();
      window.setTimeout(() => {
        printWin.focus();
        printWin.print();
      }, 350);
      setLocalNotice({ text: 'پنجرهٔ چاپ آماده شد.', tone: 'ok' });
    } catch (error) {
      printWin.close();
      setLocalNotice({ text: (error as Error).message, tone: 'danger' });
    } finally {
      setBusyAction(null);
      setProgressText('');
    }
  };

  const toggleSelectedId = (id: string) => {
    setOptions((prev) => {
      const currentSet = new Set(
        prev.selectedIds ?? baseFilteredInvoices.map((inv) => inv.id),
      );
      if (currentSet.has(id)) currentSet.delete(id);
      else currentSet.add(id);
      return { ...prev, selectedIds: Array.from(currentSet) };
    });
    setPageIndex(0);
  };

  const [dimW, dimH] = EXPORT_FORMAT_META[options.format].dimensions;
  const aspectRatio = `${dimW} / ${dimH}`;
  const hasCustomTime = options.timeFrom !== '00:00' || options.timeTo !== '23:59';

  return (
    <PwModalBackdrop onClose={onClose}>
      <div
        className="pw-modal inv-modal--studio"
        role="dialog"
        aria-modal="true"
        aria-label="استودیو خروجی فاکتورها"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Header */}
        <div className="pw-modal-head">
          <div className="pw-modal-head-main">
            <span className="pw-modal-head-icon">
              <PwIcon name="share" size={19} />
            </span>
            <div>
              <h3>استودیو خروجی فاکتورها (تصویر استوری و PDF بایگانی)</h3>
              <p>
                خروجی از فاکتورهای بازهٔ تاریخی و ساعتی دلخواه با کنترل کامل نمایش و مخفی‌سازی هر بخش
              </p>
            </div>
          </div>
          <PwIconButton icon="x" size="sm" label="بستن استودیو خروجی" onClick={onClose} />
        </div>

        {localNotice && (
          <div className={`inv-studio-notice is-${localNotice.tone}`} role="status">
            <PwIcon
              name={
                localNotice.tone === 'ok'
                  ? 'check-circle'
                  : localNotice.tone === 'danger' || localNotice.tone === 'warn'
                    ? 'alert'
                    : 'info'
              }
              size={15}
            />
            <span>{localNotice.text}</span>
            <button
              type="button"
              className="inv-studio-notice-x"
              aria-label="بستن پیام"
              onClick={() => setLocalNotice(null)}
            >
              <PwIcon name="x" size={12} />
            </button>
          </div>
        )}

        {/* 2-Column Studio Workspace */}
        <div className="inv-studio-layout">
          {/* RIGHT COLUMN (RTL first): Organized Studio Controls */}
          <div className="inv-studio-controls">
            {/* 1) Time & Date Range */}
            <section className="inv-studio-card">
              <div className="inv-studio-card-head">
                <div className="inv-studio-card-title">
                  <PwIcon name="calendar" size={16} />
                  <h4>۱. بازهٔ زمانی (تاریخ و ساعت)</h4>
                </div>
                <PwBadge tone={filteredInvoices.length > 0 ? 'brand' : 'neutral'}>
                  {formatPersianNumber(filteredInvoices.length)} فاکتور
                </PwBadge>
              </div>

              <div className="inv-studio-chip-row" role="group" aria-label="بازه‌های سریع تاریخی">
                {(
                  [
                    ['all', 'همه'],
                    ['today', 'امروز'],
                    ['yesterday', 'دیروز'],
                    ['last7', '۷ روز اخیر'],
                    ['last30', '۳۰ روز اخیر'],
                    ['thisMonth', 'ماه جاری'],
                  ] as Array<[Exclude<ExportDatePreset, 'custom'>, string]>
                ).map(([presetKey, label]) => (
                  <button
                    key={presetKey}
                    type="button"
                    className={`inv-studio-chip ${options.preset === presetKey ? 'is-active' : ''}`.trim()}
                    onClick={() => applyPresetDate(presetKey)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="inv-studio-date-grid">
                <label className="inv-field">
                  <span>از تاریخ (شمسی)</span>
                  <JalaliDateInput
                    className="inv-input-sm inv-date-input"
                    value={options.dateFrom}
                    onChange={(iso) => {
                      patchOptions({ dateFrom: iso, preset: 'custom' });
                      setPageIndex(0);
                    }}
                    aria-label="از تاریخ خروجی"
                    placeholder="انتخاب تاریخ شروع"
                  />
                </label>
                <label className="inv-field">
                  <span>ساعت شروع</span>
                  <input
                    type="time"
                    className="inv-input-sm inv-time-input"
                    aria-label="ساعت شروع خروجی"
                    value={options.timeFrom}
                    onChange={(event) => {
                      patchOptions({ timeFrom: event.target.value || '00:00' });
                      setPageIndex(0);
                    }}
                  />
                </label>
                <label className="inv-field">
                  <span>تا تاریخ (شمسی)</span>
                  <JalaliDateInput
                    className="inv-input-sm inv-date-input"
                    value={options.dateTo}
                    onChange={(iso) => {
                      patchOptions({ dateTo: iso, preset: 'custom' });
                      setPageIndex(0);
                    }}
                    aria-label="تا تاریخ خروجی"
                    placeholder="انتخاب تاریخ پایان"
                  />
                </label>
                <label className="inv-field">
                  <span>ساعت پایان</span>
                  <input
                    type="time"
                    className="inv-input-sm inv-time-input"
                    aria-label="ساعت پایان خروجی"
                    value={options.timeTo}
                    onChange={(event) => {
                      patchOptions({ timeTo: event.target.value || '23:59' });
                      setPageIndex(0);
                    }}
                  />
                </label>
              </div>

              {/* Quick hour shift presets */}
              <div className="inv-studio-chip-row is-sub" role="group" aria-label="بازه‌های ساعتی سریع">
                <button
                  type="button"
                  className={`inv-studio-chip is-xs ${options.timeFrom === '00:00' && options.timeTo === '23:59' ? 'is-active' : ''}`.trim()}
                  onClick={() => applyShiftTime('00:00', '23:59')}
                >
                  تمام ساعت (۰۰ تا ۲۳)
                </button>
                <button
                  type="button"
                  className={`inv-studio-chip is-xs ${options.timeFrom === '08:00' && options.timeTo === '14:00' ? 'is-active' : ''}`.trim()}
                  onClick={() => applyShiftTime('08:00', '14:00')}
                >
                  شیفت صبح (۰۸–۱۴)
                </button>
                <button
                  type="button"
                  className={`inv-studio-chip is-xs ${options.timeFrom === '14:00' && options.timeTo === '21:00' ? 'is-active' : ''}`.trim()}
                  onClick={() => applyShiftTime('14:00', '21:00')}
                >
                  شیفت عصر (۱۴–۲۱)
                </button>
                <button
                  type="button"
                  className={`inv-studio-chip is-xs ${options.timeFrom === '08:00' && options.timeTo === '13:00' ? 'is-active' : ''}`.trim()}
                  onClick={() => applyShiftTime('08:00', '13:00')}
                >
                  شیفت ظهر (۰۸–۱۳)
                </button>
              </div>

              {/* Multi-day time mode toggle & Filters */}
              <div className="inv-studio-filter-row">
                <label className="inv-field">
                  <span>وضعیت پرداخت</span>
                  <select
                    className="inv-input-sm"
                    aria-label="فیلتر وضعیت پرداخت در خروجی"
                    value={options.paymentStatus}
                    onChange={(event) => {
                      patchOptions({ paymentStatus: event.target.value as ExportPaymentFilter });
                      setPageIndex(0);
                    }}
                  >
                    <option value="all">همهٔ وضعیت‌ها</option>
                    <option value="paid">فقط تسویه کامل</option>
                    <option value="partial">فقط پرداخت بخشی</option>
                    <option value="unpaid">فقط پرداخت‌نشده</option>
                    <option value="debtors">فقط بدهکاران (مانده‌دار)</option>
                  </select>
                </label>

                {issuers.length > 0 && (
                  <label className="inv-field">
                    <span>صادرکننده</span>
                    <select
                      className="inv-input-sm"
                      aria-label="فیلتر صادرکننده در خروجی"
                      value={options.issuer}
                      onChange={(event) => {
                        patchOptions({ issuer: event.target.value });
                        setPageIndex(0);
                      }}
                    >
                      <option value="">همهٔ صادرکنندگان</option>
                      {issuers.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <label className="inv-field">
                  <span>ترتیب فاکتورها</span>
                  <select
                    className="inv-input-sm"
                    aria-label="مرتب‌سازی فاکتورهای خروجی"
                    value={options.sortOrder}
                    onChange={(event) => {
                      patchOptions({ sortOrder: event.target.value as ExportSortOrder });
                      setPageIndex(0);
                    }}
                  >
                    <option value="newest">جدیدترین اول</option>
                    <option value="oldest">قدیمی‌ترین اول</option>
                    <option value="highest">بیشترین مبلغ</option>
                    <option value="lowest">کمترین مبلغ</option>
                  </select>
                </label>
              </div>

              <div className="inv-studio-toggles-inline">
                {(options.dateFrom !== options.dateTo || !options.dateFrom || !options.dateTo) && hasCustomTime && (
                  <label className="inv-studio-mini-check">
                    <input
                      type="checkbox"
                      checked={options.applyTimeDaily}
                      onChange={(event) => patchOptions({ applyTimeDaily: event.target.checked })}
                    />
                    <span>اعمال بازهٔ ساعتی «هر روز» در طول این بازهٔ تاریخی</span>
                  </label>
                )}
                <label className="inv-studio-mini-check">
                  <input
                    type="checkbox"
                    checked={options.includeVoided}
                    onChange={(event) => {
                      patchOptions({ includeVoided: event.target.checked });
                      setPageIndex(0);
                    }}
                  />
                  <span>شامل فاکتورهای باطل‌شده</span>
                </label>
              </div>

              {/* Optional manual invoice picker + Full server sync */}
              <div className="inv-studio-subactions">
                <button
                  type="button"
                  className={`inv-studio-link-btn ${showInvoicePicker ? 'is-active' : ''}`.trim()}
                  onClick={() => setShowInvoicePicker((v) => !v)}
                >
                  <PwIcon name="check-circle" size={14} />
                  <span>
                    {options.selectedIds
                      ? `انتخاب دستی (${formatPersianNumber(options.selectedIds.length)} از ${formatPersianNumber(baseFilteredInvoices.length)})`
                      : 'انتخاب دستی تک‌تک فاکتورها'}
                  </span>
                </button>

                {hasMoreOnServer && (
                  <button
                    type="button"
                    className="inv-studio-link-btn"
                    disabled={loadingAll}
                    onClick={() => void loadAllFromServer()}
                  >
                    <PwIcon name="refresh" size={14} />
                    <span>{loadingAll ? 'در حال دریافت…' : 'بارگذاری کل فاکتورهای سرور'}</span>
                  </button>
                )}
              </div>

              {showInvoicePicker && (
                <div className="inv-studio-picker">
                  <div className="inv-studio-picker-head">
                    <span>تیک هر فاکتور را برای درج در خروجی بزنید:</span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="inv-studio-chip is-xs"
                        onClick={() =>
                          patchOptions({ selectedIds: baseFilteredInvoices.map((i) => i.id) })
                        }
                      >
                        انتخاب همه
                      </button>
                      <button
                        type="button"
                        className="inv-studio-chip is-xs"
                        onClick={() => patchOptions({ selectedIds: null })}
                      >
                        خودکار (همه)
                      </button>
                    </div>
                  </div>
                  {baseFilteredInvoices.length === 0 ? (
                    <p className="inv-studio-picker-empty">فاکتوری در این بازه یافت نشد.</p>
                  ) : (
                    <div className="inv-studio-picker-list">
                      {baseFilteredInvoices.slice(0, 120).map((inv) => {
                        const checked = options.selectedIds
                          ? options.selectedIds.includes(inv.id)
                          : true;
                        const payMethod = invoicePrimaryPaymentMethod(inv);
                        return (
                          <label key={inv.id} className="inv-studio-picker-item">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleSelectedId(inv.id)}
                            />
                            <span className="inv-studio-picker-num">
                              #{formatPersianNumber(inv.number)}
                            </span>
                            <span className="inv-studio-picker-cust">
                              {inv.customerName || 'مشتری حضوری'}
                            </span>
                            <span className="inv-studio-picker-meta">
                              {formatJalaliShortDate(inv.issuedAt)}
                              {payMethod ? ` · ${payMethod}` : ''}
                            </span>
                            <strong>{formatGroupedPersian(invoiceNetAmount(inv))}</strong>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* 2) Output Format, Visual Theme & Labels */}
            <section className="inv-studio-card">
              <div className="inv-studio-card-head">
                <div className="inv-studio-card-title">
                  <PwIcon name="image" size={16} />
                  <h4>۲. قالب خروجی و ظاهر بصری</h4>
                </div>
              </div>

              <div className="inv-studio-formats" role="radiogroup" aria-label="قالب خروجی">
                {(['story', 'square', 'landscape', 'pdf'] as ExportOutputFormat[]).map((fmt) => {
                  const meta = EXPORT_FORMAT_META[fmt];
                  const active = options.format === fmt;
                  return (
                    <button
                      key={fmt}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      className={`inv-studio-format-btn ${active ? 'is-active' : ''}`.trim()}
                      onClick={() => {
                        patchOptions({
                          format: fmt,
                          theme: fmt === 'pdf' && options.theme === 'navy' ? 'archive' : options.theme,
                        });
                        setPageIndex(0);
                      }}
                    >
                      <span className="inv-studio-format-icon">
                        <PwIcon name={meta.icon} size={16} />
                      </span>
                      <span className="inv-studio-format-text">
                        <b>{meta.label}</b>
                        <small>{meta.shortLabel}</small>
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="inv-studio-themes" role="radiogroup" aria-label="تم رنگی">
                {(['navy', 'emerald', 'light', 'archive'] as ExportTheme[]).map((themeKey) => {
                  const meta = EXPORT_THEME_META[themeKey];
                  const active = options.theme === themeKey;
                  return (
                    <button
                      key={themeKey}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      className={`inv-studio-theme-btn ${active ? 'is-active' : ''}`.trim()}
                      onClick={() => patchOptions({ theme: themeKey })}
                    >
                      <span
                        className="inv-studio-swatch"
                        style={{
                          background: `linear-gradient(135deg, ${meta.swatch[0]} 50%, ${meta.swatch[1]} 50%)`,
                        }}
                        aria-hidden="true"
                      />
                      <span>{meta.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="inv-studio-meta-grid">
                <label className="inv-field">
                  <span>عنوان دلخواه (خالی = خودکار)</span>
                  <input
                    className="inv-input-sm"
                    aria-label="عنوان دلخواه خروجی"
                    placeholder={resolveExportTitleFa({ ...options, customTitle: '' })}
                    value={options.customTitle}
                    onChange={(event) => patchOptions({ customTitle: event.target.value })}
                  />
                </label>
                <label className="inv-field">
                  <span>زیرعنوان دلخواه (خالی = بازهٔ تاریخی/ساعتی)</span>
                  <input
                    className="inv-input-sm"
                    aria-label="زیرعنوان دلخواه خروجی"
                    placeholder={formatRangeSubtitleFa({ ...options, customSubtitle: '' })}
                    value={options.customSubtitle}
                    onChange={(event) => patchOptions({ customSubtitle: event.target.value })}
                  />
                </label>
                <label className="inv-field">
                  <span>متن پاورقی (خالی = اطلاعات فروشگاه)</span>
                  <input
                    className="inv-input-sm"
                    aria-label="متن پاورقی خروجی"
                    placeholder={`${brand.name}${brand.phone ? ` · ${brand.phone}` : ''}`}
                    value={options.customFooter}
                    onChange={(event) => patchOptions({ customFooter: event.target.value })}
                  />
                </label>
                <label className="inv-field">
                  <span>تراکم ردیف‌ها در هر صفحه</span>
                  <select
                    className="inv-input-sm"
                    aria-label="تراکم نمایش فاکتورها"
                    value={options.density}
                    onChange={(event) =>
                      patchOptions({ density: event.target.value as InvoiceExportOptions['density'] })
                    }
                  >
                    <option value="compact">فشرده (تعداد بیشتر)</option>
                    <option value="normal">استاندارد (متعادل)</option>
                    <option value="comfortable">راحت (درشت‌تر برای استوری)</option>
                  </select>
                </label>
              </div>

              {options.visibility.showStoreHeader && brand.address && (
                <div className="inv-studio-addr-preview">
                  <strong>آدرس کامل فروشگاه در خروجی:</strong>
                  <span>{brand.address}</span>
                </div>
              )}
            </section>

            {/* 3) Granular Visibility Controls (نمایش / مخفی کردن هر بخش) */}
            <section className="inv-studio-card">
              <div className="inv-studio-card-head">
                <div className="inv-studio-card-title">
                  <PwIcon name="eye" size={16} />
                  <h4>۳. کنترل کامل نمایش و مخفی‌سازی بخش‌ها</h4>
                </div>
                {itemsLoading && itemsProgress && (
                  <PwBadge tone="warn">
                    دریافت اقلام {formatPersianNumber(itemsProgress.done)} از{' '}
                    {formatPersianNumber(itemsProgress.total)}
                  </PwBadge>
                )}
              </div>

              {/* Quick visibility presets */}
              <div className="inv-studio-chip-row" role="group" aria-label="الگوهای آماده نمایش و حریم خصوصی">
                {EXPORT_VISIBILITY_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className="inv-studio-chip"
                    title={preset.description}
                    onClick={() => applyVisibilityPreset(preset.values)}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              {/* Group A: Sections & KPIs */}
              <div className="inv-vis-group">
                <span className="inv-vis-group-title">بخش‌های کلی سربرگ و خلاصهٔ آمار</span>
                <div className="inv-vis-grid">
                  <label className="inv-vis-item">
                    <input
                      type="checkbox"
                      checked={options.visibility.showStoreHeader}
                      onChange={(e) => patchVisibility('showStoreHeader', e.target.checked)}
                    />
                    <span>لوگو و سربرگ فروشگاه</span>
                  </label>
                  <label className="inv-vis-item">
                    <input
                      type="checkbox"
                      checked={options.visibility.showDateRange}
                      onChange={(e) => patchVisibility('showDateRange', e.target.checked)}
                    />
                    <span>نوار بازهٔ تاریخ و ساعت</span>
                  </label>
                  <label className="inv-vis-item">
                    <input
                      type="checkbox"
                      checked={options.visibility.showSummaryKpis}
                      onChange={(e) => patchVisibility('showSummaryKpis', e.target.checked)}
                    />
                    <span>کادر خلاصهٔ آمار (بالا)</span>
                  </label>
                  <label className="inv-vis-item">
                    <input
                      type="checkbox"
                      checked={options.visibility.showRowIndex}
                      onChange={(e) => patchVisibility('showRowIndex', e.target.checked)}
                    />
                    <span>شمارهٔ ردیف</span>
                  </label>
                  <label className="inv-vis-item">
                    <input
                      type="checkbox"
                      checked={options.visibility.showPageNumber}
                      onChange={(e) => patchVisibility('showPageNumber', e.target.checked)}
                    />
                    <span>شمارهٔ صفحه / اسلاید</span>
                  </label>
                  <label className="inv-vis-item">
                    <input
                      type="checkbox"
                      checked={options.visibility.showFooter}
                      onChange={(e) => patchVisibility('showFooter', e.target.checked)}
                    />
                    <span>متن پاورقی فروشگاه</span>
                  </label>
                </div>

                {options.visibility.showSummaryKpis && (
                  <div className="inv-vis-subgrid">
                    <label className="inv-vis-item is-sm">
                      <input
                        type="checkbox"
                        checked={options.visibility.showKpiCount}
                        onChange={(e) => patchVisibility('showKpiCount', e.target.checked)}
                      />
                      <span>آمار: تعداد فاکتور</span>
                    </label>
                    <label className="inv-vis-item is-sm">
                      <input
                        type="checkbox"
                        checked={options.visibility.showKpiTotalSales}
                        onChange={(e) => patchVisibility('showKpiTotalSales', e.target.checked)}
                      />
                      <span>آمار: جمع کل فروش</span>
                    </label>
                    <label className="inv-vis-item is-sm">
                      <input
                        type="checkbox"
                        checked={options.visibility.showKpiTotalPaid}
                        onChange={(e) => patchVisibility('showKpiTotalPaid', e.target.checked)}
                      />
                      <span>آمار: مجموع دریافتی</span>
                    </label>
                    <label className="inv-vis-item is-sm">
                      <input
                        type="checkbox"
                        checked={options.visibility.showKpiTotalDebt}
                        onChange={(e) => patchVisibility('showKpiTotalDebt', e.target.checked)}
                      />
                      <span>آمار: مانده بدهی</span>
                    </label>
                    <label className="inv-vis-item is-sm">
                      <input
                        type="checkbox"
                        checked={options.visibility.showKpiAvg}
                        onChange={(e) => patchVisibility('showKpiAvg', e.target.checked)}
                      />
                      <span>آمار: میانگین فاکتور</span>
                    </label>
                  </div>
                )}
              </div>

              {/* Group B: Per-Invoice Fields */}
              <div className="inv-vis-group">
                <span className="inv-vis-group-title">فیلدهای هر فاکتور (نمایش یا مخفی‌سازی)</span>
                <div className="inv-vis-grid">
                  <label className="inv-vis-item">
                    <input
                      type="checkbox"
                      checked={options.visibility.showInvoiceNumber}
                      onChange={(e) => patchVisibility('showInvoiceNumber', e.target.checked)}
                    />
                    <span>شماره فاکتور</span>
                  </label>
                  <label className="inv-vis-item">
                    <input
                      type="checkbox"
                      checked={options.visibility.showCustomerName}
                      onChange={(e) => patchVisibility('showCustomerName', e.target.checked)}
                    />
                    <span>نام خریدار</span>
                  </label>
                  <label
                    className={`inv-vis-item is-highlight ${!options.visibility.showCustomerName ? 'is-disabled' : ''}`.trim()}
                  >
                    <input
                      type="checkbox"
                      disabled={!options.visibility.showCustomerName}
                      checked={options.visibility.maskCustomerName}
                      onChange={(e) => patchVisibility('maskCustomerName', e.target.checked)}
                    />
                    <span>مخفی‌سازی بخشی نام خریدار (علی ر…)</span>
                  </label>
                  <label className="inv-vis-item">
                    <input
                      type="checkbox"
                      checked={options.visibility.showCustomerMobile}
                      onChange={(e) => patchVisibility('showCustomerMobile', e.target.checked)}
                    />
                    <span>موبایل خریدار</span>
                  </label>
                  <label className="inv-vis-item">
                    <input
                      type="checkbox"
                      checked={options.visibility.showDate}
                      onChange={(e) => patchVisibility('showDate', e.target.checked)}
                    />
                    <span>تاریخ صدور</span>
                  </label>
                  <label className="inv-vis-item">
                    <input
                      type="checkbox"
                      checked={options.visibility.showTime}
                      onChange={(e) => patchVisibility('showTime', e.target.checked)}
                    />
                    <span>ساعت صدور</span>
                  </label>
                  <label className="inv-vis-item is-highlight">
                    <input
                      type="checkbox"
                      checked={options.visibility.showItems}
                      onChange={(e) => patchVisibility('showItems', e.target.checked)}
                    />
                    <span>ریز کالاهای هر فاکتور</span>
                  </label>
                  <label className="inv-vis-item">
                    <input
                      type="checkbox"
                      checked={options.visibility.showItemCount}
                      onChange={(e) => patchVisibility('showItemCount', e.target.checked)}
                    />
                    <span>تعداد اقلام</span>
                  </label>
                  <label className="inv-vis-item">
                    <input
                      type="checkbox"
                      checked={options.visibility.showTotal}
                      onChange={(e) => patchVisibility('showTotal', e.target.checked)}
                    />
                    <span>قیمت کل فاکتور</span>
                  </label>
                  <label className="inv-vis-item">
                    <input
                      type="checkbox"
                      checked={options.visibility.showDiscount}
                      onChange={(e) => patchVisibility('showDiscount', e.target.checked)}
                    />
                    <span>تخفیف و مرجوعی</span>
                  </label>
                  <label className="inv-vis-item">
                    <input
                      type="checkbox"
                      checked={options.visibility.showPaid}
                      onChange={(e) => patchVisibility('showPaid', e.target.checked)}
                    />
                    <span>مبلغ دریافتی</span>
                  </label>
                  <label className="inv-vis-item">
                    <input
                      type="checkbox"
                      checked={options.visibility.showDebt}
                      onChange={(e) => patchVisibility('showDebt', e.target.checked)}
                    />
                    <span>مانده بدهی</span>
                  </label>
                  <label className="inv-vis-item">
                    <input
                      type="checkbox"
                      checked={options.visibility.showPaymentStatus}
                      onChange={(e) => patchVisibility('showPaymentStatus', e.target.checked)}
                    />
                    <span>وضعیت پرداخت</span>
                  </label>
                  <label className="inv-vis-item">
                    <input
                      type="checkbox"
                      checked={options.visibility.showPaymentMethod}
                      onChange={(e) => patchVisibility('showPaymentMethod', e.target.checked)}
                    />
                    <span>روش پرداخت</span>
                  </label>
                  <label className="inv-vis-item">
                    <input
                      type="checkbox"
                      checked={options.visibility.showIssuer}
                      onChange={(e) => patchVisibility('showIssuer', e.target.checked)}
                    />
                    <span>نام صادرکننده</span>
                  </label>
                </div>
              </div>
            </section>
          </div>

          {/* LEFT COLUMN (RTL second): Live Canvas Preview + Quick Export Actions */}
          <div className="inv-studio-preview-col">
            <div className="inv-studio-preview-card">
              <div className="inv-studio-preview-head">
                <div>
                  <strong>پیش‌نمایش زنده</strong>
                  <small>
                    {EXPORT_FORMAT_META[options.format].shortLabel} ·{' '}
                    {EXPORT_THEME_META[options.theme].label}
                  </small>
                </div>
                <PwBadge tone={filteredInvoices.length > 0 ? 'ok' : 'warn'} dot>
                  {formatPersianNumber(filteredInvoices.length)} فاکتور
                </PwBadge>
              </div>

              {/* Financial quick snapshot */}
              <div className="inv-studio-mini-kpis">
                <div>
                  <small>جمع فروش</small>
                  <b>{formatGroupedPersian(summary.totalSales)}</b>
                </div>
                <div>
                  <small>دریافتی</small>
                  <b>{formatGroupedPersian(summary.totalPaid)}</b>
                </div>
                <div>
                  <small>مانده</small>
                  <b className={summary.totalDebt > 0 ? 'is-danger' : ''}>
                    {formatGroupedPersian(summary.totalDebt)}
                  </b>
                </div>
              </div>

              {/* Canvas Preview Frame */}
              <div className={`inv-studio-stage is-${options.format}`.trim()}>
                <div
                  className="inv-studio-frame"
                  style={{ aspectRatio }}
                  ref={previewHostRef}
                />
              </div>

              {/* Multi-slide / Multi-page Pager */}
              {pages.length > 1 && (
                <div className="inv-studio-pager" aria-label="ورق زدن صفحات خروجی">
                  <PwButton
                    variant="secondary"
                    size="xs"
                    disabled={safePageIndex <= 0}
                    onClick={() => setPageIndex((p) => Math.max(0, p - 1))}
                  >
                    قبلی
                  </PwButton>
                  <span>
                    {EXPORT_FORMAT_META[options.format].unitLabel}{' '}
                    <b>{formatPersianNumber(safePageIndex + 1)}</b> از{' '}
                    <b>{formatPersianNumber(pages.length)}</b>
                  </span>
                  <PwButton
                    variant="secondary"
                    size="xs"
                    disabled={safePageIndex >= pages.length - 1}
                    onClick={() => setPageIndex((p) => Math.min(pages.length - 1, p + 1))}
                  >
                    بعدی
                  </PwButton>
                </div>
              )}

              {progressText && <div className="inv-studio-progress">{progressText}</div>}

              {/* Export Buttons Panel */}
              <div className="inv-studio-actions-stack">
                {shareSupported && (
                  <PwButton
                    variant="primary"
                    size="md"
                    icon="share"
                    disabled={Boolean(busyAction) || filteredInvoices.length === 0}
                    onClick={() => void shareToStory()}
                  >
                    اشتراک‌گذاری مستقیم در استوری / شبکه‌ها
                  </PwButton>
                )}

                <div className="inv-studio-action-grid">
                  <PwButton
                    variant={shareSupported ? 'secondary' : 'primary'}
                    size="md"
                    icon="download"
                    disabled={Boolean(busyAction) || filteredInvoices.length === 0}
                    onClick={() => void downloadImages('image/png')}
                  >
                    {busyAction === 'img-png'
                      ? 'در حال ساخت…'
                      : pages.length > 1
                        ? `دانلود PNG (${formatPersianNumber(pages.length)} اسلاید)`
                        : 'دانلود تصویر PNG'}
                  </PwButton>

                  <PwButton
                    variant="secondary"
                    size="md"
                    icon="image"
                    disabled={Boolean(busyAction) || filteredInvoices.length === 0}
                    onClick={() => void downloadImages('image/jpeg')}
                  >
                    {busyAction === 'img-jpg'
                      ? 'در حال ساخت…'
                      : pages.length > 1
                        ? `دانلود JPG (${formatPersianNumber(pages.length)} اسلاید)`
                        : 'دانلود تصویر JPG'}
                  </PwButton>
                </div>

                <PwButton
                  variant="accent"
                  size="md"
                  icon="file-text"
                  disabled={Boolean(busyAction) || filteredInvoices.length === 0}
                  onClick={() => void downloadArchivePdf()}
                >
                  {busyAction === 'pdf' ? 'در حال ساخت PDF…' : 'دانلود PDF بایگانی (A4)'}
                </PwButton>

                <div className="inv-studio-action-grid">
                  <PwButton
                    variant="ghost"
                    size="sm"
                    icon="printer"
                    disabled={Boolean(busyAction) || filteredInvoices.length === 0}
                    onClick={() => void printExportPages()}
                  >
                    چاپ مستقیم
                  </PwButton>
                  <PwButton
                    variant="ghost"
                    size="sm"
                    icon="receipt"
                    disabled={Boolean(busyAction) || filteredInvoices.length === 0}
                    onClick={() => {
                      const target = filteredInvoices[0];
                      if (!target) return;
                      setThermalInvoice({
                        id: target.id,
                        number: target.number,
                        issuedAt: target.issuedAt,
                        customerName: target.customerName,
                        customerMobile: target.customerMobile,
                        storeName: brand.name,
                        storePhone: target.storePhone || brand.phone,
                        storeAddress: target.storeAddress || brand.address,
                        subtotal: target.subtotal,
                        discount: target.discount,
                        discountPercent: target.discountPercent,
                        total: target.total,
                        paidAmount: target.paidAmount,
                        returnedTotal: target.returnedTotal,
                        items: target.items?.map((item) => ({
                          productName: item.productName,
                          quantity: item.quantity,
                          unitPrice: item.unitPrice,
                          lineTotal: item.lineTotal,
                        })),
                        payments: target.payments,
                      });
                    }}
                  >
                    چاپ حرارتی ۸۰mm
                  </PwButton>
                  <PwButton
                    variant="ghost"
                    size="sm"
                    icon="download"
                    disabled={Boolean(busyAction) || filteredInvoices.length === 0}
                    onClick={downloadCsvArchive}
                  >
                    خروجی اکسل / CSV
                  </PwButton>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="pw-modal-foot">
          <span className="inv-studio-foot-hint">
            {EXPORT_FORMAT_META[options.format].description}
          </span>
          <div className="pw-modal-foot-actions">
            <PwButton variant="secondary" size="sm" onClick={onClose}>
              بستن
            </PwButton>
          </div>
        </div>
      </div>
      {thermalInvoice && (
        <ThermalReceiptModal
          invoice={thermalInvoice}
          storeName={brand.name}
          onClose={() => setThermalInvoice(null)}
        />
      )}
    </PwModalBackdrop>
  );
}
