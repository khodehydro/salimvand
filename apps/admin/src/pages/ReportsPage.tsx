import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import '../products-workspace.css';
import './reports-workspace.css';
import { api, downloadFile } from '../lib/api';
import { formatGroupedPersian, formatPersianNumber } from '@salimvand/shared';
import { DonutChart } from '@salimvand/ui';
import { monthlySales, profitShare } from '../lib/report-metrics';
import { paramsFromHash, type AdminPage } from '../lib/admin-route';
import { JalaliDateInput } from '../components/JalaliDateInput';
import {
  PwBadge,
  PwButton,
  PwIcon,
  PwKpiCard,
  PwSegmented,
  type PwIconName,
} from '../components/products-ui';
import {
  buildThermalCashboxReportHtml,
  printThermalHtml,
  type ThermalCashboxData,
} from '../lib/thermal-receipt';

const SalesChart = lazy(() =>
  import('./DashboardCharts').then((module) => ({ default: module.SalesChart })),
);

type Sales = {
  summary: { invoiceCount: number; revenue: string; paid: string; outstanding: string };
  products: Array<{ name: string; quantity: number; revenue: string }>;
  invoices?: Array<{ issuedAt: string; total: string; paidAmount: string }>;
};
type CustomerReport = {
  customers: Array<{
    id: string;
    name: string;
    mobile: string;
    invoiceCount: number;
    purchased: string;
    debt: string;
  }>;
  debtors: Array<{ id: string; name: string; mobile: string; invoiceCount: number; debt: string }>;
};
type Audit = {
  id: string;
  action: string;
  entityType: string;
  createdAt: string;
  user?: { name: string } | null;
};
type SupplierReport = {
  suppliers: Array<{
    supplierId: string;
    supplierName: string;
    invoiceCount: number;
    total: string;
    paidAmount: string;
    debt: string;
  }>;
  totalDebt: string;
};
type SupplierCheckReport = {
  id: string;
  checkNumber?: string | null;
  bank?: string | null;
  amount: string;
  dueDate: string;
  status: string;
  invoice: { number: string; supplierName: string };
};
type ReturnReport = {
  rows: Array<{
    id: string;
    invoice: { number: string; customerName?: string | null };
    product: string;
    quantity: number;
    refundAmount: string;
    reason: string;
    restock: boolean;
    createdAt: string;
  }>;
  products: Array<{ name: string; quantity: number; amount: string }>;
  customers: Array<{ name: string; count: number; amount: string }>;
};
type CheckReport = {
  id: string;
  checkNumber?: string | null;
  bank?: string | null;
  branch?: string | null;
  amount: string;
  dueDate: string;
  status: string;
  invoice: { number: string; customerName?: string | null };
};
type ProfitReport = {
  summary: { revenue: string; cost: string; profit: string };
  brands: Array<{ brand: string; quantity: number; revenue: string; cost: string; profit: string }>;
};

type CashboxReportData = Omit<ThermalCashboxData, 'expensesByCategory'> & {
  range: { from: string; to: string };
  autoInflow: ThermalCashboxData['autoInflow'] & { credit: number };
  autoOutflow: ThermalCashboxData['autoOutflow'] & { supplierCredit: number };
  manual: ThermalCashboxData['manual'] & {
    expenseCash: number;
    expenseBank: number;
    incomeCash: number;
    incomeBank: number;
    manualOtherIncome: number;
  };
  expensesByCategory: Array<{ category: string; amount: number; count: number; percent?: number }>;
  entries: Array<{
    id: string;
    type: 'expense' | 'income';
    category: string;
    title: string;
    amount: number;
    paymentMethod: string;
    date: string;
  }>;
};

const money = (value: string | number) =>
  `${new Intl.NumberFormat('fa-IR').format(Number(value))} ریال`;

type ReportTab = 'sales' | 'checks' | 'returns' | 'debts' | 'cashbox' | 'charts';
type DatePreset = 'all' | 'today' | '7d' | '30d' | 'jmonth' | '90d';

const REPORT_TABS: ReadonlyArray<{ id: ReportTab; label: string; icon: PwIconName; sub: string }> = [
  { id: 'sales', label: 'فروش و سود', icon: 'chart', sub: 'فاکتورها، درآمد، سود برندها و پرفروش‌ترین‌ها' },
  { id: 'checks', label: 'چک‌ها', icon: 'credit-card', sub: 'چک مشتریان و چک تأمین‌کنندگان' },
  { id: 'returns', label: 'مرجوعی', icon: 'return', sub: 'کالاهای برگشتی و مشتریان پرمرجوعی' },
  { id: 'debts', label: 'بدهی‌ها', icon: 'wallet', sub: 'بدهکاران برتر و بدهی تأمین‌کنندگان' },
  { id: 'cashbox', label: 'صندوق و هزینه‌ها', icon: 'cash', sub: 'گزارش نقدینگی، هزینه‌های جاری و سود خالص واقعی' },
  { id: 'charts', label: 'نمودارها و فعالیت', icon: 'pie-chart', sub: 'روند فروش، سهم سود و آخرین Auditها' },
];

