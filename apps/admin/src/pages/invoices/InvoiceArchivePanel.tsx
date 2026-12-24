import { useEffect, useMemo, useRef, useState } from 'react';
import { formatGroupedPersian, formatPersianNumber } from '@salimvand/shared';
import { money, persianNumber } from '../../lib/invoice-math';
import { JalaliDateInput } from '../../components/JalaliDateInput';
import {
  PwBadge,
  PwButton,
  PwIcon,
  PwIconButton,
  PwKpiCard,
  PwSegmented,
} from '../../components/products-ui';
import {
  computeArchiveStats,
  formatCustomerMobileFa,
  invoiceNetAmount,
  invoiceRemainingDebt,
  invoiceReturnedTotal,
  jalaliDateTime,
  paymentStatusTone,
  resolveRegisteredInvoiceMobile,
  STATUS_LABELS,
  type Invoice,
  type PaymentStatusFilter,
} from './InvoiceShared';

export type InvoiceArchivePanelProps = {
  rows: Invoice[];
  filteredRows: Invoice[];
  issuers: string[];
  statusFilter: PaymentStatusFilter;
  onStatusFilterChange: (next: PaymentStatusFilter) => void;
  dateFrom: string;
  onDateFromChange: (next: string) => void;
  dateTo: string;
  onDateToChange: (next: string) => void;
  issuerFilter: string;
  onIssuerFilterChange: (next: string) => void;
  invoiceQuery: string;
  onInvoiceQueryChange: (next: string) => void;
  canCreate: boolean;
  canPay: boolean;
  canResend: boolean;
  canVoid: boolean;
  smsSendingId?: string | null;
  onClearFilters: () => void;
  onStartNewInvoice: () => void;
  onOpenExportStudio: () => void;
  onOpenViewing: (invoice: Invoice) => void;
  onDownloadPdf: (invoice: Invoice) => void;
  onPrintThermal?: (invoice: Invoice) => void;
  onOpenLink: (invoice: Invoice) => void;
  onQuickPay: (invoice: Invoice) => void;
  onResendSms: (invoice: Invoice) => void;
  onOpenSmsModal?: (invoice: Invoice) => void;
  onVoidInvoice: (invoice: Invoice) => void;
};

