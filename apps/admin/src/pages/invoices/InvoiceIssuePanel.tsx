import { useEffect, useMemo, useState } from 'react';
import type { KeyboardEvent, RefObject } from 'react';
import {
  invoiceTotals,
  money,
  paymentTotal as sumPayments,
  persianNumber,
  remainingDebt as debtLeft,
  type PaymentRow,
} from '../../lib/invoice-math';
import { formatPersianNumber, productMatchesSearch, tokenizeSearchQuery } from '@salimvand/shared';
import { api } from '../../lib/api';
import { FaNumberInput } from '../../components/FaNumberInput';
import {
  PwBadge,
  PwButton,
  PwIcon,
  PwIconButton,
} from '../../components/products-ui';
import {
  formatCustomerMobileFa,
  normalizeIranMobileInput,
  type CheckDraft,
  type CustomerOption,
  type DraftLine,
  type StockOption,
} from './InvoiceShared';
import { InvoicePaymentBox } from './InvoiceShared';

export type InvoiceIssuePanelProps = {
  search: string;
  onSearchChange: (next: string) => void;
  searchRef: RefObject<HTMLInputElement>;
  options: StockOption[];
  lines: DraftLine[];
  onAddLine: (item: StockOption, qty?: number) => void;
  onSearchEnterMiss: (hasCandidates: boolean) => void;
  onPatchLine: (id: string, patch: Partial<DraftLine>) => void;
  onRemoveLine: (id: string) => void;
  onResetForm: () => void;

  pickedCustomer: CustomerOption | null;
  onPickCustomer: (customer: CustomerOption) => void;
  onClearPickedCustomer: () => void;
  customerQuery: string;
  onCustomerQueryChange: (next: string) => void;
  customers: CustomerOption[];
  noCustomerMatch: boolean;
  customerName: string;
  onCustomerNameChange: (next: string) => void;
  mobile: string;
  onMobileChange: (next: string) => void;
  customerAddress: string;
  onCustomerAddressChange: (next: string) => void;
  customerBusy: boolean;
  onRegisterCustomer: () => Promise<void>;

  storeAddress: string;
  storePhone: string;

  discount: string;
  onDiscountChange: (next: string) => void;
  discountPercent: number;
  discountValue: number;
  subtotal: number;
  total: number;
  payments: PaymentRow[];
  onPaymentsChange: (updater: (current: PaymentRow[]) => PaymentRow[]) => void;
  checksDraft: CheckDraft[];
  onChecksDraftChange: (updater: (current: CheckDraft[]) => CheckDraft[]) => void;
  scanning: boolean;
  onToggleScanning: () => void;
  onScannedCode: (code: string) => void;
  issuingBusy: boolean;
  onSubmitInvoice: () => Promise<void>;
};

