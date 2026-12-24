import { useEffect, useMemo, useRef, useState } from 'react';
import '../products-workspace.css';
import '../partners-workspace.css';
import { formatJalaliDate, formatPersianNumber, formatRial, parseDigitsInput } from '@salimvand/shared';
import { FaNumberInput } from '../components/FaNumberInput';
import { api, fetchAllPages } from '../lib/api';
import { paramsFromHash } from '../lib/admin-route';
import { JalaliDateInput } from '../components/JalaliDateInput';
import {
  PwBadge,
  PwButton,
  PwIcon,
  PwIconButton,
  PwKpiCard,
  PwModalBackdrop,
  PwSegmented,
} from '../components/products-ui';
import {
  ReorderSuggestionsPanel,
  type PrefillPurchasePayload,
} from '../components/ReorderSuggestionsPanel';
import '../components/inventory-tools.css';

type NoticeTone = 'ok' | 'warn' | 'danger' | 'info';
type PurchaseTab = 'list' | 'new' | 'reorder';
type StatusFilter = 'all' | 'unpaid' | 'paid';

type Supplier = { id: string; name: string };
type Item = {
  id: string;
  barcode: string;
  purchasePrice?: string | number | null;
  product: { name: string; code: string };
  /** brandId is nullable in the DB — legacy items can exist without a brand. */
  brand: { name: string } | null;
  quantity: number;
};
type Line = { inventoryItemId: string; productName: string; quantity: number; unitPrice: string };
type Payment = {
  id: string;
  amount: string | number;
  method: string;
  notes?: string | null;
  paidAt: string;
  check?: {
    id: string;
    checkNumber?: string | null;
    bank?: string | null;
    branch?: string | null;
    amount: string | number;
    dueDate: string;
    status: string;
  } | null;
};
type PurchaseItem = {
  id: string;
  productName: string;
  quantity: number;
  unitPrice: string | number;
  lineTotal: string | number;
};
type Purchase = {
  id: string;
  number: string;
  supplierId?: string;
  supplierName: string;
  total: string | number;
  paidAmount: string | number;
  debt?: string | number;
  status: string;
  issuedAt: string;
  items?: PurchaseItem[];
  payments?: Payment[];
};

const paymentLabels: Record<string, string> = {
  cash: 'نقدی',
  card: 'کارت',
  transfer: 'واریز',
  credit: 'اعتباری / چک',
};

const toBigInt = (value: string | number | null | undefined) => {
  const raw = String(value ?? 0).trim();
  if (!/^\d+$/.test(raw)) return 0n;
  return BigInt(raw);
};

const emptySupplierCheck = () => ({
  checkNumber: '',
  bank: '',
  branch: '',
  dueDate: '',
  amount: '',
});

