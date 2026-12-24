import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatGroupedPersian, formatPersianNumber } from '@salimvand/shared';
import { api } from '../lib/api';
import { FaNumberInput } from './FaNumberInput';
import {
  formatPersianDecimal,
  formatSignedPersianRial,
  parsePersianDecimal,
  PwBadge,
  PwButton,
  PwIcon,
  PwIconButton,
  PwModalBackdrop,
  PwSegmented,
  type PwIconName,
} from './products-ui';

export type PriceOption = { id: string; name: string };

export interface BulkPricePageFilters {
  search: string;
  categoryId: string;
  brandId: string;
  lowStockOnly: boolean;
  status: string;
}

type ScopeMode = 'selected' | 'filtered' | 'custom' | 'all';
type PriceMode = 'percent' | 'fixed';
type PriceDirection = 'increase' | 'decrease';

interface RuleDraft {
  mode: PriceMode;
  direction: PriceDirection;
  value: string;
  roundTo: number;
  skipZeroPrices: boolean;
}

interface PreviewSample {
  itemId: string;
  productId: string;
  productName: string;
  productCode: string;
  brandName: string | null;
  barcode: string;
  quantity: number;
  oldSalePrice: string;
  newSalePrice: string;
  oldPurchasePrice: string;
  newPurchasePrice: string;
  saleChanged: boolean;
  purchaseChanged: boolean;
  skippedZero: boolean;
  clampedToZero: boolean;
}

interface PreviewData {
  totalMatched: number;
  affectedCount: number;
  unchangedCount: number;
  skippedZeroCount: number;
  clampedToZeroCount: number;
  avgOldSalePrice: string;
  avgNewSalePrice: string;
  avgOldPurchasePrice: string;
  avgNewPurchasePrice: string;
  samples: PreviewSample[];
}

interface ApplyResult {
  updated: number;
  unchanged: number;
  skippedZero: number;
  clampedToZero: number;
  totalMatched: number;
}

export interface BulkPriceModalProps {
  open: boolean;
  onClose: () => void;
  onApplied: (message: string) => void;
  categories: PriceOption[];
  brands: PriceOption[];
  suppliers: PriceOption[];
  selectedProductIds: string[];
  selectedItemIds: string[];
  filteredProductIds: string[];
  totalProductCount: number;
  activePageFilters?: BulkPricePageFilters;
}

const ROUND_OPTIONS = [
  { value: 0, label: 'بدون گرد کردن (دقیق)' },
  { value: 1000, label: 'گرد به ۱٬۰۰۰ ریال' },
  { value: 10000, label: 'گرد به ۱۰٬۰۰۰ ریال' },
  { value: 100000, label: 'گرد به ۱۰۰٬۰۰۰ ریال' },
];

function defaultRule(): RuleDraft {
  return {
    mode: 'percent',
    direction: 'increase',
    value: '10',
    roundTo: 1000,
    skipZeroPrices: true,
  };
}

function parseRuleNumber(draft: RuleDraft): number {
  if (draft.mode === 'fixed') {
    const digits = draft.value
      .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
      .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
      .replace(/[^0-9]/g, '');
    return digits ? Number(digits) : NaN;
  }
  const plain = parsePersianDecimal(draft.value);
  return plain ? Number(plain) : NaN;
}

function validateRuleDraft(draft: RuleDraft, label: string): string | null {
  const num = parseRuleNumber(draft);
  if (!Number.isFinite(num) || num <= 0) {
    return `مقدار تغییر برای ${label} را عددی بزرگ‌تر از صفر وارد کنید.`;
  }
  if (draft.mode === 'percent') {
    if (draft.direction === 'decrease' && num > 100) {
      return `درصد کاهش ${label} نمی‌تواند بیشتر از ۱۰۰٪ باشد.`;
    }
    if (num > 1000) {
      return `درصد تغییر ${label} نمی‌تواند بیشتر از ۱۰۰۰٪ باشد.`;
    }
  } else if (!Number.isInteger(num)) {
    return `مبلغ ثابت ${label} باید عدد صحیح به ریال باشد.`;
  }
  return null;
}

function ruleToPayload(draft: RuleDraft) {
  const num = parseRuleNumber(draft);
  return {
    mode: draft.mode,
    direction: draft.direction,
    value: num,
    roundTo: draft.roundTo,
    skipZeroPrices: draft.skipZeroPrices,
  };
}