export function InvoiceIssuePanel({
  search,
  onSearchChange,
  searchRef,
  options,
  lines,
  onAddLine,
  onSearchEnterMiss,
  onPatchLine,
  onRemoveLine,
  onResetForm,
  pickedCustomer,
  onPickCustomer,
  onClearPickedCustomer,
  customerQuery,
  onCustomerQueryChange,
  customers,
  noCustomerMatch,
  customerName,
  onCustomerNameChange,
  mobile,
  onMobileChange,
  customerAddress,
  onCustomerAddressChange,
  customerBusy,
  onRegisterCustomer,
  storeAddress,
  storePhone,
  discount,
  onDiscountChange,
  discountPercent,
  discountValue,
  subtotal,
  total,
  payments,
  onPaymentsChange,
  checksDraft,
  onChecksDraftChange,
  scanning,
  onToggleScanning,
  onScannedCode,
  issuingBusy,
  onSubmitInvoice,
}: InvoiceIssuePanelProps) {
  const candidates = useMemo(() => {
    // Order-independent token search over the picker rows, so «سقف سمند
    // دستگیره» picks the same candidate as the natural product name order.
    const tokens = tokenizeSearchQuery(search);
    return options
      .filter(
        (item) =>
          item.quantity > 0 &&
          !lines.some((line) => line.item.id === item.id) &&
          productMatchesSearch(tokens, {
            name: item.product.name,
            code: item.product.code,
            barcodes: [item.barcode],
            brandNames: [item.brand?.name],
          }),
      )
      .slice(0, 12);
  }, [options, search, lines]);

  const candidateGroups = useMemo(() => {
    const groups: Array<{ key: string; name: string; code: string; brands: StockOption[] }> = [];
    for (const option of candidates) {
      const key = `${option.product.code}::${option.product.name}`;
      const group = groups.find((entry) => entry.key === key);
      if (group) group.brands.push(option);
      else
        groups.push({
          key,
          name: option.product.name,
          code: option.product.code,
          brands: [option],
        });
    }
    return groups;
  }, [candidates]);

  const paymentTotal = sumPayments(payments);
  const remainingDebt = debtLeft(total, payments);

  const lineTotal = (line: DraftLine) =>
    invoiceTotals([{ salePrice: line.price, quantity: line.quantity, lineDiscount: 0 }], 0).total;

  // A barcode gun types the code and then sends Enter: resolve it without a click.
  const onSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const exact = options.find((item) => item.barcode === search.trim());
    if (exact) return onAddLine(exact, 1);
    if (candidates.length === 1) return onAddLine(candidates[0], 1);
    if (!search.trim()) return;
    onSearchEnterMiss(candidates.length > 0);
  };

  return (
    <div className="inv-issue-shell">
      {/* 1) Customer & Store Details Card */}
      <section className="inv-card" aria-label="مشخصات مشتری و فروشگاه">
        <div className="inv-card-head">
          <div className="inv-card-head-title">
            <span className="inv-card-head-icon">
              <PwIcon name="user" size={16} />
            </span>
            <div className="inv-card-head-text">
              <h2>مشخصات مشتری و تحویل</h2>
              <small>انتخاب از پرونده‌های قبلی، ثبت سریع مشتری جدید یا صدور حضوری</small>
            </div>
          </div>
          <div className="inv-store-chips">
            {storeAddress && (
              <PwBadge tone="neutral" icon="store" title="آدرس ثبت‌شدهٔ فروشگاه (خودکار روی فاکتور)">
                {storeAddress}
              </PwBadge>
            )}
            {storePhone && (
              <PwBadge tone="neutral" icon="phone">
                <span dir="ltr">{storePhone}</span>
              </PwBadge>
            )}
          </div>
        </div>

        <div className="inv-cust-body">
          {pickedCustomer ? (
            <div className="inv-cust-picked">
              <div className="inv-cust-picked-main">
                <span className="inv-cust-avatar" aria-hidden="true">
                  {pickedCustomer.name.slice(0, 2)}
                </span>
                <div className="inv-cust-picked-info">
                  <span className="inv-cust-picked-name">{pickedCustomer.name}</span>
                  <div className="inv-cust-picked-meta">
                    <span dir="ltr">{formatCustomerMobileFa(pickedCustomer.mobile)}</span>
                    {Number(pickedCustomer.debt ?? 0) > 0 ? (
                      <PwBadge tone="danger" dot>
                        بدهی قبلی: {money(pickedCustomer.debt ?? 0)}
                      </PwBadge>
                    ) : (
                      <PwBadge tone="ok" dot>
                        بدون بدهی قبلی
                      </PwBadge>
                    )}
                    {typeof pickedCustomer.invoiceCount === 'number' &&
                      pickedCustomer.invoiceCount > 0 && (
                        <PwBadge tone="neutral">
                          {persianNumber(pickedCustomer.invoiceCount)} فاکتور قبلی
                        </PwBadge>
                      )}
                  </div>
                </div>
              </div>
              <div className="inv-cust-picked-actions">
                <PwButton
                  variant="secondary"
                  size="sm"
                  icon="external-link"
                  onClick={() => {
                    window.location.hash = '#/customers';
                  }}
                >
                  پروندهٔ مشتری‌ها
                </PwButton>
                <PwButton
                  variant="ghost"
                  size="sm"
                  icon="x"
                  onClick={onClearPickedCustomer}
                >
                  تغییر / حذف مشتری
                </PwButton>
              </div>
              <label className="inv-field" style={{ flex: '1 1 240px' }}>
                <span>آدرس تحویل مشتری (اختیاری)</span>
                <input
                  className="pw-input"
                  aria-label="آدرس مشتری"
                  placeholder="آدرس تحویل روی همین فاکتور…"
                  autoComplete="off"
                  value={customerAddress}
                  onChange={(event) => onCustomerAddressChange(event.target.value)}
                />
              </label>
            </div>
          ) : (
            <>
              <div className="inv-cust-form">
                <label className="inv-field">
                  <span>نام مشتری</span>
                  <div className="inv-field-wrap">
                    <input
                      className="pw-input"
                      aria-label="نام مشتری"
                      placeholder="انتخاب از لیست یا تایپ نام جدید…"
                      autoComplete="off"
                      value={customerName}
                      onChange={(event) => {
                        onCustomerNameChange(event.target.value);
                        onCustomerQueryChange(event.target.value);
                      }}
                    />
                    {customerQuery.trim().length >= 2 && customers.length > 0 && (
                      <div className="inv-cust-suggest" role="listbox" aria-label="مشتریان یافت‌شده">
                        {customers.map((customer) => (
                          <button
                            type="button"
                            role="option"
                            aria-selected={false}
                            className="inv-cust-suggest-item"
                            key={customer.id}
                            onClick={() => onPickCustomer(customer)}
                          >
                            <span>
                              <b>{customer.name}</b>
                              <small>
                                <span dir="ltr">{formatCustomerMobileFa(customer.mobile)}</span>
                              </small>
                            </span>
                            <PwBadge tone={Number(customer.debt ?? 0) > 0 ? 'danger' : 'neutral'}>
                              بدهی {money(customer.debt ?? 0)}
                            </PwBadge>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </label>

                <label className="inv-field">
                  <span>شماره موبایل</span>
                  <input
                    className="pw-input"
                    aria-label="موبایل مشتری"
                    dir="ltr"
                    inputMode="numeric"
                    placeholder="09123456789"
                    autoComplete="off"
                    value={mobile}
                    onChange={(event) => {
                      const normalized = normalizeIranMobileInput(event.target.value);
                      onMobileChange(normalized);
                      onCustomerQueryChange(normalized);
                    }}
                  />
                </label>

                <label className="inv-field">
                  <span>آدرس مشتری (اختیاری)</span>
                  <input
                    className="pw-input"
                    aria-label="آدرس مشتری"
                    placeholder="آدرس تحویل یا شهر…"
                    autoComplete="off"
                    value={customerAddress}
                    onChange={(event) => onCustomerAddressChange(event.target.value)}
                  />
                </label>

                <PwButton
                  variant="accent"
                  size="md"
                  icon="user-plus"
                  disabled={customerBusy}
                  title="ساخت پروندهٔ مشتری بدون خروج از صفحهٔ صدور فاکتور"
                  onClick={() => void onRegisterCustomer()}
                >
                  {customerBusy ? 'در حال ثبت…' : 'ثبت مشتری جدید'}
                </PwButton>
              </div>

              {noCustomerMatch && (
                <p className="inv-walkin-hint">
                  <PwIcon name="info" size={15} />
                  <span>
                    مشتری جدید است؟ با دکمهٔ «ثبت مشتری جدید» همین‌جا (بدون خروج از صفحه) پرونده‌اش
                    ساخته می‌شود. اگر موبایل را وارد کنید ولی ثبت نکنید، هنگام صدور فاکتور خودکار
                    ثبت می‌شود؛ بدون موبایل، فاکتور حضوری صادر می‌شود.
                  </span>
                </p>
              )}

              {!storeAddress && !storePhone && (
                <p className="inv-walkin-hint">
                  <PwIcon name="store" size={15} />
                  <span>
                    آدرس و تماس فروشگاه از بخش «تنظیمات ← پروفایل فروشگاه» به‌صورت خودکار روی فاکتور
                    درج می‌شود.
                  </span>
                </p>
              )}
            </>
          )}
        </div>
      </section>

      {/* 2) Two-Column POS Workspace: Products & Lines | Totals & Payments */}
      <div className="inv-pos-grid">
        <div className="inv-pos-main">
          {/* Product Search & Barcode Scanner Card */}
          <section className="inv-card" aria-label="جست‌وجو و اسکن کالا">
            <div className="inv-card-head">
              <div className="inv-card-head-title">
                <span className="inv-card-head-icon">
                  <PwIcon name="barcode" size={16} />
                </span>
                <div className="inv-card-head-text">
                  <h2>جست‌وجو و افزودن کالا</h2>
                  <small>جست‌وجوی نام، کد کالا، برند یا اسکن بارکد با بارکدخوان و دوربین</small>
                </div>
              </div>
              <PwBadge tone={scanning ? 'brand' : 'ok'} dot>
                {scanning ? 'دوربین اسکنر فعال است' : 'بارکدخوان آماده'}
              </PwBadge>
            </div>

            <div className="inv-scan-bar">
              <div className="inv-scan-input">
                <PwIcon name="search" size={16} />
                <input
                  ref={searchRef}
                  aria-label="جست‌وجو یا اسکن قلم"
                  placeholder="نام قطعه، کد کالا یا بارکد را بزنید (Enter = افزودن سریع)…"
                  value={search}
                  onChange={(event) => onSearchChange(event.target.value)}
                  onKeyDown={onSearchKeyDown}
                />
                {search && (
                  <button
                    type="button"
                    className="pw-search-clear"
                    aria-label="پاک کردن جست‌وجوی کالا"
                    onClick={() => onSearchChange('')}
                  >
                    <PwIcon name="x" size={13} />
                  </button>
                )}
              </div>
              <PwButton
                variant={scanning ? 'primary' : 'secondary'}
                size="md"
                icon="camera"
                onClick={onToggleScanning}
                title="اسکن بارکد با دوربین"
              >
                {scanning ? 'بستن دوربین' : 'اسکن با دوربین'}
              </PwButton>
            </div>

            {scanning && (
              <div className="inv-scanner-host">
                <BarcodeHost onCode={onScannedCode} />
              </div>
            )}

            {search && !scanning && (
              <div className="inv-scan-results">
                {candidateGroups.length ? (
                  candidateGroups.map((group) => (
                    <div className="inv-scan-group" key={group.key}>
                      <div
                        className={`inv-scan-group-head ${group.brands.length === 1 ? 'is-pickable' : ''}`.trim()}
                        role={group.brands.length === 1 ? 'button' : undefined}
                        tabIndex={group.brands.length === 1 ? 0 : undefined}
                        title={
                          group.brands.length === 1 ? 'افزودن سریع به فاکتور' : undefined
                        }
                        onClick={
                          group.brands.length === 1 ? () => onAddLine(group.brands[0]) : undefined
                        }
                        onKeyDown={
                          group.brands.length === 1
                            ? (event) => {
                                if (event.key === 'Enter' || event.key === ' ') {
                                  event.preventDefault();
                                  onAddLine(group.brands[0]);
                                }
                              }
                            : undefined
                        }
                      >
                        <span className="inv-scan-thumb" aria-hidden="true">
                          {group.name.slice(0, 2)}
                        </span>
                        <div className="inv-scan-group-info">
                          <div className="inv-scan-group-title">
                            <b>{group.name}</b>
                            <PwBadge tone="brand">{group.code}</PwBadge>
                            <PwBadge tone="neutral">
                              {persianNumber(group.brands.length)} برند
                            </PwBadge>
                          </div>
                          {group.brands.length === 1 && (
                            <small className="inv-scan-group-sub">
                              {group.brands[0].brand?.name ?? 'بدون برند'} · قفسه{' '}
                              {group.brands[0].location?.code ?? '—'}
                              {group.brands[0].location?.name
                                ? ` (${group.brands[0].location?.name})`
                                : ''}
                            </small>
                          )}
                        </div>
                        {group.brands.length === 1 && (
                          <PwButton variant="accent" size="xs" icon="plus">
                            افزودن
                          </PwButton>
                        )}
                      </div>

                      <div className="inv-scan-brands">
                        {group.brands.map((option) => (
                          <div className="inv-scan-brand-row" key={option.id}>
                            <div>
                              <b className="inv-scan-brand-name">
                                {option.brand?.name ?? 'بدون برند'}
                              </b>
                              <span className="inv-scan-brand-loc">
                                <PwIcon name="map-pin" size={12} />
                                {option.location?.code
                                  ? `${option.location.code}${option.location.name ? ` · ${option.location.name}` : ''}`
                                  : 'بدون قفسه'}
                              </span>
                            </div>
                            <PwBadge
                              tone={
                                option.quantity <= 0
                                  ? 'danger'
                                  : option.quantity <= 5
                                    ? 'warn'
                                    : 'ok'
                              }
                            >
                              {persianNumber(option.quantity)} عدد
                            </PwBadge>
                            <span className="inv-scan-brand-price">{money(option.salePrice)}</span>
                            <PwButton
                              variant="secondary"
                              size="xs"
                              icon="plus"
                              onClick={(event) => {
                                event.stopPropagation();
                                onAddLine(option);
                              }}
                            >
                              افزودن
                            </PwButton>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="inv-scan-empty">قلم موجودی با این عبارت پیدا نشد.</p>
                )}
              </div>
            )}
          </section>

          {/* Selected Invoice Lines Card */}
          <section className="inv-card" aria-label="اقلام فاکتور">
            <div className="inv-card-head">
              <div className="inv-card-head-title">
                <span className="inv-card-head-icon">
                  <PwIcon name="basket" size={16} />
                </span>
                <div className="inv-card-head-text">
                  <h2>اقلام فاکتور</h2>
                  <small>قیمت واحد هر ردیف پیش‌فرض از انبار است و در صورت نیاز قابل تغییر است</small>
                </div>
              </div>
              <div className="inv-card-head-actions">
                <PwBadge tone={lines.length > 0 ? 'brand' : 'neutral'}>
                  {persianNumber(lines.length)} قلم
                </PwBadge>
                {lines.length > 0 && (
                  <PwButton variant="danger-ghost" size="xs" icon="trash" onClick={onResetForm}>
                    پاک کردن فرم
                  </PwButton>
                )}
              </div>
            </div>

            {lines.length > 0 ? (
              <div className="inv-lines-table">
                <div className="inv-lines-grid-head">
                  <span>محصول / قفسه</span>
                  <span className="inv-col-brand">برند</span>
                  <span>تعداد</span>
                  <span>قیمت واحد (ریال)</span>
                  <span style={{ textAlign: 'left' }}>مبلغ نهایی</span>
                  <span aria-hidden="true" />
                </div>
                {lines.map((line) => (
                  <div className="inv-line-row" key={line.item.id}>
                    <div>
                      <div className="inv-line-name">{line.item.product.name}</div>
                      <div className="inv-line-sub">
                        <code dir="ltr">{line.item.product.code}</code>
                        <span>·</span>
                        <span>قفسه {line.item.location?.code ?? '—'}</span>
                      </div>
                    </div>
                    <div className="inv-col-brand">
                      <PwBadge tone="brand">
                        {line.item.brand?.name ?? 'بدون برند'}
                      </PwBadge>
                    </div>
                    <div className="inv-line-qty">
                      <button
                        type="button"
                        aria-label={`کاهش ${line.item.product.name}`}
                        onClick={() =>
                          onPatchLine(line.item.id, {
                            quantity: Math.max(1, line.quantity - 1),
                          })
                        }
                      >
                        <PwIcon name="minus" size={13} />
                      </button>
                      <input
                        aria-label={`تعداد ${line.item.product.name}`}
                        inputMode="numeric"
                        value={persianNumber(line.quantity)}
                        onChange={(event) => {
                          const digits = normalizeIranMobileInput(event.target.value).replace(
                            /\D/g,
                            '',
                          );
                          if (!digits) return;
                          const parsed = Math.min(
                            line.item.quantity,
                            Math.max(1, Number(digits) || 1),
                          );
                          onPatchLine(line.item.id, { quantity: parsed });
                        }}
                      />
                      <button
                        type="button"
                        aria-label={`افزایش ${line.item.product.name}`}
                        disabled={line.quantity >= line.item.quantity}
                        onClick={() =>
                          onPatchLine(line.item.id, {
                            quantity: Math.min(line.item.quantity, line.quantity + 1),
                          })
                        }
                      >
                        <PwIcon name="plus" size={13} />
                      </button>
                    </div>
                    <FaNumberInput
                      className="inv-money-input inv-money-input--price"
                      aria-label={`قیمت واحد قابل ویرایش ${line.item.product.name}`}
                      title="قیمت پیش‌فرض از انبار آمده است؛ در صورت نیاز آن را تغییر دهید."
                      value={String(line.price)}
                      onChange={(plain) =>
                        onPatchLine(line.item.id, {
                          price: Math.max(0, Number(plain) || 0),
                        })
                      }
                    />
                    <div className="inv-line-total">{money(lineTotal(line))}</div>
                    <PwIconButton
                      icon="trash"
                      tone="danger"
                      size="xs"
                      label={`حذف ${line.item.product.name}`}
                      onClick={() => onRemoveLine(line.item.id)}
                    />
                  </div>
                ))}
              </div>
            ) : (
              <div className="pw-empty">
                <span className="pw-empty-icon">
                  <PwIcon name="basket" size={22} />
                </span>
                <strong>هنوز قلمی به فاکتور اضافه نشده است</strong>
                <p>بارکد قطعه را اسکن کنید یا نام کالا را در کادر بالا بنویسید و Enter بزنید.</p>
              </div>
            )}

            <div className="inv-lines-foot">
              <span className="inv-lines-foot-note">
                <PwIcon name="info" size={14} />
                <span>پس از صدور، موجودی به‌صورت خودکار و با ثبت در دفتر تراکنش‌ها کسر می‌شود.</span>
              </span>
              {lines.length > 0 && (
                <PwButton variant="ghost" size="xs" icon="refresh" onClick={onResetForm}>
                  شروع مجدد فاکتور
                </PwButton>
              )}
            </div>
          </section>
        </div>

        {/* Sticky Financial Summary & Payment Panel */}
        <aside className="inv-pos-side" aria-label="مبالغ و پرداخت فاکتور">
          <section className="inv-card inv-summary-card">
            <div className="inv-card-head">
              <div className="inv-card-head-title">
                <span className="inv-card-head-icon">
                  <PwIcon name="receipt" size={16} />
                </span>
                <div className="inv-card-head-text">
                  <h2>مبالغ و پرداخت</h2>
                  <small>خلاصهٔ فاکتور و ثبت دریافت چندروشه</small>
                </div>
              </div>
              <PwBadge tone={lines.length > 0 ? 'ok' : 'neutral'}>
                {persianNumber(lines.length)} ردیف
              </PwBadge>
            </div>

            <div className="inv-summary-body">
              <div className="inv-sum-row">
                <span>جمع اقلام ({persianNumber(lines.length)} قلم)</span>
                <b>{money(subtotal)}</b>
              </div>

              <div className="inv-discount-box">
                <div className="inv-discount-top">
                  <span>تخفیف کل فاکتور (درصد)</span>
                  <div className="inv-percent-input">
                    <FaNumberInput
                      className="inv-money-input"
                      aria-label="درصد تخفیف کل فاکتور"
                      value={discount}
                      placeholder="۰"
                      onChange={(plain) =>
                        onDiscountChange(String(Math.min(100, Math.max(0, Number(plain) || 0))))
                      }
                    />
                    <b>٪</b>
                  </div>
                </div>
                <div className="inv-discount-presets">
                  <div className="inv-preset-pills" role="group" aria-label="درصدهای تخفیف سریع">
                    {[0, 5, 10].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        className={`inv-preset-pill ${discountPercent === pct ? 'is-active' : ''}`.trim()}
                        onClick={() => onDiscountChange(pct === 0 ? '' : String(pct))}
                      >
                        {persianNumber(pct)}٪
                      </button>
                    ))}
                  </div>
                  <small className="inv-discount-val">مبلغ تخفیف: {money(discountValue)}</small>
                </div>
              </div>

              <div className="inv-grand-box">
                <span>مبلغ نهایی پس از تخفیف</span>
                <strong>{money(total)}</strong>
              </div>

              <InvoicePaymentBox
                payments={payments}
                onPaymentsChange={onPaymentsChange}
                checksDraft={checksDraft}
                onChecksDraftChange={onChecksDraftChange}
                totalDue={total}
              />

              {remainingDebt > 0 && (
                <div className="pw-notice pw-notice--warn" role="status">
                  <span className="pw-notice-body">
                    <PwIcon name="alert" size={15} />
                    <span>
                      باقی‌مانده <b>{money(remainingDebt)}</b> به‌صورت خودکار به بدهی مشتری منتقل
                      می‌شود.
                    </span>
                  </span>
                </div>
              )}

              <PwButton
                variant="primary"
                size="md"
                icon="check-circle"
                className="inv-submit-btn"
                disabled={!lines.length || issuingBusy}
                onClick={() => void onSubmitInvoice()}
              >
                {issuingBusy ? 'در حال صدور فاکتور…' : 'صدور فاکتور'}
              </PwButton>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}

// Lazy camera scanner: html5-qrcode only loads when the operator asks for it.
function BarcodeHost({ onCode }: { onCode: (code: string) => void }) {
  const [Scanner, setScanner] = useState<
    null | typeof import('../../components/BarcodeScanner').BarcodeScanner
  >(null);
  useEffect(() => {
    import('../../components/BarcodeScanner').then((module) =>
      setScanner(() => module.BarcodeScanner),
    );
  }, []);
  if (!Scanner) return <p className="inv-scan-empty">در حال آماده‌سازی دوربین…</p>;
  return <Scanner onCode={onCode} />;
}