export function PurchasesPage({ canCreate = true }: { canCreate?: boolean }) {
  const [storeLogoUrl, setStoreLogoUrl] = useState('');
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [tab, setTab] = useState<PurchaseTab>(() => {
    const initialTab = paramsFromHash(window.location.hash).tab;
    return initialTab === 'reorder' || initialTab === 'new' ? initialTab : 'list';
  });
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [supplierFilter, setSupplierFilter] = useState('');
  const [itemQuery, setItemQuery] = useState('');
  const [detail, setDetail] = useState<Purchase | null>(null);
  const [payFor, setPayFor] = useState<Purchase | null>(null);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('transfer');
  const [paymentNotes, setPaymentNotes] = useState('');
  const [supplierCheck, setSupplierCheck] = useState(emptySupplierCheck);
  const [supplierId, setSupplierId] = useState('');
  const [itemId, setItemId] = useState('');
  const [itemOpen, setItemOpen] = useState(false);
  const [quantity, setQuantity] = useState('1');
  const [unitPrice, setUnitPrice] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [paidAmount, setPaidAmount] = useState('0');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [listLoading, setListLoading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone: NoticeTone } | null>(null);
  const [modalNotice, setModalNotice] = useState<{ text: string; tone: NoticeTone } | null>(null);
  const comboRef = useRef<HTMLDivElement>(null!);

  const notify = (text: string, tone: NoticeTone = 'ok', inModal = false) => {
    const payload = text ? { text, tone } : null;
    if (inModal) setModalNotice(payload);
    else setNotice(payload);
  };

  const loadPurchases = async (filter = supplierFilter) => {
    setListLoading(true);
    try {
      const res = await api<{ data: Purchase[] }>(
        `/purchases${filter ? `?supplierId=${encodeURIComponent(filter)}` : ''}`,
      );
      setPurchases(res.data);
    } catch (error) {
      notify((error as Error).message, 'danger');
    } finally {
      setListLoading(false);
    }
  };

  const openDetail = async (id: string) => {
    setLoading(true);
    setModalNotice(null);
    try {
      setDetail((await api<{ data: Purchase }>(`/purchases/${id}`)).data);
    } catch (error) {
      notify((error as Error).message, 'danger');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void api<{ data: Record<string, unknown> }>('/settings')
      .then((res) => {
        const profile = res.data?.['store.profile'] as { logoUrl?: string } | undefined;
        if (profile?.logoUrl) setStoreLogoUrl(profile.logoUrl);
      })
      .catch(() => {});

    void Promise.all([
      api<{ data: Supplier[] }>('/suppliers'),
      fetchAllPages<Item>('/inventory/items', { limit: 500 }),
    ])
      .then(([supplierResult, itemRows]) => {
        setSuppliers(supplierResult.data);
        setItems(itemRows);
      })
      .catch((error: Error) => notify(error.message, 'danger'));

    void loadPurchases();
  }, []);

  const handlePrefillFromReorder = (payload: PrefillPurchasePayload) => {
    setSupplierId(payload.supplierId);
    setLines(
      payload.lines.map((line) => ({
        inventoryItemId: line.inventoryItemId,
        productName: line.label,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
      })),
    );
    setTab('new');
    notify(
      `${formatPersianNumber(payload.lines.length)} قلم پیشنهادی برای «${payload.supplierName}» در پیش‌نویس فاکتور خرید قرار گرفت.`,
      'ok',
    );
  };

  // Deep link support: #/purchases?new=1, #/purchases?supplier=<id>, #/purchases?purchase=<id>
  useEffect(() => {
    const applyHash = () => {
      const params = paramsFromHash(window.location.hash);
      if (params.tab === 'reorder') {
        setTab('reorder');
      } else if (params.supplier && canCreate) {
        setSupplierId(params.supplier);
        setTab('new');
      } else if (params.new === '1' && canCreate) {
        setTab('new');
      }
      if (params.purchase) {
        void openDetail(params.purchase);
      }
    };
    applyHash();
    window.addEventListener('hashchange', applyHash);
    return () => window.removeEventListener('hashchange', applyHash);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canCreate]);

  // Close item picker dropdown on click outside or Escape
  useEffect(() => {
    if (!itemOpen) return;
    const onDocMouseDown = (e: MouseEvent) => {
      if (comboRef.current && !comboRef.current.contains(e.target as Node)) {
        setItemOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setItemOpen(false);
    };
    document.addEventListener('mousedown', onDocMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [itemOpen]);

  const visibleItems = useMemo(() => {
    const query = itemQuery.trim().toLocaleLowerCase('fa');
    return query
      ? items.filter((item) =>
          `${item.product.name} ${item.product.code} ${item.brand?.name ?? ''} ${item.barcode}`
            .toLocaleLowerCase('fa')
            .includes(query),
        )
      : items;
  }, [itemQuery, items]);

  const stats = useMemo(() => {
    let totalSum = 0n;
    let paidSum = 0n;
    let debtSum = 0n;
    let unpaidCount = 0;
    let paidCount = 0;
    for (const p of purchases) {
      const t = toBigInt(p.total);
      const paid = toBigInt(p.paidAmount);
      const rem = t > paid ? t - paid : 0n;
      totalSum += t;
      paidSum += paid;
      debtSum += rem;
      if (rem > 0n) unpaidCount += 1;
      else paidCount += 1;
    }
    return { totalSum, paidSum, debtSum, unpaidCount, paidCount };
  }, [purchases]);

  const filteredPurchases = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('fa');
    const digitQuery = parseDigitsInput(query);
    return purchases.filter((purchase) => {
      const t = toBigInt(purchase.total);
      const paid = toBigInt(purchase.paidAmount);
      const rem = t > paid ? t - paid : 0n;
      if (statusFilter === 'unpaid' && rem <= 0n) return false;
      if (statusFilter === 'paid' && rem > 0n) return false;
      if (!query) return true;
      return (
        purchase.number.toLocaleLowerCase('fa').includes(query) ||
        (Boolean(digitQuery) && purchase.number.includes(digitQuery)) ||
        purchase.supplierName.toLocaleLowerCase('fa').includes(query) ||
        Boolean(purchase.items?.some((it) => it.productName.toLocaleLowerCase('fa').includes(query)))
      );
    });
  }, [purchases, search, statusFilter]);

  const total = useMemo(
    () =>
      lines.reduce(
        (sum, line) => sum + BigInt(line.quantity) * BigInt(line.unitPrice),
        0n,
      ),
    [lines],
  );

  const totalUnits = useMemo(() => lines.reduce((sum, line) => sum + line.quantity, 0), [lines]);

  const paidClean = /^\d+$/.test(paidAmount) ? BigInt(paidAmount) : 0n;
  const remainingAfterCreate = total > paidClean ? total - paidClean : 0n;

  const selectedInventoryItem = useMemo(
    () => items.find((row) => row.id === itemId) ?? null,
    [items, itemId],
  );

  const addLine = () => {
    const item = items.find((row) => row.id === itemId);
    const count = Number(parseDigitsInput(quantity));
    const cleanUnitPrice = parseDigitsInput(unitPrice);
    const errors: Record<string, string> = {};
    if (!item) errors.item = 'قلم خرید را از فهرست انبار انتخاب کنید';
    if (!Number.isInteger(count) || count <= 0) errors.quantity = 'تعداد باید صحیح و مثبت باشد';
    if (!/^\d+$/.test(cleanUnitPrice) || BigInt(cleanUnitPrice || 0) <= 0n)
      errors.unitPrice = 'قیمت خرید مثبت الزامی است';
    if (Object.keys(errors).length || !item) return setFieldErrors(errors);
    setFieldErrors({});
    const existing = lines.find((line) => line.inventoryItemId === item.id);
    if (existing && existing.unitPrice !== cleanUnitPrice)
      return notify('برای یک قلم، دو قیمت متفاوت وارد نکنید.', 'warn');
    setLines(
      existing
        ? lines.map((line) =>
            line.inventoryItemId === item.id ? { ...line, quantity: line.quantity + count } : line,
          )
        : [
            ...lines,
            {
              inventoryItemId: item.id,
              productName: `${item.product.name} · ${item.brand?.name ?? 'بدون برند'}`,
              quantity: count,
              unitPrice: cleanUnitPrice,
            },
          ],
    );
    setItemId('');
    setQuantity('1');
    setUnitPrice('');
    setItemQuery('');
    setItemOpen(false);
  };

  const submit = async () => {
    const cleanPaid = parseDigitsInput(paidAmount) || '0';
    const errors: Record<string, string> = {};
    if (!supplierId) errors.supplier = 'تأمین‌کننده را انتخاب کنید';
    if (!lines.length) errors.lines = 'حداقل یک قلم خرید اضافه کنید';
    if (!/^\d+$/.test(cleanPaid) || BigInt(cleanPaid || 0) > total)
      errors.paidAmount = 'پرداخت اولیه باید بین صفر و جمع فاکتور باشد';
    if (Object.keys(errors).length) return setFieldErrors(errors);
    setLoading(true);
    try {
      const payloadLines = lines.map(({ inventoryItemId, quantity: qty, unitPrice: price }) => ({
        inventoryItemId,
        quantity: qty,
        unitPrice: price,
      }));
      const created = await api<{ data: Purchase }>('/purchases', {
        method: 'POST',
        body: JSON.stringify({ supplierId, paidAmount: cleanPaid, lines: payloadLines }),
      });
      notify(
        `فاکتور ${formatPersianNumber(created.data.number)} ثبت و موجودی به‌صورت اتمیک افزایش یافت.`,
        'ok',
      );
      setLines([]);
      setPaidAmount('0');
      setSupplierId('');
      setFieldErrors({});
      setTab('list');
      await loadPurchases();
      await openDetail(created.data.id);
    } catch (error) {
      notify((error as Error).message, 'danger');
    } finally {
      setLoading(false);
    }
  };

  const openPayModal = (purchase: Purchase, fromDetail = false) => {
    setModalNotice(null);
    setPayFor(purchase);
    setPaymentAmount('');
    setPaymentMethod('transfer');
    setPaymentNotes('');
    setSupplierCheck(emptySupplierCheck());
    if (!fromDetail) setDetail(null);
  };

  const pay = async () => {
    if (!payFor) return;
    const cleanAmount = parseDigitsInput(paymentAmount);
    const remaining = toBigInt(payFor.total) - toBigInt(payFor.paidAmount);
    if (!/^\d+$/.test(cleanAmount) || BigInt(cleanAmount) <= 0n || BigInt(cleanAmount) > remaining) {
      return notify('مبلغ پرداخت باید مثبت و حداکثر برابر مانده فاکتور باشد.', 'warn', true);
    }
    if (paymentMethod === 'credit' && !supplierCheck.dueDate) {
      return notify('تاریخ سررسید چک تأمین‌کننده الزامی است.', 'warn', true);
    }
    setLoading(true);
    try {
      await api(`/purchases/${payFor.id}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          amount: cleanAmount,
          method: paymentMethod,
          notes: paymentNotes.trim(),
          ...(paymentMethod === 'credit'
            ? { check: { ...supplierCheck, amount: supplierCheck.amount || cleanAmount } }
            : {}),
        }),
      });
      const id = payFor.id;
      setPayFor(null);
      setPaymentAmount('');
      setPaymentNotes('');
      setSupplierCheck(emptySupplierCheck());
      await loadPurchases();
      await openDetail(id);
      notify('پرداخت تأمین‌کننده ثبت شد.', 'ok', true);
    } catch (error) {
      notify((error as Error).message, 'danger', true);
    } finally {
      setLoading(false);
    }
  };

  const updatePurchaseCheckStatus = async (checkId: string, status: string) => {
    if (!detail) return;
    try {
      await api(`/purchases/checks/${checkId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await openDetail(detail.id);
      notify('وضعیت چک تأمین‌کننده به‌روزرسانی شد.', 'ok', true);
    } catch (error) {
      notify((error as Error).message, 'danger', true);
    }
  };

  return (
    <section className="purchases-page purchases-workspace">
      {/* 1) Unified Workspace Header */}
      <header className="pw-header">
        <div className="pw-header-title">
          <span className={`pw-header-emblem ${storeLogoUrl ? 'has-logo' : ''}`.trim()}>
            {storeLogoUrl ? (
              <img src={storeLogoUrl} alt="فروشگاه سلیم‌وند" />
            ) : (
              <PwIcon name="receipt" size={20} />
            )}
          </span>
          <div className="pw-header-text">
            <h1>خرید و تأمین</h1>
            <div className="pw-header-sub">
              <span>ثبت فاکتور خرید، افزایش موجودی و پیگیری پرداخت تأمین‌کننده</span>
              <span className="pw-header-dot">·</span>
              <span>
                <b>{formatPersianNumber(purchases.length)}</b> فاکتور
              </span>
            </div>
          </div>
        </div>

        <div className="pw-header-actions">
          {canCreate && (
            <PwButton
              variant="primary"
              size="md"
              icon="plus"
              onClick={() => setTab('new')}
            >
              ثبت خرید جدید
            </PwButton>
          )}
          <PwButton
            variant="secondary"
            size="md"
            icon="building"
            onClick={() => {
              window.location.hash = '#/suppliers';
            }}
          >
            تأمین‌کنندگان
          </PwButton>
          <PwButton
            variant="secondary"
            size="md"
            icon="refresh"
            disabled={listLoading}
            onClick={() => void loadPurchases()}
          >
            {listLoading ? 'در حال بارگذاری…' : 'بروزرسانی'}
          </PwButton>
        </div>
      </header>

      {/* 2) Interactive KPI Strip */}
      <div className="pw-kpis">
        <PwKpiCard
          icon="receipt"
          tone="brand"
          label="کل فاکتورهای خرید"
          value={`${formatPersianNumber(purchases.length)} فاکتور`}
          hint={`${formatPersianNumber(stats.unpaidCount)} باز · ${formatPersianNumber(stats.paidCount)} تسویه`}
          active={tab === 'list' && statusFilter === 'all'}
          onClick={() => {
            setTab('list');
            setStatusFilter('all');
          }}
        />
        <PwKpiCard
          icon="package"
          tone="ok"
          label="مجموع مبلغ خرید"
          value={formatRial(Number(stats.totalSum))}
          hint="ارزش کل فاکتورهای ثبت‌شده"
        />
        <PwKpiCard
          icon="cash"
          tone="neutral"
          label="پرداخت‌شده به تأمین‌کننده"
          value={formatRial(Number(stats.paidSum))}
          hint="مجموع پرداختی‌های ثبت‌شده"
          active={tab === 'list' && statusFilter === 'paid'}
          onClick={() => {
            setTab('list');
            setStatusFilter((cur) => (cur === 'paid' ? 'all' : 'paid'));
          }}
        />
        <PwKpiCard
          icon="alert"
          tone={stats.debtSum > 0n ? 'danger' : 'ok'}
          label="مانده بدهی خرید"
          value={formatRial(Number(stats.debtSum))}
          hint={stats.debtSum > 0n ? `${formatPersianNumber(stats.unpaidCount)} فاکتور دارای مانده` : 'تمام فاکتورها تسویه است'}
          alert={stats.debtSum > 0n}
          active={tab === 'list' && statusFilter === 'unpaid'}
          onClick={() => {
            setTab('list');
            setStatusFilter((cur) => (cur === 'unpaid' ? 'all' : 'unpaid'));
          }}
        />
      </div>

      {/* 3) Unified Workspace Tab Bar */}
      <div className="pw-nav-bar">
        <div className="pw-nav-tabs" role="tablist" aria-label="بخش‌های خرید و تأمین">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'list'}
            className={`pw-nav-tab ${tab === 'list' ? 'is-active' : ''}`.trim()}
            onClick={() => setTab('list')}
          >
            <PwIcon name="clipboard" size={15} />
            <span>فاکتورهای خرید</span>
            <span className="pw-nav-count">{formatPersianNumber(purchases.length)}</span>
          </button>
          {canCreate && (
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'new'}
              className={`pw-nav-tab ${tab === 'new' ? 'is-active' : ''}`.trim()}
              onClick={() => setTab('new')}
            >
              <PwIcon name="plus" size={15} />
              <span>ثبت خرید جدید</span>
              {lines.length > 0 && (
                <span className="pw-nav-count">{formatPersianNumber(lines.length)} قلم</span>
              )}
            </button>
          )}
          {canCreate && (
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'reorder'}
              className={`pw-nav-tab ${tab === 'reorder' ? 'is-active' : ''}`.trim()}
              onClick={() => setTab('reorder')}
            >
              <PwIcon name="truck" size={15} />
              <span>پیشنهاد خرید (نقطه سفارش)</span>
            </button>
          )}
        </div>

        <div className="pw-nav-meta">
          {tab === 'new' && lines.length > 0 ? (
            <span>
              پیش‌نویس خرید: <b>{formatPersianNumber(lines.length)}</b> قلم · جمع{' '}
              <b>{formatRial(Number(total))}</b>
            </span>
          ) : tab === 'list' ? (
            <span>
              نمایش <b>{formatPersianNumber(filteredPurchases.length)}</b> از{' '}
              <b>{formatPersianNumber(purchases.length)}</b> فاکتور
            </span>
          ) : tab === 'reorder' ? (
            <span>پیشنهاد خرید هوشمند بر اساس نقطه سفارش (حداقل موجودی) و سرعت فروش</span>
          ) : (
            <span>هر قلم مستقیماً موجودی برند مربوط در انبار را افزایش می‌دهد</span>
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

      {/* 5a) Tab 3: Supplier Reorder Suggestions based on Reorder Point (minStock) */}
      {tab === 'reorder' && (
        <ReorderSuggestionsPanel onCreatePurchase={handlePrefillFromReorder} />
      )}

      {/* 5) Tab 2: New Purchase Invoice Builder (POS-style 2-col layout) */}
      {tab === 'new' && canCreate && (
        <div className="pur-builder-grid">
          {/* Main Entry & Lines Card */}
          <div className="pws-card">
            <div className="pws-card-head">
              <div className="pws-card-head-title">
                <span className="pws-card-head-icon">
                  <PwIcon name="package" size={17} />
                </span>
                <div className="pws-card-head-text">
                  <h2>اقلام فاکتور خرید</h2>
                  <small>انتخاب تأمین‌کننده و افزودن اقلام انبار به فاکتور</small>
                </div>
              </div>
              <div className="pws-card-head-actions">
                <PwButton
                  variant="ghost"
                  size="xs"
                  icon="building"
                  onClick={() => {
                    window.location.hash = '#/suppliers';
                  }}
                >
                  مدیریت تأمین‌کنندگان
                </PwButton>
              </div>
            </div>

            <div className="pws-card-body">
              <div className="pur-entry-grid">
                <label className="pws-field">
                  <span className="pws-field-label">
                    <span>تأمین‌کننده *</span>
                  </span>
                  <select
                    aria-label="تأمین‌کننده"
                    className={`pws-select ${fieldErrors.supplier ? 'is-invalid' : ''}`.trim()}
                    value={supplierId}
                    onChange={(e) => {
                      setSupplierId(e.target.value);
                      setFieldErrors((cur) => ({ ...cur, supplier: '' }));
                    }}
                  >
                    <option value="">انتخاب تأمین‌کننده</option>
                    {suppliers.map((supplier) => (
                      <option key={supplier.id} value={supplier.id}>
                        {supplier.name}
                      </option>
                    ))}
                  </select>
                  {fieldErrors.supplier && (
                    <small className="pws-field-error">{fieldErrors.supplier}</small>
                  )}
                </label>

                <div className="pws-field pur-combobox" ref={comboRef}>
                  <span className="pws-field-label">
                    <span>قلم انبار *</span>
                    {selectedInventoryItem && (
                      <span className="pws-field-hint">
                        موجودی فعلی: {formatPersianNumber(selectedInventoryItem.quantity)}
                      </span>
                    )}
                  </span>
                  <div className="pur-combobox-input-wrap">
                    <input
                      className={`pws-input ${fieldErrors.item ? 'is-invalid' : ''}`.trim()}
                      value={
                        selectedInventoryItem
                          ? `${selectedInventoryItem.product.name} · ${selectedInventoryItem.brand?.name ?? 'بدون برند'}`
                          : itemQuery
                      }
                      onChange={(e) => {
                        setItemQuery(e.target.value);
                        setItemId('');
                        setItemOpen(true);
                        setFieldErrors((cur) => ({ ...cur, item: '' }));
                      }}
                      onFocus={() => setItemOpen(true)}
                      placeholder="نام کالا، برند، کد یا بارکد را جست‌وجو کنید"
                      role="combobox"
                      aria-expanded={itemOpen}
                      aria-controls="purchase-item-results"
                      aria-label="قلم انبار"
                    />
                    {(itemId || itemQuery) && (
                      <button
                        type="button"
                        className="pur-combobox-clear"
                        aria-label="پاک کردن انتخاب کالا"
                        onClick={() => {
                          setItemId('');
                          setItemQuery('');
                          setItemOpen(false);
                        }}
                      >
                        <PwIcon name="x" size={13} />
                      </button>
                    )}
                  </div>
                  {itemOpen && !itemId && (Boolean(itemQuery.trim()) || items.length <= 20) && (
                    <div className="pur-dropdown" id="purchase-item-results" role="listbox">
                      {visibleItems.slice(0, 30).map((item) => (
                        <button
                          type="button"
                          key={item.id}
                          role="option"
                          aria-selected={false}
                          className="pur-option"
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => {
                            setItemId(item.id);
                            if (item.purchasePrice && !unitPrice) {
                              setUnitPrice(String(item.purchasePrice));
                            }
                            setItemQuery('');
                            setItemOpen(false);
                            setFieldErrors((cur) => ({ ...cur, item: '' }));
                          }}
                        >
                          <span className="pur-option-main">
                            <strong>{item.product.name}</strong>
                            <small>
                              {item.brand?.name ?? 'بدون برند'} · کد{' '}
                              {item.product.code || item.barcode}
                            </small>
                          </span>
                          <span className="pur-option-meta">
                            <b>موجودی: {formatPersianNumber(item.quantity)}</b>
                            {item.purchasePrice ? (
                              <small>آخرین خرید: {formatRial(Number(item.purchasePrice))}</small>
                            ) : null}
                          </span>
                        </button>
                      ))}
                      {!visibleItems.length && <p className="pur-dropdown-empty">قلمی با این عبارت پیدا نشد.</p>}
                      {visibleItems.length > 30 && (
                        <small className="pur-dropdown-more">
                          برای نتایج دقیق‌تر عبارت جست‌وجو را کامل‌تر کنید.
                        </small>
                      )}
                    </div>
                  )}
                  {fieldErrors.item && <small className="pws-field-error">{fieldErrors.item}</small>}
                </div>

                <label className="pws-field">
                  <span className="pws-field-label">تعداد *</span>
                  <FaNumberInput
                    group={false}
                    className="pws-num-in"
                    value={quantity}
                    placeholder="۱"
                    onChange={(plain) => {
                      setQuantity(plain);
                      setFieldErrors((cur) => ({ ...cur, quantity: '' }));
                    }}
                  />
                  {fieldErrors.quantity && (
                    <small className="pws-field-error">{fieldErrors.quantity}</small>
                  )}
                </label>

                <label className="pws-field">
                  <span className="pws-field-label">قیمت خرید واحد *</span>
                  <FaNumberInput
                    className="pws-num-in"
                    value={unitPrice}
                    placeholder="ریال"
                    onChange={(plain) => {
                      setUnitPrice(plain);
                      setFieldErrors((cur) => ({ ...cur, unitPrice: '' }));
                    }}
                  />
                  {fieldErrors.unitPrice && (
                    <small className="pws-field-error">{fieldErrors.unitPrice}</small>
                  )}
                </label>

                <PwButton variant="accent" size="md" icon="plus" onClick={addLine}>
                  افزودن قلم
                </PwButton>
              </div>
            </div>

            {lines.length ? (
              <div className="pur-lines-list">
                {lines.map((line) => (
                  <article className="pur-line-row" key={line.inventoryItemId}>
                    <div className="pur-line-info">
                      <strong>{line.productName}</strong>
                      <small>قلم موجودی انبار</small>
                    </div>
                    <span className="pur-line-calc">
                      {formatPersianNumber(line.quantity)} × {formatRial(Number(line.unitPrice))}
                    </span>
                    <strong className="pur-line-total">
                      {formatRial(Number(BigInt(line.quantity) * BigInt(line.unitPrice)))}
                    </strong>
                    <PwIconButton
                      icon="trash"
                      tone="danger"
                      size="xs"
                      label={`حذف ${line.productName}`}
                      onClick={() =>
                        setLines(
                          lines.filter((item) => item.inventoryItemId !== line.inventoryItemId),
                        )
                      }
                    />
                  </article>
                ))}
              </div>
            ) : (
              <div className="pws-empty">
                <span className="pws-empty-icon">
                  <PwIcon name="box" size={22} />
                </span>
                <strong>هنوز قلمی به فاکتور اضافه نشده است</strong>
                <p>تأمین‌کننده و کالاهای خریداری‌شده را انتخاب کرده و «افزودن قلم» را بزنید.</p>
                {fieldErrors.lines && <small className="pws-field-error">{fieldErrors.lines}</small>}
              </div>
            )}
          </div>

          {/* Sticky Summary & Submit Card */}
          <div className="pws-card pur-summary-sticky">
            <div className="pws-card-head">
              <div className="pws-card-head-title">
                <span className="pws-card-head-icon">
                  <PwIcon name="wallet" size={17} />
                </span>
                <div className="pws-card-head-text">
                  <h2>خلاصه و ثبت فاکتور</h2>
                  <small>{formatPersianNumber(lines.length)} قلم · {formatPersianNumber(totalUnits)} عدد</small>
                </div>
              </div>
            </div>

            <div className="pur-summary-lines">
              <div className="pur-summary-row">
                <span>جمع کل فاکتور</span>
                <strong>{formatRial(Number(total))}</strong>
              </div>
            </div>

            <div className="pws-card-body" style={{ display: 'grid', gap: 14 }}>
              <label className="pws-field">
                <span className="pws-field-label">
                  <span>پرداخت اولیه (ریال)</span>
                  <span className="pws-field-hint">می‌تواند صفر باشد</span>
                </span>
                <FaNumberInput
                  className="pws-num-in"
                  value={paidAmount}
                  onChange={(plain) => {
                    setPaidAmount(plain);
                    setFieldErrors((cur) => ({ ...cur, paidAmount: '' }));
                  }}
                />
                {fieldErrors.paidAmount && (
                  <small className="pws-field-error">{fieldErrors.paidAmount}</small>
                )}
              </label>

              <div className="pur-quick-pay-chips">
                <PwButton
                  variant="secondary"
                  size="xs"
                  onClick={() => setPaidAmount(total.toString())}
                  disabled={total <= 0n}
                >
                  تسویه کامل
                </PwButton>
                <PwButton variant="ghost" size="xs" onClick={() => setPaidAmount('0')}>
                  صفر (کامل نسیه)
                </PwButton>
              </div>

              <div
                className={`pur-summary-row ${remainingAfterCreate > 0n ? 'pur-summary-row--debt' : 'pur-summary-row--ok'}`.trim()}
              >
                <span>مانده پس از ثبت</span>
                <strong>{formatRial(Number(remainingAfterCreate))}</strong>
              </div>

              <PwButton
                variant="primary"
                size="md"
                icon="check"
                disabled={loading || !lines.length}
                onClick={() => void submit()}
              >
                {loading ? 'در حال ثبت…' : 'ثبت خرید و افزایش موجودی'}
              </PwButton>
            </div>
          </div>
        </div>
      )}

      {/* 6) Tab 1: Purchase Invoices Archive */}
      {tab === 'list' && (
        <>
          <div className="pw-filter-bar">
            <div className="pw-search-row">
              <div className="pw-search">
                <PwIcon name="search" size={16} />
                <input
                  placeholder="جست‌وجوی شماره فاکتور، نام تأمین‌کننده یا کالا…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  aria-label="جست‌وجوی فاکتورهای خرید"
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
                <PwSegmented<StatusFilter>
                  size="sm"
                  ariaLabel="فیلتر وضعیت تسویه فاکتورهای خرید"
                  value={statusFilter}
                  onChange={setStatusFilter}
                  options={[
                    { value: 'all', label: 'همه' },
                    {
                      value: 'unpaid',
                      label: `دارای مانده (${formatPersianNumber(stats.unpaidCount)})`,
                      tone: 'danger',
                    },
                    {
                      value: 'paid',
                      label: `تسویه‌شده (${formatPersianNumber(stats.paidCount)})`,
                      tone: 'ok',
                    },
                  ]}
                />

                <label className="pw-filter-select">
                  <PwIcon name="building" size={14} />
                  <select
                    aria-label="فیلتر تأمین‌کننده"
                    value={supplierFilter}
                    onChange={(e) => {
                      setSupplierFilter(e.target.value);
                      void loadPurchases(e.target.value);
                    }}
                  >
                    <option value="">همهٔ تأمین‌کنندگان</option>
                    {suppliers.map((supplier) => (
                      <option key={supplier.id} value={supplier.id}>
                        {supplier.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>
          </div>

          <div className="pws-card">
            {filteredPurchases.length > 0 ? (
              <div className="pur-table-wrap">
                <div className="pur-thead">
                  <span>شماره فاکتور</span>
                  <span>تأمین‌کننده</span>
                  <span>مبلغ کل</span>
                  <span>پرداخت‌شده</span>
                  <span>مانده</span>
                  <span>عملیات</span>
                </div>
                {filteredPurchases.map((purchase) => {
                  const totalBig = toBigInt(purchase.total);
                  const paidBig = toBigInt(purchase.paidAmount);
                  const remaining = totalBig > paidBig ? totalBig - paidBig : 0n;
                  const hasDebt = remaining > 0n;
                  return (
                    <div className="pur-row" key={purchase.id}>
                      <button
                        type="button"
                        className="pur-num-btn"
                        onClick={() => void openDetail(purchase.id)}
                      >
                        <code>{formatPersianNumber(purchase.number)}</code>
                        <small>{formatJalaliDate(purchase.issuedAt)}</small>
                      </button>

                      <strong>{purchase.supplierName}</strong>
                      <span className="cus-money">{formatRial(Number(purchase.total))}</span>
                      <span>{formatRial(Number(purchase.paidAmount))}</span>

                      <div>
                        <PwBadge tone={hasDebt ? 'danger' : 'ok'} dot>
                          {hasDebt ? formatRial(Number(remaining)) : 'تسویه‌شده'}
                        </PwBadge>
                      </div>

                      <div className="pur-actions">
                        <PwButton
                          variant="secondary"
                          size="xs"
                          icon="eye"
                          onClick={() => void openDetail(purchase.id)}
                        >
                          جزئیات
                        </PwButton>
                        {hasDebt && (
                          <PwButton
                            variant="accent"
                            size="xs"
                            icon="cash"
                            onClick={() => openPayModal(purchase)}
                          >
                            پرداخت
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
                  <PwIcon name="receipt" size={22} />
                </span>
                <strong>فاکتور خریدی یافت نشد</strong>
                <p>
                  {search || statusFilter !== 'all' || supplierFilter
                    ? 'فیلترهای جست‌وجو را تغییر دهید یا پاک کنید.'
                    : 'با ثبت اولین فاکتور خرید، موجودی انبار به‌صورت خودکار افزایش می‌یابد.'}
                </p>
                <div className="pws-card-head-actions" style={{ justifyContent: 'center' }}>
                  {canCreate && (
                    <PwButton variant="primary" size="sm" icon="plus" onClick={() => setTab('new')}>
                      ثبت خرید جدید
                    </PwButton>
                  )}
                  {(search || statusFilter !== 'all' || supplierFilter) && (
                    <PwButton
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setSearch('');
                        setStatusFilter('all');
                        setSupplierFilter('');
                        void loadPurchases('');
                      }}
                    >
                      حذف فیلترها
                    </PwButton>
                  )}
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {/* MODAL 1: Purchase Invoice Detail */}
      {detail && !payFor && (() => {
        const detailRemaining =
          detail.debt !== undefined
            ? toBigInt(detail.debt)
            : toBigInt(detail.total) > toBigInt(detail.paidAmount)
              ? toBigInt(detail.total) - toBigInt(detail.paidAmount)
              : 0n;
        return (
        <PwModalBackdrop onClose={() => setDetail(null)}>
          <div
            className="pw-modal pw-modal--lg"
            role="dialog"
            aria-modal="true"
            aria-label={`جزئیات فاکتور خرید ${formatPersianNumber(detail.number)}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="pw-modal-head">
              <div className="pw-modal-head-main">
                <span className="pw-modal-head-icon">
                  <PwIcon name="receipt" size={18} />
                </span>
                <div>
                  <h2>
                    فاکتور خرید <code>{formatPersianNumber(detail.number)}</code>
                  </h2>
                  <p>تاریخ ثبت: {formatJalaliDate(detail.issuedAt, 'dateTime')}</p>
                </div>
              </div>
              <PwIconButton icon="x" label="بستن" onClick={() => setDetail(null)} />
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

              <div className="pws-mini-kpis">
                <div className={`pws-mini-kpi ${detailRemaining > 0n ? 'is-danger' : 'is-ok'}`.trim()}>
                  <small>مانده بدهی</small>
                  <strong>{formatRial(Number(detailRemaining))}</strong>
                </div>
                <div className="pws-mini-kpi">
                  <small>مبلغ کل فاکتور</small>
                  <strong>{formatRial(Number(detail.total))}</strong>
                </div>
                <div className="pws-mini-kpi is-ok">
                  <small>پرداخت‌شده</small>
                  <strong>{formatRial(Number(detail.paidAmount))}</strong>
                </div>
              </div>

              <div className="pws-info-strip">
                <div className="pws-info-strip-items">
                  <span>
                    <b>تأمین‌کننده:</b> {detail.supplierName}
                  </span>
                  {detail.supplierId && (
                    <button
                      type="button"
                      className="pws-link-btn"
                      onClick={() => {
                        window.location.hash = `#/suppliers?supplier=${detail.supplierId}`;
                      }}
                    >
                      <PwIcon name="external-link" size={13} />
                      <span>مشاهده حساب تأمین‌کننده</span>
                    </button>
                  )}
                </div>
                {detailRemaining > 0n && (
                  <PwButton
                    variant="accent"
                    size="sm"
                    icon="cash"
                    onClick={() => openPayModal(detail, true)}
                  >
                    ثبت پرداخت
                  </PwButton>
                )}
              </div>

              <div className="pws-subhead">
                <h3>
                  <PwIcon name="package" size={15} />
                  اقلام خرید
                </h3>
                <small>{formatPersianNumber(detail.items?.length ?? 0)} قلم</small>
              </div>
              <div className="pur-detail-list">
                {detail.items?.length ? (
                  detail.items.map((item) => (
                    <div className="pur-detail-row" key={item.id}>
                      <strong>{item.productName}</strong>
                      <span>{formatPersianNumber(item.quantity)} عدد</span>
                      <span>{formatRial(Number(item.unitPrice))}</span>
                      <b>{formatRial(Number(item.lineTotal))}</b>
                    </div>
                  ))
                ) : (
                  <div className="pws-card-body">
                    <p className="pws-muted">قلمی ثبت نشده است.</p>
                  </div>
                )}
              </div>

              <div className="pws-subhead">
                <h3>
                  <PwIcon name="wallet" size={15} />
                  پرداخت‌ها
                </h3>
                <small>{formatPersianNumber(detail.payments?.length ?? 0)} پرداخت</small>
              </div>
              <div style={{ display: 'grid', gap: 8 }}>
                {detail.payments?.length ? (
                  detail.payments.map((payment) => (
                    <div className="pur-payment-row" key={payment.id}>
                      <div className="pur-payment-info">
                        <PwBadge tone="brand">
                          {paymentLabels[payment.method] ?? payment.method}
                        </PwBadge>
                        <strong>{formatRial(Number(payment.amount))}</strong>
                        <small className="pws-muted">{formatJalaliDate(payment.paidAt, 'dateTime')}</small>
                        {payment.notes && <small className="pws-muted">· {payment.notes}</small>}
                      </div>
                      {payment.check && (
                        <div className="pur-payment-info">
                          <small>
                            چک {payment.check.checkNumber || '—'}
                            {payment.check.bank ? ` (${payment.check.bank})` : ''} · سررسید{' '}
                            {formatJalaliDate(payment.check.dueDate)}
                          </small>
                          <select
                            className="pws-status-select"
                            aria-label="وضعیت چک تأمین‌کننده"
                            value={payment.check.status}
                            onChange={(event) =>
                              void updatePurchaseCheckStatus(payment.check!.id, event.target.value)
                            }
                          >
                            <option value="pending">در انتظار</option>
                            <option value="cleared">وصول‌شده</option>
                            <option value="bounced">برگشتی</option>
                            <option value="cancelled">لغوشده</option>
                          </select>
                        </div>
                      )}
                    </div>
                  ))
                ) : (
                  <p className="pws-muted">پرداختی ثبت نشده است.</p>
                )}
              </div>
            </div>

            <div className="pw-modal-foot">
              <div className="pw-modal-foot-actions">
                <PwButton variant="secondary" size="md" onClick={() => setDetail(null)}>
                  بستن
                </PwButton>
              </div>
              {detailRemaining > 0n && (
                <PwButton
                  variant="primary"
                  size="md"
                  icon="cash"
                  onClick={() => openPayModal(detail, true)}
                >
                  ثبت پرداخت به تأمین‌کننده
                </PwButton>
              )}
            </div>
          </div>
        </PwModalBackdrop>
        );
      })()}

      {/* MODAL 2: Register Supplier Payment */}
      {payFor && (
        <PwModalBackdrop onClose={() => setPayFor(null)} closeDisabled={loading}>
          <div
            className="pw-modal pws-modal--md"
            role="dialog"
            aria-modal="true"
            aria-label={`ثبت پرداخت فاکتور ${formatPersianNumber(payFor.number)}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="pw-modal-head">
              <div className="pw-modal-head-main">
                <span className="pw-modal-head-icon">
                  <PwIcon name="cash" size={18} />
                </span>
                <div>
                  <h2>ثبت پرداخت · {formatPersianNumber(payFor.number)}</h2>
                  <p>تأمین‌کننده: {payFor.supplierName}</p>
                </div>
              </div>
              <PwIconButton icon="x" label="بستن" onClick={() => setPayFor(null)} />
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
                  <span>مانده فاکتور: </span>
                  <strong>
                    {formatRial(Number(BigInt(payFor.total) - BigInt(payFor.paidAmount)))}
                  </strong>
                </div>
                <PwButton
                  variant="secondary"
                  size="xs"
                  icon="check"
                  onClick={() =>
                    setPaymentAmount(
                      (BigInt(payFor.total) - BigInt(payFor.paidAmount)).toString(),
                    )
                  }
                >
                  تسویه کامل مانده
                </PwButton>
              </div>

              <label className="pws-field">
                <span className="pws-field-label">مبلغ پرداختی (ریال) *</span>
                <FaNumberInput
                  className="pws-num-in"
                  value={paymentAmount}
                  placeholder="مبلغ پرداختی به ریال"
                  onChange={(plain) => {
                    setPaymentAmount(plain);
                    if (paymentMethod === 'credit') {
                      setSupplierCheck((cur) => ({ ...cur, amount: plain }));
                    }
                  }}
                />
              </label>

              <div className="pws-field">
                <span className="pws-field-label">روش پرداخت</span>
                <div className="pws-method-grid" role="radiogroup" aria-label="روش پرداخت تأمین‌کننده">
                  {(
                    [
                      { value: 'cash', label: 'نقدی', icon: 'cash' },
                      { value: 'card', label: 'کارت', icon: 'credit-card' },
                      { value: 'transfer', label: 'واریز', icon: 'bank' },
                      { value: 'credit', label: 'اعتباری / چک', icon: 'receipt' },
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

              {paymentMethod === 'credit' && (
                <div className="pws-check-box">
                  <div className="pws-check-box-head">
                    <div>
                      <b>جزئیات چک تأمین‌کننده</b>
                      <small>اطلاعات چک پرداختی را وارد کنید</small>
                    </div>
                    <PwIcon name="bank" size={18} />
                  </div>
                  <div className="pws-check-box-body">
                    <label className="pws-field">
                      <span className="pws-field-label">شماره چک</span>
                      <input
                        className="pws-input"
                        placeholder="مثلاً ۱۲۳۴۵۶۷۸۹"
                        value={supplierCheck.checkNumber}
                        onChange={(e) =>
                          setSupplierCheck({ ...supplierCheck, checkNumber: e.target.value })
                        }
                      />
                    </label>
                    <label className="pws-field">
                      <span className="pws-field-label">بانک</span>
                      <input
                        className="pws-input"
                        placeholder="مثلاً ملی، ملت…"
                        value={supplierCheck.bank}
                        onChange={(e) =>
                          setSupplierCheck({ ...supplierCheck, bank: e.target.value })
                        }
                      />
                    </label>
                    <label className="pws-field">
                      <span className="pws-field-label">شعبه</span>
                      <input
                        className="pws-input"
                        placeholder="نام یا کد شعبه"
                        value={supplierCheck.branch}
                        onChange={(e) =>
                          setSupplierCheck({ ...supplierCheck, branch: e.target.value })
                        }
                      />
                    </label>
                    <label className="pws-field">
                      <span className="pws-field-label">تاریخ سررسید *</span>
                      <JalaliDateInput
                        value={supplierCheck.dueDate}
                        onChange={(value) => setSupplierCheck({ ...supplierCheck, dueDate: value })}
                      />
                    </label>
                    <label className="pws-field pws-field--full">
                      <span className="pws-field-label">مبلغ چک (ریال)</span>
                      <FaNumberInput
                        className="pws-num-in"
                        value={supplierCheck.amount || paymentAmount}
                        placeholder="مبلغ چک"
                        onChange={(plain) => setSupplierCheck({ ...supplierCheck, amount: plain })}
                      />
                    </label>
                  </div>
                </div>
              )}

              <label className="pws-field">
                <span className="pws-field-label">توضیح پرداخت (اختیاری)</span>
                <textarea
                  className="pws-textarea"
                  value={paymentNotes}
                  onChange={(event) => setPaymentNotes(event.target.value)}
                  placeholder="شماره پیگیری، توضیح واریز یا یادداشت…"
                />
              </label>
            </div>

            <div className="pw-modal-foot">
              <div className="pw-modal-foot-actions">
                <PwButton
                  variant="primary"
                  size="md"
                  icon="check"
                  disabled={loading}
                  onClick={() => void pay()}
                >
                  {loading ? 'در حال ثبت…' : 'ثبت پرداخت'}
                </PwButton>
                <PwButton variant="secondary" size="md" onClick={() => setPayFor(null)}>
                  انصراف
                </PwButton>
              </div>
            </div>
          </div>
        </PwModalBackdrop>
      )}
    </section>
  );
}
