import { FormEvent, useEffect, useMemo, useState } from 'react';
import '../products-workspace.css';
import '../partners-workspace.css';
import {
  formatJalaliDate,
  formatPersianNumber,
  formatRial,
  normalizeDigits,
} from '@salimvand/shared';
import { api } from '../lib/api';
import { paramsFromHash } from '../lib/admin-route';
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
type SupplierTab = 'list' | 'debtors';
type StatusFilter = 'all' | 'debtors' | 'active' | 'inactive';

type Supplier = {
  id: string;
  name: string;
  mobile: string | null;
  phone: string | null;
  address: string | null;
  taxId: string | null;
  notes: string | null;
  isActive: boolean;
};
type SupplierDebtor = {
  id: string;
  name: string;
  mobile: string | null;
  debt: string | number;
  invoiceCount: number;
};
type Purchase = {
  id: string;
  number: string;
  total: string | number;
  paidAmount: string | number;
  status: string;
  issuedAt: string;
  items: Array<{
    id: string;
    productName: string;
    quantity: number;
    unitPrice: string | number;
    lineTotal: string | number;
  }>;
};
type SupplierProfile = Supplier & {
  debt: string | number;
  invoiceCount: number;
  purchases: Purchase[];
  supplierPayments: Array<{
    id: string;
    amount: string | number;
    method: string;
    paidAt: string;
    notes?: string | null;
  }>;
};

const emptyForm = { name: '', mobile: '', phone: '', address: '', taxId: '', notes: '' };

const paymentMethodLabels: Record<string, string> = {
  cash: 'نقدی',
  card: 'کارت',
  transfer: 'واریز بانکی',
  credit: 'اعتباری / چک',
};

const normalizePhoneDigits = (value: string) =>
  normalizeDigits(value).replace(/[^\d+]/g, '');

const toBigInt = (value: string | number | null | undefined) => {
  const raw = String(value ?? 0).trim();
  if (!/^\d+$/.test(raw)) return 0n;
  return BigInt(raw);
};

