import { useCallback, useEffect, useMemo, useState } from 'react';
import '../products-workspace.css';
import './cashbox-workspace.css';
import { formatGroupedPersian, formatPersianNumber } from '@salimvand/shared';
import { api, downloadFile } from '../lib/api';
import { paramsFromHash } from '../lib/admin-route';
import { JalaliDateInput } from '../components/JalaliDateInput';
import { FaNumberInput } from '../components/FaNumberInput';
import {
  PwBadge,
  PwButton,
  PwIcon,
  PwIconButton,
  PwKpiCard,
  PwModalBackdrop,
  PwSegmented,
} from '../components/products-ui';
import { buildThermalCashboxReportHtml, printThermalHtml } from '../lib/thermal-receipt';

type CashboxEntryType = 'expense' | 'income';
type CashboxPaymentMethod = 'cash' | 'card' | 'transfer' | 'petty_cash';
type CashboxTab = 'ledger' | 'reconcile' | 'pnl';
type RangePreset = 'today' | 'week' | 'month' | '30days' | 'custom';

export type CashboxEntry = {
  id: string;
  type: CashboxEntryType;
  category: string;
  title: string;
  amount: number;
  paymentMethod: CashboxPaymentMethod;
  date: string;
  notes: string;
  receiptNo?: string;
  createdByName: string;
  createdAt: string;
};

export type DailyClosingRecord = {
  date: string;
  expectedCash: number;
  countedCash: number;
  difference: number;
  notes: string;
  closedByName: string;
  closedAt: string;
};

export type CashboxSummaryData = {
  range: { from: string; to: string };
  openingCash: number;
  cashBalance: number;
  bankCardBalance: number;
  totalLiquidBalance: number;
  autoInflow: { cash: number; card: number; transfer: number; credit: number; total: number; returnsTotal: number };
  autoOutflow: { supplierCash: number; supplierCard: number; supplierTransfer: number; supplierCredit: number; supplierTotal: number };
  manual: {
    totalOperatingExpenses: number;
    expenseCash: number;
    expenseBank: number;
    expenseCount: number;
    totalManualIncome: number;
    incomeCash: number;
    incomeBank: number;
    incomeCount: number;
    manualOtherIncome: number;
  };
  pnl: {
    grossRevenue: number;
    totalCost: number;
    grossProfit: number;
    totalOperatingExpenses: number;
    operatingIncome: number;
    netOperatingProfit: number;
  };
  expensesByCategory: Array<{ category: string; amount: number; count: number; percent: number }>;
  entries: CashboxEntry[];
  dailyClosings: DailyClosingRecord[];
  openingBalanceEntry: { amount: number; notes?: string; updatedByName?: string } | null;
  categories: { expense: string[]; income: string[] };
};

const METHOD_LABELS: Record<CashboxPaymentMethod, string> = {
  cash: 'نقدی (صندوق)',
  card: 'کارت‌خوان',
  transfer: 'انتقال بانکی',
  petty_cash: 'تنخواه',
};

