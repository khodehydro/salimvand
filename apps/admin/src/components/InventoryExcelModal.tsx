import { useRef, useState } from 'react';
import { formatGroupedPersian, formatPersianNumber } from '@salimvand/shared';
import { api, downloadFile } from '../lib/api';
import {
  PwBadge,
  PwButton,
  PwIcon,
  PwIconButton,
  PwModalBackdrop,
  PwSegmented,
} from './products-ui';
import './inventory-tools.css';

type ExportScope = 'all' | 'filtered' | 'low';
type PreviewTab = 'export' | 'import';

type ImportDiffField = {
  field: 'salePrice' | 'purchasePrice' | 'minStock' | 'quantity' | 'supplierName' | 'notes';
  label: string;
  oldValue: string | number | null;
  newValue: string | number;
  deltaPercent?: number;
};

type ImportPreviewRow = {
  rowNumber: number;
  status: 'changed' | 'unchanged' | 'unmatched' | 'error';
  itemId?: string;
  barcode?: string;
  productName: string;
  brandName: string;
  canCreate: boolean;
  diffs: ImportDiffField[];
  errors: string[];
};

type ImportPreviewData = {
  totalRows: number;
  matchedCount: number;
  changedCount: number;
  unchangedCount: number;
  unmatchedCount: number;
  creatableCount: number;
  errorCount: number;
  salePriceChangeCount: number;
  purchasePriceChangeCount: number;
  minStockChangeCount: number;
  rows: ImportPreviewRow[];
};

async function readFileAsText(file: File): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('خواندن محتوای فایل ناموفق بود.'));
    reader.readAsText(file, 'utf-8');
  });
}