export function SuppliersPage({ canManage = true }: { canManage?: boolean }) {
  const [rows, setRows] = useState<Supplier[]>([]);
  const [debtors, setDebtors] = useState<SupplierDebtor[]>([]);
  const [storeLogoUrl, setStoreLogoUrl] = useState('');
  const [tab, setTab] = useState<SupplierTab>('list');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [profile, setProfile] = useState<SupplierProfile | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; mobile?: string }>({});
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone: NoticeTone } | null>(null);
  const [modalNotice, setModalNotice] = useState<{ text: string; tone: NoticeTone } | null>(null);

  const notify = (text: string, tone: NoticeTone = 'ok', inModal = false) => {
    const payload = text ? { text, tone } : null;
    if (inModal) setModalNotice(payload);
    else setNotice(payload);
  };

  const load = async (searchTerm = '') => {
    setLoading(true);
    try {
      const [list, debts] = await Promise.all([
        api<{ data: Supplier[] }>(
          `/suppliers${searchTerm.trim() ? `?search=${encodeURIComponent(searchTerm.trim())}` : ''}`,
        ),
        api<{ data: SupplierDebtor[] }>('/suppliers/debtors'),
      ]);
      setRows(list.data);
      setDebtors(debts.data);
    } catch (error) {
      notify((error as Error).message, 'danger');
    } finally {
      setLoading(false);
    }
  };

  const openProfile = async (id: string) => {
    setLoading(true);
    setModalNotice(null);
    try {
      setProfile((await api<{ data: SupplierProfile }>(`/suppliers/${id}`)).data);
    } catch (error) {
      notify((error as Error).message, 'danger');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void api<{ data: Record<string, unknown> }>('/settings')
      .then((res) => {
        const storeProfile = res.data?.['store.profile'] as { logoUrl?: string } | undefined;
        if (storeProfile?.logoUrl) setStoreLogoUrl(storeProfile.logoUrl);
      })
      .catch(() => {});
    void load();
  }, []);

  // Deep link support: #/suppliers?supplier=<id>
  useEffect(() => {
    const openFromHash = () => {
      const supplierId = paramsFromHash(window.location.hash).supplier;
      if (supplierId) void openProfile(supplierId);
    };
    openFromHash();
    window.addEventListener('hashchange', openFromHash);
    return () => window.removeEventListener('hashchange', openFromHash);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const debtorMap = useMemo(() => {
    const map = new Map<string, SupplierDebtor>();
    for (const d of debtors) map.set(d.id, d);
    return map;
  }, [debtors]);

  const stats = useMemo(() => {
    let activeCount = 0;
    let inactiveCount = 0;
    let totalDebt = 0n;
    for (const s of rows) {
      if (s.isActive) activeCount += 1;
      else inactiveCount += 1;
    }
    for (const d of debtors) {
      totalDebt += toBigInt(d.debt);
    }
    return { activeCount, inactiveCount, totalDebt };
  }, [rows, debtors]);

  const filteredRows = useMemo(() => {
    const rawQuery = search.trim().toLocaleLowerCase('fa');
    const digitQuery = normalizeDigits(rawQuery).replace(/[^\d]/g, '');
    return rows.filter((supplier) => {
      if (statusFilter === 'active' && !supplier.isActive) return false;
      if (statusFilter === 'inactive' && supplier.isActive) return false;
      if (statusFilter === 'debtors' && !debtorMap.has(supplier.id)) return false;
      if (!rawQuery) return true;
      return (
        supplier.name.toLocaleLowerCase('fa').includes(rawQuery) ||
        (Boolean(digitQuery) &&
          ((supplier.mobile ?? '').includes(digitQuery) ||
            (supplier.phone ?? '').includes(digitQuery) ||
            (supplier.taxId ?? '').includes(digitQuery))) ||
        (supplier.address ?? '').toLocaleLowerCase('fa').includes(rawQuery) ||
        (supplier.notes ?? '').toLocaleLowerCase('fa').includes(rawQuery)
      );
    });
  }, [rows, search, statusFilter, debtorMap]);

  const openCreateModal = () => {
    setModalNotice(null);
    setEditing(null);
    setForm(emptyForm);
    setFieldErrors({});
    setFormOpen(true);
  };

  const openEditModal = (supplier: Supplier, fromProfile = false) => {
    setModalNotice(null);
    setEditing(supplier);
    setForm({
      name: supplier.name,
      mobile: supplier.mobile ?? '',
      phone: supplier.phone ?? '',
      address: supplier.address ?? '',
      taxId: supplier.taxId ?? '',
      notes: supplier.notes ?? '',
    });
    setFieldErrors({});
    if (!fromProfile) setProfile(null);
    setFormOpen(true);
  };

  const closeFormModal = () => {
    setFormOpen(false);
    setEditing(null);
    setForm(emptyForm);
    setFieldErrors({});
  };

  const remove = async (id: string, fromProfile = false) => {
    if (!window.confirm('تأمین‌کننده غیرفعال شود؟ سوابق خرید حفظ خواهند شد.')) return;
    try {
      await api(`/suppliers/${id}`, { method: 'DELETE' });
      notify('تأمین‌کننده غیرفعال شد و سوابق خرید محفوظ ماند.', 'ok', fromProfile);
      if (fromProfile) setProfile(null);
      await load();
    } catch (error) {
      notify((error as Error).message, 'danger', fromProfile);
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const normalizedMobile = normalizePhoneDigits(form.mobile);
    const normalizedPhone = normalizePhoneDigits(form.phone);
    const errors: typeof fieldErrors = {};
    if (!form.name.trim()) errors.name = 'نام تأمین‌کننده الزامی است';
    if (normalizedMobile && !/^09\d{9}$/.test(normalizedMobile))
      errors.mobile = 'شماره موبایل باید ۱۱ رقم و با ۰۹ شروع شود';
    if (Object.keys(errors).length) return setFieldErrors(errors);
    setLoading(true);
    setFieldErrors({});
    try {
      await api(editing ? `/suppliers/${editing.id}` : '/suppliers', {
        method: editing ? 'PATCH' : 'POST',
        body: JSON.stringify({
          name: form.name.trim(),
          mobile: normalizedMobile,
          phone: normalizedPhone,
          address: form.address.trim(),
          taxId: form.taxId.trim(),
          notes: form.notes.trim(),
        }),
      });
      notify(editing ? 'اطلاعات تأمین‌کننده ویرایش شد.' : 'تأمین‌کننده جدید ثبت شد.', 'ok');
      closeFormModal();
      await load();
      if (profile && editing && profile.id === editing.id) await openProfile(editing.id);
    } catch (error) {
      notify((error as Error).message, 'danger', true);
    } finally {
      setLoading(false);
    }
  };

  const profilePaymentsSum = useMemo(() => {
    if (!profile) return 0n;
    return profile.supplierPayments.reduce((sum, p) => sum + toBigInt(p.amount), 0n);
  }, [profile]);

  return (
    <section className="suppliers-page suppliers-workspace">
      {/* 1) Unified Workspace Header */}
      <header className="pw-header">
        <div className="pw-header-title">
          <span className={`pw-header-emblem ${storeLogoUrl ? 'has-logo' : ''}`.trim()}>
            {storeLogoUrl ? (
              <img src={storeLogoUrl} alt="فروشگاه سلیم‌وند" />
            ) : (
              <PwIcon name="building" size={20} />
            )}
          </span>
          <div className="pw-header-text">
            <h1>تأمین‌کنندگان</h1>
            <div className="pw-header-sub">
              <span>طرف‌حساب‌ها، خریدها، پرداخت‌ها و مانده بدهی</span>
              <span className="pw-header-dot">·</span>
              <span>
                <b>{formatPersianNumber(rows.length)}</b> تأمین‌کننده
              </span>
            </div>
          </div>
        </div>

        <div className="pw-header-actions">
          {canManage && (
            <PwButton variant="primary" size="md" icon="plus" onClick={openCreateModal}>
              تأمین‌کننده جدید
            </PwButton>
          )}
          <PwButton
            variant="secondary"
            size="md"
            icon="receipt"
            onClick={() => {
              window.location.hash = '#/purchases';
            }}
          >
            فاکتورهای خرید
          </PwButton>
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
          icon="building"
          tone="brand"
          label="کل تأمین‌کنندگان"
          value={`${formatPersianNumber(rows.length)} مجموعه`}
          hint={`${formatPersianNumber(stats.inactiveCount)} غیرفعال`}
          active={tab === 'list' && statusFilter === 'all'}
          onClick={() => {
            setTab('list');
            setStatusFilter('all');
          }}
        />
        <PwKpiCard
          icon="check-circle"
          tone="ok"
          label="تأمین‌کنندگان فعال"
          value={`${formatPersianNumber(stats.activeCount)} فعال`}
          hint="آماده ثبت فاکتور خرید"
          active={tab === 'list' && statusFilter === 'active'}
          onClick={() => {
            setTab('list');
            setStatusFilter((cur) => (cur === 'active' ? 'all' : 'active'));
          }}
        />
        <PwKpiCard
          icon="alert"
          tone={debtors.length > 0 ? 'warn' : 'ok'}
          label="تأمین‌کنندگان بدهکار"
          value={`${formatPersianNumber(debtors.length)} حساب`}
          hint={
            debtors.length > 0
              ? `${formatPersianNumber(debtors.reduce((s, d) => s + d.invoiceCount, 0))} فاکتور خرید باز`
              : 'بدون حساب باز'
          }
          active={tab === 'debtors' || statusFilter === 'debtors'}
          onClick={() => setTab('debtors')}
        />
        <PwKpiCard
          icon="wallet"
          tone={stats.totalDebt > 0n ? 'danger' : 'ok'}
          label="مجموع مانده بدهی"
          value={formatRial(Number(stats.totalDebt))}
          hint={stats.totalDebt > 0n ? 'قابل پرداخت به تأمین‌کنندگان' : 'تمام حساب‌ها تسویه است'}
          alert={stats.totalDebt > 0n}
          active={tab === 'debtors'}
          onClick={() => setTab('debtors')}
        />
      </div>

      {/* 3) Unified Workspace Tab Bar */}
      <div className="pw-nav-bar">
        <div className="pw-nav-tabs" role="tablist" aria-label="بخش‌های تأمین‌کنندگان">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'list'}
            className={`pw-nav-tab ${tab === 'list' ? 'is-active' : ''}`.trim()}
            onClick={() => setTab('list')}
          >
            <PwIcon name="building" size={15} />
            <span>لیست تأمین‌کنندگان</span>
            <span className="pw-nav-count">{formatPersianNumber(rows.length)}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'debtors'}
            className={`pw-nav-tab ${tab === 'debtors' ? 'is-active' : ''}`.trim()}
            onClick={() => setTab('debtors')}
          >
            <PwIcon name="alert" size={15} />
            <span>بدهکاران حساب</span>
            <span className="pw-nav-count">{formatPersianNumber(debtors.length)}</span>
          </button>
        </div>

        <div className="pw-nav-meta">
          {tab === 'list' ? (
            <span>
              نمایش <b>{formatPersianNumber(filteredRows.length)}</b> از{' '}
              <b>{formatPersianNumber(rows.length)}</b> تأمین‌کننده
            </span>
          ) : (
            <span>
              مجموع مانده قابل پرداخت: <b>{formatRial(Number(stats.totalDebt))}</b>
            </span>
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

      {/* 5) Tab 2: All Debtor Supplier Accounts */}
      {tab === 'debtors' && (
        <>
          {debtors.length > 0 ? (
            <div className="sup-debtor-grid">
              {debtors.map((debtor) => (
                <article className="sup-debtor-card" key={debtor.id}>
                  <div className="sup-debtor-head">
                    <div className="sup-debtor-name">
                      <span className="pws-avatar" aria-hidden="true">
                        {(debtor.name.trim().slice(0, 1) || 'ت').toUpperCase()}
                      </span>
                      <div>
                        <h3>{debtor.name}</h3>
                        {debtor.mobile ? (
                          <a className="pws-call-link" href={`tel:${debtor.mobile}`}>
                            <PwIcon name="phone" size={12} />
                            <span dir="ltr">{formatPersianNumber(debtor.mobile)}</span>
                          </a>
                        ) : (
                          <small>بدون شماره ثبت‌شده</small>
                        )}
                      </div>
                    </div>
                    <PwBadge tone="warn">
                      {formatPersianNumber(debtor.invoiceCount)} فاکتور باز
                    </PwBadge>
                  </div>

                  <div className="sup-debtor-amount">
                    <small>مانده بدهی قابل پرداخت</small>
                    <strong>{formatRial(Number(debtor.debt))}</strong>
                  </div>

                  <div className="sup-debtor-actions">
                    <PwButton
                      variant="primary"
                      size="sm"
                      icon="eye"
                      onClick={() => void openProfile(debtor.id)}
                    >
                      مشاهده حساب
                    </PwButton>
                    <PwButton
                      variant="secondary"
                      size="sm"
                      icon="plus"
                      onClick={() => {
                        window.location.hash = `#/purchases?supplier=${debtor.id}`;
                      }}
                    >
                      ثبت خرید
                    </PwButton>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="pws-card">
              <div className="pws-empty">
                <span className="pws-empty-icon">
                  <PwIcon name="check-circle" size={22} />
                </span>
                <strong>تمام حساب‌های تأمین‌کنندگان تسویه است</strong>
                <p>هیچ بدهی بازی به تأمین‌کنندگان ثبت نشده است.</p>
                <PwButton variant="secondary" size="sm" onClick={() => setTab('list')}>
                  مشاهدهٔ فهرست تأمین‌کنندگان
                </PwButton>
              </div>
            </div>
          )}
        </>
      )}

      {/* 6) Tab 1: Searchable Suppliers Directory */}
      {tab === 'list' && (
        <>
          <div className="pw-filter-bar">
            <div className="pw-search-row">
              <div className="pw-search">
                <PwIcon name="search" size={16} />
                <input
                  placeholder="جست‌وجوی نام، موبایل، تلفن، شناسه مالیاتی یا آدرس…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void load(search);
                  }}
                  aria-label="جست‌وجوی تأمین‌کنندگان"
                />
                {search && (
                  <button
                    type="button"
                    className="pw-search-clear"
                    onClick={() => {
                      setSearch('');
                      void load('');
                    }}
                    aria-label="پاک کردن جست‌وجو"
                  >
                    <PwIcon name="x" size={13} />
                  </button>
                )}
              </div>

              <div className="pw-filter-controls">
                <PwSegmented<StatusFilter>
                  size="sm"
                  ariaLabel="فیلتر وضعیت تأمین‌کنندگان"
                  value={statusFilter}
                  onChange={setStatusFilter}
                  options={[
                    { value: 'all', label: 'همه' },
                    {
                      value: 'debtors',
                      label: `بدهکاران (${formatPersianNumber(debtors.length)})`,
                      tone: 'danger',
                    },
                    {
                      value: 'active',
                      label: `فعال (${formatPersianNumber(stats.activeCount)})`,
                      tone: 'ok',
                    },
                    {
                      value: 'inactive',
                      label: `غیرفعال (${formatPersianNumber(stats.inactiveCount)})`,
                    },
                  ]}
                />
              </div>
            </div>
          </div>

          <div className="pws-card">
            {filteredRows.length > 0 ? (
              <div className="sup-table-wrap">
                <div className="sup-thead">
                  <span>تأمین‌کننده</span>
                  <span>راه ارتباطی</span>
                  <span>شناسه مالیاتی</span>
                  <span>وضعیت و مانده</span>
                  <span>عملیات</span>
                </div>
                {filteredRows.map((supplier) => {
                  const debtor = debtorMap.get(supplier.id);
                  const debtNum = debtor ? Number(debtor.debt) : 0;
                  return (
                    <div className="sup-row" key={supplier.id}>
                      <button
                        type="button"
                        className="sup-name-btn"
                        onClick={() => void openProfile(supplier.id)}
                      >
                        <span className="pws-avatar" aria-hidden="true">
                          {(supplier.name.trim().slice(0, 1) || 'ت').toUpperCase()}
                        </span>
                        <span className="pws-name-info">
                          <strong>{supplier.name}</strong>
                          <small>{supplier.address || 'برای مشاهدهٔ حساب کلیک کنید'}</small>
                        </span>
                      </button>

                      <div className="sup-contact-cell">
                        {supplier.mobile ? (
                          <a className="pws-call-link" href={`tel:${supplier.mobile}`}>
                            <PwIcon name="phone" size={13} />
                            <code dir="ltr">{formatPersianNumber(supplier.mobile)}</code>
                          </a>
                        ) : (
                          <small className="pws-muted">—</small>
                        )}
                        {supplier.phone && (
                          <small className="cus-mono-code" dir="ltr">
                            {formatPersianNumber(supplier.phone)}
                          </small>
                        )}
                      </div>

                      <code className="cus-mono-code" dir="ltr">
                        {supplier.taxId ? formatPersianNumber(supplier.taxId) : '—'}
                      </code>

                      <div className="sup-status-cell">
                        <PwBadge tone={supplier.isActive ? 'ok' : 'neutral'} dot>
                          {supplier.isActive ? 'فعال' : 'غیرفعال'}
                        </PwBadge>
                        {debtNum > 0 && (
                          <PwBadge tone="danger">{formatRial(debtNum)}</PwBadge>
                        )}
                      </div>

                      <div className="sup-actions">
                        <PwButton
                          variant="secondary"
                          size="xs"
                          icon="eye"
                          onClick={() => void openProfile(supplier.id)}
                        >
                          حساب
                        </PwButton>
                        {supplier.isActive && (
                          <PwButton
                            variant="ghost"
                            size="xs"
                            icon="plus"
                            onClick={() => {
                              window.location.hash = `#/purchases?supplier=${supplier.id}`;
                            }}
                          >
                            خرید
                          </PwButton>
                        )}
                        {canManage && (
                          <>
                            <PwButton
                              variant="ghost"
                              size="xs"
                              icon="edit"
                              onClick={() => openEditModal(supplier)}
                            >
                              ویرایش
                            </PwButton>
                            {supplier.isActive && (
                              <PwButton
                                variant="danger-ghost"
                                size="xs"
                                icon="ban"
                                onClick={() => void remove(supplier.id)}
                              >
                                غیرفعال
                              </PwButton>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="pws-empty">
                <span className="pws-empty-icon">
                  <PwIcon name="building" size={22} />
                </span>
                <strong>تأمین‌کننده‌ای پیدا نشد</strong>
                <p>
                  {search || statusFilter !== 'all'
                    ? 'عبارت جست‌وجو یا فیلتر را تغییر دهید.'
                    : 'برای مدیریت خریدها و بدهی‌ها، اولین تأمین‌کننده را ثبت کنید.'}
                </p>
                <div className="pws-card-head-actions" style={{ justifyContent: 'center' }}>
                  {canManage && (
                    <PwButton variant="primary" size="sm" icon="plus" onClick={openCreateModal}>
                      ثبت تأمین‌کننده
                    </PwButton>
                  )}
                  {(search || statusFilter !== 'all') && (
                    <PwButton
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setSearch('');
                        setStatusFilter('all');
                        void load('');
                      }}
                    >
                      نمایش همه
                    </PwButton>
                  )}
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {/* MODAL 1: Create / Edit Supplier */}
      {formOpen && canManage && (
        <PwModalBackdrop onClose={closeFormModal} closeDisabled={loading}>
          <div
            className="pw-modal pws-modal--md"
            role="dialog"
            aria-modal="true"
            aria-label={editing ? `ویرایش ${editing.name}` : 'ثبت تأمین‌کننده'}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="pw-modal-head">
              <div className="pw-modal-head-main">
                <span className="pw-modal-head-icon">
                  <PwIcon name={editing ? 'edit' : 'building'} size={18} />
                </span>
                <div>
                  <h2>{editing ? `ویرایش ${editing.name}` : 'ثبت تأمین‌کننده جدید'}</h2>
                  <p>مشخصات تماس، شناسه مالیاتی و آدرس طرف‌حساب</p>
                </div>
              </div>
              <PwIconButton icon="x" label="بستن" onClick={closeFormModal} />
            </div>

            <form onSubmit={submit}>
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
                    <span className="pws-field-label">نام مجموعه یا شخص *</span>
                    <input
                      required
                      className={`pws-input ${fieldErrors.name ? 'is-invalid' : ''}`.trim()}
                      placeholder="مثلاً پخش لنت غرب"
                      value={form.name}
                      onChange={(e) => {
                        setForm({ ...form, name: e.target.value });
                        setFieldErrors((cur) => ({ ...cur, name: undefined }));
                      }}
                    />
                    {fieldErrors.name && (
                      <small className="pws-field-error">{fieldErrors.name}</small>
                    )}
                  </label>

                  <label className="pws-field">
                    <span className="pws-field-label">
                      <span>موبایل</span>
                      <span className="pws-field-hint">اختیاری</span>
                    </span>
                    <input
                      className={`pws-input ${fieldErrors.mobile ? 'is-invalid' : ''}`.trim()}
                      dir="ltr"
                      inputMode="tel"
                      placeholder="09123456789"
                      value={form.mobile}
                      onChange={(e) => {
                        setForm({ ...form, mobile: e.target.value });
                        setFieldErrors((cur) => ({ ...cur, mobile: undefined }));
                      }}
                    />
                    {fieldErrors.mobile && (
                      <small className="pws-field-error">{fieldErrors.mobile}</small>
                    )}
                  </label>

                  <label className="pws-field">
                    <span className="pws-field-label">تلفن ثابت</span>
                    <input
                      className="pws-input"
                      dir="ltr"
                      inputMode="tel"
                      placeholder="044-..."
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    />
                  </label>

                  <label className="pws-field">
                    <span className="pws-field-label">شناسه مالیاتی</span>
                    <input
                      className="pws-input"
                      dir="ltr"
                      value={form.taxId}
                      onChange={(e) => setForm({ ...form, taxId: e.target.value })}
                    />
                  </label>

                  <label className="pws-field">
                    <span className="pws-field-label">آدرس</span>
                    <input
                      className="pws-input"
                      value={form.address}
                      onChange={(e) => setForm({ ...form, address: e.target.value })}
                    />
                  </label>

                  <label className="pws-field">
                    <span className="pws-field-label">یادداشت</span>
                    <input
                      className="pws-input"
                      value={form.notes}
                      onChange={(e) => setForm({ ...form, notes: e.target.value })}
                    />
                  </label>
                </div>
              </div>

              <div className="pw-modal-foot">
                <div className="pw-modal-foot-actions">
                  <PwButton type="submit" variant="primary" size="md" icon="check" disabled={loading}>
                    {loading ? 'در حال ذخیره…' : editing ? 'ذخیره تغییرات' : 'ثبت تأمین‌کننده'}
                  </PwButton>
                  <PwButton type="button" variant="secondary" size="md" onClick={closeFormModal}>
                    انصراف
                  </PwButton>
                </div>
              </div>
            </form>
          </div>
        </PwModalBackdrop>
      )}

      {/* MODAL 2: Supplier Account Profile */}
      {profile && !formOpen && (
        <PwModalBackdrop onClose={() => setProfile(null)}>
          <div
            className="pw-modal pw-modal--lg"
            role="dialog"
            aria-modal="true"
            aria-label={`حساب تأمین‌کننده ${profile.name}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="pw-modal-head">
              <div className="pw-modal-head-main">
                <span className="pw-modal-head-icon">
                  <PwIcon name="building" size={18} />
                </span>
                <div>
                  <h2>{profile.name}</h2>
                  <p>پرونده و گردش حساب تأمین‌کننده</p>
                </div>
              </div>
              <div className="pws-card-head-actions">
                <PwBadge tone={profile.isActive ? 'ok' : 'neutral'} dot>
                  {profile.isActive ? 'فعال' : 'غیرفعال'}
                </PwBadge>
                <PwIconButton icon="x" label="بستن" onClick={() => setProfile(null)} />
              </div>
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

              <div className="pws-mini-kpis">
                <div
                  className={`pws-mini-kpi ${Number(profile.debt) > 0 ? 'is-danger' : 'is-ok'}`.trim()}
                >
                  <small>مانده بدهی</small>
                  <strong>{formatRial(Number(profile.debt))}</strong>
                </div>
                <div className="pws-mini-kpi">
                  <small>تعداد خرید</small>
                  <strong>{formatPersianNumber(profile.invoiceCount)} فاکتور</strong>
                </div>
                <div className="pws-mini-kpi is-ok">
                  <small>جمع پرداخت‌ها</small>
                  <strong>{formatRial(Number(profilePaymentsSum))}</strong>
                </div>
              </div>

              <div className="pws-info-strip">
                <div className="pws-info-strip-items">
                  {profile.mobile && (
                    <a className="pws-call-link" href={`tel:${profile.mobile}`}>
                      <PwIcon name="phone" size={14} />
                      <span dir="ltr">{formatPersianNumber(profile.mobile)}</span>
                    </a>
                  )}
                  {profile.phone && (
                    <span dir="ltr">
                      <b>تلفن:</b> {formatPersianNumber(profile.phone)}
                    </span>
                  )}
                  {profile.taxId && (
                    <span dir="ltr">
                      <b>شناسه مالیاتی:</b> {formatPersianNumber(profile.taxId)}
                    </span>
                  )}
                  {profile.address && (
                    <span>
                      <b>آدرس:</b> {profile.address}
                    </span>
                  )}
                  {profile.notes && (
                    <span>
                      <b>یادداشت:</b> {profile.notes}
                    </span>
                  )}
                </div>

                <div className="pws-card-head-actions">
                  {profile.isActive && (
                    <PwButton
                      variant="accent"
                      size="sm"
                      icon="plus"
                      onClick={() => {
                        window.location.hash = `#/purchases?supplier=${profile.id}`;
                      }}
                    >
                      ثبت خرید جدید
                    </PwButton>
                  )}
                  {canManage && (
                    <PwButton
                      variant="secondary"
                      size="sm"
                      icon="edit"
                      onClick={() => openEditModal(profile, true)}
                    >
                      ویرایش
                    </PwButton>
                  )}
                </div>
              </div>

              {/* Recent Purchase Invoices */}
              <div className="pws-subhead">
                <h3>
                  <PwIcon name="receipt" size={15} />
                  آخرین فاکتورهای خرید
                </h3>
                <small>{formatPersianNumber(profile.purchases.length)} فاکتور</small>
              </div>
              {profile.purchases.length ? (
                <div className="pur-detail-list">
                  {profile.purchases.map((purchase) => {
                    const rem = Number(purchase.total) - Number(purchase.paidAmount);
                    return (
                      <article className="sup-invoice-row" key={purchase.id}>
                        <a
                          className="pws-call-link"
                          href={`#/purchases?purchase=${purchase.id}`}
                        >
                          <code>{formatPersianNumber(purchase.number)}</code>
                        </a>
                        <span>{formatJalaliDate(purchase.issuedAt)}</span>
                        <span>{formatPersianNumber(purchase.items.length)} قلم · {formatRial(Number(purchase.total))}</span>
                        <div>
                          <PwBadge tone={rem > 0 ? 'danger' : 'ok'} dot>
                            {rem > 0 ? `مانده ${formatRial(rem)}` : 'تسویه‌شده'}
                          </PwBadge>
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <p className="pws-muted">خریدی برای این تأمین‌کننده ثبت نشده است.</p>
              )}

              {/* Payment History (from already-fetched profile.supplierPayments) */}
              <div className="pws-subhead">
                <h3>
                  <PwIcon name="wallet" size={15} />
                  تاریخچه پرداخت‌ها
                </h3>
                <small>{formatPersianNumber(profile.supplierPayments.length)} پرداخت</small>
              </div>
              {profile.supplierPayments.length ? (
                <div className="pur-detail-list">
                  {profile.supplierPayments.map((payment) => (
                    <div className="sup-payment-row" key={payment.id}>
                      <div className="pur-payment-info">
                        <PwBadge tone="brand">
                          {paymentMethodLabels[payment.method] ?? payment.method}
                        </PwBadge>
                        <strong>{formatRial(Number(payment.amount))}</strong>
                        <small className="pws-muted">
                          {formatJalaliDate(payment.paidAt, 'dateTime')}
                        </small>
                        {payment.notes && <small className="pws-muted">· {payment.notes}</small>}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="pws-muted">پرداختی برای این تأمین‌کننده ثبت نشده است.</p>
              )}
            </div>

            <div className="pw-modal-foot">
              <div className="pw-modal-foot-actions">
                <PwButton variant="secondary" size="md" onClick={() => setProfile(null)}>
                  بستن
                </PwButton>
              </div>
              {canManage && profile.isActive && (
                <PwButton
                  variant="danger-ghost"
                  size="sm"
                  icon="ban"
                  onClick={() => void remove(profile.id, true)}
                >
                  غیرفعال کردن تأمین‌کننده
                </PwButton>
              )}
            </div>
          </div>
        </PwModalBackdrop>
      )}
    </section>
  );
}
