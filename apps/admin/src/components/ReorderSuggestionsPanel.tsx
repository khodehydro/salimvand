import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatGroupedPersian, formatPersianNumber } from '@salimvand/shared';
import { api, downloadFile } from '../lib/api';
import {
  PwBadge,
  PwButton,
  PwIcon,
  PwKpiCard,
  PwModalBackdrop,
  PwSegmented,
  PwSwitch,
} from './products-ui';
import './inventory-tools.css';

export type ReorderCoverageMode = 'standard' | 'min_only' | 'monthly';

export type ReorderItem = {
  itemId: string;
  productId: string;
  productName: string;
  productCode: string | null;
  partNumber: string | null;
  brandId: string | null;
  brandName: string;
  barcode: string;
  locationLabel: string;
  currentQty: number;
  minStock: number;
  soldLast90Days: number;
  urgency: 'out_of_stock' | 'critical' | 'low';
  suggestedQty: number;
  estimatedUnitPrice: number;
  estimatedTotalCost: number;
  supplierId: string | null;
  supplierName: string;
  supplierSource: 'assigned' | 'last_purchase' | 'brand_history' | 'unassigned';
  lastPurchasePrice: number | null;
};

export type ReorderSupplierGroup = {
  supplierId: string | null;
  supplierName: string;
  supplierPhone: string | null;
  supplierMobile: string | null;
  supplierSource: 'assigned' | 'last_purchase' | 'brand_history' | 'unassigned';
  itemCount: number;
  urgentCount: number;
  totalSuggestedQty: number;
  estimatedTotalCost: number;
  items: ReorderItem[];
};

export type ReorderData = {
  coverage: ReorderCoverageMode;
  summary: {
    totalItems: number;
    outOfStockCount: number;
    criticalCount: number;
    lowCount: number;
    totalSuggestedQty: number;
    totalEstimatedCost: number;
    supplierCount: number;
    unassignedCount: number;
  };
  groups: ReorderSupplierGroup[];
  suppliers: Array<{ id: string; name: string; phone: string | null; mobile: string | null }>;
  items: ReorderItem[];
};

export type PrefillPurchasePayload = {
  supplierId: string;
  supplierName: string;
  lines: Array<{
    inventoryItemId: string;
    label: string;
    quantity: number;
    unitPrice: string;
  }>;
};

const formatRial = (value: number) => `${formatGroupedPersian(Math.round(value || 0))} ریال`;