export function InvoiceArchivePanel({
  rows,
  filteredRows,
  issuers,
  statusFilter,
  onStatusFilterChange,
  dateFrom,
  onDateFromChange,
  dateTo,
  onDateToChange,
  issuerFilter,
  onIssuerFilterChange,
  invoiceQuery,
  onInvoiceQueryChange,
  canCreate,
  canPay,
  canResend,
  canVoid,
  smsSendingId = null,
  onClearFilters,
  onStartNewInvoice,
  onOpenExportStudio,
  onOpenViewing,
  onDownloadPdf,
  onPrintThermal,
  onOpenLink,
  onQuickPay,
  onResendSms,
  onOpenSmsModal,
  onVoidInvoice,
}: InvoiceArchivePanelProps) {
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openMenuId) return;
    const onDocClick = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setOpenMenuId(null);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [openMenuId]);

  const stats = useMemo(() => computeArchiveStats(rows), [rows]);
  const hasActiveFilters = Boolean(
    invoiceQuery.trim() || statusFilter !== 'all' || issuerFilter || dateFrom || dateTo,
  );

  const toggleDebtFilter = () => {
    if (statusFilter === 'unpaid' || statusFilter === 'partial') {
      onStatusFilterChange('all');
    } else if (stats.unpaidCount > 0 || stats.totalDebt === 0) {
      onStatusFilterChange('unpaid');
    } else {
      onStatusFilterChange('partial');
    }
  };

  return (
    <div className="inv-archive-shell">
      {/* 1) KPI Summary Strip — matches «محصولات و انبار» */}
      <div className="pw-kpis" aria-label="خلاصهٔ آمار فاکتورها">
        <PwKpiCard
          icon="receipt"
          tone="brand"
          label="کل فاکتورها"
          value={`${formatPersianNumber(stats.totalCount)} فاکتور`}
          hint={`${formatPersianNumber(stats.todayCount)} امروز · ${formatPersianNumber(stats.activeCount)} فعال`}
          active={!hasActiveFilters}
          onClick={hasActiveFilters ? onClearFilters : undefined}
        />
        <PwKpiCard
          icon="price-tag"
          tone="ok"
          label="فروش خالص"
          value={`${formatGroupedPersian(stats.netSales)} ریال`}
          hint={
            stats.activeCount > 0
              ? `میانگین: ${formatGroupedPersian(Math.round(stats.netSales / stats.activeCount))} ریال`
              : 'بدون فروش ثبت‌شده'
          }
        />
        <PwKpiCard
          icon="wallet"
          tone="neutral"
          label="مجموع دریافت‌شده"
          value={`${formatGroupedPersian(stats.totalPaid)} ریال`}
          hint={`${formatPersianNumber(stats.paidCount)} تسویه کامل · ${formatPersianNumber(stats.partialCount)} بخشی`}
        />
        <PwKpiCard
          icon="alert"
          tone={stats.totalDebt > 0 ? 'danger' : 'ok'}
          alert={stats.totalDebt > 0}
          active={statusFilter === 'unpaid' || statusFilter === 'partial'}
          label="بدهی و فاکتورهای باز"
          value={
            stats.unpaidCount > 0
              ? `${formatPersianNumber(stats.unpaidCount)} فاکتور`
              : stats.totalDebt > 0
                ? `${formatPersianNumber(stats.partialCount)} فاکتور باز`
                : 'تسویه کامل'
          }
          hint={
            statusFilter === 'unpaid' || statusFilter === 'partial'
              ? 'فیلتر بدهی فعال است (کلیک برای لغو)'
              : stats.totalDebt > 0
                ? `مانده کل: ${formatGroupedPersian(stats.totalDebt)} ریال`
                : 'هیچ فاکتور بازی وجود ندارد'
          }
          onClick={toggleDebtFilter}
        />
      </div>

      {/* 2) Unified Filter Toolbar */}
      <div className="pw-filter-bar" role="search" aria-label="فیلتر و جست‌وجوی فاکتورها">
        <div className="pw-search-row">
          <div className="pw-search">
            <PwIcon name="search" size={16} />
            <input
              aria-label="جست‌وجوی فاکتور"
              placeholder="جست‌وجوی لحظه‌ای شمارهٔ فاکتور، نام یا موبایل مشتری…"
              value={invoiceQuery}
              onChange={(event) => onInvoiceQueryChange(event.target.value)}
            />
            {invoiceQuery && (
              <button
                type="button"
                className="pw-search-clear"
                onClick={() => onInvoiceQueryChange('')}
                aria-label="پاک کردن جست‌وجو"
              >
                <PwIcon name="x" size={13} />
              </button>
            )}
          </div>
          <span className="pw-search-summary">
            نمایش {persianNumber(filteredRows.length)} از {persianNumber(rows.length)} فاکتور
          </span>
        </div>

        <div className="pw-filter-controls">
          <PwSegmented
            value={statusFilter}
            onChange={onStatusFilterChange}
            ariaLabel="فیلتر وضعیت پرداخت"
            size="sm"
            options={[
              { value: 'all', label: `همه (${formatPersianNumber(stats.totalCount)})` },
              {
                value: 'unpaid',
                label: `پرداخت‌نشده (${formatPersianNumber(stats.unpaidCount)})`,
              },
              {
                value: 'partial',
                label: `پرداخت بخشی (${formatPersianNumber(stats.partialCount)})`,
              },
              {
                value: 'paid',
                label: `تسویه‌شده (${formatPersianNumber(stats.paidCount)})`,
              },
            ]}
          />

          <div
            className={`inv-date-range ${dateFrom || dateTo ? 'is-active' : ''}`.trim()}
            aria-label="فیلتر بازهٔ تاریخ شمسی"
          >
            <span className="inv-date-range-lead" aria-hidden="true">
              <PwIcon name="calendar" size={15} />
            </span>
            <label className="inv-date-part">
              <span className="inv-date-label">از</span>
              <JalaliDateInput
                value={dateFrom}
                onChange={onDateFromChange}
                aria-label="از تاریخ (شمسی)"
                placeholder="۱۴۰۵/۰۱/۰۱"
              />
              {dateFrom && (
                <button
                  type="button"
                  className="inv-date-clear"
                  aria-label="پاک کردن از تاریخ"
                  onClick={() => onDateFromChange('')}
                >
                  <PwIcon name="x" size={11} />
                </button>
              )}
            </label>
            <span className="inv-date-sep" aria-hidden="true" />
            <label className="inv-date-part">
              <span className="inv-date-label">تا</span>
              <JalaliDateInput
                value={dateTo}
                onChange={onDateToChange}
                aria-label="تا تاریخ (شمسی)"
                placeholder="۱۴۰۵/۰۱/۰۱"
              />
              {dateTo && (
                <button
                  type="button"
                  className="inv-date-clear"
                  aria-label="پاک کردن تا تاریخ"
                  onClick={() => onDateToChange('')}
                >
                  <PwIcon name="x" size={11} />
                </button>
              )}
            </label>
          </div>

          <label
            className={`pw-filter-select ${issuerFilter ? 'is-active' : ''}`.trim()}
            aria-label="فیلتر صادرکننده"
          >
            <PwIcon name="user" size={14} />
            <select
              value={issuerFilter}
              onChange={(event) => onIssuerFilterChange(event.target.value)}
              aria-label="صادرکنندهٔ فاکتور"
            >
              <option value="">همهٔ صادرکنندگان</option>
              {issuers.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>

          <PwButton
            variant="accent"
            size="sm"
            icon="download"
            onClick={onOpenExportStudio}
          >
            خروجی بازه
          </PwButton>

          {hasActiveFilters && (
            <PwButton variant="ghost" size="sm" icon="x" onClick={onClearFilters}>
              پاک کردن فیلترها
            </PwButton>
          )}
        </div>
      </div>

      {/* 3) Invoice Register Table Card */}
      <section className="inv-table-card" aria-label="فهرست فاکتورهای صادر شده">
        {filteredRows.length > 0 ? (
          <>
            <div className="inv-archive-scroll">
              <div className="inv-archive-head">
                <span>شماره</span>
                <span>تاریخ و ساعت</span>
                <span>مشتری</span>
                <span>صادرکننده</span>
                <span>اقلام</span>
                <span>مبلغ خالص</span>
                <span>وضعیت پرداخت</span>
                <span>مانده بدهی</span>
                <span>عملیات</span>
              </div>
              {filteredRows.map((invoice) => {
                const debt = invoiceRemainingDebt(invoice);
                const returned = invoiceReturnedTotal(invoice);
                const net = invoiceNetAmount(invoice);
                const when = jalaliDateTime(invoice.issuedAt);
                const isVoided = invoice.status === 'voided';
                const hasMenuActions = !isVoided && (canResend || canVoid);
                const registeredMobile = resolveRegisteredInvoiceMobile(invoice);
                const smsSending = smsSendingId === invoice.id;
                const menuOpen = openMenuId === invoice.id;

                return (
                  <div
                    className={`inv-archive-row ${isVoided ? 'is-voided' : ''}`.trim()}
                    key={invoice.id}
                  >
                    <div>
                      <button
                        type="button"
                        className="inv-num-btn"
                        onClick={() => onOpenViewing(invoice)}
                        title="مشاهدهٔ جزئیات فاکتور"
                      >
                        {formatPersianNumber(invoice.number)}
                      </button>
                    </div>

                    <div className="inv-when-cell">
                      <b>{when.date}</b>
                      {when.time && <small dir="ltr">{when.time}</small>}
                    </div>

                    <div className="inv-customer-cell">
                      <b>{invoice.customerName ?? 'مشتری حضوری'}</b>
                      {invoice.customerMobile && (
                        <small dir="ltr">{formatCustomerMobileFa(invoice.customerMobile)}</small>
                      )}
                    </div>

                    <span
                      className="inv-issuer-cell"
                      title={invoice.issuedBy?.name ?? undefined}
                    >
                      {invoice.issuedBy?.name ?? '—'}
                    </span>

                    <div className="inv-items-cell">
                      <span className="inv-items-count">
                        {persianNumber(invoice.itemCount ?? invoice.items?.length ?? 0)} قلم
                      </span>
                      {returned > 0 && (
                        <PwBadge tone="warn">برگشتی {money(returned)}</PwBadge>
                      )}
                    </div>

                    <div className="inv-amount-cell">
                      <strong>{money(net)}</strong>
                      {returned > 0 && Number(invoice.total) !== net && (
                        <small>اصل: {money(invoice.total)}</small>
                      )}
                    </div>

                    <div className="inv-pay-status-cell">
                      {isVoided ? (
                        <PwBadge tone="danger" icon="ban">
                          {STATUS_LABELS.voided}
                        </PwBadge>
                      ) : (
                        <>
                          <PwBadge tone={paymentStatusTone(invoice)} dot>
                            {STATUS_LABELS[invoice.paymentStatus] ?? invoice.paymentStatus}
                          </PwBadge>
                          <small>پرداختی: {money(invoice.paidAmount)}</small>
                        </>
                      )}
                    </div>

                    <div>
                      {isVoided || debt === 0 ? (
                        <span className="inv-debt-none">—</span>
                      ) : (
                        <span className="inv-debt-cell">{money(debt)}</span>
                      )}
                    </div>

                    <div className="inv-row-actions">
                      <PwButton
                        variant="secondary"
                        size="xs"
                        icon="eye"
                        onClick={() => onOpenViewing(invoice)}
                      >
                        {isVoided ? 'جزئیات' : 'جزئیات / برگشت'}
                      </PwButton>

                      {!isVoided && canPay && debt > 0 && (
                        <PwButton
                          variant="primary"
                          size="xs"
                          icon="wallet"
                          title="تسویه سریع بدهی این فاکتور"
                          onClick={() => onQuickPay(invoice)}
                        >
                          دریافت بدهی
                        </PwButton>
                      )}

                      <PwIconButton
                        icon="printer"
                        size="xs"
                        label={`دانلود PDF فاکتور ${formatPersianNumber(invoice.number)}`}
                        onClick={() => onDownloadPdf(invoice)}
                      />

                      {onPrintThermal && (
                        <PwIconButton
                          icon="receipt"
                          size="xs"
                          label={`چاپ حرارتی ۸۰mm فاکتور ${formatPersianNumber(invoice.number)}`}
                          onClick={() => onPrintThermal(invoice)}
                        />
                      )}

                      {!isVoided && (
                        <PwIconButton
                          icon="link"
                          size="xs"
                          label={`لینک امن فاکتور ${formatPersianNumber(invoice.number)}`}
                          onClick={() => onOpenLink(invoice)}
                        />
                      )}

                      {!isVoided && canResend && registeredMobile && (
                        <PwIconButton
                          icon="sms"
                          size="xs"
                          disabled={smsSending}
                          label={`ارسال سریع پیامک به ${formatCustomerMobileFa(registeredMobile)}`}
                          onClick={() => onResendSms(invoice)}
                        />
                      )}

                      {hasMenuActions && (
                        <div
                          className="inv-row-menu-wrap"
                          ref={menuOpen ? menuRef : undefined}
                        >
                          <PwIconButton
                            icon="more"
                            size="xs"
                            label={`عملیات بیشتر فاکتور ${formatPersianNumber(invoice.number)}`}
                            aria-expanded={menuOpen}
                            onClick={() =>
                              setOpenMenuId((current) =>
                                current === invoice.id ? null : invoice.id,
                              )
                            }
                          />
                          {menuOpen && (
                            <div className="inv-row-menu" role="menu">
                              {canResend && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  className="inv-row-menu-item"
                                  disabled={smsSending}
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    onResendSms(invoice);
                                  }}
                                >
                                  <PwIcon name="sms" size={14} />
                                  <span>
                                    {registeredMobile
                                      ? `ارسال مجدد پیامک (${formatCustomerMobileFa(registeredMobile)})`
                                      : 'ارسال مجدد پیامک'}
                                  </span>
                                </button>
                              )}
                              {canResend && onOpenSmsModal && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  className="inv-row-menu-item"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    onOpenSmsModal(invoice);
                                  }}
                                >
                                  <PwIcon name="phone" size={14} />
                                  <span>
                                    {registeredMobile
                                      ? 'ارسال به شماره دستی / دیگر…'
                                      : 'انتخاب شماره و ارسال پیامک…'}
                                  </span>
                                </button>
                              )}
                              {canVoid && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  className="inv-row-menu-item is-danger"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    onVoidInvoice(invoice);
                                  }}
                                >
                                  <PwIcon name="ban" size={14} />
                                  <span>ابطال فاکتور</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="inv-archive-foot">
              <span>
                مجموع مبالغ نمایش‌داده‌شده:{' '}
                <b>
                  {formatGroupedPersian(
                    filteredRows.reduce(
                      (sum, inv) => sum + (inv.status === 'voided' ? 0 : invoiceNetAmount(inv)),
                      0,
                    ),
                  )}{' '}
                  ریال
                </b>
              </span>
              <span>
                {persianNumber(filteredRows.length)} فاکتور
                {stats.voidedCount > 0 ? ` · ${persianNumber(stats.voidedCount)} باطل‌شده` : ''}
              </span>
            </div>
          </>
        ) : (
          <div className="pw-empty">
            <span className="pw-empty-icon">
              <PwIcon name="receipt" size={22} />
            </span>
            <strong>
              {hasActiveFilters ? 'فاکتوری با این فیلترها پیدا نشد' : 'هنوز فاکتوری صادر نشده است'}
            </strong>
            <p>
              {hasActiveFilters
                ? 'عبارت جست‌وجو، بازهٔ تاریخ یا فیلتر وضعیت پرداخت را تغییر دهید.'
                : 'پس از صدور اولین فاکتور، آرشیو و آمار فروش در این بخش نمایش داده می‌شود.'}
            </p>
            <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
              {hasActiveFilters && (
                <PwButton variant="secondary" size="sm" icon="refresh" onClick={onClearFilters}>
                  پاک کردن فیلترها
                </PwButton>
              )}
              {canCreate && !hasActiveFilters && (
                <PwButton variant="primary" size="sm" icon="plus" onClick={onStartNewInvoice}>
                  صدور اولین فاکتور
                </PwButton>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
