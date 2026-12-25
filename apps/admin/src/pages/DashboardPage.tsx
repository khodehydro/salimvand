import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import '../products-workspace.css';
import './dashboard-workspace.css';
import { formatPersianNumber } from '@salimvand/shared';
import { locationChip } from '../lib/location-label';
import { api, downloadFile } from '../lib/api';
import type { AdminPage } from '../lib/admin-route';
import { DonutChart } from '@salimvand/ui';
import {
  brandComposition,
  categoryComposition,
  debtReminderMessage,
  totalDebt,
} from '../lib/dashboard-metrics';
import { FaNumberInput } from '../components/FaNumberInput';
import {
  PwBadge,
  PwButton,
  PwIcon,
  PwIconButton,
  PwKpiCard,
  PwModalBackdrop,
  PwSegmented,
  type PwIconName,
  type PwTone,
} from '../components/products-ui';
import type { ProfitTrend } from './DashboardCharts';

const DashboardCharts = {
  SalesChart: lazy(() =>
    import('./DashboardCharts').then((module) => ({ default: module.SalesChart })),
  ),
  InventoryChart: lazy(() =>
    import('./DashboardCharts').then((module) => ({ default: module.InventoryChart })),
  ),
  ProfitChart: lazy(() =>
    import('./DashboardCharts').then((module) => ({ default: module.ProfitChart })),
  ),
};

type Summary = {
  products: number;
  inventoryItems: number;
  lowStock: number;
  lowStockItems: Array<{
    id: string;
    quantity: number;
    minStock: number | null;
    product: { name: string; code: string };
    brand?: { name: string } | null;
    location?: { code: string; name: string; parent?: { name: string } | null } | null;
  }>;
  stockComposition: StockRow[];
  categoryComposition: Array<{
    quantity: number;
    product?: { category?: { name?: string } | null } | null;
  }>;
  unpaidInvoices?: number;
  productsWithoutImages?: number;
  productsWithoutPartNumber?: number;
  productsWithoutVehicles?: number;
  productsWithoutBrand?: number;
  inventoryWithoutLocation?: number;
  productsWithoutSalePrice?: number;
  pendingPurchases?: number;
  todaySales?: string;
  todayReceived?: string;
  todayInvoiceCount?: number;
  dueChecks?: Array<{
    id: string;
    checkNumber?: string | null;
    bank?: string | null;
    amount: string;
    dueDate: string;
    invoice: {
      id: string;
      number: string;
      customerName?: string | null;
      customerMobile?: string | null;
    };
    customerMobile?: string | null;
  }>;
  recentTransactions: Array<{
    id: string;
    type: string;
    quantityChange: number;
    quantityAfter?: number;
    createdAt: string;
    item?: { product?: { name: string }; brand?: { name: string } };
  }>;
};

type Trend = { date: string; revenue: string; paid: string; invoiceCount: number };
type Debtor = { id: string; name: string; mobile: string; debt: string; invoiceCount: number };
type StockRow = { quantity: number; minStock?: number | null; brand?: { name: string } | null };
type Health = {
  channels: Record<string, { configured: boolean; provider: string | null }>;
  queue: Record<string, number>;
};
type FailedNotification = { id: string; failedReason: string; type: string; attemptsMade: number };
/** GET /dashboard/system — server RAM/disk usage (managers only). */
type SystemStats = {
  memory: { total: number; used: number; free: number };
  disk: { total: number; used: number; free: number } | null;
  uptimeSeconds: number;
};

const channelLabels: Record<string, string> = {
  sms: 'پیامک فاکتور',
  telegram: 'ربات تلگرام',
  bale: 'بله',
};
const channelIcons: Record<string, PwIconName> = {
  sms: 'sms',
  telegram: 'send',
  bale: 'megaphone',
};
type InventoryTrend = { date: string; inbound: number; outbound: number; returns: number };
const transactionLabels: Record<string, string> = {
  initial: 'موجودی اولیه',
  purchase: 'ورود کالا',
  sale: 'فروش',
  return: 'مرجوعی',
  adjustment: 'اصلاح موجودی',
  transfer: 'جابه‌جایی قفسه',
};
const faNum = (value: number | string) => new Intl.NumberFormat('fa-IR').format(Number(value));
const gigabytes = (bytes: number) => faNum(Math.round((bytes / 1024 ** 3) * 10) / 10);
const money = (value: number | string) => `${faNum(value)} ریال`;
/** Compact money for KPI values: ۴۸٫۶ میلیون ریال / ۱٫۲ میلیارد ریال */
const moneyCompact = (value: number) => {
  if (Math.abs(value) >= 1_000_000_000)
    return `${faNum(Math.round(value / 100_000_000) / 10)} میلیارد ریال`;
  if (Math.abs(value) >= 1_000_000) return `${faNum(Math.round(value / 100_000) / 10)} میلیون ریال`;
  return money(value);
};
const PERIODS: Array<{ days: 1 | 7 | 30 | 90; label: string }> = [
  { days: 1, label: 'امروز' },
  { days: 7, label: '۷ روز' },
  { days: 30, label: '۳۰ روز' },
  { days: 90, label: '۹۰ روز' },
];