export function ReorderSuggestionsPanel({
  asModal = false,
  onClose,
  onCreatePurchase,
  sourceEndpoint = '/purchases/reorder-suggestions',
}: {
  asModal?: boolean;
  onClose?: () => void;
  onCreatePurchase?: (payload: PrefillPurchasePayload) => void;
  sourceEndpoint?: string;
}) {
  const [coverage, setCoverage] = useState<ReorderCoverageMode>('standard');
  const [includeNear, setIncludeNear] = useState(false);
  const [supplierFilter, setSupplierFilter] = useState('');
  const [data, setData] = useState<ReorderData | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ text: string; tone: 'ok' | 'danger' | 'info' } | null>(null);

  // Local editable overrides: itemId -> { qty, price, supplierId }
  const [edits, setEdits] = useState<Record<string, { qty?: number; price?: number; supplierId?: string }>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ coverage });
      if (supplierFilter) params.set('supplierId', supplierFilter);
      if (includeNear) params.set('includeNearReorder', 'true');
      const res = await api<{ data: ReorderData }>(`${sourceEndpoint}?${params.toString()}`);
      setData(res.data);
      setNotice((prev) => (prev?.tone === 'danger' ? null : prev));
    } catch (error) {
      setNotice({ text: (error as Error).message, tone: 'danger' });
    } finally {
      setLoading(false);
    }
  }, [sourceEndpoint, coverage, supplierFilter, includeNear]);

  useEffect(() => {
    void load();
  }, [load]);

  const effectiveGroups = useMemo(() => {
    if (!data) return [];
    const supplierMap = new Map(data.suppliers.map((s) => [s.id, s]));
    const map = new Map<string, ReorderSupplierGroup>();

    for (const item of data.items) {
      const ov = edits[item.itemId];
      const qty = ov?.qty ?? item.suggestedQty;
      const unitPrice = ov?.price ?? item.estimatedUnitPrice;
      const supId = ov?.supplierId !== undefined ? ov.supplierId || null : item.supplierId;
      const supMeta = supId ? supplierMap.get(supId) : undefined;
      const supName = supMeta?.name ?? item.supplierName;

      const patched: ReorderItem = {
        ...item,
        suggestedQty: qty,
        estimatedUnitPrice: unitPrice,
        estimatedTotalCost: qty * unitPrice,
        supplierId: supId,
        supplierName: supName,
      };

      const key = supId ?? '__unassigned__';
      const existing = map.get(key) ?? {
        supplierId: supId,
        supplierName: supName,
        supplierPhone: supMeta?.phone ?? null,
        supplierMobile: supMeta?.mobile ?? null,
        supplierSource: item.supplierSource,
        itemCount: 0,
        urgentCount: 0,
        totalSuggestedQty: 0,
        estimatedTotalCost: 0,
        items: [],
      };
      existing.itemCount += 1;
      if (item.urgency === 'out_of_stock' || item.urgency === 'critical') existing.urgentCount += 1;
      existing.totalSuggestedQty += qty;
      existing.estimatedTotalCost += qty * unitPrice;
      existing.items.push(patched);
      map.set(key, existing);
    }

    return [...map.values()];
  }, [data, edits]);

  const handleCopySupplierOrder = async (group: ReorderSupplierGroup) => {
    const lines = [
      `سلام لیست سفارش خرید از فروشگاه سلیم‌وند (${new Date().toLocaleDateString('fa-IR')})`,
      `تأمین‌کننده: ${group.supplierName}`,
      '----------------------------',
      ...group.items.map(
        (it, idx) =>
          `${formatPersianNumber(idx + 1)}. ${it.productName}${it.brandName ? ` (${it.brandName})` : ''} — تعداد: ${formatPersianNumber(it.suggestedQty)} عدد`,
      ),
      '----------------------------',
      `جمع اقلام: ${formatPersianNumber(group.itemCount)} قلم · برآورد: ${formatRial(group.estimatedTotalCost)}`,
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setNotice({ text: `متن سفارش خرید برای «${group.supplierName}» کپی شد.`, tone: 'ok' });
    } catch {
      setNotice({ text: 'کپی خودکار ممکن نشد.', tone: 'danger' });
    }
  };

  const handleCreatePurchaseForGroup = (group: ReorderSupplierGroup) => {
    if (!group.supplierId) {
      setNotice({
        text: 'ابتدا برای اقلام این بخش یک تأمین‌کننده انتخاب کنید، سپس فاکتور خرید ثبت کنید.',
        tone: 'info',
      });
      return;
    }
    if (onCreatePurchase) {
      onCreatePurchase({
        supplierId: group.supplierId,
        supplierName: group.supplierName,
        lines: group.items.map((item) => ({
          inventoryItemId: item.itemId,
          label: `${item.productName}${item.brandName ? ` — ${item.brandName}` : ''} (${item.barcode})`,
          quantity: Math.max(1, item.suggestedQty),
          unitPrice: String(Math.max(0, item.estimatedUnitPrice)),
        })),
      });
      return;
    }
    // When opened as modal from ProductsPage, jump directly to Purchases reorder tab
    window.location.hash = '#/purchases?tab=reorder';
    onClose?.();
  };

  const handleExportExcel = async (format: 'xlsx' | 'csv') => {
    try {
      const exportBase = sourceEndpoint.replace(/\/reorder-suggestions$/, '/reorder-suggestions/export');
      const params = new URLSearchParams({ format, coverage });
      if (supplierFilter) params.set('supplierId', supplierFilter);
      await downloadFile(
        `${exportBase}?${params.toString()}`,
        `salimvand-reorder-suggestions.${format}`,
      );
      setNotice({ text: `فایل پیشنهاد خرید (${format === 'xlsx' ? 'اکسل' : 'CSV'}) دانلود شد.`, tone: 'ok' });
    } catch (error) {
      setNotice({ text: (error as Error).message, tone: 'danger' });
    }
  };

  const content = (
    <div className="ro-shell">
      <div className="pw-kpis">
        <PwKpiCard
          icon="alert"
          tone={(data?.summary.outOfStockCount ?? 0) > 0 ? 'danger' : 'ok'}
          alert={(data?.summary.outOfStockCount ?? 0) > 0}
          label="ناموجود (بحرانی)"
          value={`${formatPersianNumber(data?.summary.outOfStockCount ?? 0)} کالا`}
          hint="موجودی صفر · نیازمند سفارش فوری"
        />
        <PwKpiCard
          icon="package"
          tone={(data?.summary.totalItems ?? 0) > 0 ? 'warn' : 'ok'}
          label="کل اقلام زیر نقطه سفارش"
          value={`${formatPersianNumber(data?.summary.totalItems ?? 0)} قلم`}
          hint={`جمع تعداد پیشنهادی: ${formatPersianNumber(data?.summary.totalSuggestedQty ?? 0)} عدد`}
        />
        <PwKpiCard
          icon="truck"
          tone="brand"
          label="تأمین‌کنندگان پیشنهادی"
          value={`${formatPersianNumber(data?.summary.supplierCount ?? 0)} تأمین‌کننده`}
          hint={
            (data?.summary.unassignedCount ?? 0) > 0
              ? `${formatPersianNumber(data?.summary.unassignedCount ?? 0)} قلم بدون تأمین‌کننده`
              : 'همه اقلام دارای تأمین‌کننده هستند'
          }
        />
        <PwKpiCard
          icon="cash"
          tone="neutral"
          label="برآورد مبلغ خرید"
          value={formatRial(data?.summary.totalEstimatedCost ?? 0)}
          hint="بر اساس آخرین قیمت خرید ثبت‌شده"
        />
      </div>

      <div className="ro-toolbar">
        <div className="ro-toolbar-left">
          <PwSegmented
            value={coverage}
            onChange={setCoverage}
            ariaLabel="الگوی محاسبه تعداد پیشنهادی خرید"
            size="sm"
            options={[
              { value: 'standard', label: 'استاندارد (۲× نقطه سفارش)' },
              { value: 'min_only', label: 'فقط تأمین کسری' },
              { value: 'monthly', label: 'پوشش فروش ماهانه' },
            ]}
          />
          <label className="pw-filter-select">
            <PwIcon name="truck" size={14} />
            <select
              value={supplierFilter}
              onChange={(e) => setSupplierFilter(e.target.value)}
              aria-label="فیلتر تأمین‌کننده در پیشنهاد خرید"
            >
              <option value="">همه تأمین‌کنندگان</option>
              {(data?.suppliers ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <PwSwitch
            checked={includeNear}
            onChange={() => setIncludeNear((prev) => !prev)}
            labelOn="شامل نزدیک نقطه سفارش"
            labelOff="فقط زیر نقطه سفارش"
            ariaLabel="شامل کالاهای نزدیک نقطه سفارش"
          />
        </div>
        <div className="ro-toolbar-right">
          <PwButton variant="secondary" size="sm" icon="file-spreadsheet" onClick={() => void handleExportExcel('xlsx')}>
            خروجی اکسل (.xlsx)
          </PwButton>
          <PwButton variant="ghost" size="sm" icon="download" onClick={() => void handleExportExcel('csv')}>
            CSV
          </PwButton>
          <PwButton variant="secondary" size="sm" icon="refresh" disabled={loading} onClick={() => void load()}>
            {loading ? 'بارگذاری…' : 'بروزرسانی'}
          </PwButton>
        </div>
      </div>

      {notice && (
        <div className={`notice is-${notice.tone}`} role={notice.tone === 'danger' ? 'alert' : 'status'}>
          <span className="pw-notice-body">
            <PwIcon
              name={notice.tone === 'ok' ? 'check-circle' : notice.tone === 'danger' ? 'alert' : 'info'}
              size={15}
            />
            <span>{notice.text}</span>
          </span>
        </div>
      )}

      {effectiveGroups.length === 0 ? (
        <div className="pw-panel">
          <div className="pw-empty">
            <span className="pw-empty-icon">
              <PwIcon name="check-circle" size={22} />
            </span>
            <strong className="pw-inline-icon"><PwIcon name="check-circle" size={16} /> هیچ کالایی زیر نقطه سفارش نیست</strong>
            <span>موجودی تمام اقلام فعال بالاتر از حد نصاب (نقطه سفارش) ثبت‌شده است.</span>
          </div>
        </div>
      ) : (
        <div className="ro-supplier-list">
          {effectiveGroups.map((group) => (
            <article key={group.supplierId ?? '__unassigned__'} className="ro-supplier-card">
              <div className="ro-supplier-head">
                <div className="ro-supplier-title">
                  <span className="ro-supplier-icon">
                    <PwIcon name="truck" size={17} />
                  </span>
                  <div>
                    <h3>
                      {group.supplierName}{' '}
                      <PwBadge tone={group.urgentCount > 0 ? 'danger' : 'warn'}>
                        {formatPersianNumber(group.itemCount)} قلم
                      </PwBadge>
                    </h3>
                    <small>
                      {[
                        group.supplierMobile || group.supplierPhone
                          ? `تماس: ${formatPersianNumber(group.supplierMobile || group.supplierPhone || '')}`
                          : '',
                        group.supplierSource === 'last_purchase'
                          ? 'تشخیص خودکار از آخرین فاکتور خرید'
                          : group.supplierSource === 'brand_history'
                            ? 'تشخیص خودکار از سابقه برند'
                            : group.supplierSource === 'assigned'
                              ? 'تأمین‌کننده ثبت‌شده روی کالا'
                              : 'نیازمند انتخاب تأمین‌کننده',
                        `برآورد: ${formatRial(group.estimatedTotalCost)}`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  </div>
                </div>

                <div className="ro-supplier-actions">
                  <PwButton
                    variant="secondary"
                    size="sm"
                    icon="copy"
                    onClick={() => void handleCopySupplierOrder(group)}
                  >
                    کپی متن سفارش
                  </PwButton>
                  <PwButton
                    variant="primary"
                    size="sm"
                    icon="receipt"
                    onClick={() => handleCreatePurchaseForGroup(group)}
                  >
                    ثبت فاکتور خرید از این گروه
                  </PwButton>
                </div>
              </div>

              <div className="pw-table-wrap">
                <table className="pw-table">
                  <thead>
                    <tr>
                      <th>کالا</th>
                      <th>وضعیت</th>
                      <th>موجودی / نقطه سفارش</th>
                      <th>فروش ۹۰ روز</th>
                      <th>تعداد پیشنهادی</th>
                      <th>قیمت خرید (ریال)</th>
                      <th>برآورد کل</th>
                      {!group.supplierId && <th>انتخاب تأمین‌کننده</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {group.items.map((item) => (
                      <tr key={item.itemId}>
                        <td>
                          <div className="cb-row-title">
                            <strong>{item.productName}</strong>
                            <small>
                              {[item.brandName, item.productCode || item.barcode, item.locationLabel]
                                .filter(Boolean)
                                .join(' · ')}
                            </small>
                          </div>
                        </td>
                        <td>
                          {item.urgency === 'out_of_stock' ? (
                            <PwBadge tone="danger" dot>ناموجود</PwBadge>
                          ) : item.urgency === 'critical' ? (
                            <PwBadge tone="danger">فوری</PwBadge>
                          ) : (
                            <PwBadge tone="warn">زیر نقطه سفارش</PwBadge>
                          )}
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          <b>{formatPersianNumber(item.currentQty)}</b> از{' '}
                          {formatPersianNumber(item.minStock)}
                        </td>
                        <td>{formatPersianNumber(item.soldLast90Days)} عدد</td>
                        <td>
                          <input
                            type="number"
                            min={1}
                            className="ro-inline-input"
                            aria-label={`تعداد پیشنهادی خرید ${item.productName}`}
                            value={item.suggestedQty}
                            onChange={(e) => {
                              const next = Math.max(1, Math.round(Number(e.target.value) || 1));
                              setEdits((prev) => ({
                                ...prev,
                                [item.itemId]: { ...prev[item.itemId], qty: next },
                              }));
                            }}
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            min={0}
                            className="ro-inline-input"
                            aria-label={`قیمت خرید ${item.productName}`}
                            value={item.estimatedUnitPrice}
                            onChange={(e) => {
                              const next = Math.max(0, Math.round(Number(e.target.value) || 0));
                              setEdits((prev) => ({
                                ...prev,
                                [item.itemId]: { ...prev[item.itemId], price: next },
                              }));
                            }}
                          />
                        </td>
                        <td style={{ whiteSpace: 'nowrap', fontWeight: 700 }}>
                          {formatRial(item.estimatedTotalCost)}
                        </td>
                        {!group.supplierId && (
                          <td>
                            <select
                              className="ro-inline-input"
                              style={{ width: 145 }}
                              aria-label={`تأمین‌کننده برای ${item.productName}`}
                              value=""
                              onChange={(e) => {
                                const supId = e.target.value;
                                if (!supId) return;
                                setEdits((prev) => ({
                                  ...prev,
                                  [item.itemId]: { ...prev[item.itemId], supplierId: supId },
                                }));
                              }}
                            >
                              <option value="">انتخاب…</option>
                              {(data?.suppliers ?? []).map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name}
                                </option>
                              ))}
                            </select>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );

  if (!asModal) return content;

  return (
    <PwModalBackdrop onClose={onClose ?? (() => undefined)}>
      <div
        className="pw-modal ro-modal--wide"
        role="dialog"
        aria-modal="true"
        aria-label="پیشنهاد خرید از تأمین‌کننده بر اساس نقطه سفارش"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="pw-modal-head">
          <div className="pw-modal-head-main">
            <span className="pw-modal-head-icon">
              <PwIcon name="truck" size={19} />
            </span>
            <div>
              <h2>پیشنهاد خرید از تأمین‌کننده (بر اساس نقطه سفارش)</h2>
              <p>کالاهای زیر حد نصاب گروه‌بندی‌شده بر اساس تأمین‌کننده و سرعت فروش ۹۰ روز اخیر</p>
            </div>
          </div>
          <PwButton variant="secondary" size="sm" onClick={onClose}>
            بستن
          </PwButton>
        </div>
        <div className="pw-modal-body">{content}</div>
      </div>
    </PwModalBackdrop>
  );
}
