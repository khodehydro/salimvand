import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import '../products-workspace.css';
import '../partners-workspace.css';
import { api } from '../lib/api';
import { paramsFromHash } from '../lib/admin-route';
import {
  formatPersianNumber,
  formatRial,
  normalizeDigits,
  parseDigitsInput,
} from '@salimvand/shared';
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

type NoticeTone = 'ok' | 'warn' | 'danger' | 'info';
type CustomerTab = 'list' | 'new';
type DebtFilter = 'all' | 'debtors' | 'settled';
type SortMode = 'newest' | 'debt' | 'purchase' | 'name';

type CustomerVehicle = {
  id: string;
  plate?: string | null;
  chassis?: string | null;
  year?: number | null;
  notes?: string | null;
  trim?: {
    id: string;
    name: string;
    model: { id: string; name: string; make: { id: string; name: string } };
  } | null;
};
type VehicleMake = {
  id: string;
  name: string;
  models: Array<{ id: string; name: string; trims: Array<{ id: string; name: string }> }>;
};
type Customer = {
  id: string;
  name: string;
  mobile: string;
  address?: string | null;
  notes?: string | null;
  debt: string | number;
  totalPurchase?: string | number;
  lastPurchase?: string | null;
  invoiceCount: number;
  smsLogs?: Array<{ id: string | number; message: string; status: string; createdAt: string }>;
  invoices?: Array<{
    id: string;
    number: string;
    total: string | number;
    paidAmount: string | number;
    paymentStatus: string;
    issuedAt: string;
    items?: Array<{ productName: string; quantity: number }>;
    payments?: Array<{
      amount: string | number;
      method: string;
      checks?: Array<{
        id: string;
        checkNumber?: string | null;
        bank?: string | null;
        amount: string | number;
        dueDate: string;
        status?: string;
      }>;
    }>;
  }>;
  payments?: Array<{
    amount: string | number;
    method: string;
    paidAt: string;
    notes?: string | null;
  }>;
};

const paymentLabels: Record<string, string> = {
  paid: 'تسویه شده',
  partial: 'پرداخت بخشی',
  unpaid: 'پرداخت نشده',
};

const paymentMethodLabels: Record<string, string> = {
  cash: 'نقدی',
  card: 'کارت‌خوان',
  transfer: 'واریز بانکی',
  credit: 'نسیه / چک',
};

const shamsi = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium' }).format(date);
};

const normalizeMobileDigits = (value: string) =>
  normalizeDigits(value).replace(/[^\d]/g, '');