export function InventoryExcelModal({
  onClose,
  onApplied,
  currentFilterQuery,
  currentBrandId,
}: {
  onClose: () => void;
  onApplied: () => void;
  currentFilterQuery?: string;
  currentBrandId?: string;
}) {
  const [tab, setTab] = useState<PreviewTab>('export');
  const [scope, setScope] = useState<ExportScope>('all');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone: 'ok' | 'danger' | 'info' } | null>(null);

  // Import state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [fileName, setFileName] = useState('');
  const [preview, setPreview] = useState<ImportPreviewData | null>(null);
  const [updateSalePrice, setUpdateSalePrice] = useState(true);
  const [updatePurchasePrice, setUpdatePurchasePrice] = useState(true);
  const [updateMinStock, setUpdateMinStock] = useState(true);
  const [updateQuantity, setUpdateQuantity] = useState(false);
  const [createMissing, setCreateMissing] = useState(false);
  const [rowFilter, setRowFilter] = useState<'changed' | 'all' | 'unmatched'>('changed');

  const handleExport = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const query = new URLSearchParams();
      if (scope === 'low') query.set('scope', 'low');
      else if (scope === 'filtered') {
        query.set('scope', 'filtered');
        if (currentFilterQuery?.trim()) query.set('q', currentFilterQuery.trim());
        if (currentBrandId) query.set('brandId', currentBrandId);
      } else {
        query.set('scope', 'all');
      }
      await downloadFile(
        `/inventory/excel/export?${query.toString()}`,
        `salimvand-products-prices-${new Date().toISOString().slice(0, 10)}.xlsx`,
      );
      setNotice({ text: 'فایل اکسل کالاها و قیمت‌ها (.xlsx) دانلود شد.', tone: 'ok' });
    } catch (error) {
      setNotice({ text: (error as Error).message, tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadTemplate = async () => {
    setBusy(true);
    setNotice(null);
    try {
      await downloadFile('/inventory/excel/template', 'salimvand-products-template.xlsx');
      setNotice({ text: 'قالب استاندارد اکسل خالی دانلود شد.', tone: 'ok' });
    } catch (error) {
      setNotice({ text: (error as Error).message, tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };

  const handleFilePicked = async (file: File | null) => {
    if (!file) return;
    setFileName(file.name);
    setBusy(true);
    setNotice(null);
    try {
      const lower = file.name.toLowerCase();
      let body: Record<string, string>;
      if (lower.endsWith('.csv')) {
        const csvText = await readFileAsText(file);
        body = { csvText, fileName: file.name };
      } else {
        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result ?? ''));
          reader.onerror = () => reject(new Error('خواندن فایل ناموفق بود'));
          reader.readAsDataURL(file);
        });
        body = { fileBase64: base64, fileName: file.name };
      }
      const res = await api<{ data: ImportPreviewData }>('/inventory/excel/import/preview', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setPreview(res.data);
      setRowFilter(res.data.changedCount > 0 ? 'changed' : 'all');
      setNotice({
        text: `پیش‌نمایش آماده شد: ${formatPersianNumber(res.data.changedCount)} ردیف دارای تغییر از ${formatPersianNumber(res.data.totalRows)} ردیف.`,
        tone: res.data.changedCount > 0 ? 'ok' : 'info',
      });
    } catch (error) {
      setPreview(null);
      setNotice({ text: (error as Error).message, tone: 'danger' });
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleApplyImport = async () => {
    if (!preview) return;
    const applicableRows = preview.rows
      .filter((row) => row.status === 'changed' || (createMissing && row.status === 'unmatched' && row.canCreate))
      .map((row) => ({
        rowNumber: row.rowNumber,
        itemId: row.itemId,
        barcode: row.barcode,
        productName: row.productName,
        brandName: row.brandName,
        salePrice: row.status === 'changed' ? row.diffs.find((d) => d.field === 'salePrice')?.newValue as number | undefined : undefined,
        purchasePrice: row.status === 'changed' ? row.diffs.find((d) => d.field === 'purchasePrice')?.newValue as number | undefined : undefined,
        minStock: row.status === 'changed' ? row.diffs.find((d) => d.field === 'minStock')?.newValue as number | undefined : undefined,
        quantity: row.status === 'changed' ? row.diffs.find((d) => d.field === 'quantity')?.newValue as number | undefined : undefined,
      }));

    if (!applicableRows.length) {
      setNotice({ text: 'هیچ تغییری برای اعمال وجود ندارد.', tone: 'info' });
      return;
    }

    setBusy(true);
    setNotice(null);
    try {
      const res = await api<{
        data: { updatedCount: number; createdCount: number; skippedCount: number; priceChangesCount: number; errors: string[] };
      }>('/inventory/excel/import/apply', {
        method: 'POST',
        body: JSON.stringify({
          rows: applicableRows,
          updateSalePrice,
          updatePurchasePrice,
          updateMinStock,
          updateQuantity,
          createMissing,
        }),
      });
      const parts = [
        `${formatPersianNumber(res.data.updatedCount)} کالا به‌روزرسانی شد`,
        `${formatPersianNumber(res.data.priceChangesCount)} تغییر قیمت فروش ثبت شد`,
      ];
      if (res.data.createdCount > 0) {
        parts.push(`${formatPersianNumber(res.data.createdCount)} کالای جدید ایجاد شد`);
      }
      setNotice({ text: parts.join(' · '), tone: 'ok' });
      onApplied();
    } catch (error) {
      setNotice({ text: (error as Error).message, tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };

  const visiblePreviewRows = (preview?.rows ?? []).filter((row) => {
    if (rowFilter === 'changed') return row.status === 'changed' || row.status === 'error';
    if (rowFilter === 'unmatched') return row.status === 'unmatched';
    return true;
  });

  return (
    <PwModalBackdrop onClose={onClose} closeDisabled={busy}>
      <div
        className="pw-modal ie-modal--wide"
        role="dialog"
        aria-modal="true"
        aria-label="خروجی و ورودی اکسل کالاها و قیمت‌ها"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="pw-modal-head">
          <div className="pw-modal-head-main">
            <span className="pw-modal-head-icon">
              <PwIcon name="file-spreadsheet" size={19} />
            </span>
            <div>
              <h2>ورود و خروجی اکسل کالاها و قیمت‌ها</h2>
              <p>دریافت فایل اکسل RTL با قیمت‌ها و نقطه سفارش، یا بارگذاری گروهی تغییرات با پیش‌نمایش</p>
            </div>
          </div>
          <PwIconButton icon="x" label="بستن" disabled={busy} onClick={onClose} />
        </div>

        <div className="pw-modal-body">
          <PwSegmented
            value={tab}
            onChange={setTab}
            ariaLabel="بخش اکسل کالاها و قیمت‌ها"
            options={[
              { value: 'export', label: 'خروجی اکسل و قیمت‌ها', icon: 'download' },
              { value: 'import', label: 'ورود اکسل / CSV (با پیش‌نمایش)', icon: 'upload' },
            ]}
          />

          {notice && (
            <div className={`notice is-${notice.tone}`} role={notice.tone === 'danger' ? 'alert' : 'status'}>
              <span className="pw-notice-body">
                <PwIcon
                  name={notice.tone === 'ok' ? 'check-circle' : notice.tone === 'danger' ? 'alert' : 'info'}
                  size={16}
                />
                <span>{notice.text}</span>
              </span>
            </div>
          )}

          {tab === 'export' ? (
            <div className="pw-panel">
              <div className="pw-panel-head">
                <div className="pw-panel-title">
                  <span className="pw-panel-icon">
                    <PwIcon name="download" size={16} />
                  </span>
                  <div>
                    <h2>دریافت فایل اکسل (.xlsx) کالاها و قیمت‌ها</h2>
                    <p>شامل شناسه، بارکد، کد، نام، برند، تأمین‌کننده، موجودی، نقطه سفارش، قیمت خرید و قیمت فروش + برگه راهنما</p>
                  </div>
                </div>
              </div>
              <div className="pw-panel-body">
                <div className="pw-field">
                  <span>دامنهٔ خروجی</span>
                  <PwSegmented
                    value={scope}
                    onChange={setScope}
                    ariaLabel="دامنه خروجی اکسل"
                    size="sm"
                    options={[
                      { value: 'all', label: 'همه کالاهای فعال' },
                      { value: 'filtered', label: 'بر اساس فیلتر فعلی صفحه' },
                      { value: 'low', label: 'فقط کالاهای زیر نقطه سفارش' },
                    ]}
                  />
                </div>

                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <PwButton
                    variant="primary"
                    size="md"
                    icon="file-spreadsheet"
                    disabled={busy}
                    onClick={() => void handleExport()}
                  >
                    {busy ? 'در حال ساخت فایل اکسل…' : 'دانلود فایل اکسل کالاها و قیمت‌ها (.xlsx)'}
                  </PwButton>
                  <PwButton
                    variant="secondary"
                    size="md"
                    icon="download"
                    disabled={busy}
                    onClick={() => void handleDownloadTemplate()}
                  >
                    دانلود قالب خام نمونه
                  </PwButton>
                </div>
              </div>
            </div>
          ) : (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.csv"
                className="sr-only"
                aria-label="انتخاب فایل اکسل یا CSV کالاها"
                onChange={(e) => void handleFilePicked(e.target.files?.[0] ?? null)}
              />
              <div
                className="ie-dropzone"
                role="button"
                tabIndex={0}
                onClick={() => fileInputRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
                }}
              >
                <PwIcon name="upload" size={26} />
                <strong>
                  {fileName ? `فایل انتخاب‌شده: ${fileName}` : 'برای انتخاب فایل اکسل (.xlsx) یا CSV کلیک کنید'}
                </strong>
                <span>
                  حداکثر ۱۵ مگابایت · ابتدا پیش‌نمایش تغییرات نمایش داده می‌شود و هیچ تغییری بدون تأیید شما ذخیره نمی‌شود.
                </span>
              </div>

              {preview && (
                <>
                  <div className="ie-summary-strip">
                    <div className="ie-stat-pill">
                      <small>کل ردیف‌های فایل</small>
                      <strong>{formatPersianNumber(preview.totalRows)}</strong>
                    </div>
                    <div className="ie-stat-pill is-brand">
                      <small>دارای تغییر</small>
                      <strong>{formatPersianNumber(preview.changedCount)}</strong>
                    </div>
                    <div className="ie-stat-pill is-ok">
                      <small>تغییر قیمت فروش</small>
                      <strong>{formatPersianNumber(preview.salePriceChangeCount)}</strong>
                    </div>
                    <div className="ie-stat-pill is-warn">
                      <small>تغییر نقطه سفارش</small>
                      <strong>{formatPersianNumber(preview.minStockChangeCount)}</strong>
                    </div>
                    <div className="ie-stat-pill">
                      <small>یافت‌نشده (قابل ساخت)</small>
                      <strong>
                        {formatPersianNumber(preview.unmatchedCount)} ({formatPersianNumber(preview.creatableCount)})
                      </strong>
                    </div>
                    {preview.errorCount > 0 && (
                      <div className="ie-stat-pill is-danger">
                        <small>ردیف‌های خطادار</small>
                        <strong>{formatPersianNumber(preview.errorCount)}</strong>
                      </div>
                    )}
                  </div>

                  <div className="ie-toggle-grid">
                    <label className="tr-check-row">
                      <input
                        type="checkbox"
                        checked={updateSalePrice}
                        onChange={(e) => setUpdateSalePrice(e.target.checked)}
                      />
                      <span>اعمال قیمت فروش</span>
                    </label>
                    <label className="tr-check-row">
                      <input
                        type="checkbox"
                        checked={updatePurchasePrice}
                        onChange={(e) => setUpdatePurchasePrice(e.target.checked)}
                      />
                      <span>اعمال قیمت خرید</span>
                    </label>
                    <label className="tr-check-row">
                      <input
                        type="checkbox"
                        checked={updateMinStock}
                        onChange={(e) => setUpdateMinStock(e.target.checked)}
                      />
                      <span>اعمال نقطه سفارش</span>
                    </label>
                    <label className="tr-check-row">
                      <input
                        type="checkbox"
                        checked={updateQuantity}
                        onChange={(e) => setUpdateQuantity(e.target.checked)}
                      />
                      <span>اعمال موجودی انبار</span>
                    </label>
                    <label className="tr-check-row">
                      <input
                        type="checkbox"
                        checked={createMissing}
                        onChange={(e) => setCreateMissing(e.target.checked)}
                      />
                      <span>ایجاد کالاهای جدید یافت‌نشده ({formatPersianNumber(preview.creatableCount)})</span>
                    </label>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <PwSegmented
                      value={rowFilter}
                      onChange={setRowFilter}
                      ariaLabel="فیلتر ردیف‌های پیش‌نمایش اکسل"
                      size="sm"
                      options={[
                        { value: 'changed', label: `تغییرات (${formatPersianNumber(preview.changedCount)})` },
                        { value: 'all', label: `همه (${formatPersianNumber(preview.totalRows)})` },
                        { value: 'unmatched', label: `یافت‌نشده (${formatPersianNumber(preview.unmatchedCount)})` },
                      ]}
                    />
                  </div>

                  <div className="pw-table-wrap" style={{ maxHeight: 320, overflowY: 'auto' }}>
                    <table className="pw-table">
                      <thead>
                        <tr>
                          <th>ردیف</th>
                          <th>کالا</th>
                          <th>وضعیت</th>
                          <th>جزئیات تغییرات</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visiblePreviewRows.slice(0, 200).map((row) => (
                          <tr key={`${row.rowNumber}-${row.productName}`}>
                            <td>{formatPersianNumber(row.rowNumber)}</td>
                            <td>
                              <div className="cb-row-title">
                                <strong>{row.productName || '—'}</strong>
                                <small>
                                  {[row.brandName, row.barcode].filter(Boolean).join(' · ')}
                                </small>
                              </div>
                            </td>
                            <td>
                              {row.status === 'changed' && <PwBadge tone="brand">دارای تغییر</PwBadge>}
                              {row.status === 'unchanged' && <PwBadge tone="neutral">بدون تغییر</PwBadge>}
                              {row.status === 'unmatched' && <PwBadge tone="warn">یافت نشد</PwBadge>}
                              {row.status === 'error' && <PwBadge tone="danger">خطا</PwBadge>}
                            </td>
                            <td>
                              {row.errors.length > 0 ? (
                                <span style={{ color: 'var(--sv-danger)', fontSize: 12 }}>
                                  {row.errors.join('؛ ')}
                                </span>
                              ) : row.diffs.length > 0 ? (
                                <div style={{ display: 'grid', gap: 3 }}>
                                  {row.diffs.map((diff) => (
                                    <div key={diff.field} style={{ fontSize: 12 }}>
                                      <b>{diff.label}:</b>{' '}
                                      {typeof diff.oldValue === 'number'
                                        ? formatGroupedPersian(diff.oldValue)
                                        : diff.oldValue ?? '—'}{' '}
                                      <PwIcon name="arrow-left" size={13} />{' '}
                                      <strong>
                                        {typeof diff.newValue === 'number'
                                          ? formatGroupedPersian(diff.newValue)
                                          : diff.newValue}
                                      </strong>{' '}
                                      {diff.deltaPercent !== undefined && (
                                        <span className={diff.deltaPercent >= 0 ? 'ie-delta-up' : 'ie-delta-down'}>
                                          ({diff.deltaPercent > 0 ? '+' : ''}
                                          {formatPersianNumber(diff.deltaPercent)}٪)
                                        </span>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <span style={{ color: 'var(--sv-text-3)', fontSize: 12 }}>—</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </>
          )}
        </div>

        <div className="pw-modal-foot">
          {tab === 'import' && preview ? (
            <PwButton
              variant="primary"
              size="md"
              icon="check-circle"
              disabled={busy || (preview.changedCount === 0 && !(createMissing && preview.creatableCount > 0))}
              onClick={() => void handleApplyImport()}
            >
              {busy
                ? 'در حال اعمال تغییرات…'
                : `تأیید و اعمال تغییرات (${formatPersianNumber(preview.changedCount + (createMissing ? preview.creatableCount : 0))} ردیف)`}
            </PwButton>
          ) : (
            <PwButton variant="secondary" size="md" onClick={onClose}>
              بستن
            </PwButton>
          )}
          {tab === 'import' && preview && (
            <PwButton variant="secondary" size="md" disabled={busy} onClick={onClose}>
              انصراف
            </PwButton>
          )}
        </div>
      </div>
    </PwModalBackdrop>
  );
}