export function DashboardPage({
  canViewSales = true,
  canViewInventory = true,
  canViewProfit = true,
  canViewDebtors = true,
  canViewHealth = true,
  canNotify = true,
  canBackup = false,
  onNavigate,
}: {
  onNavigate?: (page: AdminPage) => void;
  canViewSales?: boolean;
  canViewInventory?: boolean;
  canViewProfit?: boolean;
  canViewDebtors?: boolean;
  canViewHealth?: boolean;
  canNotify?: boolean;
  canBackup?: boolean;
}) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [trend, setTrend] = useState<Trend[]>([]);
  const [inventoryTrend, setInventoryTrend] = useState<InventoryTrend[]>([]);
  const [profitTrend, setProfitTrend] = useState<ProfitTrend[]>([]);
  const [periodDays, setPeriodDays] = useState<1 | 7 | 30 | 90>(30);
  const [debtors, setDebtors] = useState<Debtor[]>([]);
  const [health, setHealth] = useState<Health | null>(null);
  const [failedNotifications, setFailedNotifications] = useState<FailedNotification[]>([]);
  const [system, setSystem] = useState<SystemStats | null>(null);
  const [payingDebtor, setPayingDebtor] = useState<Debtor | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('cash');
  const [payBusy, setPayBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [backupOpen, setBackupOpen] = useState(false);
  const [backupProgress, setBackupProgress] = useState(0);
  const [backupDone, setBackupDone] = useState(false);
  const [backupError, setBackupError] = useState('');

  const startBackup = async () => {
    setBackupOpen(true);
    setBackupDone(false);
    setBackupError('');
    setBackupProgress(5);
    try {
      await api('/settings/backup/run', { method: 'PUT' });
      const timer = window.setInterval(async () => {
        try {
          const result = await api<{ data: { status: string; progress?: number } | null }>(
            '/settings/backup/status',
          );
          if (result.data?.progress) setBackupProgress(result.data.progress);
          if (result.data?.status === 'success') {
            window.clearInterval(timer);
            setBackupProgress(100);
            setBackupDone(true);
          } else if (result.data?.status === 'failed') {
            window.clearInterval(timer);
            setBackupError('پشتیبان‌گیری ناموفق بود');
          } else {
            setBackupProgress((value) => Math.min(value + 8, 92));
          }
        } catch {
          window.clearInterval(timer);
          setBackupError('دریافت وضعیت پشتیبان‌گیری ناموفق بود');
        }
      }, 1500);
    } catch (e) {
      setBackupError((e as Error).message);
    }
  };

  const query = useMemo(() => {
    const to = new Date();
    const from = new Date(to.getTime() - (periodDays - 1) * 86_400_000);
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    return `?from=${iso(from)}&to=${iso(to)}`;
  }, [periodDays]);
  const periodLabel = PERIODS.find((p) => p.days === periodDays)?.label ?? '۳۰ روز';

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [s, t, i, p, d, h, n, sys] = await Promise.all([
        api<{ data: Summary }>('/dashboard/summary'),
        canViewSales
          ? api<{ data: Trend[] }>(`/dashboard/sales-trend${query}`)
          : Promise.resolve({ data: [] as Trend[] }),
        canViewInventory
          ? api<{ data: InventoryTrend[] }>(`/dashboard/inventory-trend${query}`)
          : Promise.resolve({ data: [] as InventoryTrend[] }),
        canViewProfit
          ? api<{ data: ProfitTrend[] }>(`/dashboard/profit-trend${query}`)
          : Promise.resolve({ data: [] as ProfitTrend[] }),
        canViewDebtors
          ? api<{ data: Debtor[] }>('/customers/debtors')
          : Promise.resolve({ data: [] as Debtor[] }),
        canViewHealth
          ? api<{ data: Health }>('/notifications/health')
          : Promise.resolve({ data: null as Health | null }),
        canNotify
          ? api<{ data: FailedNotification[] }>('/notifications/failed?limit=10')
          : Promise.resolve({ data: [] as FailedNotification[] }),
        canViewHealth
          ? api<{ data: SystemStats }>('/dashboard/system')
          : Promise.resolve({ data: null as SystemStats | null }),
      ]);
      setSummary(s.data);
      setTrend(t.data);
      setInventoryTrend(i.data);
      setProfitTrend(p.data);
      setDebtors(d.data);
      setHealth(h.data);
      setFailedNotifications(n.data);
      setSystem(sys.data);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const submitDebtorPayment = async () => {
    if (!payingDebtor) return;
    const amountNum = Number(payAmount);
    const debtNum = Number(payingDebtor.debt);
    if (!Number.isInteger(amountNum) || amountNum <= 0 || amountNum > debtNum) {
      setNotice('مبلغ پرداخت معتبر و کمتر یا مساوی بدهی فعلی است.');
      return;
    }
    setPayBusy(true);
    try {
      const res = await api<{ data: { remainingDebt?: string | number } }>(
        `/customers/${payingDebtor.id}/payments`,
        {
          method: 'POST',
          body: JSON.stringify({ amount: String(amountNum), method: payMethod }),
        },
      );
      const remaining = money(Number(res.data?.remainingDebt ?? 0));
      setPayingDebtor(null);
      setPayAmount('');
      setNotice(`پرداخت ${payingDebtor.name} با موفقیت ثبت شد · ماندهٔ جدید: ${remaining}`);
      await load();
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setPayBusy(false);
    }
  };

  // KPI deltas: compare the latest day of the trend with the day before.
  const last = trend.at(-1);
  const prev = trend.at(-2);
  const revenueToday = last ? Number(last.revenue) : 0;
  const revenueDelta =
    last && prev && Number(prev.revenue) > 0
      ? Math.round(((Number(last.revenue) - Number(prev.revenue)) / Number(prev.revenue)) * 100)
      : null;
  const invoiceToday = last?.invoiceCount ?? 0;
  const invoiceDelta = last && prev ? invoiceToday - prev.invoiceCount : null;
  const donutData = categoryComposition(summary?.categoryComposition ?? []);
  const donutFallback = donutData.length
    ? donutData
    : brandComposition(summary?.stockComposition ?? []);
  const todayLabel = new Intl.DateTimeFormat('fa-IR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date());
  const timeLabel = (iso: string) =>
    new Intl.DateTimeFormat('fa-IR', { hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

  const todayStr = new Date().toDateString();
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowStr = tomorrow.toDateString();
  const todayChecks =
    summary?.dueChecks?.filter((c) => new Date(c.dueDate).toDateString() === todayStr) ?? [];
  const tomorrowChecks =
    summary?.dueChecks?.filter((c) => new Date(c.dueDate).toDateString() === tomorrowStr) ?? [];
  const overdueChecks =
    summary?.dueChecks?.filter((c) => new Date(c.dueDate) < new Date(new Date().setHours(0, 0, 0, 0))) ??
    [];
  const todayAmount = todayChecks.reduce((sum, c) => sum + Number(c.amount), 0);
  const tomorrowAmount = tomorrowChecks.reduce((sum, c) => sum + Number(c.amount), 0);
  const overdueAmount = overdueChecks.reduce((sum, c) => sum + Number(c.amount), 0);

  const dailyTasks: Array<{
    label: string;
    count: number;
    page: AdminPage;
    tone: 'warn' | 'danger' | 'neutral' | 'ok';
    detail?: string;
  }> = [
    { label: 'اقلام زیر حداقل موجودی', count: summary?.lowStock ?? 0, page: 'inventory', tone: 'warn' },
    { label: 'فاکتور پرداخت‌نشده', count: summary?.unpaidInvoices ?? 0, page: 'invoices', tone: 'danger' },
    {
      label: 'چک امروز',
      count: todayChecks.length,
      page: 'reports',
      tone: 'danger',
      detail: todayAmount ? money(todayAmount) : undefined,
    },
    {
      label: 'چک فردا (۱ روز مانده)',
      count: tomorrowChecks.length,
      page: 'reports',
      tone: 'warn',
      detail: tomorrowAmount ? money(tomorrowAmount) : undefined,
    },
    {
      label: 'چک معوق',
      count: overdueChecks.length,
      page: 'reports',
      tone: 'danger',
      detail: overdueAmount ? money(overdueAmount) : undefined,
    },
    { label: 'ارسال پیام ناموفق', count: failedNotifications.length, page: 'messaging', tone: 'danger' },
    {
      label: 'محصول بدون تصویر',
      count: summary?.productsWithoutImages ?? 0,
      page: 'products',
      tone: 'neutral',
    },
    {
      label: 'قلم بدون قفسه',
      count: summary?.inventoryWithoutLocation ?? 0,
      page: 'inventory',
      tone: 'neutral',
    },
    {
      label: 'خرید نیازمند پیگیری',
      count: summary?.pendingPurchases ?? 0,
      page: 'purchases',
      tone: 'neutral',
    },
  ];
  const activeTasks = dailyTasks.filter((t) => t.count > 0);

  const qualityItems: Array<[string, number]> = [
    ['بدون تصویر', summary?.productsWithoutImages ?? 0],
    ['بدون شماره فنی', summary?.productsWithoutPartNumber ?? 0],
    ['بدون خودروی سازگار', summary?.productsWithoutVehicles ?? 0],
    ['بدون برند', summary?.productsWithoutBrand ?? 0],
    ['بدون قفسه', summary?.inventoryWithoutLocation ?? 0],
    ['بدون قیمت فروش', summary?.productsWithoutSalePrice ?? 0],
  ];

  const hasChecksInDaily =
    todayChecks.length > 0 || tomorrowChecks.length > 0 || overdueChecks.length > 0;
  const hasAnyDueChecks = Boolean(summary?.dueChecks?.length);
  const allDueChecksHandledInDaily =
    hasAnyDueChecks &&
    (summary?.dueChecks?.every((c) => {
      const ds = new Date(c.dueDate).toDateString();
      return ds === todayStr || ds === tomorrowStr || new Date(c.dueDate) < new Date(new Date().setHours(0, 0, 0, 0));
    }) ?? false);
  const showSeparateDueChecksPanel = hasAnyDueChecks && !allDueChecksHandledInDaily;

  const effectiveTodaySales = Number(summary?.todaySales ?? 0) || revenueToday;
  const effectiveTodayInvoices = summary?.todayInvoiceCount || invoiceToday;
  const effectiveTodayReceived = Number(summary?.todayReceived ?? 0);

  return (
    <section className="dashboard-workspace dash-workspace">
      {/* 1) Unified Workspace Header */}
      <header className="pw-header">
        <div className="pw-header-title">
          <span className="pw-header-emblem" aria-hidden="true">
            <PwIcon name="grid" size={20} />
          </span>
          <div className="pw-header-text">
            <span className="dw-eyebrow">
              <span>خانه</span>
              <span className="dw-eyebrow-sep">·</span>
              <span>امروز، {todayLabel}</span>
            </span>
            <h1>داشبورد</h1>
            <p className="pw-header-sub">
              نمای یکپارچهٔ فروش روزانه، نقدینگی، چک‌های سررسید، موجودی انبار و سلامت سیستم
            </p>
          </div>
        </div>

        <div className="pw-header-actions">
          <PwSegmented
            value={String(periodDays) as '1' | '7' | '30' | '90'}
            onChange={(next) => setPeriodDays(Number(next) as 1 | 7 | 30 | 90)}
            ariaLabel="بازهٔ گزارش"
            size="sm"
            options={PERIODS.map((p) => ({
              value: String(p.days) as '1' | '7' | '30' | '90',
              label: p.label,
            }))}
          />
          {onNavigate && (
            <PwButton variant="secondary" size="sm" icon="wallet" onClick={() => onNavigate('cashbox')}>
              صندوق و هزینه‌ها
            </PwButton>
          )}
          {onNavigate && canViewInventory && (
            <PwButton
              variant="secondary"
              size="sm"
              icon="truck"
              onClick={() => {
                window.location.hash = '#/purchases?tab=reorder';
                onNavigate('purchases');
              }}
            >
              پیشنهاد خرید
            </PwButton>
          )}
          {canBackup && (
            <PwButton variant="primary" size="sm" icon="database" onClick={() => void startBackup()}>
              پشتیبان‌گیری
            </PwButton>
          )}
          <PwIconButton
            icon="refresh"
            label="به‌روزرسانی"
            disabled={loading}
            onClick={() => void load()}
          />
        </div>
      </header>

      {/* Notices */}
      {error && (
        <div className="notice is-danger" role="alert">
          <span className="pw-notice-body">
            <PwIcon name="alert" size={16} />
            <span>{error}</span>
          </span>
        </div>
      )}
      {loading && !summary && (
        <div className="notice is-info" role="status">
          <span className="pw-notice-body">
            <PwIcon name="refresh" size={16} />
            <span>در حال دریافت اطلاعات داشبورد...</span>
          </span>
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

      {/* 2) Single Unified Operational KPI Strip */}
      <section className="pw-kpis" aria-label="خلاصهٔ عملیاتی امروز">
        {canViewSales ? (
          <PwKpiCard
            icon="cash"
            tone="brand"
            label="فروش امروز"
            value={effectiveTodaySales ? moneyCompact(effectiveTodaySales) : '۰ ریال'}
            hint={
              revenueDelta !== null ? (
                <span>
                  {faNum(effectiveTodayInvoices)} فاکتور ·{' '}
                  <span className={`${revenueDelta >= 0 ? 'dw-num-ok' : 'dw-num-danger'} pw-inline-icon`}>
                    <PwIcon name={revenueDelta >= 0 ? 'trend-up' : 'trend-down'} size={13} /> {faNum(Math.abs(revenueDelta))}٪ نسبت به دیروز
                  </span>
                </span>
              ) : (
                `${faNum(effectiveTodayInvoices)} فاکتور صادرشده`
              )
            }
          />
        ) : (
          <PwKpiCard
            icon="package"
            tone="brand"
            label="محصولات فعال"
            value={summary ? faNum(summary.products) : '—'}
            hint="کالای قابل فروش"
          />
        )}

        {canViewSales ? (
          <PwKpiCard
            icon="wallet"
            tone="ok"
            label="دریافت‌شده امروز"
            value={money(effectiveTodayReceived)}
            hint="پرداخت‌های ثبت‌شده امروز"
          />
        ) : (
          <PwKpiCard
            icon="warehouse"
            tone="ok"
            label="اقلام موجودی"
            value={summary ? faNum(summary.inventoryItems) : '—'}
            hint="اقلام فعال انبار"
          />
        )}

        <PwKpiCard
          icon="receipt"
          tone="warn"
          label="فاکتورهای باز"
          value={faNum(summary?.unpaidInvoices ?? 0)}
          hint={
            canViewDebtors && debtors.length > 0
              ? `مجموع بدهی مشتریان: ${moneyCompact(totalDebt(debtors))}`
              : 'نیازمند پیگیری پرداخت'
          }
          alert={(summary?.unpaidInvoices ?? 0) > 0}
          onClick={onNavigate ? () => onNavigate('invoices') : undefined}
        />

        <PwKpiCard
          icon="alert"
          tone="danger"
          label="هشدار کمبود موجودی"
          value={`${summary ? faNum(summary.lowStock) : '—'} قلم`}
          hint="بر اساس حداقل موجودی"
          alert={(summary?.lowStock ?? 0) > 0}
          onClick={onNavigate && canViewInventory ? () => onNavigate('inventory') : undefined}
        />
      </section>

      {/* 3) Compact Operational Alerts & Due Checks Strip */}
      <div className="dw-ops-strip" aria-label="وضعیت سریع چک‌ها و مطالبات">
        <div className={`dw-op-pill ${todayChecks.length > 0 ? 'is-danger' : 'is-ok'}`.trim()}>
          <span className="dw-op-icon">
            <PwIcon name="calendar" size={16} />
          </span>
          <span className="dw-op-text">
            <small>چک‌های امروز</small>
            <strong>
              {faNum(todayChecks.length)} فقره{todayAmount ? ` · ${moneyCompact(todayAmount)}` : ''}
            </strong>
          </span>
        </div>

        {tomorrowChecks.length > 0 && (
          <div className="dw-op-pill is-warn">
            <span className="dw-op-icon">
              <PwIcon name="clock" size={16} />
            </span>
            <span className="dw-op-text">
              <small>چک‌های فردا (۱ روز مانده)</small>
              <strong>
                {faNum(tomorrowChecks.length)} فقره · {moneyCompact(tomorrowAmount)}
              </strong>
            </span>
          </div>
        )}

        {overdueChecks.length > 0 && (
          <div className="dw-op-pill is-danger">
            <span className="dw-op-icon">
              <PwIcon name="alert" size={16} />
            </span>
            <span className="dw-op-text">
              <small>چک‌های معوق</small>
              <strong>
                {faNum(overdueChecks.length)} فقره · {moneyCompact(overdueAmount)}
              </strong>
            </span>
          </div>
        )}

        {canViewSales && (
          <div className="dw-op-pill is-brand">
            <span className="dw-op-icon">
              <PwIcon name="file-text" size={16} />
            </span>
            <span className="dw-op-text">
              <small>روند فاکتور امروز</small>
              <strong>
                {faNum(effectiveTodayInvoices)} فاکتور
                {invoiceDelta !== null && invoiceDelta !== 0
                  ? ` (${faNum(Math.abs(invoiceDelta))} ${invoiceDelta > 0 ? 'بیشتر' : 'کمتر'} از دیروز)`
                  : ''}
              </strong>
            </span>
          </div>
        )}

        {canViewDebtors && (
          <button
            type="button"
            className={`dw-op-pill ${debtors.length > 0 ? 'is-warn' : 'is-ok'}`.trim()}
            onClick={() => onNavigate?.('customers')}
          >
            <span className="dw-op-icon">
              <PwIcon name="user" size={16} />
            </span>
            <span className="dw-op-text">
              <small>مشتریان بدهکار</small>
              <strong>
                {faNum(debtors.length)} مشتری
                {debtors.length > 0 ? ` · ${moneyCompact(totalDebt(debtors))}` : ''}
              </strong>
            </span>
          </button>
        )}
      </div>

      {/* 4) Daily Tasks (+ Due Checks when present) & Low Stock */}
      <div className="dw-grid-2b">
        <section className="pw-panel" aria-labelledby="daily-work-title">
          <div className="pw-panel-head">
            <div className="pw-panel-title">
              <span className={`pw-panel-icon ${activeTasks.length > 0 ? 'is-warn' : 'is-ok'}`.trim()}>
                <PwIcon name="check-square" size={17} />
              </span>
              <div>
                <h2 id="daily-work-title">
                  کارهای امروز
                  <PwBadge tone={activeTasks.length > 0 ? 'warn' : 'ok'}>
                    {faNum(activeTasks.length)} مورد نیازمند بررسی
                  </PwBadge>
                </h2>
                <p>مواردی که بهتر است پیش از پایان امروز بررسی و پیگیری شوند</p>
              </div>
            </div>
          </div>

          <div className="pw-panel-body">
            {activeTasks.length > 0 ? (
              <div className="dw-task-list">
                {activeTasks.map((task) => (
                  <button
                    type="button"
                    className={`dw-task-btn is-${task.tone}`}
                    key={task.label}
                    onClick={() => onNavigate?.(task.page)}
                  >
                    <span className="dw-task-dot" />
                    <span className="dw-task-label" title={task.detail ? `${task.label} · ${task.detail}` : task.label}>
                      {task.label}
                      {task.detail ? ` · ${task.detail}` : ''}
                    </span>
                    <span className="dw-task-count">{faNum(task.count)}</span>
                    <span className="dw-task-arrow"><PwIcon name="arrow-left" size={14} /></span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="pw-empty">
                <span className="pw-empty-icon">
                  <PwIcon name="check-circle" size={20} />
                </span>
                <strong>همهٔ کارهای فوری امروز در وضعیت مطلوب هستند</strong>
                <p>مورد فوری برای پیگیری باقی نمانده است.</p>
              </div>
            )}

            {hasChecksInDaily && (
              <div className="dw-checks-wrap">
                <div className="dw-checks-heading">
                  <strong>جزئیات چک‌های سررسید</strong>
                  {onNavigate && (
                    <PwButton
                      variant="ghost"
                      size="xs"
                      icon="receipt"
                      onClick={() => onNavigate('invoices')}
                    >
                      فاکتورها
                    </PwButton>
                  )}
                </div>
                {overdueChecks.length > 0 && (
                  <div className="dw-checks-group">
                    <b className="dw-checks-group-title is-danger">
                      معوق ({faNum(overdueChecks.length)} · {money(overdueAmount)})
                    </b>
                    {overdueChecks.map((check) => (
                      <div className="dw-check-row" key={check.id}>
                        <span>
                          {check.invoice.customerName ?? 'مشتری'} · فاکتور {check.invoice.number} ·{' '}
                          {check.bank ?? 'بانک'} · <b>{money(check.amount)}</b>
                        </span>
                        <div className="dw-check-actions">
                          {check.customerMobile || check.invoice.customerMobile ? (
                            <a
                              className="pw-btn pw-btn--secondary pw-btn--xs"
                              href={`tel:${check.customerMobile ?? check.invoice.customerMobile}`}
                            >
                              <PwIcon name="phone-call" size={13} />
                              <span>تماس</span>
                            </a>
                          ) : null}
                          <a
                            className="pw-btn pw-btn--secondary pw-btn--xs"
                            href={`#/invoices?invoice=${check.invoice.id}`}
                          >
                            <span>فاکتور</span>
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {todayChecks.length > 0 && (
                  <div className="dw-checks-group">
                    <b className="dw-checks-group-title">
                      امروز ({faNum(todayChecks.length)} · {money(todayAmount)})
                    </b>
                    {todayChecks.map((check) => (
                      <div className="dw-check-row" key={check.id}>
                        <span>
                          {check.invoice.customerName ?? 'مشتری'} · فاکتور {check.invoice.number} ·{' '}
                          {check.bank ?? 'بانک'} · <b>{money(check.amount)}</b>
                        </span>
                        <div className="dw-check-actions">
                          {check.customerMobile || check.invoice.customerMobile ? (
                            <a
                              className="pw-btn pw-btn--secondary pw-btn--xs"
                              href={`tel:${check.customerMobile ?? check.invoice.customerMobile}`}
                            >
                              <PwIcon name="phone-call" size={13} />
                              <span>تماس</span>
                            </a>
                          ) : null}
                          <a
                            className="pw-btn pw-btn--secondary pw-btn--xs"
                            href={`#/invoices?invoice=${check.invoice.id}`}
                          >
                            <span>فاکتور</span>
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {tomorrowChecks.length > 0 && (
                  <div className="dw-checks-group">
                    <b className="dw-checks-group-title is-warn">
                      فردا - ۱ روز مانده ({faNum(tomorrowChecks.length)} · {money(tomorrowAmount)})
                    </b>
                    {tomorrowChecks.map((check) => (
                      <div className="dw-check-row" key={check.id}>
                        <span>
                          {check.invoice.customerName ?? 'مشتری'} · فاکتور {check.invoice.number} ·{' '}
                          {check.bank ?? 'بانک'} · <b>{money(check.amount)}</b>
                        </span>
                        <div className="dw-check-actions">
                          {check.customerMobile || check.invoice.customerMobile ? (
                            <a
                              className="pw-btn pw-btn--secondary pw-btn--xs"
                              href={`tel:${check.customerMobile ?? check.invoice.customerMobile}`}
                            >
                              <PwIcon name="phone-call" size={13} />
                              <span>تماس</span>
                            </a>
                          ) : null}
                          <a
                            className="pw-btn pw-btn--secondary pw-btn--xs"
                            href={`#/invoices?invoice=${check.invoice.id}`}
                          >
                            <span>فاکتور</span>
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        <section className="pw-panel" aria-labelledby="low-stock-title">
          <div className="pw-panel-head">
            <div className="pw-panel-title">
              <span className="pw-panel-icon is-warn">
                <PwIcon name="alert" size={17} />
              </span>
              <div>
                <h2 id="low-stock-title">
                  کمبود موجودی
                  {summary && summary.lowStock > 0 && (
                    <PwBadge tone="danger">{faNum(summary.lowStock)} قلم</PwBadge>
                  )}
                </h2>
                <p>اقلامی که به حداقل موجودی رسیده‌اند</p>
              </div>
            </div>
            <div className="dw-quick-actions">
              <a className="pw-btn pw-btn--secondary pw-btn--xs" href="#/purchases?tab=reorder">
                <span>پیشنهاد خرید</span>
              </a>
              {canViewInventory && (
                <a className="pw-btn pw-btn--ghost pw-btn--xs" href="#/inventory">
                  <span>انبار</span>
                </a>
              )}
            </div>
          </div>
          <div className="pw-panel-body dw-panel-flush">
            {summary?.lowStockItems.length ? (
              <div className="dw-list">
                {summary.lowStockItems.slice(0, 5).map((row) => {
                  const min = row.minStock ?? 0;
                  const ratio = min > 0 ? Math.min(1, row.quantity / min) : 0;
                  const barClass = row.quantity <= 0 ? '' : ratio <= 0.5 ? 'is-mid' : 'is-ok';
                  return (
                    <div className="dw-list-row" key={row.id}>
                      <span className="dw-thumb">{row.product.name.slice(0, 2)}</span>
                      <span className="dw-row-main">
                        <b>{row.product.name}</b>
                        <small>
                          {row.brand?.name ?? 'بدون برند'}
                          {row.location ? ` · ${locationChip(row.location)}` : ''}
                        </small>
                        <i className={`dw-stockbar ${barClass}`.trim()}>
                          <i style={{ width: `${Math.round(ratio * 100)}%` }} />
                        </i>
                      </span>
                      <PwBadge tone={row.quantity <= 0 ? 'danger' : 'warn'}>
                        {faNum(row.quantity)} از {faNum(min || 0)}
                      </PwBadge>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="pw-empty dw-empty-wrap">
                <span className="pw-empty-icon">
                  <PwIcon name="check-circle" size={20} />
                </span>
                <strong>موجودی انبار در وضعیت مطلوب است</strong>
                <p>هیچ قلمی کمتر از حداقل تعریف‌شده نیست.</p>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* 5) Sales & Composition Charts (Always balanced 2-col grid) */}
      <Suspense fallback={<div className="pw-panel dashboard-chart-loading">در حال آماده‌سازی نمودارها...</div>}>
        <div className="dw-grid-2">
          {canViewSales && (
            <article className="pw-panel">
              <div className="pw-panel-head">
                <div className="pw-panel-title">
                  <span className="pw-panel-icon">
                    <PwIcon name="chart" size={17} />
                  </span>
                  <div>
                    <h2>روند فروش — {periodLabel} گذشته</h2>
                    <p>مقایسهٔ فروش روزانه با میانگین دوره (میلیون ریال)</p>
                  </div>
                </div>
              </div>
              <div className="pw-panel-body">
                <DashboardCharts.SalesChart data={trend} />
              </div>
            </article>
          )}

          <article className="pw-panel">
            <div className="pw-panel-head">
              <div className="pw-panel-title">
                <span className="pw-panel-icon">
                  <PwIcon name="pie-chart" size={17} />
                </span>
                <div>
                  <h2>ترکیب موجودی بر اساس دسته</h2>
                  <p>سهم هر دسته از کل موجودی انبار</p>
                </div>
              </div>
            </div>
            <div className="pw-panel-body">
              <DonutChart data={donutFallback} />
            </div>
          </article>
        </div>

        {/* Optional dedicated upcoming checks panel only when there are future checks not shown above */}
        {showSeparateDueChecksPanel && (
          <article className="pw-panel check-due-card">
            <div className="pw-panel-head">
              <div className="pw-panel-title">
                <span className="pw-panel-icon is-warn">
                  <PwIcon name="credit-card" size={17} />
                </span>
                <div>
                  <h2>
                    سررسید چک‌های پیش‌رو
                    {summary?.dueChecks?.length ? (
                      <PwBadge tone="warn">{faNum(summary.dueChecks.length)} مورد</PwBadge>
                    ) : null}
                  </h2>
                  <p>چک‌های ثبت‌شده در فاکتورهای فروش</p>
                </div>
              </div>
              <a className="pw-btn pw-btn--ghost pw-btn--xs" href="#/invoices">
                <span>همهٔ فاکتورها</span>
                <PwIcon name="chevron-left" size={13} />
              </a>
            </div>
            <div className="pw-panel-body dw-panel-flush">
              <div className="dw-list">
                {summary?.dueChecks?.map((check) => (
                  <div className="dw-list-row" key={check.id}>
                    <span className="dw-thumb">
                      <PwIcon name="credit-card" size={15} />
                    </span>
                    <span className="dw-row-main">
                      <b>فاکتور {check.invoice.number}</b>
                      <small>
                        {check.invoice.customerName ?? 'مشتری حضوری'} ·{' '}
                        {check.bank ?? 'بانک نامشخص'}
                      </small>
                    </span>
                    <PwBadge tone="danger">{money(check.amount)}</PwBadge>
                  </div>
                ))}
              </div>
            </div>
          </article>
        )}

        {/* 6) Debtors & Product Data Quality (Balanced 2-col grid) */}
        <div className={canViewDebtors ? 'dw-grid-2b' : ''}>
          {canViewDebtors && (
            <article className="pw-panel">
              <div className="pw-panel-head">
                <div className="pw-panel-title">
                  <span className="pw-panel-icon is-danger">
                    <PwIcon name="user" size={17} />
                  </span>
                  <div>
                    <h2>
                      مشتریان بدهکار
                      <PwBadge tone={debtors.length > 0 ? 'danger' : 'ok'}>
                        {faNum(debtors.length)} مورد
                      </PwBadge>
                    </h2>
                    <p>امکان دریافت سریع بدهی و ارسال پیامک یادآوری</p>
                  </div>
                </div>
                <a className="pw-btn pw-btn--ghost pw-btn--xs" href="#/customers">
                  <span>همهٔ مشتریان</span>
                  <PwIcon name="chevron-left" size={13} />
                </a>
              </div>
              <div className="pw-panel-body dw-panel-flush">
                {debtors.length ? (
                  <div className="pw-table-wrap">
                    <table className="pw-table">
                      <thead>
                        <tr>
                          <th>مشتری</th>
                          <th>موبایل</th>
                          <th>بدهی</th>
                          <th>عملیات</th>
                        </tr>
                      </thead>
                      <tbody>
                        {debtors.slice(0, 6).map((debtor) => (
                          <tr key={debtor.id}>
                            <td>
                              <b>{debtor.name}</b>
                            </td>
                            <td>
                              <code dir="ltr">{formatPersianNumber(debtor.mobile)}</code>
                            </td>
                            <td className="dw-num-danger">{money(debtor.debt)}</td>
                            <td>
                              <div className="dw-quick-actions">
                                <PwButton
                                  variant="primary"
                                  size="xs"
                                  icon="wallet"
                                  className="invoice-quick-pay"
                                  title="دریافت بدهی سریع - ۳۰ ثانیه"
                                  onClick={() => {
                                    setPayingDebtor(debtor);
                                    setPayAmount(String(debtor.debt));
                                    setPayMethod('cash');
                                  }}
                                >
                                  دریافت بدهی
                                </PwButton>
                                {canNotify ? (
                                  <PwButton
                                    variant="secondary"
                                    size="xs"
                                    icon="sms"
                                    onClick={async () => {
                                      try {
                                        await api('/notifications/test', {
                                          method: 'POST',
                                          body: JSON.stringify({
                                            channel: 'sms',
                                            mobile: debtor.mobile,
                                            message: debtReminderMessage(
                                              debtor.name,
                                              Number(debtor.debt),
                                            ),
                                          }),
                                        });
                                        setNotice(
                                          `یادآوری بدهی برای ${debtor.name} در صف پیامک قرار گرفت.`,
                                        );
                                      } catch (e) {
                                        setNotice((e as Error).message);
                                      }
                                    }}
                                  >
                                    پیامک
                                  </PwButton>
                                ) : null}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="pw-empty dw-empty-wrap">
                    <span className="pw-empty-icon">
                      <PwIcon name="check-circle" size={20} />
                    </span>
                    <strong>مشتری بدهکاری وجود ندارد</strong>
                    <p>تمام حساب‌های تسویه‌نشده در وضعیت صفر هستند.</p>
                  </div>
                )}
              </div>
            </article>
          )}

          <section className="pw-panel" aria-labelledby="data-quality-title">
            <div className="pw-panel-head">
              <div className="pw-panel-title">
                <span className="pw-panel-icon">
                  <PwIcon name="shield" size={17} />
                </span>
                <div>
                  <h2 id="data-quality-title">کنترل کیفیت داده‌های محصولات</h2>
                  <p>موارد ناقص را تکمیل کنید تا جست‌وجو و نمایش سایت دقیق‌تر شود</p>
                </div>
              </div>
              {onNavigate && (
                <PwButton variant="ghost" size="xs" icon="edit" onClick={() => onNavigate('products')}>
                  مدیریت محصولات
                </PwButton>
              )}
            </div>
            <div className="pw-panel-body">
              <div className="dw-quality-grid">
                {qualityItems.map(([label, count]) => (
                  <button
                    type="button"
                    className={`dw-quality-btn ${count > 0 ? 'has-issues' : ''}`.trim()}
                    key={label}
                    onClick={() => onNavigate?.('products')}
                  >
                    <span className="dw-quality-label">{label}</span>
                    <span className="dw-quality-foot">
                      <b className="dw-quality-num">{faNum(count)}</b>
                      <i className="dw-quality-cta pw-inline-icon">ویرایش <PwIcon name="arrow-left" size={12} /></i>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </section>
        </div>

        {/* 7) Recent Inventory Transactions & System Health (Balanced 2-col grid) */}
        <div className="dw-grid-2b">
          <article className="pw-panel">
            <div className="pw-panel-head">
              <div className="pw-panel-title">
                <span className="pw-panel-icon">
                  <PwIcon name="history" size={17} />
                </span>
                <div>
                  <h2>آخرین تراکنش‌های انبار</h2>
                  <p>دفتر کل — غیرقابل تغییر</p>
                </div>
              </div>
            </div>
            <div className="pw-panel-body dw-panel-flush">
              {summary?.recentTransactions.length ? (
                <div className="dw-timeline">
                  {summary.recentTransactions.map((row) => (
                    <div className="dw-tl-item" key={String(row.id)}>
                      <span className="dw-tl-main">
                        <b>
                          {transactionLabels[row.type] ?? row.type} —{' '}
                          {row.item?.product?.name ?? 'قلم موجودی'}
                        </b>
                        <small>
                          {row.item?.brand?.name ?? ''}
                          {row.item?.brand?.name ? ' · ' : ''}
                          {timeLabel(row.createdAt)}
                          {row.quantityAfter !== undefined
                            ? ` · موجودی بعد: ${faNum(row.quantityAfter)}`
                            : ''}
                        </small>
                      </span>
                      <span className={`dw-delta ${row.quantityChange < 0 ? 'is-neg' : 'is-pos'}`}>
                        {row.quantityChange > 0 ? '+' : ''}
                        {faNum(row.quantityChange)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="pw-empty dw-empty-wrap">
                  <span className="pw-empty-icon">
                    <PwIcon name="history" size={20} />
                  </span>
                  <strong>تراکنشی ثبت نشده است</strong>
                  <p>با ثبت ورود یا خروج کالا، گردش انبار اینجا نمایش داده می‌شود.</p>
                </div>
              )}
            </div>
          </article>

          {canViewHealth && (
            <article className="pw-panel">
              <div className="pw-panel-head">
                <div className="pw-panel-title">
                  <span className="pw-panel-icon is-ok">
                    <PwIcon name="server" size={17} />
                  </span>
                  <div>
                    <h2>یکپارچه‌سازی‌ها و سلامت سیستم</h2>
                    <p>وضعیت کانال‌های پیام‌رسانی، صف و منابع سرور</p>
                  </div>
                </div>
                <PwBadge tone="neutral">
                  صف:{' '}
                  {health && Object.keys(health.queue).length
                    ? Object.entries(health.queue)
                        .map(([state, count]) => `${state} ${faNum(count)}`)
                        .join(' · ')
                    : 'خالی'}
                </PwBadge>
              </div>
              <div className="pw-panel-body dw-panel-flush">
                <div className="dw-list">
                  {health
                    ? Object.entries(health.channels).map(([channel, state]) => (
                        <div className="dw-list-row" key={channel}>
                          <span className="dw-thumb">
                            <PwIcon name={channelIcons[channel] ?? 'send'} size={15} />
                          </span>
                          <span className="dw-row-main">
                            <b>{channelLabels[channel] ?? channel}</b>
                            <small>{state.configured ? 'کانال فعال' : 'پیکربندی نشده'}</small>
                          </span>
                          <PwBadge tone={state.configured ? 'ok' : 'danger'}>
                            {state.configured
                              ? `فعال · ${state.provider ?? 'پیکربندی‌شده'}`
                              : 'غیرفعال'}
                          </PwBadge>
                        </div>
                      ))
                    : null}
                  <div className="dw-list-row">
                    <span className="dw-thumb">
                      <PwIcon name="refresh" size={15} />
                    </span>
                    <span className="dw-row-main">
                      <b>صف پیامک</b>
                      <small>پیام‌های در انتظار ارسال</small>
                    </span>
                    <PwBadge tone="ok">پایش‌شده</PwBadge>
                  </div>
                  {system && (
                    <div className="dw-list-row">
                      <span className="dw-thumb">
                        <PwIcon name="server" size={15} />
                      </span>
                      <span className="dw-row-main">
                        <b>حافظهٔ سرور</b>
                        <small>
                          {gigabytes(system.memory.used)} از {gigabytes(system.memory.total)} گیگابایت
                          مصرف‌شده
                        </small>
                        <i
                          className={`dw-stockbar ${
                            system.memory.total
                              ? system.memory.used / system.memory.total > 0.85
                                ? ''
                                : system.memory.used / system.memory.total > 0.6
                                  ? 'is-mid'
                                  : 'is-ok'
                              : ''
                          }`.trim()}
                        >
                          <i
                            style={{
                              width: `${Math.min(100, Math.round((system.memory.used / (system.memory.total || 1)) * 100))}%`,
                            }}
                          />
                        </i>
                      </span>
                      <PwBadge tone="neutral">
                        {faNum(
                          Math.min(
                            100,
                            Math.round((system.memory.used / (system.memory.total || 1)) * 100),
                          ),
                        )}
                        ٪
                      </PwBadge>
                    </div>
                  )}
                  {system?.disk && (
                    <div className="dw-list-row">
                      <span className="dw-thumb">
                        <PwIcon name="database" size={15} />
                      </span>
                      <span className="dw-row-main">
                        <b>فضای دیسک</b>
                        <small>
                          {gigabytes(system.disk.used)} از {gigabytes(system.disk.total)} گیگابایت
                          اشغال‌شده
                        </small>
                        <i
                          className={`dw-stockbar ${
                            system.disk.total
                              ? system.disk.used / system.disk.total > 0.85
                                ? ''
                                : system.disk.used / system.disk.total > 0.6
                                  ? 'is-mid'
                                  : 'is-ok'
                              : ''
                          }`.trim()}
                        >
                          <i
                            style={{
                              width: `${Math.min(100, Math.round((system.disk.used / (system.disk.total || 1)) * 100))}%`,
                            }}
                          />
                        </i>
                      </span>
                      <PwBadge tone="neutral">
                        {faNum(
                          Math.min(
                            100,
                            Math.round((system.disk.used / (system.disk.total || 1)) * 100),
                          ),
                        )}
                        ٪
                      </PwBadge>
                    </div>
                  )}
                </div>
              </div>
            </article>
          )}
        </div>

        {/* 8) Inventory & Profit Lazy Charts (Balanced 2-col grid) */}
        {(canViewInventory || canViewProfit) && (
          <div className="dw-grid-2b">
            {canViewInventory && (
              <article className="pw-panel">
                <div className="pw-panel-head">
                  <div className="pw-panel-title">
                    <span className="pw-panel-icon">
                      <PwIcon name="warehouse" size={17} />
                    </span>
                    <div>
                      <h2>گردش موجودی</h2>
                      <p>ورود، خروج و مرجوعی روزانه</p>
                    </div>
                  </div>
                </div>
                <div className="pw-panel-body">
                  <DashboardCharts.InventoryChart data={inventoryTrend} />
                </div>
              </article>
            )}
            {canViewProfit && (
              <article className="pw-panel">
                <div className="pw-panel-head">
                  <div className="pw-panel-title">
                    <span className="pw-panel-icon is-ok">
                      <PwIcon name="trend-up" size={17} />
                    </span>
                    <div>
                      <h2>روند سود ناخالص</h2>
                      <p>فروش، هزینهٔ خرید و سود روزانه</p>
                    </div>
                  </div>
                </div>
                <div className="pw-panel-body">
                  <DashboardCharts.ProfitChart data={profitTrend} />
                </div>
              </article>
            )}
          </div>
        )}
      </Suspense>

      {/* 9) Backup Progress Modal */}
      {backupOpen && (
        <PwModalBackdrop onClose={() => setBackupOpen(false)}>
          <div
            className="pw-modal pw-modal--sm"
            role="dialog"
            aria-modal="true"
            aria-label="پشتیبان‌گیری کامل"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="pw-modal-head">
              <div className="pw-modal-head-main">
                <span className="pw-modal-head-icon">
                  <PwIcon name="database" size={18} />
                </span>
                <div>
                  <h2>پشتیبان‌گیری کامل</h2>
                  <p>
                    {backupError ||
                      (backupDone
                        ? 'فایل پشتیبان با موفقیت آماده شد.'
                        : 'در حال آماده‌سازی دیتابیس و فایل‌های رسانه‌ای هستیم.')}
                  </p>
                </div>
              </div>
              <PwIconButton icon="x" label="بستن" onClick={() => setBackupOpen(false)} />
            </div>
            <div className="pw-modal-body">
              <div className="dw-backup-track">
                <span style={{ width: `${backupProgress}%` }} />
              </div>
              <div className="dw-backup-meta">
                <strong>{faNum(backupProgress)}٪</strong>
                <span>{backupDone ? 'تکمیل شد' : 'لطفاً پنجره را نبندید'}</span>
              </div>
            </div>
            <div className="pw-modal-foot">
              {backupDone && (
                <>
                  <PwButton
                    variant="primary"
                    icon="download"
                    onClick={() =>
                      void downloadFile('/settings/backup/download', 'salimvand-backup.tar.gz')
                    }
                  >
                    دانلود فایل پشتیبان
                  </PwButton>
                  <PwButton
                    variant="secondary"
                    icon="external-link"
                    onClick={async () => {
                      try {
                        const result = await api<{ data: { webViewLink?: string } }>(
                          '/settings/backup/google-drive',
                          { method: 'PUT' },
                        );
                        if (result.data.webViewLink) {
                          window.open(result.data.webViewLink, '_blank', 'noopener,noreferrer');
                        }
                      } catch (error) {
                        setBackupError((error as Error).message);
                      }
                    }}
                  >
                    ارسال به Google Drive
                  </PwButton>
                </>
              )}
              {(backupDone || backupError) && (
                <PwButton variant="ghost" onClick={() => setBackupOpen(false)}>
                  بستن
                </PwButton>
              )}
            </div>
          </div>
        </PwModalBackdrop>
      )}

      {/* 10) Quick Debtor Payment Modal */}
      {payingDebtor && (
        <PwModalBackdrop onClose={() => setPayingDebtor(null)} closeDisabled={payBusy}>
          <div
            className="pw-modal pw-modal--sm"
            role="dialog"
            aria-modal="true"
            aria-label={`دریافت بدهی ${payingDebtor.name}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="pw-modal-head">
              <div className="pw-modal-head-main">
                <span className="pw-modal-head-icon">
                  <PwIcon name="wallet" size={18} />
                </span>
                <div>
                  <h2>دریافت بدهی سریع</h2>
                  <p>
                    {payingDebtor.name} · مانده فعلی: {money(payingDebtor.debt)}
                  </p>
                </div>
              </div>
              <PwIconButton
                icon="x"
                label="بستن"
                disabled={payBusy}
                onClick={() => setPayingDebtor(null)}
              />
            </div>
            <div className="pw-modal-body">
              <div className="pw-field-grid">
                <label className="pw-field">
                  <span>مبلغ دریافتی (ریال)</span>
                  <FaNumberInput
                    aria-label="مبلغ دریافت بدهی"
                    value={payAmount}
                    onChange={setPayAmount}
                  />
                </label>
                <label className="pw-field">
                  <span>روش پرداخت</span>
                  <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                    <option value="cash">نقدی (صندوق)</option>
                    <option value="card">کارت‌خوان</option>
                    <option value="transfer">انتقال بانکی</option>
                  </select>
                </label>
              </div>
            </div>
            <div className="pw-modal-foot">
              <PwButton variant="ghost" disabled={payBusy} onClick={() => setPayingDebtor(null)}>
                انصراف
              </PwButton>
              <PwButton
                variant="primary"
                icon="check-circle"
                disabled={payBusy}
                onClick={() => void submitDebtorPayment()}
              >
                {payBusy ? 'در حال ثبت…' : 'ثبت دریافت بدهی'}
              </PwButton>
            </div>
          </div>
        </PwModalBackdrop>
      )}
    </section>
  );
}