export function CustomersPage({
  canManage = true,
  canPay = true,
}: {
  canManage?: boolean;
  canPay?: boolean;
}) {
  const [rows, setRows] = useState<Customer[]>([]);
  const [storeLogoUrl, setStoreLogoUrl] = useState('');
  const [search, setSearch] = useState('');
  const [debtFilter, setDebtFilter] = useState<DebtFilter>('all');
  const [sortBy, setSortBy] = useState<SortMode>('newest');
  const [tab, setTab] = useState<CustomerTab>('list');
  const [form, setForm] = useState({ name: '', mobile: '', address: '', notes: '' });
  const [notice, setNotice] = useState<{ text: string; tone: NoticeTone } | null>(null);
  const [modalNotice, setModalNotice] = useState<{ text: string; tone: NoticeTone } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; mobile?: string }>({});
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<Customer | null>(null);
  const [paymentFor, setPaymentFor] = useState<Customer | null>(null);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [vehicles, setVehicles] = useState<CustomerVehicle[]>([]);
  const [vehicleTree, setVehicleTree] = useState<VehicleMake[]>([]);
  const [vehicleForm, setVehicleForm] = useState({
    trimId: '',
    plate: '',
    chassis: '',
    year: '',
    notes: '',
  });
  const [editing, setEditing] = useState<Customer | null>(null);
  const [editForm, setEditForm] = useState({ name: '', mobile: '', address: '', notes: '' });
  const nameInputRef = useRef<HTMLInputElement>(null!);

  const notify = (text: string, tone: NoticeTone = 'ok', inModal = false) => {
    const payload = text ? { text, tone } : null;
    if (inModal) setModalNotice(payload);
    else setNotice(payload);
  };

  useEffect(() => {
    void api<{ data: Record<string, unknown> }>('/settings')
      .then((res) => {
        const profile = res.data?.['store.profile'] as { logoUrl?: string } | undefined;
        if (profile?.logoUrl) setStoreLogoUrl(profile.logoUrl);
      })
      .catch(() => {});
  }, []);

  const loadDetail = async (id: string) => {
    setModalNotice(null);
    try {
      const [result, vehicleResult, treeResult] = await Promise.all([
        api<{ data: Customer }>(`/customers/${id}`),
        api<{ data: CustomerVehicle[] }>(`/customers/${id}/vehicles`),
        api<{ data: VehicleMake[] }>('/vehicles/tree'),
      ]);
      setSelected(result.data);
      setVehicles(vehicleResult.data);
      setVehicleTree(treeResult.data);
    } catch (error) {
      notify((error as Error).message, 'danger');
    }
  };

  const load = async () => {
    setLoading(true);
    try {
      const result = await api<{ data: Customer[] }>('/customers');
      setRows(result.data);
    } catch (error) {
      notify((error as Error).message, 'danger');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  // Deep link from global palette or dashboard (#/customers?customer=<id>).
  useEffect(() => {
    const openFromHash = () => {
      const customerId = paramsFromHash(window.location.hash).customer;
      if (customerId) void loadDetail(customerId);
    };
    openFromHash();
    window.addEventListener('hashchange', openFromHash);
    return () => window.removeEventListener('hashchange', openFromHash);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stats = useMemo(() => {
    let debtorCount = 0;
    let settledCount = 0;
    let totalDebt = 0n;
    let totalPurchase = 0n;
    let totalInvoices = 0;
    for (const c of rows) {
      const debtBig = BigInt(String(c.debt ?? 0).split('.')[0] || '0');
      const purchBig = BigInt(String(c.totalPurchase ?? 0).split('.')[0] || '0');
      if (debtBig > 0n) {
        debtorCount += 1;
        totalDebt += debtBig;
      } else {
        settledCount += 1;
      }
      totalPurchase += purchBig;
      totalInvoices += Number(c.invoiceCount ?? 0);
    }
    return { debtorCount, settledCount, totalDebt, totalPurchase, totalInvoices };
  }, [rows]);

  /** Instant client-side search (name, normalized mobile, address, notes) + debt filter + sort. */
  const filtered = useMemo(() => {
    const rawQuery = search.trim().toLocaleLowerCase();
    const digitQuery = normalizeDigits(rawQuery).replace(/[^\d]/g, '');
    const list = rows.filter((customer) => {
      const debt = Number(customer.debt ?? 0);
      if (debtFilter === 'debtors' && debt <= 0) return false;
      if (debtFilter === 'settled' && debt > 0) return false;
      if (!rawQuery) return true;
      return (
        customer.name.toLocaleLowerCase().includes(rawQuery) ||
        (Boolean(digitQuery) && customer.mobile.includes(digitQuery)) ||
        (customer.address ?? '').toLocaleLowerCase().includes(rawQuery) ||
        (customer.notes ?? '').toLocaleLowerCase().includes(rawQuery)
      );
    });
    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'debt') return Number(b.debt ?? 0) - Number(a.debt ?? 0);
      if (sortBy === 'purchase') return Number(b.totalPurchase ?? 0) - Number(a.totalPurchase ?? 0);
      if (sortBy === 'name') return a.name.localeCompare(b.name, 'fa');
      return 0;
    });
    return sorted;
  }, [rows, search, debtFilter, sortBy]);

  const startNewCustomer = () => {
    if (!canManage) return;
    setTab('new');
    setFieldErrors({});
    window.setTimeout(() => nameInputRef.current?.focus(), 20);
  };

  const updateCheckStatus = async (checkId: string, status: string) => {
    try {
      await api(`/invoices/checks/${checkId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      if (selected) await loadDetail(selected.id);
      notify('وضعیت چک به‌روزرسانی شد', 'ok', true);
    } catch (error) {
      notify((error as Error).message, 'danger', true);
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const normalizedMobile = normalizeMobileDigits(form.mobile);
    const errors: { name?: string; mobile?: string } = {};
    if (!form.name.trim()) errors.name = 'نام مشتری الزامی است';
    if (!/^09\d{9}$/.test(normalizedMobile))
      errors.mobile = 'شماره موبایل باید ۱۱ رقم و با ۰۹ شروع شود';
    if (Object.keys(errors).length) {
      setFieldErrors(errors);
      return;
    }
    setFieldErrors({});
    setLoading(true);
    try {
      await api('/customers', {
        method: 'POST',
        body: JSON.stringify({
          name: form.name.trim(),
          mobile: normalizedMobile,
          address: form.address.trim(),
          notes: form.notes.trim(),
        }),
      });
      notify('مشتری جدید با موفقیت ثبت شد.', 'ok');
      setForm({ name: '', mobile: '', address: '', notes: '' });
      setTab('list');
      await load();
    } catch (error) {
      notify((error as Error).message, 'danger');
    } finally {
      setLoading(false);
    }
  };

  const openEdit = (customer: Customer) => {
    setModalNotice(null);
    setEditing(customer);
    setEditForm({
      name: customer.name,
      mobile: customer.mobile,
      address: customer.address ?? '',
      notes: customer.notes ?? '',
    });
  };

  const saveEdit = async () => {
    if (!editing) return;
    const normalizedMobile = normalizeMobileDigits(editForm.mobile);
    if (!editForm.name.trim()) return notify('نام مشتری الزامی است', 'warn', true);
    if (!/^09\d{9}$/.test(normalizedMobile))
      return notify('شماره موبایل باید ۱۱ رقم و با ۰۹ شروع شود', 'warn', true);
    setLoading(true);
    try {
      await api(`/customers/${editing.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editForm.name.trim(),
          mobile: normalizedMobile,
          address: editForm.address.trim(),
          notes: editForm.notes.trim(),
        }),
      });
      notify('اطلاعات مشتری به‌روزرسانی شد.', 'ok', Boolean(selected && selected.id !== editing.id));
      setEditing(null);
      await load();
      if (selected?.id === editing.id) await loadDetail(editing.id);
    } catch (error) {
      notify((error as Error).message, 'danger', true);
    } finally {
      setLoading(false);
    }
  };

  const openPayment = (customer: Customer, fromDossier = false) => {
    setModalNotice(null);
    setPaymentFor(customer);
    setPaymentAmount('');
    setPaymentMethod('cash');
    if (!fromDossier) setSelected(null);
  };

  const registerPayment = async () => {
    if (!paymentFor) return;
    const amountNum = Number(parseDigitsInput(paymentAmount));
    const debtNum = Number(paymentFor.debt);
    if (!Number.isInteger(amountNum) || amountNum <= 0 || amountNum > debtNum) {
      return notify('مبلغ پرداخت معتبر و کمتر یا مساوی بدهی فعلی است.', 'warn', true);
    }
    setLoading(true);
    try {
      const result = await api<{ data: { remainingDebt?: string | number } }>(
        `/customers/${paymentFor.id}/payments`,
        {
          method: 'POST',
          body: JSON.stringify({ amount: String(amountNum), method: paymentMethod }),
        },
      );
      const remaining = formatRial(Number(result.data.remainingDebt ?? 0));
      setPaymentFor(null);
      setPaymentAmount('');
      await load();
      if (selected?.id === paymentFor.id) {
        await loadDetail(paymentFor.id);
        notify(`پرداخت ثبت شد · ماندهٔ جدید: ${remaining}`, 'ok', true);
      } else {
        notify(`پرداخت ثبت شد · ماندهٔ جدید: ${remaining}`, 'ok');
      }
    } catch (error) {
      notify((error as Error).message, 'danger', true);
    } finally {
      setLoading(false);
    }
  };

  const addVehicle = async () => {
    if (!selected) return;
    if (!vehicleForm.trimId && !vehicleForm.plate.trim())
      return notify('حداقل نوع خودرو یا پلاک را وارد کنید.', 'warn', true);
    setLoading(true);
    try {
      await api(`/customers/${selected.id}/vehicles`, {
        method: 'POST',
        body: JSON.stringify({
          trimId: vehicleForm.trimId || undefined,
          plate: vehicleForm.plate.trim() || undefined,
          chassis: vehicleForm.chassis.trim() || undefined,
          year: vehicleForm.year ? Number(parseDigitsInput(vehicleForm.year)) : undefined,
          notes: vehicleForm.notes.trim() || undefined,
        }),
      });
      setVehicleForm({ trimId: '', plate: '', chassis: '', year: '', notes: '' });
      await loadDetail(selected.id);
      notify('خودرو به پروفایل مشتری اضافه شد.', 'ok', true);
    } catch (error) {
      notify((error as Error).message, 'danger', true);
    } finally {
      setLoading(false);
    }
  };

  const removeVehicle = async (vehicleId: string) => {
    if (!selected || !window.confirm('این خودرو از پروفایل مشتری حذف شود؟')) return;
    try {
      await api(`/customers/${selected.id}/vehicles/${vehicleId}`, { method: 'DELETE' });
      await loadDetail(selected.id);
      notify('خودرو از پرونده حذف شد.', 'ok', true);
    } catch (error) {
      notify((error as Error).message, 'danger', true);
    }
  };

  const copyText = (text: string, label: string) => {
    void navigator.clipboard?.writeText(text);
    notify(`${label} کپی شد.`, 'ok', Boolean(selected));
  };

  const avatarLetter = (name: string) => (name.trim().slice(0, 1) || 'م').toUpperCase();

  return (
    <section className="customers-page customers-workspace">
      {/* 1) Unified Workspace Header — identical rhythm to Products, Invoices & Labels */}
      <header className="pw-header">
        <div className="pw-header-title">
          <span className={`pw-header-emblem ${storeLogoUrl ? 'has-logo' : ''}`.trim()}>
            {storeLogoUrl ? (
              <img src={storeLogoUrl} alt="فروشگاه سلیم‌وند" />
            ) : (
              <PwIcon name="user" size={20} />
            )}
          </span>
          <div className="pw-header-text">
            <h1>مشتریان</h1>
            <div className="pw-header-sub">
              <span>پروندهٔ مشتری‌ها، فاکتورها، خودروها و تسویه بدهی</span>
              <span className="pw-header-dot">·</span>
              <span>
                <b>{formatPersianNumber(rows.length)}</b> مشتری
              </span>
            </div>
          </div>
        </div>

        <div className="pw-header-actions">
          {canManage && (
            <PwButton variant="primary" size="md" icon="user-plus" onClick={startNewCustomer}>
              مشتری جدید
            </PwButton>
          )}
          <PwButton
            variant="secondary"
            size="md"
            icon="refresh"
            disabled={loading}
            onClick={() => void load()}
          >
            {loading ? 'در حال بارگذاری…' : 'بروزرسانی'}
          </PwButton>
        </div>
      </header>

      {/* 2) Interactive KPI Strip */}
      <div className="pw-kpis">
        <PwKpiCard
          icon="user"
          tone="brand"
          label="کل مشتریان"
          value={`${formatPersianNumber(rows.length)} نفر`}
          hint={`${formatPersianNumber(stats.totalInvoices)} فاکتور ثبت‌شده`}
          active={debtFilter === 'all' && tab === 'list'}
          onClick={() => {
            setTab('list');
            setDebtFilter('all');
          }}
        />
        <PwKpiCard
          icon="alert"
          tone={stats.debtorCount > 0 ? 'warn' : 'ok'}
          label="مشتریان بدهکار"
          value={`${formatPersianNumber(stats.debtorCount)} نفر`}
          hint={`${formatPersianNumber(stats.settledCount)} مشتری تسویه‌شده`}
          alert={debtFilter === 'debtors' && stats.debtorCount > 0}
          active={debtFilter === 'debtors' && tab === 'list'}
          onClick={() => {
            setTab('list');
            setDebtFilter((cur) => (cur === 'debtors' ? 'all' : 'debtors'));
          }}
        />
        <PwKpiCard
          icon="wallet"
          tone={stats.totalDebt > 0n ? 'danger' : 'ok'}
          label="مجموع مانده بدهی"
          value={formatRial(Number(stats.totalDebt))}
          hint={stats.totalDebt > 0n ? 'قابل وصول از مشتریان' : 'تمام حساب‌ها تسویه است'}
          alert={stats.totalDebt > 0n}
          active={debtFilter === 'debtors' && tab === 'list'}
          onClick={() => {
            setTab('list');
            setDebtFilter((cur) => (cur === 'debtors' ? 'all' : 'debtors'));
          }}
        />
        <PwKpiCard
          icon="receipt"
          tone="ok"
          label="مجموع خرید مشتریان"
          value={formatRial(Number(stats.totalPurchase))}
          hint="بر اساس فاکتورهای صادرشده"
          active={debtFilter === 'settled' && tab === 'list'}
          onClick={() => {
            setTab('list');
            setDebtFilter((cur) => (cur === 'settled' ? 'all' : 'settled'));
          }}
        />
      </div>

      {/* 3) Unified Workspace Tab Bar (pure <div>, zero <nav>/<aside>) */}
      <div className="pw-nav-bar">
        <div className="pw-nav-tabs" role="tablist" aria-label="بخش‌های مشتریان">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'list'}
            className={`pw-nav-tab ${tab === 'list' ? 'is-active' : ''}`.trim()}
            onClick={() => setTab('list')}
          >
            <PwIcon name="user" size={15} />
            <span>لیست مشتریان</span>
            <span className="pw-nav-count">{formatPersianNumber(rows.length)}</span>
          </button>
          {canManage && (
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'new'}
              className={`pw-nav-tab ${tab === 'new' ? 'is-active' : ''}`.trim()}
              onClick={() => setTab('new')}
            >
              <PwIcon name="user-plus" size={15} />
              <span>ثبت مشتری جدید</span>
            </button>
          )}
        </div>

        <div className="pw-nav-meta">
          {tab === 'list' ? (
            <span>
              نمایش <b>{formatPersianNumber(filtered.length)}</b> از{' '}
              <b>{formatPersianNumber(rows.length)}</b> مشتری
              {debtFilter === 'debtors' && ' · فقط بدهکاران'}
              {debtFilter === 'settled' && ' · فقط تسویه‌شده‌ها'}
            </span>
          ) : (
            <span>ثبت مشخصات، آدرس پیش‌فرض و یادداشت برای صدور سریع فاکتور</span>
          )}
        </div>
      </div>

      {/* 4) Dismissible Semantic Notice Banner */}
      {notice && (
        <div
          className={`notice is-${notice.tone}`}
          role={notice.tone === 'danger' ? 'alert' : 'status'}
        >
          <span className="pw-notice-body">
            <PwIcon
              name={
                notice.tone === 'ok'
                  ? 'check-circle'
                  : notice.tone === 'danger' || notice.tone === 'warn'
                    ? 'alert'
                    : 'info'
              }
              size={16}
            />
            <span>{notice.text}</span>
          </span>
          <PwIconButton icon="x" size="xs" label="بستن پیام" onClick={() => setNotice(null)} />
        </div>
      )}

      {/* 5) Tab 2: New Customer Registration Form */}
      {tab === 'new' && canManage && (
        <form className="pws-card" onSubmit={submit}>
          <div className="pws-card-head">
            <div className="pws-card-head-title">
              <span className="pws-card-head-icon">
                <PwIcon name="user-plus" size={17} />
              </span>
              <div className="pws-card-head-text">
                <h2>ثبت مشتری جدید</h2>
                <small>نام، شماره موبایل، آدرس پیش‌فرض فاکتور و یادداشت</small>
              </div>
            </div>
          </div>
          <div className="pws-card-body">
            <div className="pws-form-grid">
              <label className="pws-field">
                <span className="pws-field-label">
                  <span>نام و نام خانوادگی *</span>
                </span>
                <input
                  ref={nameInputRef}
                  required
                  className={`pws-input ${fieldErrors.name ? 'is-invalid' : ''}`.trim()}
                  placeholder="مثلاً احمد رضایی"
                  value={form.name}
                  onChange={(e) => {
                    setForm({ ...form, name: e.target.value });
                    setFieldErrors((current) => ({ ...current, name: undefined }));
                  }}
                />
                {fieldErrors.name && <small className="pws-field-error">{fieldErrors.name}</small>}
              </label>

              <label className="pws-field">
                <span className="pws-field-label">
                  <span>شماره موبایل *</span>
                  <span className="pws-field-hint">۱۱ رقم با ۰۹</span>
                </span>
                <input
                  required
                  dir="ltr"
                  inputMode="tel"
                  className={`pws-input ${fieldErrors.mobile ? 'is-invalid' : ''}`.trim()}
                  placeholder="09123456789"
                  value={form.mobile}
                  onChange={(e) => {
                    setForm({ ...form, mobile: e.target.value });
                    setFieldErrors((current) => ({ ...current, mobile: undefined }));
                  }}
                />
                {fieldErrors.mobile && (
                  <small className="pws-field-error">{fieldErrors.mobile}</small>
                )}
              </label>

              <label className="pws-field">
                <span className="pws-field-label">
                  <span>آدرس</span>
                  <span className="pws-field-hint">پیش‌فرض هنگام صدور فاکتور</span>
                </span>
                <input
                  className="pws-input"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  placeholder="خیابان، کوچه، پلاک…"
                />
              </label>

              <label className="pws-field">
                <span className="pws-field-label">
                  <span>یادداشت</span>
                </span>
                <input
                  className="pws-input"
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="نکته یا توضیح دربارهٔ مشتری"
                />
              </label>

              <div className="pws-form-actions pws-field--full">
                <PwButton type="submit" variant="primary" size="md" icon="check" disabled={loading}>
                  {loading ? 'در حال ثبت…' : 'ثبت مشتری'}
                </PwButton>
                <PwButton
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={() => {
                    setForm({ name: '', mobile: '', address: '', notes: '' });
                    setFieldErrors({});
                    setTab('list');
                  }}
                >
                  انصراف و بازگشت به لیست
                </PwButton>
              </div>
            </div>
          </div>
        </form>
      )}

      {/* 6) Tab 1: Searchable Customer Directory */}
      {tab === 'list' && (
        <>
          <div className="pw-filter-bar">
            <div className="pw-search-row">
              <div className="pw-search">
                <PwIcon name="search" size={16} />
                <input
                  placeholder="جست‌وجوی لحظه‌ای نام، موبایل، آدرس یا یادداشت مشتری…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  aria-label="جست‌وجوی مشتریان"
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
              </div>

              <div className="pw-filter-controls">
                <PwSegmented<DebtFilter>
                  size="sm"
                  ariaLabel="فیلتر وضعیت بدهی مشتریان"
                  value={debtFilter}
                  onChange={setDebtFilter}
                  options={[
                    { value: 'all', label: 'همه' },
                    { value: 'debtors', label: `بدهکاران (${formatPersianNumber(stats.debtorCount)})`, tone: 'danger' },
                    { value: 'settled', label: `تسویه (${formatPersianNumber(stats.settledCount)})`, tone: 'ok' },
                  ]}
                />

                <label className="pw-filter-select">
                  <PwIcon name="sliders" size={14} />
                  <select
                    aria-label="مرتب‌سازی مشتریان"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortMode)}
                  >
                    <option value="newest">جدیدترین</option>
                    <option value="debt">بیشترین بدهی</option>
                    <option value="purchase">بیشترین خرید</option>
                    <option value="name">نام (الفبا)</option>
                  </select>
                </label>
              </div>
            </div>
          </div>

          <div className="pws-card">
            {filtered.length > 0 ? (
              <div className="cus-table-wrap">
                <div className="cus-thead">
                  <span>مشتری</span>
                  <span>موبایل</span>
                  <span>مجموع خرید</span>
                  <span>آخرین خرید</span>
                  <span>فاکتورها</span>
                  <span>وضعیت بدهی</span>
                  <span>عملیات</span>
                </div>
                {filtered.map((customer) => {
                  const debtNum = Number(customer.debt ?? 0);
                  const hasDebt = debtNum > 0;
                  return (
                    <div className="cus-row" key={customer.id}>
                      <button
                        type="button"
                        className="cus-name-btn"
                        onClick={() => void loadDetail(customer.id)}
                      >
                        <span className="pws-avatar" aria-hidden="true">
                          {avatarLetter(customer.name)}
                        </span>
                        <span className="pws-name-info">
                          <strong>{customer.name}</strong>
                          <small>{customer.address || 'برای مشاهدهٔ پرونده کلیک کنید'}</small>
                        </span>
                      </button>

                      <a
                        className="pws-call-link cus-mono-code"
                        href={`tel:${customer.mobile}`}
                        title="تماس با مشتری"
                      >
                        <PwIcon name="phone" size={13} />
                        <span dir="ltr">{formatPersianNumber(customer.mobile)}</span>
                      </a>

                      <span className="cus-money">
                        {formatRial(Number(customer.totalPurchase ?? 0))}
                      </span>

                      <span>{customer.lastPurchase ? shamsi(customer.lastPurchase) : '—'}</span>

                      <div>
                        <PwButton
                          variant="ghost"
                          size="xs"
                          icon="receipt"
                          onClick={() => void loadDetail(customer.id)}
                        >
                          {formatPersianNumber(customer.invoiceCount)} فاکتور
                        </PwButton>
                      </div>

                      <div>
                        <PwBadge tone={hasDebt ? 'danger' : 'ok'} dot>
                          {hasDebt ? formatRial(debtNum) : 'تسویه‌شده'}
                        </PwBadge>
                      </div>

                      <div className="cus-actions">
                        <PwButton
                          variant="secondary"
                          size="xs"
                          icon="eye"
                          onClick={() => void loadDetail(customer.id)}
                        >
                          پرونده
                        </PwButton>
                        {canPay && hasDebt && (
                          <PwButton
                            variant="accent"
                            size="xs"
                            icon="cash"
                            onClick={() => openPayment(customer)}
                          >
                            دریافت بدهی
                          </PwButton>
                        )}
                        {canManage && (
                          <PwButton
                            variant="ghost"
                            size="xs"
                            icon="edit"
                            onClick={() => openEdit(customer)}
                          >
                            ویرایش
                          </PwButton>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="pws-empty">
                <span className="pws-empty-icon">
                  <PwIcon name="user" size={22} />
                </span>
                <strong>مشتری‌ای پیدا نشد</strong>
                <p>
                  {search || debtFilter !== 'all'
                    ? 'فیلتر جست‌وجو را تغییر دهید یا پاک کنید.'
                    : 'هنوز مشتری در سیستم ثبت نشده است.'}
                </p>
                {(search || debtFilter !== 'all') && (
                  <PwButton
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setSearch('');
                      setDebtFilter('all');
                    }}
                  >
                    نمایش همهٔ مشتریان
                  </PwButton>
                )}
              </div>
            )}
          </div>
        </>
      )}

      {/* MODAL 1: Quick Debt Payment */}
      {paymentFor && (
        <PwModalBackdrop onClose={() => setPaymentFor(null)} closeDisabled={loading}>
          <div
            className="pw-modal pws-modal--sm"
            role="dialog"
            aria-modal="true"
            aria-label="ثبت پرداخت مشتری"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="pw-modal-head">
              <div className="pw-modal-head-main">
                <span className="pw-modal-head-icon">
                  <PwIcon name="cash" size={18} />
                </span>
                <div>
                  <h2>ثبت پرداخت بدهی · {paymentFor.name}</h2>
                  <p>کاهش ماندهٔ بدهی و تخصیص خودکار به فاکتورهای باز</p>
                </div>
              </div>
              <PwIconButton icon="x" label="بستن" onClick={() => setPaymentFor(null)} />
            </div>

            <div className="pw-modal-body">
              {modalNotice && (
                <div className={`notice is-${modalNotice.tone}`} role="alert">
                  <span className="pw-notice-body">
                    <PwIcon name="alert" size={15} />
                    <span>{modalNotice.text}</span>
                  </span>
                </div>
              )}

              <div className="pws-debt-banner">
                <div>
                  <span>بدهی فعلی: </span>
                  <strong>{formatRial(Number(paymentFor.debt))}</strong>
                </div>
                <PwButton
                  variant="secondary"
                  size="xs"
                  icon="check"
                  onClick={() => setPaymentAmount(String(Math.floor(Number(paymentFor.debt))))}
                >
                  تسویه کامل
                </PwButton>
              </div>

              <label className="pws-field">
                <span className="pws-field-label">
                  <span>مبلغ پرداختی (ریال) *</span>
                </span>
                <FaNumberInput
                  className="pws-num-in"
                  value={paymentAmount}
                  onChange={(plain) => setPaymentAmount(plain)}
                  placeholder="۰"
                />
              </label>

              <div className="pws-field">
                <span className="pws-field-label">روش پرداخت</span>
                <div className="pws-method-grid" role="radiogroup" aria-label="روش پرداخت">
                  {(
                    [
                      { value: 'cash', label: 'نقدی', icon: 'cash' },
                      { value: 'card', label: 'کارت‌خوان', icon: 'credit-card' },
                      { value: 'transfer', label: 'واریز', icon: 'bank' },
                      { value: 'credit', label: 'نسیه / چک', icon: 'receipt' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={paymentMethod === opt.value}
                      className={`pws-method-btn ${paymentMethod === opt.value ? 'is-active' : ''}`.trim()}
                      onClick={() => setPaymentMethod(opt.value)}
                    >
                      <PwIcon name={opt.icon} size={14} />
                      <span>{opt.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="pw-modal-foot">
              <div className="pw-modal-foot-actions">
                <PwButton
                  variant="primary"
                  size="md"
                  icon="check"
                  disabled={loading}
                  onClick={() => void registerPayment()}
                >
                  {loading ? 'در حال ثبت…' : 'ثبت پرداخت'}
                </PwButton>
                <PwButton variant="secondary" size="md" onClick={() => setPaymentFor(null)}>
                  انصراف
                </PwButton>
              </div>
            </div>
          </div>
        </PwModalBackdrop>
      )}

      {/* MODAL 2: Edit Customer Profile */}
      {editing && (
        <PwModalBackdrop onClose={() => setEditing(null)} closeDisabled={loading}>
          <div
            className="pw-modal pws-modal--md"
            role="dialog"
            aria-modal="true"
            aria-label="ویرایش مشتری"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="pw-modal-head">
              <div className="pw-modal-head-main">
                <span className="pw-modal-head-icon">
                  <PwIcon name="edit" size={18} />
                </span>
                <div>
                  <h2>ویرایش اطلاعات · {editing.name}</h2>
                  <p>به‌روزرسانی نام، شماره موبایل، آدرس و یادداشت</p>
                </div>
              </div>
              <PwIconButton icon="x" label="بستن" onClick={() => setEditing(null)} />
            </div>

            <div className="pw-modal-body">
              {modalNotice && (
                <div className={`notice is-${modalNotice.tone}`} role="alert">
                  <span className="pw-notice-body">
                    <PwIcon name="alert" size={15} />
                    <span>{modalNotice.text}</span>
                  </span>
                </div>
              )}

              <div className="pws-form-grid">
                <label className="pws-field">
                  <span className="pws-field-label">نام و نام خانوادگی *</span>
                  <input
                    className="pws-input"
                    value={editForm.name}
                    onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                  />
                </label>
                <label className="pws-field">
                  <span className="pws-field-label">موبایل *</span>
                  <input
                    className="pws-input"
                    dir="ltr"
                    inputMode="tel"
                    value={editForm.mobile}
                    onChange={(e) => setEditForm({ ...editForm, mobile: e.target.value })}
                  />
                </label>
                <label className="pws-field">
                  <span className="pws-field-label">آدرس</span>
                  <input
                    className="pws-input"
                    value={editForm.address}
                    onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                  />
                </label>
                <label className="pws-field">
                  <span className="pws-field-label">یادداشت</span>
                  <input
                    className="pws-input"
                    value={editForm.notes}
                    onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                  />
                </label>
              </div>
            </div>

            <div className="pw-modal-foot">
              <div className="pw-modal-foot-actions">
                <PwButton
                  variant="primary"
                  size="md"
                  icon="check"
                  disabled={loading}
                  onClick={() => void saveEdit()}
                >
                  {loading ? 'در حال ذخیره…' : 'ذخیرهٔ تغییرات'}
                </PwButton>
                <PwButton variant="secondary" size="md" onClick={() => setEditing(null)}>
                  انصراف
                </PwButton>
              </div>
            </div>
          </div>
        </PwModalBackdrop>
      )}

      {/* MODAL 3: Full Customer Dossier */}
      {selected && !editing && !paymentFor && (
        <PwModalBackdrop onClose={() => setSelected(null)}>
          <div
            className="pw-modal pw-modal--lg"
            role="dialog"
            aria-modal="true"
            aria-label={`پروندهٔ ${selected.name}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="pw-modal-head">
              <div className="pw-modal-head-main">
                <span className="pw-modal-head-icon">
                  <PwIcon name="user" size={18} />
                </span>
                <div>
                  <h2>پروندهٔ {selected.name}</h2>
                  <p>
                    <span dir="ltr">{formatPersianNumber(selected.mobile)}</span>
                    {selected.address ? ` · ${selected.address}` : ''}
                  </p>
                </div>
              </div>
              <PwIconButton icon="x" label="بستن" onClick={() => setSelected(null)} />
            </div>

            <div className="pw-modal-body">
              {modalNotice && (
                <div className={`notice is-${modalNotice.tone}`} role="alert">
                  <span className="pw-notice-body">
                    <PwIcon
                      name={modalNotice.tone === 'ok' ? 'check-circle' : 'alert'}
                      size={15}
                    />
                    <span>{modalNotice.text}</span>
                  </span>
                </div>
              )}

              {/* Top 3 Mini KPIs */}
              <div className="pws-mini-kpis">
                <div
                  className={`pws-mini-kpi ${Number(selected.debt) > 0 ? 'is-danger' : 'is-ok'}`.trim()}
                >
                  <small>مانده بدهی</small>
                  <strong>{formatRial(Number(selected.debt))}</strong>
                </div>
                <div className="pws-mini-kpi">
                  <small>مجموع خرید</small>
                  <strong>{formatRial(Number(selected.totalPurchase ?? 0))}</strong>
                </div>
                <div className="pws-mini-kpi">
                  <small>تعداد فاکتور</small>
                  <strong>{formatPersianNumber(selected.invoiceCount ?? 0)} فاکتور</strong>
                </div>
              </div>

              {/* Contact & Quick Actions Strip */}
              <div className="pws-info-strip">
                <div className="pws-info-strip-items">
                  <a className="pws-call-link" href={`tel:${selected.mobile}`}>
                    <PwIcon name="phone" size={14} />
                    <span dir="ltr">{formatPersianNumber(selected.mobile)}</span>
                  </a>
                  <PwButton
                    variant="ghost"
                    size="xs"
                    icon="copy"
                    onClick={() => copyText(selected.mobile, 'شماره موبایل')}
                  >
                    کپی
                  </PwButton>
                  {selected.address && (
                    <span>
                      <PwIcon name="map-pin" size={13} /> <b>آدرس:</b> {selected.address}
                    </span>
                  )}
                  {selected.notes && (
                    <span>
                      <b>یادداشت:</b> {selected.notes}
                    </span>
                  )}
                </div>

                <div className="pws-card-head-actions">
                  {canPay && Number(selected.debt) > 0 && (
                    <PwButton
                      variant="accent"
                      size="sm"
                      icon="cash"
                      onClick={() => openPayment(selected, true)}
                    >
                      دریافت بدهی
                    </PwButton>
                  )}
                  {canManage && (
                    <PwButton
                      variant="secondary"
                      size="sm"
                      icon="edit"
                      onClick={() => openEdit(selected)}
                    >
                      ویرایش اطلاعات
                    </PwButton>
                  )}
                  <PwButton
                    variant="ghost"
                    size="sm"
                    icon="receipt"
                    onClick={() => {
                      window.location.hash = '#/invoices';
                    }}
                  >
                    فاکتور جدید
                  </PwButton>
                </div>
              </div>

              {/* Structured 2-column Dossier Sections */}
              <div className="cus-dossier-grid">
                {/* Invoices Table */}
                <div className="cus-subcard cus-subcard--full">
                  <div className="pws-subhead">
                    <h3>
                      <PwIcon name="receipt" size={15} />
                      فاکتورهای مشتری
                    </h3>
                    <small>{formatPersianNumber(selected.invoices?.length ?? 0)} فاکتور</small>
                  </div>
                  {selected.invoices?.length ? (
                    <div className="cus-mini-table-wrap">
                      <div className="cus-mini-table">
                        <div className="cus-mini-thead">
                          <span>شماره</span>
                          <span>تاریخ</span>
                          <span>مبلغ کل</span>
                          <span>وضعیت پرداخت</span>
                        </div>
                        {selected.invoices.map((invoice) => (
                          <div className="cus-mini-row" key={invoice.id}>
                            <a
                              className="pws-call-link"
                              href={`#/invoices?invoice=${invoice.id}`}
                            >
                              <code>{formatPersianNumber(invoice.number)}</code>
                            </a>
                            <span>{shamsi(invoice.issuedAt)}</span>
                            <strong className="cus-money">
                              {formatRial(Number(invoice.total))}
                            </strong>
                            <div>
                              <PwBadge
                                tone={
                                  invoice.paymentStatus === 'paid'
                                    ? 'ok'
                                    : invoice.paymentStatus === 'partial'
                                      ? 'warn'
                                      : 'danger'
                                }
                                dot
                              >
                                {paymentLabels[invoice.paymentStatus] ?? invoice.paymentStatus}
                                {' · '}
                                {formatRial(Number(invoice.paidAmount))}
                              </PwBadge>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <p className="pws-muted">فاکتوری برای این مشتری ثبت نشده است.</p>
                  )}
                </div>

                {/* Vehicles Section */}
                <div className="cus-subcard">
                  <div className="pws-subhead">
                    <h3>
                      <PwIcon name="package" size={15} />
                      خودروهای مشتری
                    </h3>
                    <small>{formatPersianNumber(vehicles.length)} خودرو</small>
                  </div>
                  <div className="cus-vehicle-list">
                    {vehicles.length ? (
                      vehicles.map((vehicle) => (
                        <article className="cus-vehicle-item" key={vehicle.id}>
                          <div className="cus-vehicle-info">
                            <strong>
                              {vehicle.trim
                                ? `${vehicle.trim.model.make.name} ${vehicle.trim.model.name} · ${vehicle.trim.name}`
                                : 'خودروی آزاد'}
                            </strong>
                            <small>
                              {vehicle.plate || 'بدون پلاک'}
                              {vehicle.year ? ` · مدل ${formatPersianNumber(vehicle.year)}` : ''}
                              {vehicle.chassis ? ` · شاسی ${vehicle.chassis}` : ''}
                              {vehicle.notes ? ` · ${vehicle.notes}` : ''}
                            </small>
                          </div>
                          {canManage && (
                            <PwButton
                              variant="danger-ghost"
                              size="xs"
                              icon="trash"
                              onClick={() => void removeVehicle(vehicle.id)}
                            >
                              حذف
                            </PwButton>
                          )}
                        </article>
                      ))
                    ) : (
                      <p className="pws-muted">خودرویی ثبت نشده است.</p>
                    )}
                  </div>
                  {canManage && (
                    <div className="cus-vehicle-add">
                      <label className="pws-field">
                        <span className="pws-field-label">خودرو و تیپ</span>
                        <select
                          className="pws-select"
                          value={vehicleForm.trimId}
                          onChange={(e) => setVehicleForm({ ...vehicleForm, trimId: e.target.value })}
                        >
                          <option value="">انتخاب خودرو و تیپ</option>
                          {vehicleTree.flatMap((make) =>
                            make.models.flatMap((model) =>
                              model.trims.map((trim) => (
                                <option key={trim.id} value={trim.id}>
                                  {make.name} · {model.name} · {trim.name}
                                </option>
                              )),
                            ),
                          )}
                        </select>
                      </label>
                      <label className="pws-field">
                        <span className="pws-field-label">پلاک</span>
                        <input
                          className="pws-input"
                          value={vehicleForm.plate}
                          onChange={(e) => setVehicleForm({ ...vehicleForm, plate: e.target.value })}
                          placeholder="ایران ۴۴"
                        />
                      </label>
                      <label className="pws-field">
                        <span className="pws-field-label">شاسی</span>
                        <input
                          className="pws-input"
                          dir="ltr"
                          value={vehicleForm.chassis}
                          onChange={(e) =>
                            setVehicleForm({ ...vehicleForm, chassis: e.target.value })
                          }
                          placeholder="شماره شاسی"
                        />
                      </label>
                      <label className="pws-field">
                        <span className="pws-field-label">سال</span>
                        <FaNumberInput
                          group={false}
                          className="pws-num-in"
                          value={vehicleForm.year}
                          onChange={(plain) => setVehicleForm({ ...vehicleForm, year: plain })}
                          placeholder="۱۴۰۲"
                        />
                      </label>
                      <label className="pws-field cus-vehicle-add-notes">
                        <span className="pws-field-label">یادداشت خودرو (اختیاری)</span>
                        <input
                          className="pws-input"
                          value={vehicleForm.notes}
                          onChange={(e) => setVehicleForm({ ...vehicleForm, notes: e.target.value })}
                          placeholder="رنگ، موتور یا توضیح فنی"
                        />
                      </label>
                      <div className="cus-vehicle-add-notes">
                        <PwButton
                          variant="primary"
                          size="sm"
                          icon="plus"
                          disabled={loading}
                          onClick={() => void addVehicle()}
                        >
                          افزودن خودرو
                        </PwButton>
                      </div>
                    </div>
                  )}
                </div>

                {/* Checks & Payments History Column */}
                <div className="cus-subcard">
                  <div className="pws-subhead">
                    <h3>
                      <PwIcon name="credit-card" size={15} />
                      چک‌های مشتری
                    </h3>
                  </div>
                  <div className="cus-check-list">
                    {(selected.invoices ?? [])
                      .flatMap((invoice) =>
                        (invoice.payments ?? []).flatMap((payment) =>
                          (payment.checks ?? []).map((check) => ({
                            ...check,
                            invoice: invoice.number,
                          })),
                        ),
                      )
                      .map((check) => (
                        <div
                          className="cus-check-card"
                          key={check.id || `${check.invoice}-${check.checkNumber}-${check.dueDate}`}
                        >
                          <div className="cus-check-meta">
                            <strong>
                              فاکتور {formatPersianNumber(check.invoice)} ·{' '}
                              {formatRial(Number(check.amount))}
                            </strong>
                            <small>
                              {check.checkNumber || 'بدون شماره'} · {check.bank || 'بانک نامشخص'} ·
                              سررسید {shamsi(check.dueDate)}
                            </small>
                          </div>
                          <select
                            className="pws-status-select"
                            aria-label="وضعیت چک"
                            value={check.status ?? 'pending'}
                            onChange={(event) => void updateCheckStatus(check.id, event.target.value)}
                          >
                            <option value="pending">در انتظار</option>
                            <option value="cleared">وصول‌شده</option>
                            <option value="bounced">برگشتی</option>
                            <option value="cancelled">لغوشده</option>
                          </select>
                        </div>
                      ))}
                    {!selected.invoices?.some((invoice) =>
                      invoice.payments?.some((payment) => payment.checks?.length),
                    ) && <p className="pws-muted">چکی برای این مشتری ثبت نشده است.</p>}
                  </div>

                  <div className="pws-subhead" style={{ marginTop: 8 }}>
                    <h3>
                      <PwIcon name="wallet" size={15} />
                      تاریخچه پرداخت‌ها
                    </h3>
                  </div>
                  <div className="cus-check-list">
                    {selected.payments?.length ? (
                      selected.payments.map((payment, index) => (
                        <div className="cus-check-card" key={`${payment.paidAt}-${index}`}>
                          <div className="cus-check-meta">
                            <strong>{formatRial(Number(payment.amount))}</strong>
                            <small>
                              {shamsi(payment.paidAt)}
                              {payment.notes ? ` · ${payment.notes}` : ''}
                            </small>
                          </div>
                          <PwBadge tone="ok">
                            {paymentMethodLabels[payment.method] ?? payment.method}
                          </PwBadge>
                        </div>
                      ))
                    ) : (
                      <p className="pws-muted">پرداخت مستقلی ثبت نشده است.</p>
                    )}
                  </div>
                </div>

                {/* Purchased Items */}
                <div className="cus-subcard">
                  <div className="pws-subhead">
                    <h3>
                      <PwIcon name="box" size={15} />
                      کالاهای خریداری‌شده
                    </h3>
                  </div>
                  {(() => {
                    const purchased = Object.entries(
                      (selected.invoices ?? [])
                        .flatMap((invoice) => invoice.items ?? [])
                        .reduce<Record<string, number>>((result, item) => {
                          result[item.productName] = (result[item.productName] ?? 0) + item.quantity;
                          return result;
                        }, {}),
                    );
                    return purchased.length ? (
                      <div className="pws-chip-list">
                        {purchased.map(([name, quantity]) => (
                          <span className="pws-chip" key={name}>
                            <span>{name}</span>
                            <em>{formatPersianNumber(quantity)} عدد</em>
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="pws-muted">کالایی ثبت نشده است.</p>
                    );
                  })()}
                </div>

                {/* SMS Logs */}
                <div className="cus-subcard">
                  <div className="pws-subhead">
                    <h3>
                      <PwIcon name="sms" size={15} />
                      تاریخچه پیامک‌ها
                    </h3>
                  </div>
                  <div className="cus-log-list">
                    {selected.smsLogs?.length ? (
                      selected.smsLogs.map((sms) => (
                        <div className="cus-sms-item" key={String(sms.id)}>
                          <div className="cus-sms-head">
                            <span>{shamsi(sms.createdAt)}</span>
                            <PwBadge tone={sms.status === 'sent' ? 'ok' : 'neutral'}>
                              {sms.status === 'sent' ? 'ارسال‌شده' : sms.status}
                            </PwBadge>
                          </div>
                          <span className="cus-sms-msg">{sms.message}</span>
                        </div>
                      ))
                    ) : (
                      <p className="pws-muted">پیامی ثبت نشده است.</p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </PwModalBackdrop>
      )}
    </section>
  );
}