const isoDay = (date: Date) => date.toISOString().slice(0, 10);
const todayIso = () => isoDay(new Date());
const shiftDay = (baseIso: string, days: number) => {
  const d = new Date(`${baseIso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return isoDay(d);
};
const formatRial = (value: number) => `${formatGroupedPersian(Math.round(value || 0))} ریال`;
const formatJalaliDay = (iso: string) => {
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('fa-IR', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
};

export function CashboxPage() {
  const initialParams = paramsFromHash(window.location.hash);
  const [preset, setPreset] = useState<RangePreset>('today');
  const [from, setFrom] = useState(() => todayIso());
  const [to, setTo] = useState(() => todayIso());
  const [tab, setTab] = useState<CashboxTab>(
    initialParams.tab === 'reconcile' || initialParams.tab === 'pnl' ? initialParams.tab : 'ledger',
  );
  const [data, setData] = useState<CashboxSummaryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone: 'ok' | 'danger' | 'info' } | null>(null);

  // Ledger filters
  const [typeFilter, setTypeFilter] = useState<'all' | 'expense' | 'income'>('all');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');

  // Quick add form
  const [quickType, setQuickType] = useState<CashboxEntryType>('expense');
  const [quickTitle, setQuickTitle] = useState('');
  const [quickAmount, setQuickAmount] = useState('');
  const [quickCategory, setQuickCategory] = useState('');
  const [quickMethod, setQuickMethod] = useState<CashboxPaymentMethod>('cash');
  const [quickDate, setQuickDate] = useState(() => todayIso());
  const [quickNotes, setQuickNotes] = useState('');

  // Modals: edit entry, opening balance, daily close
  const [editingEntry, setEditingEntry] = useState<CashboxEntry | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editMethod, setEditMethod] = useState<CashboxPaymentMethod>('cash');
  const [editDate, setEditDate] = useState('');
  const [editNotes, setEditNotes] = useState('');

  const [openingOpen, setOpeningOpen] = useState(false);
  const [openingAmount, setOpeningAmount] = useState('');
  const [openingDate, setOpeningDate] = useState(() => todayIso());
  const [openingNotes, setOpeningNotes] = useState('');
  const [openingIsDefault, setOpeningIsDefault] = useState(false);

  const [closingOpen, setClosingOpen] = useState(false);
  const [closingDate, setClosingDate] = useState(() => todayIso());
  const [closingCounted, setClosingCounted] = useState('');
  const [closingNotes, setClosingNotes] = useState('');

  const load = useCallback(async (fromArg: string, toArg: string) => {
    setLoading(true);
    try {
      const query = new URLSearchParams({ from: fromArg, to: toArg });
      const res = await api<{ data: CashboxSummaryData }>(`/treasury/cashbox?${query.toString()}`);
      setData(res.data);
      setNotice((prev) => (prev?.tone === 'danger' ? null : prev));
    } catch (error) {
      setNotice({ text: (error as Error).message, tone: 'danger' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(from, to);
  }, [from, to, load]);

  const applyPreset = (next: RangePreset) => {
    setPreset(next);
    const now = todayIso();
    if (next === 'today') {
      setFrom(now);
      setTo(now);
    } else if (next === 'week') {
      setFrom(shiftDay(now, -6));
      setTo(now);
    } else if (next === 'month') {
      setFrom(`${now.slice(0, 7)}-01`);
      setTo(now);
    } else if (next === '30days') {
      setFrom(shiftDay(now, -29));
      setTo(now);
    }
  };

  const categoriesForQuick =
    quickType === 'income'
      ? data?.categories.income ?? ['واریز نقدی به صندوق', 'درآمد متفرقه', 'سایر درآمدها']
      : data?.categories.expense ?? [
          'اجاره مغازه',
          'قبوض (برق، آب، گاز، تلفن، اینترنت)',
          'حقوق و دستمزد',
          'حمل و پست',
          'سایر هزینه‌ها',
        ];

  useEffect(() => {
    if (!quickCategory || !categoriesForQuick.includes(quickCategory)) {
      setQuickCategory(categoriesForQuick[0] ?? '');
    }
  }, [categoriesForQuick, quickCategory]);

  const handleQuickSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const amount = Math.round(Number(quickAmount.replace(/[,٬\s]/g, '')) || 0);
    if (!quickTitle.trim() || amount <= 0) {
      setNotice({ text: 'لطفاً عنوان و مبلغ معتبر (بزرگ‌تر از صفر) را وارد کنید.', tone: 'danger' });
      return;
    }
    setSaving(true);
    try {
      await api('/treasury/entries', {
        method: 'POST',
        body: JSON.stringify({
          type: quickType,
          category: quickCategory || (quickType === 'income' ? 'سایر درآمدها' : 'سایر هزینه‌ها'),
          title: quickTitle.trim(),
          amount,
          paymentMethod: quickMethod,
          date: quickDate || to,
          notes: quickNotes.trim(),
        }),
      });
      setQuickTitle('');
      setQuickAmount('');
      setQuickNotes('');
      setNotice({
        text: quickType === 'expense' ? 'هزینهٔ جاری با موفقیت ثبت شد.' : 'واریز به صندوق ثبت شد.',
        tone: 'ok',
      });
      await load(from, to);
    } catch (error) {
      setNotice({ text: (error as Error).message, tone: 'danger' });
    } finally {
      setSaving(false);
    }
  };

  const openEditModal = (entry: CashboxEntry) => {
    setEditingEntry(entry);
    setEditTitle(entry.title);
    setEditAmount(String(entry.amount));
    setEditCategory(entry.category);
    setEditMethod(entry.paymentMethod);
    setEditDate(entry.date);
    setEditNotes(entry.notes);
  };

  const handleSaveEdit = async () => {
    if (!editingEntry) return;
    const amount = Math.round(Number(editAmount.replace(/[,٬\s]/g, '')) || 0);
    if (!editTitle.trim() || amount <= 0) {
      setNotice({ text: 'عنوان و مبلغ معتبر الزامی است.', tone: 'danger' });
      return;
    }
    setSaving(true);
    try {
      await api(`/treasury/entries/${editingEntry.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          type: editingEntry.type,
          category: editCategory,
          title: editTitle.trim(),
          amount,
          paymentMethod: editMethod,
          date: editDate,
          notes: editNotes.trim(),
        }),
      });
      setEditingEntry(null);
      setNotice({ text: 'تراکنش صندوق به‌روزرسانی شد.', tone: 'ok' });
      await load(from, to);
    } catch (error) {
      setNotice({ text: (error as Error).message, tone: 'danger' });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteEntry = async (entry: CashboxEntry) => {
    if (!window.confirm(`آیا از حذف «${entry.title}» به مبلغ ${formatRial(entry.amount)} مطمئن هستید؟`)) {
      return;
    }
    setSaving(true);
    try {
      await api(`/treasury/entries/${entry.id}`, { method: 'DELETE' });
      setNotice({ text: 'تراکنش حذف شد.', tone: 'ok' });
      await load(from, to);
    } catch (error) {
      setNotice({ text: (error as Error).message, tone: 'danger' });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveOpening = async () => {
    const amount = Math.round(Number(openingAmount.replace(/[,٬\s]/g, '')) || 0);
    setSaving(true);
    try {
      await api('/treasury/opening-balance', {
        method: 'PUT',
        body: JSON.stringify({
          date: openingDate,
          amount,
          notes: openingNotes.trim(),
          isDefault: openingIsDefault,
        }),
      });
      setOpeningOpen(false);
      setNotice({ text: 'موجودی اول دورهٔ صندوق ذخیره شد.', tone: 'ok' });
      await load(from, to);
    } catch (error) {
      setNotice({ text: (error as Error).message, tone: 'danger' });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDailyClose = async () => {
    const countedCash = Math.round(Number(closingCounted.replace(/[,٬\s]/g, '')) || 0);
    setSaving(true);
    try {
      const res = await api<{ data: DailyClosingRecord }>('/treasury/daily-close', {
        method: 'POST',
        body: JSON.stringify({
          date: closingDate,
          countedCash,
          notes: closingNotes.trim(),
        }),
      });
      setClosingOpen(false);
      const diff = res.data.difference;
      setNotice({
        text:
          diff === 0
            ? `صندوق روز ${formatJalaliDay(res.data.date)} بدون مغایرت بسته شد ✓`
            : `بستن روز ثبت شد (${diff > 0 ? 'اضافی' : 'کسری'}: ${formatRial(Math.abs(diff))})`,
        tone: diff === 0 ? 'ok' : 'info',
      });
      await load(from, to);
    } catch (error) {
      setNotice({ text: (error as Error).message, tone: 'danger' });
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = async () => {
    try {
      await downloadFile(
        `/treasury/export?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
        `salimvand-cashbox-${from}-to-${to}.csv`,
      );
      setNotice({ text: 'خروجی اکسل / CSV صندوق دانلود شد.', tone: 'ok' });
    } catch (error) {
      setNotice({ text: (error as Error).message, tone: 'danger' });
    }
  };

  const handlePrintZReport = () => {
    if (!data) return;
    const html = buildThermalCashboxReportHtml({
      from: data.range.from,
      to: data.range.to,
      openingCash: data.openingCash,
      cashBalance: data.cashBalance,
      bankCardBalance: data.bankCardBalance,
      totalLiquidBalance: data.totalLiquidBalance,
      autoInflow: data.autoInflow,
      autoOutflow: data.autoOutflow,
      manual: data.manual,
      pnl: data.pnl,
      expensesByCategory: data.expensesByCategory,
      dailyClosing: data.dailyClosings[0] ?? null,
    });
    const res = printThermalHtml(html, 80);
    if (!res.ok) setNotice({ text: res.error ?? 'خطا در چاپ', tone: 'danger' });
  };

  const filteredEntries = useMemo(() => {
    const list = data?.entries ?? [];
    const q = search.trim().toLowerCase();
    return list.filter((entry) => {
      if (typeFilter !== 'all' && entry.type !== typeFilter) return false;
      if (categoryFilter && entry.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        entry.title.toLowerCase().includes(q) ||
        entry.category.toLowerCase().includes(q) ||
        entry.notes.toLowerCase().includes(q) ||
        (entry.receiptNo ?? '').toLowerCase().includes(q) ||
        entry.createdByName.toLowerCase().includes(q)
      );
    });
  }, [data?.entries, typeFilter, categoryFilter, search]);

  const allCategoriesInLedger = useMemo(() => {
    const set = new Set<string>();
    for (const entry of data?.entries ?? []) set.add(entry.category);
    return [...set].sort((a, b) => a.localeCompare(b, 'fa'));
  }, [data?.entries]);

  const liveClosingDiff = useMemo(() => {
    if (!data) return 0;
    const counted = Math.round(Number(closingCounted.replace(/[,٬\s]/g, '')) || 0);
    return counted - data.cashBalance;
  }, [data, closingCounted]);

  return (
    <section className="cashbox-workspace" aria-label="صندوق و هزینه‌های جاری">
      {/* 1) Unified Workspace Header */}
      <header className="pw-header">
        <div className="pw-header-title">
          <span className="pw-header-emblem">
            <PwIcon name="wallet" size={20} />
          </span>
          <div className="pw-header-text">
            <h1>صندوق و هزینه‌های جاری</h1>
            <div className="pw-header-sub">
              <span>مدیریت نقدینگی صندوق، ثبت هزینه‌های جاری، بستن روز و سود خالص واقعی</span>
              <span className="pw-header-dot">·</span>
              <span>
                <b>{formatJalaliDay(from)}</b> تا <b>{formatJalaliDay(to)}</b>
              </span>
            </div>
          </div>
        </div>

        <div className="pw-header-actions">
          <PwButton
            variant="primary"
            size="md"
            icon="minus"
            onClick={() => {
              setTab('ledger');
              setQuickType('expense');
            }}
          >
            ثبت هزینه جاری
          </PwButton>
          <PwButton
            variant="secondary"
            size="md"
            icon="cash"
            onClick={() => {
              setTab('ledger');
              setQuickType('income');
            }}
          >
            واریز به صندوق
          </PwButton>
          <PwButton
            variant="secondary"
            size="md"
            icon="check-circle"
            onClick={() => {
              setClosingDate(to);
              setClosingCounted(String(data?.cashBalance ?? 0));
              setClosingNotes('');
              setClosingOpen(true);
            }}
          >
            بستن روز و شمارش
          </PwButton>
          <PwButton
            variant="secondary"
            size="md"
            icon="printer"
            disabled={!data}
            onClick={handlePrintZReport}
          >
            چاپ Z-Report (۸۰mm)
          </PwButton>
          <PwButton variant="secondary" size="md" icon="download" onClick={() => void handleExportCsv()}>
            خروجی اکسل / CSV
          </PwButton>
          <PwButton
            variant="secondary"
            size="md"
            icon="refresh"
            disabled={loading}
            onClick={() => void load(from, to)}
          >
            {loading ? 'در حال بارگذاری…' : 'بروزرسانی'}
          </PwButton>
        </div>
      </header>

      {/* 2) Jalali Date Range Filter Bar */}
      <div className="cb-range-bar" role="region" aria-label="بازهٔ زمانی صندوق">
        <div className="cb-range-presets">
          <PwSegmented
            value={preset}
            onChange={applyPreset}
            aria-label="بازه‌های سریع تاریخ صندوق"
            size="sm"
            options={[
              { value: 'today', label: 'امروز' },
              { value: 'week', label: '۷ روز اخیر' },
              { value: 'month', label: 'این ماه' },
              { value: '30days', label: '۳۰ روز اخیر' },
              { value: 'custom', label: 'بازه دلخواه' },
            ]}
          />
        </div>
        <div className="cb-range-custom">
          <label className="pw-field">
            <span>از</span>
            <JalaliDateInput
              value={from}
              onChange={(next) => {
                setPreset('custom');
                setFrom(next);
              }}
              aria-label="از تاریخ صندوق"
            />
          </label>
          <label className="pw-field">
            <span>تا</span>
            <JalaliDateInput
              value={to}
              onChange={(next) => {
                setPreset('custom');
                setTo(next);
              }}
              aria-label="تا تاریخ صندوق"
            />
          </label>
          <PwButton
            variant="ghost"
            size="sm"
            icon="sliders"
            onClick={() => {
              setOpeningAmount(String(data?.openingCash ?? 0));
              setOpeningDate(from);
              setOpeningNotes(data?.openingBalanceEntry?.notes ?? '');
              setOpeningIsDefault(false);
              setOpeningOpen(true);
            }}
          >
            تنظیم موجودی اول دوره
          </PwButton>
        </div>
      </div>

      {/* 3) Semantic Notice */}
      {notice && (
        <div className={`notice is-${notice.tone}`} role={notice.tone === 'danger' ? 'alert' : 'status'}>
          <span className="pw-notice-body">
            <PwIcon
              name={notice.tone === 'ok' ? 'check-circle' : notice.tone === 'danger' ? 'alert' : 'info'}
              size={16}
            />
            <span>{notice.text}</span>
          </span>
          <PwIconButton icon="x" size="xs" label="بستن پیام" onClick={() => setNotice(null)} />
        </div>
      )}

      {/* 4) Interactive KPI Strip */}
      <div className="pw-kpis" aria-label="خلاصهٔ وضعیت صندوق و هزینه‌ها">
        <PwKpiCard
          icon="wallet"
          tone="brand"
          label="مانده نقدی صندوق"
          value={data ? formatRial(data.cashBalance) : '—'}
          hint={`موجودی اول دوره: ${formatRial(data?.openingCash ?? 0)}`}
          active={tab === 'reconcile'}
          onClick={() => setTab('reconcile')}
        />
        <PwKpiCard
          icon="credit-card"
          tone="ok"
          label="موجودی کارت‌خوان و بانک"
          value={data ? formatRial(data.bankCardBalance) : '—'}
          hint={`فروش نقدی ${formatRial(data?.autoInflow.cash ?? 0)} · کارت‌خوان ${formatRial(data?.autoInflow.card ?? 0)}`}
          onClick={() => setTab('reconcile')}
        />
        <PwKpiCard
          icon="receipt"
          tone={(data?.manual.totalOperatingExpenses ?? 0) > 0 ? 'warn' : 'neutral'}
          label="جمع هزینه‌های جاری"
          value={data ? formatRial(data.manual.totalOperatingExpenses) : '—'}
          hint={`${formatPersianNumber(data?.manual.expenseCount ?? 0)} هزینه ثبت‌شده در این بازه`}
          active={tab === 'ledger' && typeFilter === 'expense'}
          onClick={() => {
            setTab('ledger');
            setTypeFilter((cur) => (cur === 'expense' ? 'all' : 'expense'));
          }}
        />
        <PwKpiCard
          icon="trend-up"
          tone={(data?.pnl.netOperatingProfit ?? 0) >= 0 ? 'ok' : 'danger'}
          alert={(data?.pnl.netOperatingProfit ?? 0) < 0}
          label="سود خالص عملیاتی"
          value={data ? formatRial(data.pnl.netOperatingProfit) : '—'}
          hint={`سود ناخالص ${formatRial(data?.pnl.grossProfit ?? 0)} منهای هزینه‌های جاری`}
          active={tab === 'pnl'}
          onClick={() => setTab('pnl')}
        />
      </div>

      {/* 5) Workspace Tab Bar */}
      <div className="pw-nav-bar">
        <div className="pw-nav-tabs" role="tablist" aria-label="بخش‌های صندوق و هزینه‌ها">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'ledger'}
            className={`pw-nav-tab ${tab === 'ledger' ? 'is-active' : ''}`.trim()}
            onClick={() => setTab('ledger')}
          >
            <PwIcon name="clipboard" size={15} />
            <span>دفتر هزینه‌ها و صندوق</span>
            <span className="pw-nav-count">{formatPersianNumber(data?.entries.length ?? 0)}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'reconcile'}
            className={`pw-nav-tab ${tab === 'reconcile' ? 'is-active' : ''}`.trim()}
            onClick={() => setTab('reconcile')}
          >
            <PwIcon name="cash" size={15} />
            <span>گردش نقد و بستن روز</span>
            {(data?.dailyClosings.length ?? 0) > 0 && (
              <span className="pw-nav-count">{formatPersianNumber(data?.dailyClosings.length ?? 0)}</span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'pnl'}
            className={`pw-nav-tab ${tab === 'pnl' ? 'is-active' : ''}`.trim()}
            onClick={() => setTab('pnl')}
          >
            <PwIcon name="pie-chart" size={15} />
            <span>تحلیل هزینه‌ها و سود و زیان</span>
          </button>
        </div>
        <div className="pw-nav-meta">
          <span>
            جمع کل نقد و بانک در این بازه:{' '}
            <b>{formatRial(data?.totalLiquidBalance ?? 0)}</b>
          </span>
        </div>
      </div>

      {/* 6) Tab 1: Ledger + Quick Entry */}
      {tab === 'ledger' && (
        <>
          <form
            className={`cb-quick-entry ${quickType === 'expense' ? 'is-expense' : 'is-income'}`.trim()}
            onSubmit={(e) => void handleQuickSubmit(e)}
            aria-label="ثبت سریع هزینه یا واریز صندوق"
          >
            <label className="pw-field">
              <span>نوع تراکنش</span>
              <select
                value={quickType}
                onChange={(e) => setQuickType(e.target.value as CashboxEntryType)}
                aria-label="نوع تراکنش صندوق"
              >
                <option value="expense">هزینهٔ جاری (خروج)</option>
                <option value="income">واریز به صندوق (ورود)</option>
              </select>
            </label>
            <label className="pw-field">
              <span>عنوان تراکنش</span>
              <input
                value={quickTitle}
                onChange={(e) => setQuickTitle(e.target.value)}
                placeholder={quickType === 'expense' ? 'مثلاً: هزینه پست و حمل بار' : 'مثلاً: شارژ صندوق'}
                aria-label="عنوان تراکنش صندوق"
              />
            </label>
            <label className="pw-field">
              <span>دسته‌بندی</span>
              <select
                value={quickCategory}
                onChange={(e) => setQuickCategory(e.target.value)}
                aria-label="دسته‌بندی هزینه یا واریز"
              >
                {categoriesForQuick.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </label>
            <label className="pw-field">
              <span>مبلغ (ریال)</span>
              <FaNumberInput
                value={quickAmount}
                onChange={setQuickAmount}
                group={false}
                placeholder="۲٬۵۰۰٬۰۰۰"
                aria-label="مبلغ تراکنش صندوق"
              />
            </label>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <label className="pw-field" style={{ minWidth: 116 }}>
                <span>روش پرداخت</span>
                <select
                  value={quickMethod}
                  onChange={(e) => setQuickMethod(e.target.value as CashboxPaymentMethod)}
                  aria-label="روش پرداخت هزینه"
                >
                  <option value="cash">نقدی صندوق</option>
                  <option value="card">کارت‌خوان</option>
                  <option value="transfer">انتقال بانکی</option>
                  <option value="petty_cash">تنخواه</option>
                </select>
              </label>
              <PwButton type="submit" variant="primary" size="md" icon="plus" disabled={saving}>
                {saving ? 'ثبت…' : 'ثبت'}
              </PwButton>
            </div>
            <label className="pw-field">
              <span>تاریخ (شمسی)</span>
              <JalaliDateInput
                value={quickDate}
                onChange={setQuickDate}
                aria-label="تاریخ ثبت تراکنش"
              />
            </label>
            <label className="pw-field" style={{ gridColumn: 'span 3' }}>
              <span>یادداشت (اختیاری)</span>
              <input
                value={quickNotes}
                onChange={(e) => setQuickNotes(e.target.value)}
                placeholder="شرح کوتاه یا شماره رسید…"
                aria-label="یادداشت تراکنش صندوق"
              />
            </label>
          </form>

          <div className="pw-filter-bar">
            <div className="pw-search-row">
              <label className="pw-search">
                <PwIcon name="search" size={16} />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="جست‌وجو در عنوان، دسته‌بندی، یادداشت یا ثبت‌کننده…"
                  aria-label="جست‌وجو در دفتر صندوق"
                />
                {search && (
                  <button
                    type="button"
                    className="pw-search-clear"
                    onClick={() => setSearch('')}
                    aria-label="پاک کردن جست‌وجو"
                  >
                    <PwIcon name="x" size={13} />
                  </button>
                )}
              </label>
              <span className="pw-search-summary">
                نمایش {formatPersianNumber(filteredEntries.length)} از {formatPersianNumber(data?.entries.length ?? 0)} تراکنش
              </span>
            </div>
            <div className="pw-filter-controls">
              <PwSegmented
                value={typeFilter}
                onChange={setTypeFilter}
                aria-label="فیلتر نوع تراکنش صندوق"
                size="sm"
                options={[
                  { value: 'all', label: 'همه' },
                  { value: 'expense', label: 'هزینه‌های جاری' },
                  { value: 'income', label: 'واریزها' },
                ]}
              />
              <label className={`pw-filter-select ${categoryFilter ? 'is-active' : ''}`.trim()}>
                <PwIcon name="folder" size={14} />
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  aria-label="فیلتر دسته‌بندی هزینه"
                >
                  <option value="">همه دسته‌بندی‌ها</option>
                  {allCategoriesInLedger.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          <article className="pw-panel">
            <div className="pw-panel-head">
              <div className="pw-panel-title">
                <span className="pw-panel-icon">
                  <PwIcon name="receipt" size={16} />
                </span>
                <div>
                  <h2>دفتر ثبت هزینه‌های جاری و تراکنش‌های دستی صندوق</h2>
                  <p>همهٔ مخارج جاری فروشگاه و واریزی‌های دستی به صندوق در بازهٔ انتخابی</p>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <PwBadge tone="danger" dot>
                  مجموع هزینه‌ها: {formatRial(data?.manual.totalOperatingExpenses ?? 0)}
                </PwBadge>
                <PwBadge tone="ok" dot>
                  مجموع واریز: {formatRial(data?.manual.totalManualIncome ?? 0)}
                </PwBadge>
              </div>
            </div>

            {filteredEntries.length === 0 ? (
              <div className="pw-empty">
                <span className="pw-empty-icon">
                  <PwIcon name="wallet" size={22} />
                </span>
                <strong>هنوز هزینه یا تراکنش دستی در این بازه ثبت نشده است</strong>
                <span>از فرم بالا اولین هزینهٔ جاری (اجاره، قبوض، حمل‌ونقل، حقوق…) را ثبت کنید.</span>
              </div>
            ) : (
              <div className="pw-table-wrap">
                <table className="pw-table">
                  <thead>
                    <tr>
                      <th>تاریخ</th>
                      <th>عنوان و شرح</th>
                      <th>دسته‌بندی</th>
                      <th>روش پرداخت</th>
                      <th>مبلغ (ریال)</th>
                      <th>ثبت‌کننده</th>
                      <th>عملیات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredEntries.map((entry) => (
                      <tr key={entry.id}>
                        <td style={{ whiteSpace: 'nowrap' }}>{formatJalaliDay(entry.date)}</td>
                        <td>
                          <div className="cb-row-title">
                            <strong>{entry.title}</strong>
                            {(entry.notes || entry.receiptNo) && (
                              <small>
                                {[entry.receiptNo ? `رسید: ${entry.receiptNo}` : '', entry.notes]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </small>
                            )}
                          </div>
                        </td>
                        <td>
                          <PwBadge tone={entry.type === 'expense' ? 'warn' : 'ok'}>{entry.category}</PwBadge>
                        </td>
                        <td>{METHOD_LABELS[entry.paymentMethod] ?? entry.paymentMethod}</td>
                        <td className={entry.type === 'expense' ? 'cb-amount-out' : 'cb-amount-in'}>
                          {entry.type === 'expense' ? '−' : '+'}
                          {formatRial(entry.amount)}
                        </td>
                        <td>{entry.createdByName}</td>
                        <td>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <PwIconButton
                              icon="edit"
                              size="xs"
                              label={`ویرایش ${entry.title}`}
                              onClick={() => openEditModal(entry)}
                            />
                            <PwIconButton
                              icon="trash"
                              tone="danger"
                              size="xs"
                              label={`حذف ${entry.title}`}
                              onClick={() => void handleDeleteEntry(entry)}
                            />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </article>
        </>
      )}

      {/* 7) Tab 2: Cashbox Reconciliation & Daily Closing */}
      {tab === 'reconcile' && data && (
        <div className="cb-two-col">
          <article className="pw-panel">
            <div className="pw-panel-head">
              <div className="pw-panel-title">
                <span className="pw-panel-icon">
                  <PwIcon name="cash" size={16} />
                </span>
                <div>
                  <h2>گردش نقدی و بانکی خودکار سیستم</h2>
                  <p>محاسبهٔ لحظه‌ای از فاکتورهای فروش، دریافتی‌ها، پرداختی خرید و هزینه‌ها</p>
                </div>
              </div>
              <PwBadge tone="brand">لحظه‌ای</PwBadge>
            </div>
            <div className="pw-panel-body">
              <div className="cb-flow-list">
                <div className="cb-flow-row">
                  <span>موجودی اول دوره صندوق</span>
                  <strong>{formatRial(data.openingCash)}</strong>
                </div>
                <div className="cb-flow-row is-ok">
                  <span>+ دریافتی‌های نقدی فروش و تسویه مشتری</span>
                  <strong>{formatRial(data.autoInflow.cash)}</strong>
                </div>
                <div className="cb-flow-row is-ok">
                  <span>+ واریزهای نقدی دستی به صندوق</span>
                  <strong>{formatRial(data.manual.incomeCash)}</strong>
                </div>
                <div className="cb-flow-row">
                  <span>− پرداخت نقدی به تأمین‌کنندگان</span>
                  <strong>−{formatRial(data.autoOutflow.supplierCash)}</strong>
                </div>
                <div className="cb-flow-row is-danger">
                  <span>− هزینه‌های جاری نقدی و تنخواه</span>
                  <strong>−{formatRial(data.manual.expenseCash)}</strong>
                </div>
                <div className="cb-flow-row is-total">
                  <span>مانده نقدی مورد انتظار در صندوق</span>
                  <strong>{formatRial(data.cashBalance)}</strong>
                </div>
              </div>

              <div className="tr-dashed" />
              <div className="cb-flow-list">
                <div className="cb-flow-row">
                  <span>+ فروش کارت‌خوان (پوز)</span>
                  <strong>{formatRial(data.autoInflow.card)}</strong>
                </div>
                <div className="cb-flow-row">
                  <span>+ واریز و انتقال بانکی مشتریان</span>
                  <strong>{formatRial(data.autoInflow.transfer)}</strong>
                </div>
                <div className="cb-flow-row">
                  <span>− پرداخت کارت و بانکی به تأمین‌کنندگان</span>
                  <strong>
                    −{formatRial(data.autoOutflow.supplierCard + data.autoOutflow.supplierTransfer)}
                  </strong>
                </div>
                <div className="cb-flow-row">
                  <span>− هزینه‌های جاری کارت‌خوان و بانکی</span>
                  <strong>−{formatRial(data.manual.expenseBank)}</strong>
                </div>
                <div className="cb-flow-row is-total">
                  <span>مانده کارت‌خوان و بانک</span>
                  <strong>{formatRial(data.bankCardBalance)}</strong>
                </div>
              </div>
            </div>
          </article>

          <article className="pw-panel">
            <div className="pw-panel-head">
              <div className="pw-panel-title">
                <span className="pw-panel-icon">
                  <PwIcon name="check-circle" size={16} />
                </span>
                <div>
                  <h2>شمارش صندوق و تاریخچهٔ بستن روز</h2>
                  <p>تطبیق وجه نقد کشو با سیستم و ثبت کسری یا اضافی صندوق</p>
                </div>
              </div>
              <PwButton
                variant="primary"
                size="sm"
                icon="plus"
                onClick={() => {
                  setClosingDate(to);
                  setClosingCounted(String(data.cashBalance));
                  setClosingNotes('');
                  setClosingOpen(true);
                }}
              >
                ثبت بستن روز
              </PwButton>
            </div>
            <div className="pw-panel-body">
              {data.dailyClosings.length === 0 ? (
                <div className="pw-empty">
                  <span className="pw-empty-icon">
                    <PwIcon name="check-circle" size={20} />
                  </span>
                  <strong>برای این بازه هنوز بستن روز ثبت نشده است</strong>
                  <span>در پایان شیفت یا شب مبلغ شمارش‌شدهٔ صندوق را ثبت کنید.</span>
                </div>
              ) : (
                <div className="pw-table-wrap">
                  <table className="pw-table">
                    <thead>
                      <tr>
                        <th>تاریخ</th>
                        <th>مورد انتظار</th>
                        <th>شمارش‌شده</th>
                        <th>مغایرت</th>
                        <th>ثبت‌کننده</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.dailyClosings.map((rec) => (
                        <tr key={rec.date}>
                          <td>{formatJalaliDay(rec.date)}</td>
                          <td>{formatRial(rec.expectedCash)}</td>
                          <td><b>{formatRial(rec.countedCash)}</b></td>
                          <td>
                            <PwBadge
                              tone={rec.difference === 0 ? 'ok' : rec.difference > 0 ? 'brand' : 'danger'}
                            >
                              {rec.difference === 0
                                ? 'بدون مغایرت'
                                : `${rec.difference > 0 ? '+' : '−'}${formatRial(Math.abs(rec.difference))}`}
                            </PwBadge>
                          </td>
                          <td>{rec.closedByName}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </article>
        </div>
      )}

      {/* 8) Tab 3: Expense Breakdown & Net Operating Profit (P&L) */}
      {tab === 'pnl' && data && (
        <div className="cb-two-col">
          <article className="pw-panel">
            <div className="pw-panel-head">
              <div className="pw-panel-title">
                <span className="pw-panel-icon">
                  <PwIcon name="pie-chart" size={16} />
                </span>
                <div>
                  <h2>ترکیب و سهم هزینه‌های جاری به تفکیک دسته‌بندی</h2>
                  <p>بیشترین سهم مخارج فروشگاه در بازهٔ انتخابی</p>
                </div>
              </div>
              <PwBadge tone="warn">{formatRial(data.manual.totalOperatingExpenses)}</PwBadge>
            </div>
            <div className="pw-panel-body">
              {data.expensesByCategory.length === 0 ? (
                <div className="pw-empty">
                  <span className="pw-empty-icon">
                    <PwIcon name="pie-chart" size={20} />
                  </span>
                  <strong>هزینه‌ای در این بازه ثبت نشده است</strong>
                </div>
              ) : (
                <div className="cb-cat-bars">
                  {data.expensesByCategory.map((row) => (
                    <div key={row.category} className="cb-cat-bar-item">
                      <div className="cb-cat-bar-head">
                        <strong>{row.category}</strong>
                        <span>
                          {formatRial(row.amount)} ({formatPersianNumber(row.percent)}٪ · {formatPersianNumber(row.count)} مورد)
                        </span>
                      </div>
                      <div className="cb-cat-bar-track" aria-hidden="true">
                        <div
                          className={`cb-cat-bar-fill ${row.percent >= 50 ? 'is-danger' : row.percent >= 25 ? 'is-warn' : ''}`.trim()}
                          style={{ width: `${Math.max(4, Math.min(100, row.percent))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </article>

          <article className="pw-panel">
            <div className="pw-panel-head">
              <div className="pw-panel-title">
                <span className="pw-panel-icon">
                  <PwIcon name="trend-up" size={16} />
                </span>
                <div>
                  <h2>صورت سود و زیان عملیاتی (P&amp;L)</h2>
                  <p>فروش واقعی منهای بهای تمام‌شده و هزینه‌های جاری فروشگاه</p>
                </div>
              </div>
            </div>
            <div className="pw-panel-body">
              <div className="cb-flow-list">
                <div className="cb-flow-row">
                  <span>کل فروش کالا در بازه</span>
                  <strong>{formatRial(data.pnl.grossRevenue)}</strong>
                </div>
                <div className="cb-flow-row">
                  <span>− بهای تمام‌شدهٔ کالای فروخته‌شده</span>
                  <strong>−{formatRial(data.pnl.totalCost)}</strong>
                </div>
                <div className="cb-flow-row is-ok">
                  <span>= سود ناخالص فروش</span>
                  <strong>{formatRial(data.pnl.grossProfit)}</strong>
                </div>
                <div className="cb-flow-row is-danger">
                  <span>− جمع هزینه‌های جاری فروشگاه</span>
                  <strong>−{formatRial(data.pnl.totalOperatingExpenses)}</strong>
                </div>
                {data.pnl.operatingIncome > 0 && (
                  <div className="cb-flow-row is-ok">
                    <span>+ درآمدهای متفرقهٔ عملیاتی</span>
                    <strong>+{formatRial(data.pnl.operatingIncome)}</strong>
                  </div>
                )}
                <div className={`cb-flow-row is-total ${data.pnl.netOperatingProfit >= 0 ? 'is-ok' : 'is-danger'}`}>
                  <span>= سود خالص عملیاتی</span>
                  <strong>{formatRial(data.pnl.netOperatingProfit)}</strong>
                </div>
              </div>
            </div>
          </article>
        </div>
      )}

      {/* Modal: Edit Entry */}
      {editingEntry && (
        <PwModalBackdrop onClose={() => setEditingEntry(null)}>
          <div
            className="pw-modal"
            role="dialog"
            aria-modal="true"
            aria-label="ویرایش تراکنش صندوق"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="pw-modal-head">
              <div className="pw-modal-head-main">
                <span className="pw-modal-head-icon">
                  <PwIcon name="edit" size={18} />
                </span>
                <div>
                  <h2>ویرایش تراکنش صندوق</h2>
                  <p>اصلاح مبلغ، دسته‌بندی، روش پرداخت یا یادداشت</p>
                </div>
              </div>
              <PwIconButton icon="x" label="بستن" onClick={() => setEditingEntry(null)} />
            </div>
            <div className="pw-modal-body">
              <div className="pw-field-grid">
                <label className="pw-field pw-field--full">
                  <span>عنوان</span>
                  <input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
                </label>
                <label className="pw-field">
                  <span>مبلغ (ریال)</span>
                  <FaNumberInput value={editAmount} onChange={setEditAmount} group={false} />
                </label>
                <label className="pw-field">
                  <span>تاریخ (شمسی)</span>
                  <JalaliDateInput value={editDate} onChange={setEditDate} aria-label="تاریخ ویرایش" />
                </label>
                <label className="pw-field">
                  <span>دسته‌بندی</span>
                  <input value={editCategory} onChange={(e) => setEditCategory(e.target.value)} />
                </label>
                <label className="pw-field">
                  <span>روش پرداخت</span>
                  <select
                    value={editMethod}
                    onChange={(e) => setEditMethod(e.target.value as CashboxPaymentMethod)}
                  >
                    <option value="cash">نقدی صندوق</option>
                    <option value="card">کارت‌خوان</option>
                    <option value="transfer">انتقال بانکی</option>
                    <option value="petty_cash">تنخواه</option>
                  </select>
                </label>
                <label className="pw-field pw-field--full">
                  <span>یادداشت</span>
                  <textarea rows={2} value={editNotes} onChange={(e) => setEditNotes(e.target.value)} />
                </label>
              </div>
            </div>
            <div className="pw-modal-foot">
              <PwButton variant="primary" size="md" icon="check" disabled={saving} onClick={() => void handleSaveEdit()}>
                ذخیره تغییرات
              </PwButton>
              <PwButton variant="secondary" size="md" onClick={() => setEditingEntry(null)}>
                انصراف
              </PwButton>
            </div>
          </div>
        </PwModalBackdrop>
      )}

      {/* Modal: Set Opening Balance */}
      {openingOpen && (
        <PwModalBackdrop onClose={() => setOpeningOpen(false)}>
          <div
            className="pw-modal inv-modal--sm"
            role="dialog"
            aria-modal="true"
            aria-label="تنظیم موجودی اول دوره صندوق"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="pw-modal-head">
              <div className="pw-modal-head-main">
                <span className="pw-modal-head-icon">
                  <PwIcon name="sliders" size={18} />
                </span>
                <div>
                  <h2>تنظیم موجودی اول دورهٔ صندوق</h2>
                  <p>موجودی پایهٔ نقدی در ابتدای روز انتخابی</p>
                </div>
              </div>
              <PwIconButton icon="x" label="بستن" onClick={() => setOpeningOpen(false)} />
            </div>
            <div className="pw-modal-body">
              <div className="pw-field-grid">
                <label className="pw-field">
                  <span>تاریخ (شمسی)</span>
                  <JalaliDateInput value={openingDate} onChange={setOpeningDate} aria-label="تاریخ موجودی اول دوره" />
                </label>
                <label className="pw-field">
                  <span>موجودی اول دوره (ریال)</span>
                  <FaNumberInput
                    value={openingAmount}
                    onChange={setOpeningAmount}
                    group={false}
                    placeholder="۰"
                    aria-label="مبلغ موجودی اول دوره"
                  />
                </label>
                <label className="pw-field pw-field--full">
                  <span>توضیح (اختیاری)</span>
                  <input value={openingNotes} onChange={(e) => setOpeningNotes(e.target.value)} />
                </label>
                <label className="tr-check-row pw-field--full">
                  <input
                    type="checkbox"
                    checked={openingIsDefault}
                    onChange={(e) => setOpeningIsDefault(e.target.checked)}
                  />
                  <span>اعمال به‌عنوان موجودی پایهٔ پیش‌فرض</span>
                </label>
              </div>
            </div>
            <div className="pw-modal-foot">
              <PwButton variant="primary" size="md" icon="check" disabled={saving} onClick={() => void handleSaveOpening()}>
                ذخیره موجودی اول دوره
              </PwButton>
              <PwButton variant="secondary" size="md" onClick={() => setOpeningOpen(false)}>
                انصراف
              </PwButton>
            </div>
          </div>
        </PwModalBackdrop>
      )}

      {/* Modal: Daily Cashbox Closing */}
      {closingOpen && (
        <PwModalBackdrop onClose={() => setClosingOpen(false)}>
          <div
            className="pw-modal inv-modal--sm"
            role="dialog"
            aria-modal="true"
            aria-label="بستن روز و شمارش صندوق"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="pw-modal-head">
              <div className="pw-modal-head-main">
                <span className="pw-modal-head-icon">
                  <PwIcon name="check-circle" size={18} />
                </span>
                <div>
                  <h2>بستن روز و شمارش صندوق</h2>
                  <p>ثبت مبلغ واقعی شمارش‌شده در کشو و محاسبهٔ خودکار مغایرت</p>
                </div>
              </div>
              <PwIconButton icon="x" label="بستن" onClick={() => setClosingOpen(false)} />
            </div>
            <div className="pw-modal-body">
              <div className="pw-field-grid">
                <label className="pw-field">
                  <span>تاریخ بستن روز (شمسی)</span>
                  <JalaliDateInput value={closingDate} onChange={setClosingDate} aria-label="تاریخ بستن صندوق" />
                </label>
                <label className="pw-field">
                  <span>مبلغ شمارش‌شدهٔ نقد (ریال)</span>
                  <FaNumberInput
                    value={closingCounted}
                    onChange={setClosingCounted}
                    group={false}
                    aria-label="مبلغ شمارش‌شده صندوق"
                  />
                </label>
                <div className={`cb-diff-box pw-field--full ${liveClosingDiff === 0 ? 'is-ok' : 'is-danger'}`}>
                  <span>
                    موجودی سیستم: {formatRial(data?.cashBalance ?? 0)} · مغایرت:
                  </span>
                  <strong>
                    {liveClosingDiff === 0
                      ? 'بدون مغایرت ✓'
                      : `${liveClosingDiff > 0 ? 'اضافی' : 'کسری'} ${formatRial(Math.abs(liveClosingDiff))}`}
                  </strong>
                </div>
                <label className="pw-field pw-field--full">
                  <span>یادداشت بستن صندوق</span>
                  <textarea
                    rows={2}
                    value={closingNotes}
                    onChange={(e) => setClosingNotes(e.target.value)}
                    placeholder="مثلاً: واریز به حساب بانک یا توضیح کسری…"
                  />
                </label>
              </div>
            </div>
            <div className="pw-modal-foot">
              <PwButton
                variant="primary"
                size="md"
                icon="check-circle"
                disabled={saving}
                onClick={() => void handleSaveDailyClose()}
              >
                ثبت و بستن صندوق روز
              </PwButton>
              <PwButton variant="secondary" size="md" onClick={() => setClosingOpen(false)}>
                انصراف
              </PwButton>
            </div>
          </div>
        </PwModalBackdrop>
      )}
    </section>
  );
}