function describeRule(draft: RuleDraft): string {
  const num = parseRuleNumber(draft);
  if (!Number.isFinite(num) || num <= 0) return '—';
  const dirWord = draft.direction === 'increase' ? 'افزایش' : 'کاهش';
  if (draft.mode === 'percent') {
    return `${dirWord} ${formatPersianDecimal(String(num))}٪`;
  }
  return `${dirWord} ${formatGroupedPersian(num)} ریال`;
}

export function BulkPriceModal({
  open,
  onClose,
  onApplied,
  categories,
  brands,
  suppliers,
  selectedProductIds,
  selectedItemIds,
  filteredProductIds,
  totalProductCount,
  activePageFilters,
}: BulkPriceModalProps) {
  const hasSelection = selectedProductIds.length > 0 || selectedItemIds.length > 0;
  const hasPageFilters = Boolean(
    activePageFilters &&
      (activePageFilters.search.trim() ||
        activePageFilters.categoryId ||
        activePageFilters.brandId ||
        activePageFilters.lowStockOnly ||
        activePageFilters.status !== 'all'),
  );

  const [scopeMode, setScopeMode] = useState<ScopeMode>('filtered');
  const [customCategoryId, setCustomCategoryId] = useState('');
  const [customBrandId, setCustomBrandId] = useState('');
  const [customSupplierId, setCustomSupplierId] = useState('');
  const [inStockOnly, setInStockOnly] = useState(false);
  const [activeOnly, setActiveOnly] = useState(true);

  const [editSale, setEditSale] = useState(true);
  const [editPurchase, setEditPurchase] = useState(false);
  const [saleRule, setSaleRule] = useState<RuleDraft>(defaultRule);
  const [purchaseRule, setPurchaseRule] = useState<RuleDraft>(defaultRule);

  const [preview, setPreview] = useState<PreviewData | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [applyBusy, setApplyBusy] = useState(false);
  const [error, setError] = useState('');
  const previewReqId = useRef(0);

  useEffect(() => {
    if (!open) return;
    setError('');
    setPreview(null);
    setActiveOnly(activePageFilters?.status !== 'hidden');
    if (hasSelection) {
      setScopeMode('selected');
    } else if (filteredProductIds.length > 0) {
      setScopeMode('filtered');
    } else {
      setScopeMode('all');
    }
  }, [open, hasSelection, filteredProductIds.length, activePageFilters?.status]);

  const closeModal = useCallback(() => {
    if (!applyBusy) onClose();
  }, [applyBusy, onClose]);

  const scopePayload = useMemo(() => {
    if (scopeMode === 'selected') {
      return {
        ...(selectedItemIds.length ? { itemIds: selectedItemIds } : {}),
        ...(selectedProductIds.length ? { productIds: selectedProductIds } : {}),
        activeOnly,
        inStockOnly,
      };
    }
    if (scopeMode === 'filtered') {
      return {
        ...(filteredProductIds.length ? { productIds: filteredProductIds } : {}),
        activeOnly,
        inStockOnly: inStockOnly || Boolean(activePageFilters?.lowStockOnly),
      };
    }
    if (scopeMode === 'custom') {
      return {
        ...(customCategoryId ? { categoryId: customCategoryId } : {}),
        ...(customBrandId ? { brandId: customBrandId } : {}),
        ...(customSupplierId ? { supplierId: customSupplierId } : {}),
        activeOnly,
        inStockOnly,
      };
    }
    return {
      activeOnly,
      inStockOnly,
    };
  }, [
    scopeMode,
    selectedItemIds,
    selectedProductIds,
    filteredProductIds,
    customCategoryId,
    customBrandId,
    customSupplierId,
    activeOnly,
    inStockOnly,
    activePageFilters?.lowStockOnly,
  ]);

  const validationError = useMemo(() => {
    if (!editSale && !editPurchase) {
      return 'حداقل یکی از گزینه‌های «قیمت فروش» یا «قیمت خرید» را فعال کنید.';
    }
    if (editSale) {
      const err = validateRuleDraft(saleRule, 'قیمت فروش');
      if (err) return err;
    }
    if (editPurchase) {
      const err = validateRuleDraft(purchaseRule, 'قیمت خرید');
      if (err) return err;
    }
    return null;
  }, [editSale, editPurchase, saleRule, purchaseRule]);

  const requestBody = useMemo(() => {
    if (validationError) return null;
    return {
      ...scopePayload,
      sale: editSale ? ruleToPayload(saleRule) : null,
      purchase: editPurchase ? ruleToPayload(purchaseRule) : null,
    };
  }, [validationError, scopePayload, editSale, saleRule, editPurchase, purchaseRule]);

  const requestBodyKey = useMemo(() => (requestBody ? JSON.stringify(requestBody) : ''), [requestBody]);

  const runPreview = useCallback(
    async (body: Record<string, unknown>) => {
      const id = ++previewReqId.current;
      setPreviewBusy(true);
      setError('');
      try {
        const res = await api<{ data: PreviewData }>('/inventory/bulk-prices/preview', {
          method: 'POST',
          body: JSON.stringify(body),
        });
        if (id === previewReqId.current) {
          setPreview(res.data);
        }
      } catch (err) {
        if (id === previewReqId.current) {
          setPreview(null);
          setError((err as Error).message);
        }
      } finally {
        if (id === previewReqId.current) {
          setPreviewBusy(false);
        }
      }
    },
    [],
  );

  // Auto-run a debounced dry-run preview whenever the rule or scope changes.
  useEffect(() => {
    if (!open || !requestBody) {
      setPreview(null);
      return;
    }
    const timer = window.setTimeout(() => {
      void runPreview(requestBody);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [open, requestBodyKey, requestBody, runPreview]);

  if (!open) return null;

  const handleApply = async () => {
    if (validationError) {
      setError(validationError);
      return;
    }
    if (!requestBody) return;
    if (preview && preview.affectedCount === 0) {
      setError('هیچ قلمی با این شرایط تغییر نمی‌کند.');
      return;
    }
    setApplyBusy(true);
    setError('');
    try {
      const res = await api<{ data: ApplyResult }>('/inventory/bulk-prices', {
        method: 'POST',
        body: JSON.stringify(requestBody),
      });
      const data = res.data;
      const summary =
        data.updated > 0
          ? `تغییر گروهی قیمت انجام شد: ${formatPersianNumber(data.updated)} قلم به‌روزرسانی شد` +
            (data.skippedZero > 0 ? ` · ${formatPersianNumber(data.skippedZero)} قلم بدون قیمت نادیده گرفته شد` : '') +
            (data.clampedToZero > 0 ? ` · ${formatPersianNumber(data.clampedToZero)} قلم به صفر ریال رسید` : '')
          : 'هیچ قلمی نیاز به تغییر قیمت نداشت.';
      onApplied(summary);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setApplyBusy(false);
    }
  };

  const updateRuleMode = (
    setter: (updater: (prev: RuleDraft) => RuleDraft) => void,
    nextMode: PriceMode,
  ) => {
    setter((prev) => ({
      ...prev,
      mode: nextMode,
      value: nextMode === 'percent' ? '10' : '100000',
      skipZeroPrices: nextMode === 'percent' ? true : false,
    }));
  };

  const renderRuleEditor = (
    title: string,
    icon: PwIconName,
    draft: RuleDraft,
    setDraft: (updater: (prev: RuleDraft) => RuleDraft) => void,
  ) => {
    const presets =
      draft.mode === 'percent'
        ? draft.direction === 'increase'
          ? [5, 10, 15, 20, 30]
          : [5, 10, 15, 20]
        : [100000, 200000, 500000, 1000000];

    return (
      <div className="bp-rule-card">
        <div className="bp-rule-head">
          <div className="bp-rule-head-title">
            <PwIcon name={icon} size={16} />
            <span>{title}</span>
          </div>
          <PwBadge
            tone={draft.direction === 'increase' ? 'ok' : 'danger'}
            icon={draft.direction === 'increase' ? 'trend-up' : 'trend-down'}
          >
            {describeRule(draft)}
          </PwBadge>
        </div>

        <div className="bp-rule-row">
          <div className="bp-field">
            <span>روش تغییر قیمت</span>
            <PwSegmented<PriceMode>
              size="sm"
              value={draft.mode}
              onChange={(nextMode) => updateRuleMode(setDraft, nextMode)}
              ariaLabel={`روش تغییر ${title}`}
              options={[
                { value: 'percent', label: 'درصدی (٪)', icon: 'percent' },
                { value: 'fixed', label: 'عددی (ریال)', icon: 'hash' },
              ]}
            />
          </div>

          <div className="bp-field">
            <span>جهت تغییر</span>
            <PwSegmented<PriceDirection>
              size="sm"
              value={draft.direction}
              onChange={(nextDir) => setDraft((prev) => ({ ...prev, direction: nextDir }))}
              ariaLabel={`جهت تغییر ${title}`}
              options={[
                { value: 'increase', label: 'افزایش (+)', icon: 'trend-up', tone: 'ok' },
                { value: 'decrease', label: 'کاهش (−)', icon: 'trend-down', tone: 'danger' },
              ]}
            />
          </div>

          <div className="bp-field">
            <span>مقدار {draft.mode === 'percent' ? 'درصد' : 'مبلغ ثابت'}</span>
            <div className="bp-amount-wrap">
              {draft.mode === 'fixed' ? (
                <FaNumberInput
                  group
                  value={draft.value}
                  onChange={(plain) => setDraft((prev) => ({ ...prev, value: plain }))}
                  placeholder="مثلاً ۲۰۰٬۰۰۰"
                  className="pw-input"
                  aria-label={`مقدار ${title}`}
                />
              ) : (
                <input
                  type="text"
                  inputMode="decimal"
                  dir="ltr"
                  value={formatPersianDecimal(draft.value)}
                  onChange={(event) => {
                    const plain = parsePersianDecimal(event.target.value);
                    setDraft((prev) => ({ ...prev, value: plain }));
                  }}
                  placeholder="مثلاً ۱۰"
                  className="pw-input"
                  aria-label={`مقدار ${title}`}
                />
              )}
              <span className="bp-amount-unit">{draft.mode === 'percent' ? '٪' : 'ریال'}</span>
            </div>
          </div>
        </div>

        <div className="bp-presets" aria-label={`مقادیر سریع ${title}`}>
          <span style={{ fontSize: 11.5, color: 'var(--sv-text-3)', fontWeight: 600 }}>
            مقادیر سریع:
          </span>
          {presets.map((preset) => (
            <button
              key={preset}
              type="button"
              className="bp-preset-btn"
              onClick={() => setDraft((prev) => ({ ...prev, value: String(preset) }))}
            >
              {draft.direction === 'increase' ? '+' : '−'}
              {draft.mode === 'percent' ? `${formatPersianNumber(preset)}٪` : formatGroupedPersian(preset)}
            </button>
          ))}
        </div>

        <div className="bp-rule-extras">
          <label className="bp-round-select">
            <span>گرد کردن قیمت نهایی:</span>
            <select
              value={draft.roundTo}
              onChange={(event) =>
                setDraft((prev) => ({ ...prev, roundTo: Number(event.target.value) }))
              }
            >
              {ROUND_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className="bp-check-label">
            <input
              type="checkbox"
              checked={draft.skipZeroPrices}
              onChange={(event) =>
                setDraft((prev) => ({ ...prev, skipZeroPrices: event.target.checked }))
              }
            />
            <span>اقلام بدون قیمت (صفر ریال) تغییر نکنند</span>
          </label>
        </div>
      </div>
    );
  };

  const avgPrimaryOld = preview
    ? Number(editSale ? preview.avgOldSalePrice : preview.avgOldPurchasePrice)
    : 0;
  const avgPrimaryNew = preview
    ? Number(editSale ? preview.avgNewSalePrice : preview.avgNewPurchasePrice)
    : 0;

  return (
    <PwModalBackdrop onClose={closeModal} closeDisabled={applyBusy}>
      <div
        className="pw-modal pw-modal--lg"
        role="dialog"
        aria-modal="true"
        aria-labelledby="bulk-price-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="pw-modal-head">
          <div className="pw-modal-head-main">
            <span className="pw-modal-head-icon">
              <PwIcon name="price-tag" size={20} />
            </span>
            <div>
              <h2 id="bulk-price-title">تغییر گروهی قیمت‌ها</h2>
              <p>
                افزایش یا کاهش گروهی قیمت فروش و خرید — درصدی (٪) یا مبلغ ثابت (ریال) با پیش‌نمایش زنده
              </p>
            </div>
          </div>
          <PwIconButton
            icon="x"
            label="بستن تغییر گروهی قیمت‌ها"
            disabled={applyBusy}
            onClick={closeModal}
          />
        </header>

        <div className="pw-modal-body">
          {error && (
            <div className="pw-notice pw-notice--danger" role="alert">
              <PwIcon name="alert" size={16} />
              <span>{error}</span>
            </div>
          )}

          {/* ── Step 1: Scope ── */}
          <section className="pw-section-card" aria-label="دامنهٔ اعمال تغییر قیمت">
            <div className="pw-section-head">
              <div className="pw-section-title">
                <span className="pw-step-num">۱</span>
                <h3>دامنهٔ اعمال تغییر قیمت</h3>
              </div>
              <PwBadge tone="neutral" icon="package">
                {formatPersianNumber(totalProductCount)} محصول در کاتالوگ
              </PwBadge>
            </div>

            <PwSegmented<ScopeMode>
              size="sm"
              value={scopeMode}
              onChange={setScopeMode}
              ariaLabel="دامنهٔ تغییر گروهی قیمت"
              options={[
                ...(hasSelection
                  ? [
                      {
                        value: 'selected' as const,
                        label: `انتخاب‌شده‌ها (${formatPersianNumber(
                          selectedItemIds.length || selectedProductIds.length,
                        )})`,
                        icon: 'check-circle' as const,
                      },
                    ]
                  : []),
                ...(filteredProductIds.length > 0
                  ? [
                      {
                        value: 'filtered' as const,
                        label: `نتایج فیلتر فعلی (${formatPersianNumber(filteredProductIds.length)})`,
                        icon: 'filter' as const,
                      },
                    ]
                  : []),
                {
                  value: 'custom' as const,
                  label: 'بر اساس دسته / برند / تأمین‌کننده',
                  icon: 'sliders' as const,
                },
                {
                  value: 'all' as const,
                  label: 'همهٔ اقلام انبار',
                  icon: 'warehouse' as const,
                },
              ]}
            />

            {scopeMode === 'custom' && (
              <div className="bp-scope-grid">
                <label className="bp-field">
                  <span>دسته‌بندی</span>
                  <select
                    className="pw-select"
                    value={customCategoryId}
                    onChange={(event) => setCustomCategoryId(event.target.value)}
                  >
                    <option value="">همهٔ دسته‌بندی‌ها</option>
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="bp-field">
                  <span>برند</span>
                  <select
                    className="pw-select"
                    value={customBrandId}
                    onChange={(event) => setCustomBrandId(event.target.value)}
                  >
                    <option value="">همهٔ برندها</option>
                    {brands.map((brand) => (
                      <option key={brand.id} value={brand.id}>
                        {brand.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="bp-field">
                  <span>تأمین‌کننده</span>
                  <select
                    className="pw-select"
                    value={customSupplierId}
                    onChange={(event) => setCustomSupplierId(event.target.value)}
                  >
                    <option value="">همهٔ تأمین‌کنندگان</option>
                    {suppliers.map((sup) => (
                      <option key={sup.id} value={sup.id}>
                        {sup.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}

            {scopeMode === 'all' && (
              <div className="pw-notice pw-notice--warn">
                <PwIcon name="alert" size={16} />
                <span>
                  حالت «همهٔ اقلام انبار» انتخاب شده است. پیش از ثبت نهایی، جدول پیش‌نمایش زیر را بررسی
                  کنید.
                </span>
              </div>
            )}

            <div className="bp-scope-options">
              <label className="bp-check-label">
                <input
                  type="checkbox"
                  checked={activeOnly}
                  onChange={(event) => setActiveOnly(event.target.checked)}
                />
                <span>فقط اقلام فعال</span>
              </label>
              <label className="bp-check-label">
                <input
                  type="checkbox"
                  checked={inStockOnly}
                  onChange={(event) => setInStockOnly(event.target.checked)}
                />
                <span>فقط اقلام دارای موجودی (موجودی بیشتر از صفر)</span>
              </label>
            </div>
          </section>

          {/* ── Step 2: Target Prices & Rules ── */}
          <section className="pw-section-card" aria-label="تنظیم نحوهٔ تغییر قیمت">
            <div className="pw-section-head">
              <div className="pw-section-title">
                <span className="pw-step-num">۲</span>
                <h3>قیمت‌های هدف و نوع تغییر</h3>
              </div>
              <small style={{ color: 'var(--sv-text-2)', fontSize: 11.5 }}>
                می‌توانید قیمت فروش، قیمت خرید یا هر دو را هم‌زمان تغییر دهید
              </small>
            </div>

            <div className="bp-target-toggles">
              <button
                type="button"
                className={`bp-target-chip ${editSale ? 'is-active' : ''}`.trim()}
                aria-pressed={editSale}
                onClick={() => {
                  if (editSale && !editPurchase) return;
                  setEditSale((prev) => !prev);
                }}
              >
                <PwIcon name={editSale ? 'check-circle' : 'price-tag'} size={16} />
                <span>قیمت فروش</span>
              </button>
              <button
                type="button"
                className={`bp-target-chip ${editPurchase ? 'is-active' : ''}`.trim()}
                aria-pressed={editPurchase}
                onClick={() => {
                  if (editPurchase && !editSale) return;
                  setEditPurchase((prev) => !prev);
                }}
              >
                <PwIcon name={editPurchase ? 'check-circle' : 'box'} size={16} />
                <span>قیمت خرید</span>
              </button>
            </div>

            {editSale && renderRuleEditor('تنظیم قیمت فروش', 'price-tag', saleRule, setSaleRule)}
            {editPurchase &&
              renderRuleEditor('تنظیم قیمت خرید', 'box', purchaseRule, setPurchaseRule)}
          </section>

          {/* ── Step 3: Live Preview ── */}
          <section className="pw-section-card" aria-label="پیش‌نمایش تغییرات">
            <div className="pw-section-head">
              <div className="pw-section-title">
                <span className="pw-step-num">۳</span>
                <h3>پیش‌نمایش قبل از اعمال</h3>
              </div>
              <PwButton
                size="sm"
                variant="secondary"
                icon="refresh"
                disabled={Boolean(validationError) || previewBusy || !requestBody}
                onClick={() => requestBody && void runPreview(requestBody)}
              >
                {previewBusy ? 'در حال محاسبه…' : 'محاسبهٔ پیش‌نمایش'}
              </PwButton>
            </div>

            {validationError ? (
              <p className="pw-notice pw-notice--warn">
                <PwIcon name="info" size={15} />
                <span>{validationError}</span>
              </p>
            ) : previewBusy && !preview ? (
              <p className="pw-notice pw-notice--info">
                <PwIcon name="refresh" size={15} />
                <span>در حال محاسبهٔ قیمت‌های جدید از روی اقلام انبار…</span>
              </p>
            ) : preview ? (
              <>
                <div className="bp-preview-kpis">
                  <div className="bp-preview-kpi">
                    <small>اقلام مشمول</small>
                    <strong>{formatPersianNumber(preview.totalMatched)} قلم</strong>
                    <em>در دامنهٔ انتخاب‌شده</em>
                  </div>
                  <div className="bp-preview-kpi">
                    <small>تغییر قیمت می‌یابند</small>
                    <strong style={{ color: preview.affectedCount > 0 ? 'var(--sv-ok)' : undefined }}>
                      {formatPersianNumber(preview.affectedCount)} قلم
                    </strong>
                    <em>قیمت جدید متفاوت با فعلی</em>
                  </div>
                  <div className="bp-preview-kpi">
                    <small>بدون تغییر / صفر</small>
                    <strong>{formatPersianNumber(preview.unchangedCount)} قلم</strong>
                    <em>
                      {preview.skippedZeroCount > 0
                        ? `${formatPersianNumber(preview.skippedZeroCount)} قلم بدون قیمت`
                        : 'بدون نیاز به ویرایش'}
                    </em>
                  </div>
                  <div className="bp-preview-kpi">
                    <small>میانگین {editSale ? 'قیمت فروش' : 'قیمت خرید'}</small>
                    <strong>{formatGroupedPersian(avgPrimaryNew)} ریال</strong>
                    <em>قبلی: {formatGroupedPersian(avgPrimaryOld)} ریال</em>
                  </div>
                </div>

                {preview.clampedToZeroCount > 0 && (
                  <div className="pw-notice pw-notice--warn">
                    <PwIcon name="alert" size={16} />
                    <span>
                      توجه: قیمت {formatPersianNumber(preview.clampedToZeroCount)} قلم پس از کاهش به
                      صفر ریال می‌رسد (قیمت منفی ثبت نمی‌شود).
                    </span>
                  </div>
                )}

                {preview.totalMatched === 0 ? (
                  <div className="pw-notice pw-notice--info">
                    <PwIcon name="info" size={15} />
                    <span>هیچ قلم انباری با این دامنه پیدا نشد.</span>
                  </div>
                ) : (
                  <div className="bp-sample-wrap">
                    <table className="bp-sample-tbl">
                      <thead>
                        <tr>
                          <th>کالا و برند</th>
                          {editSale && <th>قیمت فروش (قبل ← بعد)</th>}
                          {editPurchase && <th>قیمت خرید (قبل ← بعد)</th>}
                          <th>میزان تغییر</th>
                        </tr>
                      </thead>
                      <tbody>
                        {preview.samples.map((row) => {
                          const oldSale = Number(row.oldSalePrice);
                          const newSale = Number(row.newSalePrice);
                          const oldBuy = Number(row.oldPurchasePrice);
                          const newBuy = Number(row.newPurchasePrice);
                          const delta = editSale ? newSale - oldSale : newBuy - oldBuy;
                          const isUp = delta > 0;
                          const isDown = delta < 0;
                          return (
                            <tr key={row.itemId}>
                              <td>
                                <b>{row.productName || 'بدون نام'}</b>
                                <div style={{ color: 'var(--sv-text-3)', fontSize: 11 }}>
                                  {row.brandName ?? 'بدون برند'}
                                  {row.productCode ? ` · ${row.productCode}` : ''}
                                </div>
                              </td>
                              {editSale && (
                                <td>
                                  {row.saleChanged ? (
                                    <>
                                      <span className="bp-old-price">
                                        {formatGroupedPersian(oldSale)} ریال
                                      </span>
                                      <span
                                        className={`bp-new-price ${newSale > oldSale ? 'is-up' : newSale < oldSale ? 'is-down' : ''}`.trim()}
                                      >
                                        {formatGroupedPersian(newSale)} ریال
                                      </span>
                                    </>
                                  ) : (
                                    <span style={{ color: 'var(--sv-text-2)' }}>
                                      {formatGroupedPersian(oldSale)} ریال (بدون تغییر)
                                    </span>
                                  )}
                                </td>
                              )}
                              {editPurchase && (
                                <td>
                                  {row.purchaseChanged ? (
                                    <>
                                      <span className="bp-old-price">
                                        {formatGroupedPersian(oldBuy)} ریال
                                      </span>
                                      <span
                                        className={`bp-new-price ${newBuy > oldBuy ? 'is-up' : newBuy < oldBuy ? 'is-down' : ''}`.trim()}
                                      >
                                        {formatGroupedPersian(newBuy)} ریال
                                      </span>
                                    </>
                                  ) : (
                                    <span style={{ color: 'var(--sv-text-2)' }}>
                                      {formatGroupedPersian(oldBuy)} ریال (بدون تغییر)
                                    </span>
                                  )}
                                </td>
                              )}
                              <td>
                                {row.skippedZero ? (
                                  <PwBadge tone="neutral">قیمت صفر</PwBadge>
                                ) : (
                                  <PwBadge
                                    tone={isUp ? 'ok' : isDown ? 'danger' : 'neutral'}
                                    icon={isUp ? 'trend-up' : isDown ? 'trend-down' : undefined}
                                  >
                                    {formatSignedPersianRial(delta)}
                                  </PwBadge>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            ) : null}
          </section>
        </div>

        <footer className="pw-modal-foot">
          <span className="bp-confirm-note">
            قیمت‌های جدید بلافاصله در پنل، فروشگاه، فاکتورها و اپ اندروید اعمال و در تاریخچهٔ قیمت
            (شمسی) ثبت می‌شوند.
          </span>
          <div className="pw-modal-foot-actions">
            <PwButton variant="secondary" disabled={applyBusy} onClick={closeModal}>
              انصراف
            </PwButton>
            <PwButton
              variant="primary"
              icon="check"
              disabled={
                applyBusy ||
                previewBusy ||
                Boolean(validationError) ||
                !requestBody ||
                (preview !== null && preview.affectedCount === 0)
              }
              onClick={() => void handleApply()}
            >
              {applyBusy
                ? 'در حال ثبت تغییرات…'
                : preview && preview.affectedCount > 0
                  ? `اعمال تغییر قیمت‌ها (${formatPersianNumber(preview.affectedCount)} قلم)`
                  : 'اعمال تغییر قیمت‌ها'}
            </PwButton>
          </div>
        </footer>
      </div>
    </PwModalBackdrop>
  );
}