const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const todayIso = () => isoDay(new Date());
const shiftDay = (baseIso: string, days: number) => {
  const d = new Date(`${baseIso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return isoDay(d);
};
/** First day of the current Persian (Jalali) month formatted as YYYY-MM-DD. */
const currentJalaliMonthStartIso = () => {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-US-u-ca-persian', {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(now);
  const jYear = Number(parts.find((p) => p.type === 'year')?.value ?? 0);
  const jMonth = Number(parts.find((p) => p.type === 'month')?.value ?? 0);
  const jDay = Number(parts.find((p) => p.type === 'day')?.value ?? 1);
  const approxStart = new Date(now.getTime() - Math.max(0, jDay - 1) * 86_400_000);
  if (jYear > 0 && jMonth > 0 && approxStart.getDate() > 0) {
    return isoDay(approxStart);
  }
  return shiftDay(todayIso(), -29);
};

const parseInitialReportTab = (hash: string): ReportTab => {
  const raw = paramsFromHash(hash).tab;
  if (
    raw === 'sales' ||
    raw === 'checks' ||
    raw === 'returns' ||
    raw === 'debts' ||
    raw === 'cashbox' ||
    raw === 'charts'
  ) {
    return raw;
  }
  return 'sales';
};

export function ReportsPage({ onNavigate }: { onNavigate?: (page: AdminPage) => void } = {}) {
  const [sales, setSales] = useState<Sales | null>(null);
  const [profit, setProfit] = useState<ProfitReport | null>(null);
  const [customers, setCustomers] = useState<CustomerReport | null>(null);
  const [suppliers, setSuppliers] = useState<SupplierReport | null>(null);
  const [checks, setChecks] = useState<CheckReport[]>([]);
  const [returns, setReturns] = useState<ReturnReport | null>(null);
  const [supplierChecks, setSupplierChecks] = useState<SupplierCheckReport[]>([]);
  const [cashbox, setCashbox] = useState<CashboxReportData | null>(null);
  const [checkStatus, setCheckStatus] = useState('');
  const [audit, setAudit] = useState<Audit[]>([]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [preset, setPreset] = useState<DatePreset>('all');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<ReportTab>(() =>
    parseInitialReportTab(window.location.hash),
  );

  useEffect(() => {
    const onHashChange = () => {
      const nextTab = parseInitialReportTab(window.location.hash);
      if (paramsFromHash(window.location.hash).tab) setActiveTab(nextTab);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const query =
    from || to
      ? `?${new URLSearchParams({ ...(from ? { from } : {}), ...(to ? { to } : {}) }).toString()}`
      : '';

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const cashboxFrom = from || shiftDay(todayIso(), -29);
      const cashboxTo = to || todayIso();
      const [
        s,
        profitResult,
        c,
        p,
        a,
        checkResult,
        returnResult,
        supplierCheckResult,
        cashboxResult,
      ] = await Promise.all([
        api<{ data: Sales }>(`/reports/sales${query}`),
        api<{ data: ProfitReport }>(`/reports/profit${query}`),
        api<{ data: CustomerReport }>('/reports/customers'),
        api<{ data: SupplierReport }>('/reports/purchase-debts'),
        api<{ data: Audit[] }>('/dashboard/audit?pageSize=20'),
        api<{ data: CheckReport[] }>(
          `/reports/checks${query}${query ? '&' : '?'}${new URLSearchParams({ ...(checkStatus ? { status: checkStatus } : {}) }).toString()}`,
        ),
        api<{ data: ReturnReport }>(`/reports/returns${query}`),
        api<{ data: SupplierCheckReport[] }>(
          `/reports/supplier-checks${checkStatus ? `?status=${checkStatus}` : ''}`,
        ),
        api<{ data: CashboxReportData }>(
          `/treasury/cashbox/summary?from=${encodeURIComponent(cashboxFrom)}&to=${encodeURIComponent(cashboxTo)}`,
        ).catch(() => ({ data: null as CashboxReportData | null })),
      ]);
      setSales(s.data);
      setProfit(profitResult.data);
      setCustomers(c.data);
      setSuppliers(p.data);
      setAudit(a.data);
      setChecks(checkResult.data ?? []);
      setReturns(returnResult.data);
      setSupplierChecks(supplierCheckResult.data ?? []);
      setCashbox(cashboxResult.data ?? null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [query, checkStatus, from, to]);

  useEffect(() => {
    void load();
  }, [load]);

  const applyPreset = (next: DatePreset) => {
    setPreset(next);
    const today = todayIso();
    if (next === 'all') {
      setFrom('');
      setTo('');
    } else if (next === 'today') {
      setFrom(today);
      setTo(today);
    } else if (next === '7d') {
      setFrom(shiftDay(today, -6));
      setTo(today);
    } else if (next === '30d') {
      setFrom(shiftDay(today, -29));
      setTo(today);
    } else if (next === 'jmonth') {
      setFrom(currentJalaliMonthStartIso());
      setTo(today);
    } else if (next === '90d') {
      setFrom(shiftDay(today, -89));
      setTo(today);
    }
  };

  const printReturns = () => {
    const win = window.open('', '_blank', 'width=1000,height=800');
    if (!win) return;
    const date = new Intl.DateTimeFormat('fa-IR', { dateStyle: 'full' }).format(new Date());
    const rows = (returns?.rows ?? [])
      .map(
        (row) =>
          `<tr><td>${row.invoice.number}</td><td>${row.invoice.customerName ?? 'حضوری'}</td><td>${row.product}</td><td>${row.quantity}</td><td>${money(row.refundAmount)}</td><td>${row.restock ? 'بازگشت به انبار' : 'ضایعات'}</td><td>${row.reason}</td></tr>`,
      )
      .join('');
    win.document.write(
      `<html dir="rtl"><head><meta charset="utf-8"><title>گزارش مرجوعی کالا</title><style>body{font-family:Vazirmatn,Tahoma,sans-serif;padding:24px;color:#17243b}h1{font-size:20px}p{color:#64748b;font-size:11px}table{width:100%;border-collapse:collapse;font-size:11px}th,td{border:1px solid #ccd5df;padding:8px;text-align:right}th{background:#edf2f7}</style></head><body><h1>گزارش مرجوعی کالا</h1><p>تاریخ خروجی: ${date}</p><table><thead><tr><th>فاکتور</th><th>مشتری</th><th>محصول</th><th>تعداد</th><th>مبلغ برگشت</th><th>مقصد</th><th>دلیل</th></tr></thead><tbody>${rows}</tbody></table><script>window.onload=()=>window.print()</script></body></html>`,
    );
    win.document.close();
  };

  const exportSales = () =>
    void downloadFile(`/reports/sales/export${query}`, 'salimvand-sales.csv').catch((e: Error) =>
      setError(e.message),
    );

  const exportCashboxCsv = () => {
    const cFrom = from || shiftDay(todayIso(), -29);
    const cTo = to || todayIso();
    void downloadFile(
      `/treasury/cashbox/export?from=${encodeURIComponent(cFrom)}&to=${encodeURIComponent(cTo)}`,
      `salimvand-cashbox-${cFrom}-to-${cTo}.csv`,
    ).catch((e: Error) => setError(e.message));
  };

  const printCashboxThermal = () => {
    if (!cashbox) return;
    printThermalHtml(
      buildThermalCashboxReportHtml(
        {
          ...cashbox,
          storeName: 'فروشگاه لوازم یدکی سلیم‌وند',
          from: cashbox.range.from,
          to: cashbox.range.to,
        },
        '80mm',
      ),
      80,
    );
  };

  const totalReports =
    (sales?.summary.invoiceCount ?? 0) + (checks.length ?? 0) + (returns?.rows.length ?? 0);
  const activeTabMeta = REPORT_TABS.find((t) => t.id === activeTab) ?? REPORT_TABS[0];

  return (
    <section className="reports-workspace">
      {/* 1) Workspace Header */}
      <header className="pw-header">
        <div className="pw-header-main">
          <span className="rw-eyebrow">
            <PwIcon name="chart" size={14} />
            <span>تحلیل داده</span>
            <span>·</span>
            <span>فروش، سود، مطالبات، چک‌ها و صندوق</span>
          </span>
          <h1>گزارش‌ها</h1>
          <p className="pw-header-sub">{activeTabMeta.sub}</p>
        </div>

        <div className="pw-header-actions">
          <PwBadge tone="brand">{formatPersianNumber(totalReports)} رکورد</PwBadge>
          <PwButton variant="primary" size="md" icon="download" onClick={exportSales} title="خروجی فروش">
            CSV فروش
          </PwButton>
          <PwButton
            variant="secondary"
            size="md"
            icon="refresh"
            disabled={loading}
            onClick={() => void load()}
          >
            {loading ? 'در حال بارگذاری...' : 'به‌روزرسانی'}
          </PwButton>
        </div>
      </header>

      {/* 2) Section Navigation Bar (6 harmonized tabs incl. Cashbox & Operating Expenses) */}
      <div className="pw-nav-bar">
        <nav className="pw-nav-tabs" aria-label="بخش‌های گزارش">
          {REPORT_TABS.map((entry) => {
            const count =
              entry.id === 'checks'
                ? checks.length
                : entry.id === 'returns'
                  ? (returns?.rows.length ?? 0)
                  : entry.id === 'debts'
                    ? (customers?.debtors.length ?? 0)
                    : null;
            return (
              <button
                key={entry.id}
                type="button"
                className={`pw-nav-tab ${activeTab === entry.id ? 'is-active' : ''}`.trim()}
                onClick={() => setActiveTab(entry.id)}
                aria-current={activeTab === entry.id ? 'true' : undefined}
              >
                <PwIcon name={entry.icon} size={15} />
                <span>{entry.label}</span>
                {count != null && count > 0 && (
                  <span className="pw-nav-count">{formatPersianNumber(count)}</span>
                )}
              </button>
            );
          })}
        </nav>
        <div className="pw-nav-meta">
          {from || to ? (
            <span>
              بازه فعال:{' '}
              <b>
                {from || 'ابتدا'} تا {to || 'امروز'}
              </b>
            </span>
          ) : (
            <span>نمایش کل داده‌های ثبت‌شده</span>
          )}
        </div>
      </div>

      {/* 3) Date Range, Presets & Export Toolbar */}
      <div className="rw-toolbar">
        <div className="rw-filter-row">
          <div className="rw-date-pair" aria-label="فیلتر بازهٔ تاریخ شمسی">
            <label className="rw-date-field">
              <span>از تاریخ</span>
              <JalaliDateInput
                value={from}
                onChange={(val) => {
                  setFrom(val);
                  setPreset('all');
                }}
                aria-label="از تاریخ (شمسی)"
                placeholder="۱۴۰۵/۰۱/۰۱"
              />
            </label>
            <label className="rw-date-field">
              <span>تا تاریخ</span>
              <JalaliDateInput
                value={to}
                onChange={(val) => {
                  setTo(val);
                  setPreset('all');
                }}
                aria-label="تا تاریخ (شمسی)"
                placeholder="۱۴۰۵/۰۱/۰۱"
              />
            </label>
          </div>

          <div className="rw-presets" role="group" aria-label="بازه‌های آماده شمسی">
            {(
              [
                ['all', 'کل زمان'],
                ['today', 'امروز'],
                ['7d', '۷ روز اخیر'],
                ['jmonth', 'این ماه شمسی'],
                ['30d', '۳۰ روز اخیر'],
                ['90d', '۹۰ روز اخیر'],
              ] as Array<[DatePreset, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`rw-preset-btn ${preset === key ? 'is-active' : ''}`.trim()}
                onClick={() => applyPreset(key)}
              >
                {label}
              </button>
            ))}
          </div>

          {activeTab === 'checks' && (
            <PwSegmented
              value={checkStatus}
              onChange={setCheckStatus}
              ariaLabel="وضعیت چک"
              size="sm"
              options={[
                { value: '', label: 'همه' },
                { value: 'pending', label: 'در انتظار' },
                { value: 'cleared', label: 'وصول‌شده' },
                { value: 'bounced', label: 'برگشتی' },
                { value: 'cancelled', label: 'لغوشده' },
              ]}
            />
          )}

          <PwButton variant="primary" size="sm" icon="filter" disabled={loading} onClick={() => void load()}>
            {loading ? 'در حال بارگذاری...' : 'اعمال بازه'}
          </PwButton>
          {(from || to || checkStatus) && (
            <PwButton
              variant="ghost"
              size="sm"
              icon="x"
              onClick={() => {
                setFrom('');
                setTo('');
                setCheckStatus('');
                setPreset('all');
              }}
            >
              پاک کردن فیلترها
            </PwButton>
          )}
        </div>

        <div className="rw-export-bar">
          <span className="rw-export-label">خروجی‌ها:</span>
          <PwButton variant="secondary" size="xs" icon="download" onClick={exportSales}>
            CSV فروش
          </PwButton>
          <PwButton
            variant="secondary"
            size="xs"
            icon="download"
            onClick={() =>
              void downloadFile('/reports/returns/export', 'salimvand-returns.csv').catch((e: Error) =>
                setError(e.message),
              )
            }
          >
            مرجوعی
          </PwButton>
          <PwButton
            variant="secondary"
            size="xs"
            icon="download"
            onClick={() =>
              void downloadFile('/reports/checks/export', 'salimvand-checks.csv').catch((e: Error) =>
                setError(e.message),
              )
            }
          >
            چک‌ها
          </PwButton>
          <PwButton
            variant="secondary"
            size="xs"
            icon="download"
            onClick={() =>
              void downloadFile('/reports/supplier-checks/export', 'salimvand-supplier-checks.csv').catch(
                (e: Error) => setError(e.message),
              )
            }
          >
            چک تأمین
          </PwButton>
          <PwButton
            variant="secondary"
            size="xs"
            icon="download"
            onClick={() =>
              void downloadFile('/reports/purchase-debts/export', 'salimvand-supplier-debts.csv').catch(
                (e: Error) => setError(e.message),
              )
            }
          >
            بدهی تأمین
          </PwButton>
          <PwButton variant="secondary" size="xs" icon="printer" onClick={printReturns}>
            چاپ مرجوعی
          </PwButton>
          <PwButton variant="secondary" size="xs" icon="file-spreadsheet" onClick={exportCashboxCsv}>
            CSV صندوق و هزینه‌ها
          </PwButton>
        </div>
      </div>

      {error && (
        <div className="notice is-danger" role="alert">
          <span className="pw-notice-body">
            <PwIcon name="alert" size={16} />
            <span>{error}</span>
          </span>
        </div>
      )}

      {/* 4) Tab: فروش و سود */}
      {activeTab === 'sales' && (
        <>
          <div className="pw-kpis">
            <PwKpiCard
              icon="file-text"
              tone="brand"
              label="تعداد فاکتور"
              value={sales ? formatPersianNumber(sales.summary.invoiceCount) : '—'}
              hint="در بازهٔ انتخابی"
            />
            <PwKpiCard
              icon="cash"
              tone="ok"
              label="فروش"
              value={sales ? money(sales.summary.revenue) : '—'}
              hint="ناخالص"
            />
            <PwKpiCard
              icon="check-circle"
              tone="ok"
              label="دریافت‌شده"
              value={sales ? money(sales.summary.paid) : '—'}
              hint="وصول شده"
            />
            <PwKpiCard
              icon="alert"
              tone="danger"
              label="مطالبات"
              value={sales ? money(sales.summary.outstanding) : '—'}
              hint="بدهی مشتریان"
              alert={Boolean(sales && Number(sales.summary.outstanding) > 0)}
            />
          </div>

          <div className="rw-grid-3">
            <PwKpiCard
              icon="trend-up"
              tone="brand"
              label="فروش ناخالص"
              value={profit ? money(profit.summary.revenue) : '—'}
              hint="مجموع فروش دوره"
            />
            <PwKpiCard
              icon="package"
              tone="neutral"
              label="هزینهٔ خرید"
              value={profit ? money(profit.summary.cost) : '—'}
              hint="بهای تمام‌شده"
            />
            <PwKpiCard
              icon="award"
              tone={profit && Number(profit.summary.profit) >= 0 ? 'ok' : 'danger'}
              label="سود ناخالص"
              value={
                <span
                  className={profit && Number(profit.summary.profit) >= 0 ? 'rw-num-ok' : 'rw-num-danger'}
                >
                  {profit ? money(profit.summary.profit) : '—'}
                </span>
              }
              hint="فروش منهای بهای خرید"
            />
          </div>

          <div className="rw-grid-2">
            <article className="pw-panel">
              <div className="pw-panel-head">
                <div className="pw-panel-head-title">
                  <span className="pw-panel-icon">
                    <PwIcon name="award" size={17} />
                  </span>
                  <div className="pw-panel-head-text">
                    <h3>محصولات پرفروش</h3>
                  </div>
                </div>
                <PwBadge tone="neutral">{formatPersianNumber(sales?.products.length ?? 0)} قلم</PwBadge>
              </div>
              <div className="pw-panel-body pw-panel-body--flush">
                {sales?.products.length ? (
                  sales.products.slice(0, 10).map((row) => (
                    <div className="rw-rank-row" key={row.name}>
                      <span className="rw-rank-avatar">{row.name.slice(0, 2)}</span>
                      <span className="rw-rank-main">
                        <b>{row.name}</b>
                        <small>
                          {formatPersianNumber(row.quantity)} عدد · {money(row.revenue)}
                        </small>
                      </span>
                    </div>
                  ))
                ) : (
                  <p className="rw-empty">داده‌ای در این بازه وجود ندارد.</p>
                )}
              </div>
            </article>

            <article className="pw-panel">
              <div className="pw-panel-head">
                <div className="pw-panel-head-title">
                  <span className="pw-panel-icon">
                    <PwIcon name="layers" size={17} />
                  </span>
                  <div className="pw-panel-head-text">
                    <h3>سود تفکیک‌شده بر اساس برند</h3>
                  </div>
                </div>
                <PwBadge tone="brand">۱۰ برند برتر</PwBadge>
              </div>
              <div className="pw-panel-body pw-panel-body--flush">
                {profit && profit.brands.length > 0 ? (
                  <div className="pw-table-wrap">
                    <table className="pw-table">
                      <thead>
                        <tr>
                          <th>برند</th>
                          <th>تعداد</th>
                          <th>فروش</th>
                          <th>سود</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...profit.brands]
                          .sort((a, b) => Number(b.profit) - Number(a.profit))
                          .slice(0, 10)
                          .map((row) => (
                            <tr key={row.brand}>
                              <td>
                                <b>{row.brand}</b>
                              </td>
                              <td>{formatPersianNumber(row.quantity)}</td>
                              <td>{money(row.revenue)}</td>
                              <td className={Number(row.profit) >= 0 ? 'rw-num-ok' : 'rw-num-danger'}>
                                {money(row.profit)}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="rw-empty">داده‌ای وجود ندارد.</p>
                )}
              </div>
            </article>
          </div>
        </>
      )}

      {/* 5) Tab: چک‌ها */}
      {activeTab === 'checks' && (
        <div className="rw-grid-2">
          <section className="pw-panel">
            <div className="pw-panel-head">
              <div className="pw-panel-head-title">
                <span className="pw-panel-icon">
                  <PwIcon name="credit-card" size={17} />
                </span>
                <div className="pw-panel-head-text">
                  <h3>چک‌های مشتریان</h3>
                </div>
              </div>
              <PwBadge tone="warn">{formatPersianNumber(checks.length)} مورد</PwBadge>
            </div>
            <div className="pw-panel-body pw-panel-body--flush">
              {checks.length ? (
                <div className="pw-table-wrap">
                  <table className="pw-table">
                    <thead>
                      <tr>
                        <th>فاکتور</th>
                        <th>مشتری</th>
                        <th>بانک/شماره</th>
                        <th>سررسید</th>
                        <th>مبلغ</th>
                        <th>وضعیت</th>
                      </tr>
                    </thead>
                    <tbody>
                      {checks.map((check) => (
                        <tr key={check.id}>
                          <td>
                            <code>{check.invoice.number}</code>
                          </td>
                          <td>{check.invoice.customerName ?? 'حضوری'}</td>
                          <td>
                            {check.bank ?? '—'} · {check.checkNumber ?? '—'}
                          </td>
                          <td>{new Intl.DateTimeFormat('fa-IR').format(new Date(check.dueDate))}</td>
                          <td>
                            <b>{money(check.amount)}</b>
                          </td>
                          <td>
                            <PwBadge
                              tone={
                                check.status === 'cleared'
                                  ? 'ok'
                                  : check.status === 'bounced'
                                    ? 'danger'
                                    : 'neutral'
                              }
                            >
                              {(
                                {
                                  pending: 'در انتظار',
                                  cleared: 'وصول‌شده',
                                  bounced: 'برگشتی',
                                  cancelled: 'لغوشده',
                                } as Record<string, string>
                              )[check.status] ?? check.status}
                            </PwBadge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="rw-empty">چکی با این فیلتر پیدا نشد.</p>
              )}
            </div>
          </section>

          <section className="pw-panel">
            <div className="pw-panel-head">
              <div className="pw-panel-head-title">
                <span className="pw-panel-icon">
                  <PwIcon name="building" size={17} />
                </span>
                <div className="pw-panel-head-text">
                  <h3>چک‌های تأمین‌کنندگان</h3>
                </div>
              </div>
              <PwBadge tone="neutral">{formatPersianNumber(supplierChecks.length)} مورد</PwBadge>
            </div>
            <div className="pw-panel-body pw-panel-body--flush">
              {supplierChecks.length ? (
                <div className="pw-table-wrap">
                  <table className="pw-table">
                    <thead>
                      <tr>
                        <th>فاکتور خرید</th>
                        <th>تأمین‌کننده</th>
                        <th>بانک/شماره</th>
                        <th>سررسید</th>
                        <th>مبلغ</th>
                        <th>وضعیت</th>
                      </tr>
                    </thead>
                    <tbody>
                      {supplierChecks.map((check) => (
                        <tr key={check.id}>
                          <td>
                            <code>{check.invoice.number}</code>
                          </td>
                          <td>{check.invoice.supplierName}</td>
                          <td>
                            {check.bank ?? '—'} · {check.checkNumber ?? '—'}
                          </td>
                          <td>{new Intl.DateTimeFormat('fa-IR').format(new Date(check.dueDate))}</td>
                          <td>
                            <b>{money(check.amount)}</b>
                          </td>
                          <td>
                            <PwBadge tone="neutral">
                              {(
                                {
                                  pending: 'در انتظار',
                                  cleared: 'وصول‌شده',
                                  bounced: 'برگشتی',
                                  cancelled: 'لغوشده',
                                } as Record<string, string>
                              )[check.status] ?? check.status}
                            </PwBadge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="rw-empty">چک تأمین‌کننده‌ای ثبت نشده است.</p>
              )}
            </div>
          </section>
        </div>
      )}

      {/* 6) Tab: مرجوعی */}
      {activeTab === 'returns' && (
        <div className="rw-grid-2">
          <section className="pw-panel">
            <div className="pw-panel-head">
              <div className="pw-panel-head-title">
                <span className="pw-panel-icon">
                  <PwIcon name="return" size={17} />
                </span>
                <div className="pw-panel-head-text">
                  <h3>گزارش مرجوعی کالا</h3>
                </div>
              </div>
              <PwBadge tone="warn">{formatPersianNumber(returns?.rows.length ?? 0)} مورد</PwBadge>
            </div>
            <div className="pw-panel-body pw-panel-body--flush">
              {returns?.rows.length ? (
                <div className="pw-table-wrap">
                  <table className="pw-table">
                    <thead>
                      <tr>
                        <th>فاکتور</th>
                        <th>مشتری</th>
                        <th>محصول</th>
                        <th>تعداد</th>
                        <th>مبلغ برگشت</th>
                        <th>نوع</th>
                      </tr>
                    </thead>
                    <tbody>
                      {returns.rows.slice(0, 100).map((row) => (
                        <tr key={row.id}>
                          <td>
                            <code>{row.invoice.number}</code>
                          </td>
                          <td>{row.invoice.customerName ?? 'حضوری'}</td>
                          <td>{row.product}</td>
                          <td>{formatPersianNumber(row.quantity)}</td>
                          <td>
                            <b>{money(row.refundAmount)}</b>
                          </td>
                          <td>
                            <PwBadge tone={row.restock ? 'ok' : 'danger'}>
                              {row.restock ? 'بازگشت به انبار' : 'ضایعات'}
                            </PwBadge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="rw-empty">مرجوعی‌ای در این بازه ثبت نشده است.</p>
              )}
            </div>
          </section>

          <section className="pw-panel">
            <div className="pw-panel-head">
              <div className="pw-panel-head-title">
                <span className="pw-panel-icon">
                  <PwIcon name="user" size={17} />
                </span>
                <div className="pw-panel-head-text">
                  <h3>مشتریانی با بیشترین مرجوعی</h3>
                </div>
              </div>
            </div>
            <div className="pw-panel-body pw-panel-body--flush">
              {returns?.customers.length ? (
                returns.customers.slice(0, 8).map((customer) => (
                  <div className="rw-rank-row" key={customer.name}>
                    <span className="rw-rank-avatar">{customer.name.slice(0, 2)}</span>
                    <span className="rw-rank-main">
                      <b>{customer.name}</b>
                      <small>
                        {formatPersianNumber(customer.count)} قلم · {money(customer.amount)}
                      </small>
                    </span>
                  </div>
                ))
              ) : (
                <p className="rw-empty">موردی ثبت نشده است.</p>
              )}
            </div>
          </section>
        </div>
      )}

      {/* 7) Tab: بدهی‌ها */}
      {activeTab === 'debts' && (
        <div className="rw-grid-2">
          <section className="pw-panel">
            <div className="pw-panel-head">
              <div className="pw-panel-head-title">
                <span className="pw-panel-icon">
                  <PwIcon name="user" size={17} />
                </span>
                <div className="pw-panel-head-text">
                  <h3>بدهکاران برتر</h3>
                </div>
              </div>
              <PwBadge tone="danger">{formatPersianNumber(customers?.debtors.length ?? 0)} مشتری</PwBadge>
            </div>
            <div className="pw-panel-body pw-panel-body--flush">
              {customers?.debtors.length ? (
                customers.debtors.slice(0, 10).map((row) => (
                  <div className="rw-rank-row" key={row.id}>
                    <span className="rw-rank-avatar">{row.name.slice(0, 2)}</span>
                    <span className="rw-rank-main">
                      <b>{row.name}</b>
                      <small>
                        {formatPersianNumber(row.mobile)} · {formatPersianNumber(row.invoiceCount)} فاکتور
                      </small>
                    </span>
                    <PwBadge tone="danger">{money(row.debt)}</PwBadge>
                  </div>
                ))
              ) : (
                <p className="rw-empty">مشتری بدهکاری وجود ندارد.</p>
              )}
            </div>
          </section>

          <section className="pw-panel">
            <div className="pw-panel-head">
              <div className="pw-panel-head-title">
                <span className="pw-panel-icon">
                  <PwIcon name="truck" size={17} />
                </span>
                <div className="pw-panel-head-text">
                  <h3>بدهی تأمین‌کنندگان</h3>
                </div>
              </div>
              <PwBadge tone="warn">{suppliers ? money(suppliers.totalDebt) : '—'}</PwBadge>
            </div>
            <div className="pw-panel-body pw-panel-body--flush">
              <div className="rw-summary-banner">
                <div>
                  <b>مجموع بدهی به تأمین‌کنندگان</b>
                  <small style={{ display: 'block', color: 'var(--sv-text-2)', fontSize: 12 }}>
                    مانده تسویه‌نشده فاکتورهای خرید
                  </small>
                </div>
                <PwBadge tone="danger">{suppliers ? money(suppliers.totalDebt) : '—'}</PwBadge>
              </div>
              {suppliers?.suppliers.some((row) => Number(row.debt) > 0) ? (
                suppliers.suppliers
                  .filter((row) => Number(row.debt) > 0)
                  .slice(0, 10)
                  .map((row) => (
                    <div className="rw-rank-row" key={row.supplierId}>
                      <span className="rw-rank-avatar">{row.supplierName.slice(0, 2)}</span>
                      <span className="rw-rank-main">
                        <b>{row.supplierName}</b>
                        <small>{formatPersianNumber(row.invoiceCount)} فاکتور خرید</small>
                      </span>
                      <PwBadge tone="warn">{money(row.debt)}</PwBadge>
                    </div>
                  ))
              ) : (
                <p className="rw-empty">بدهی تأمین‌کننده‌ای وجود ندارد.</p>
              )}
            </div>
          </section>
        </div>
      )}

      {/* 8) Tab: صندوق و هزینه‌ها (NEW) */}
      {activeTab === 'cashbox' && (
        <>
          {cashbox ? (
            <>
              <div className="pw-kpis">
                <PwKpiCard
                  icon="cash"
                  tone="ok"
                  label="ماندهٔ نقدی صندوق"
                  value={`${formatGroupedPersian(Math.round(cashbox.cashBalance))} ریال`}
                  hint={`موجودی کل (نقد + بانک): ${formatGroupedPersian(Math.round(cashbox.totalLiquidBalance))} ریال`}
                />
                <PwKpiCard
                  icon="receipt"
                  tone="danger"
                  label="هزینه‌های جاری دوره"
                  value={`${formatGroupedPersian(Math.round(cashbox.manual.totalOperatingExpenses))} ریال`}
                  hint={`${formatPersianNumber(cashbox.manual.expenseCount)} هزینه ثبت‌شده`}
                  alert={cashbox.manual.totalOperatingExpenses > 0}
                />
                <PwKpiCard
                  icon="trend-up"
                  tone="brand"
                  label="سود ناخالص دوره"
                  value={`${formatGroupedPersian(Math.round(cashbox.pnl.grossProfit))} ریال`}
                  hint={`فروش ${formatGroupedPersian(Math.round(cashbox.pnl.grossRevenue))} · خرید ${formatGroupedPersian(Math.round(cashbox.pnl.totalCost))}`}
                />
                <PwKpiCard
                  icon="award"
                  tone={cashbox.pnl.netOperatingProfit >= 0 ? 'ok' : 'danger'}
                  label="سود خالص عملیاتی واقعی"
                  value={
                    <span className={cashbox.pnl.netOperatingProfit >= 0 ? 'rw-num-ok' : 'rw-num-danger'}>
                      {formatGroupedPersian(Math.round(cashbox.pnl.netOperatingProfit))} ریال
                    </span>
                  }
                  hint="سود ناخالص منهای هزینه‌های جاری"
                />
              </div>

              <div className="rw-cashbox-split">
                <article className="pw-panel">
                  <div className="pw-panel-head">
                    <div className="pw-panel-head-title">
                      <span className="pw-panel-icon">
                        <PwIcon name="arrow-down" size={17} />
                      </span>
                      <div className="pw-panel-head-text">
                        <h3>ورودی‌های دوره (فروش + درآمد متفرقه)</h3>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <PwButton variant="secondary" size="xs" icon="file-spreadsheet" onClick={exportCashboxCsv}>
                        خروجی CSV صندوق
                      </PwButton>
                      <PwButton variant="secondary" size="xs" icon="printer" onClick={printCashboxThermal}>
                        چاپ Z-Report (۸۰mm)
                      </PwButton>
                      {onNavigate && (
                        <PwButton variant="primary" size="xs" icon="external-link" onClick={() => onNavigate('cashbox')}>
                          مدیریت صندوق
                        </PwButton>
                      )}
                    </div>
                  </div>
                  <div className="pw-panel-body">
                    <div className="rw-metric-list">
                      <div className="rw-metric-line">
                        <span>فروش نقدی (صندوق)</span>
                        <strong>{money(cashbox.autoInflow.cash)}</strong>
                      </div>
                      <div className="rw-metric-line">
                        <span>فروش کارت‌خوان</span>
                        <strong>{money(cashbox.autoInflow.card)}</strong>
                      </div>
                      <div className="rw-metric-line">
                        <span>فروش انتقال بانکی</span>
                        <strong>{money(cashbox.autoInflow.transfer)}</strong>
                      </div>
                      <div className="rw-metric-line">
                        <span>درآمد متفرقهٔ ثبت‌شده در صندوق</span>
                        <strong className="rw-num-ok">{money(cashbox.manual.totalManualIncome)}</strong>
                      </div>
                    </div>
                  </div>
                </article>

                <article className="pw-panel">
                  <div className="pw-panel-head">
                    <div className="pw-panel-head-title">
                      <span className="pw-panel-icon">
                        <PwIcon name="arrow-up" size={17} />
                      </span>
                      <div className="pw-panel-head-text">
                        <h3>خروجی‌های دوره (خرید تأمین‌کننده + هزینه جاری)</h3>
                      </div>
                    </div>
                  </div>
                  <div className="pw-panel-body">
                    <div className="rw-metric-list">
                      <div className="rw-metric-line">
                        <span>پرداخت نقدی به تأمین‌کنندگان</span>
                        <strong>{money(cashbox.autoOutflow.supplierCash)}</strong>
                      </div>
                      <div className="rw-metric-line">
                        <span>پرداخت کارت‌خوان به تأمین‌کنندگان</span>
                        <strong>{money(cashbox.autoOutflow.supplierCard)}</strong>
                      </div>
                      <div className="rw-metric-line">
                        <span>پرداخت انتقالی به تأمین‌کنندگان</span>
                        <strong>{money(cashbox.autoOutflow.supplierTransfer)}</strong>
                      </div>
                      <div className="rw-metric-line">
                        <span>هزینه‌های جاری (نقد + بانک)</span>
                        <strong className="rw-num-danger">
                          {money(cashbox.manual.totalOperatingExpenses)}
                        </strong>
                      </div>
                    </div>
                  </div>
                </article>
              </div>

              <div className="rw-grid-2">
                <article className="pw-panel">
                  <div className="pw-panel-head">
                    <div className="pw-panel-head-title">
                      <span className="pw-panel-icon">
                        <PwIcon name="pie-chart" size={17} />
                      </span>
                      <div className="pw-panel-head-text">
                        <h3>تفکیک هزینه‌های جاری بر اساس دسته</h3>
                      </div>
                    </div>
                  </div>
                  <div className="pw-panel-body pw-panel-body--flush">
                    {cashbox.expensesByCategory.length ? (
                      <div className="pw-table-wrap">
                        <table className="pw-table">
                          <thead>
                            <tr>
                              <th>دسته هزینه</th>
                              <th>تعداد</th>
                              <th>مبلغ</th>
                              <th>سهم</th>
                            </tr>
                          </thead>
                          <tbody>
                            {cashbox.expensesByCategory.map((row) => (
                              <tr key={row.category}>
                                <td>
                                  <b>{row.category}</b>
                                </td>
                                <td>{formatPersianNumber(row.count)}</td>
                                <td className="rw-num-danger">{money(row.amount)}</td>
                                <td>
                                  <PwBadge tone="warn">{formatPersianNumber(row.percent ?? 0)}٪</PwBadge>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <p className="rw-empty">در این بازه هزینهٔ جاری ثبت نشده است.</p>
                    )}
                  </div>
                </article>

                <article className="pw-panel">
                  <div className="pw-panel-head">
                    <div className="pw-panel-head-title">
                      <span className="pw-panel-icon">
                        <PwIcon name="list" size={17} />
                      </span>
                      <div className="pw-panel-head-text">
                        <h3>آخرین تراکنش‌های دستی صندوق</h3>
                      </div>
                    </div>
                  </div>
                  <div className="pw-panel-body pw-panel-body--flush">
                    {cashbox.entries.length ? (
                      <div className="pw-table-wrap">
                        <table className="pw-table">
                          <thead>
                            <tr>
                              <th>عنوان</th>
                              <th>دسته</th>
                              <th>نوع</th>
                              <th>تاریخ</th>
                              <th>مبلغ</th>
                            </tr>
                          </thead>
                          <tbody>
                            {cashbox.entries.slice(0, 20).map((entry) => (
                              <tr key={entry.id}>
                                <td>
                                  <b>{entry.title}</b>
                                </td>
                                <td>{entry.category}</td>
                                <td>
                                  <PwBadge tone={entry.type === 'income' ? 'ok' : 'danger'}>
                                    {entry.type === 'income' ? 'درآمد' : 'هزینه'}
                                  </PwBadge>
                                </td>
                                <td>{entry.date}</td>
                                <td className={entry.type === 'income' ? 'rw-num-ok' : 'rw-num-danger'}>
                                  {money(entry.amount)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <p className="rw-empty">تراکنشی در این بازه ثبت نشده است.</p>
                    )}
                  </div>
                </article>
              </div>
            </>
          ) : (
            <article className="pw-panel">
              <div className="pw-panel-body">
                <p className="rw-empty">اطلاعات صندوق در دسترس نیست یا در حال بارگذاری است.</p>
              </div>
            </article>
          )}
        </>
      )}

      {/* 9) Tab: نمودارها و فعالیت */}
      {activeTab === 'charts' && (
        <>
          <div className="rw-grid-2">
            <article className="pw-panel">
              <div className="pw-panel-head">
                <div className="pw-panel-head-title">
                  <span className="pw-panel-icon">
                    <PwIcon name="chart" size={17} />
                  </span>
                  <div className="pw-panel-head-text">
                    <h3>روند ماهانهٔ فروش</h3>
                  </div>
                </div>
                <PwBadge tone="neutral">شمسی</PwBadge>
              </div>
              <div className="pw-panel-body">
                <Suspense fallback={<div className="dashboard-chart-loading">در حال آماده‌سازی نمودار…</div>}>
                  <SalesChart
                    data={monthlySales(sales?.invoices ?? []).map((bucket) => ({
                      ...bucket,
                      revenue: String(bucket.revenue),
                      paid: String(bucket.paid),
                    }))}
                  />
                </Suspense>
              </div>
            </article>
            <article className="pw-panel">
              <div className="pw-panel-head">
                <div className="pw-panel-head-title">
                  <span className="pw-panel-icon">
                    <PwIcon name="pie-chart" size={17} />
                  </span>
                  <div className="pw-panel-head-text">
                    <h3>سهم برندها از سود</h3>
                  </div>
                </div>
                <PwBadge tone="neutral">دونات</PwBadge>
              </div>
              <div className="pw-panel-body">
                <DonutChart data={profitShare(profit?.brands ?? [])} />
              </div>
            </article>
          </div>

          <article className="pw-panel">
            <div className="pw-panel-head">
              <div className="pw-panel-head-title">
                <span className="pw-panel-icon">
                  <PwIcon name="history" size={17} />
                </span>
                <div className="pw-panel-head-text">
                  <h3>آخرین Auditها</h3>
                </div>
              </div>
              <PwBadge tone="neutral">۲۰ مورد اخیر</PwBadge>
            </div>
            <div className="pw-panel-body pw-panel-body--flush">
              {audit.length ? (
                <div className="pw-table-wrap">
                  <table className="pw-table">
                    <thead>
                      <tr>
                        <th>بخش</th>
                        <th>عملیات</th>
                        <th>کاربر</th>
                        <th>زمان</th>
                      </tr>
                    </thead>
                    <tbody>
                      {audit.map((row) => (
                        <tr key={String(row.id)}>
                          <td>{row.entityType}</td>
                          <td>
                            <PwBadge tone="neutral">{row.action}</PwBadge>
                          </td>
                          <td>{row.user?.name ?? 'سیستم'}</td>
                          <td>{new Date(row.createdAt).toLocaleString('fa-IR')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="rw-empty">رویدادی ثبت نشده است.</p>
              )}
            </div>
          </article>
        </>
      )}
    </section>
  );
}
