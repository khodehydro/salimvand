import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Icon } from '@salimvand/ui';
import { api } from '../lib/api';
import { formatRial, toAsciiDigits } from '@salimvand/shared';
import './new-pages-workspace.css';

type Item = { brand: string; price: string; inStock: boolean };
type Store = { phone: string; address: string; website: string };
type CatalogRow = {
  id: string;
  code: string;
  name: string;
  image?: { path: string } | null;
  category: { id: string; name: string };
  vehicles: string[];
  price: string;
  items: Item[];
};

type PartnerRow = {
  id: string;
  name: string;
  shopName: string | null;
  mobile: string;
  portalCode: string;
  discountPercent: number;
  creditLimit: string;
  address: string | null;
  isActive: boolean;
  lastLoginAt: string | null;
  overrideCount: number;
  orderCount: number;
  totalOrderedRial: string;
};

type PartnerPriceItem = {
  productId: string;
  name: string;
  code: string;
  categoryName: string;
  brands: string[];
  stockQty: number;
  baseSalePrice: string;
  productWholesalePrice: string | null;
  overridePrice: string | null;
  effectivePrice: string;
  priceSource: 'override' | 'wholesale' | 'partner_discount' | 'sale';
};

type WholesaleOrderRow = {
  id: string;
  number: string;
  status: string;
  subtotal: string;
  discount: string;
  total: string;
  invoiceNumber: string | null;
  customerNote: string | null;
  createdAt: string;
  partner: { id: string; name: string; shopName: string | null; mobile: string; portalCode: string };
  items: Array<{ id: string; productName: string; brandName: string | null; quantity: number; unitPrice: string; lineTotal: string }>;
};

const esc = (value: unknown) =>
  String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[char] ?? char));

export function WholesalePage({ canManagePartners = true }: { canManagePartners?: boolean }) {
  const [tab, setTab] = useState<'catalog' | 'partners' | 'orders'>('catalog');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // --- Printable catalog state (existing behavior preserved) ---
  const [rows, setRows] = useState<CatalogRow[]>([]);
  const [store, setStore] = useState<Store>({ phone: '', address: '', website: 'https://salimvand.ir' });
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [vehicle, setVehicle] = useState('');

  // --- Partners state ---
  const [partners, setPartners] = useState<PartnerRow[]>([]);
  const [newPartner, setNewPartner] = useState({
    name: '',
    shopName: '',
    mobile: '',
    portalCode: '',
    discountPercent: 10,
    creditLimit: '0',
    address: '',
  });
  const [selectedPartner, setSelectedPartner] = useState<PartnerRow | null>(null);
  const [partnerPrices, setPartnerPrices] = useState<PartnerPriceItem[]>([]);
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  const [partnerPriceSearch, setPartnerPriceSearch] = useState('');
  const [savingPrices, setSavingPrices] = useState(false);

  // --- Orders state ---
  const [orders, setOrders] = useState<WholesaleOrderRow[]>([]);
  const [orderStatusFilter, setOrderStatusFilter] = useState('all');
  const [shareModal, setShareModal] = useState<{
    orderNumber: string;
    invoiceNumber?: string | null;
    partnerName: string;
    message: string;
    whatsappUrl: string;
    baleUrl: string;
  } | null>(null);

  useEffect(() => {
    void api<{ data: CatalogRow[]; store: Store }>('/products/wholesale').then((r) => {
      setRows(r.data);
      setStore(r.store);
    });
  }, []);

  const loadPartners = useCallback(async () => {
    if (!canManagePartners) return;
    try {
      const res = await api<{ data: PartnerRow[] }>('/wholesale-portal/partners');
      setPartners(res.data ?? []);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [canManagePartners]);

  const loadOrders = useCallback(async () => {
    if (!canManagePartners) return;
    try {
      const res = await api<{ data: WholesaleOrderRow[] }>(
        `/wholesale-portal/orders?status=${encodeURIComponent(orderStatusFilter)}`,
      );
      setOrders(res.data ?? []);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [canManagePartners, orderStatusFilter]);

  useEffect(() => {
    if (!canManagePartners) return;
    if (tab === 'partners') void loadPartners();
    if (tab === 'orders') void loadOrders();
  }, [tab, canManagePartners, loadPartners, loadOrders]);

  const categories = useMemo(() => [...new Map(rows.map((row) => [row.category.id, row.category])).values()], [rows]);
  const vehicles = useMemo(() => [...new Set(rows.flatMap((row) => row.vehicles))].sort(), [rows]);
  const visible = rows.filter(
    (row) =>
      (!q.trim() || `${row.name} ${row.code}`.includes(q.trim())) &&
      (!category || row.category.id === category) &&
      (!vehicle || row.vehicles.includes(vehicle)),
  );

  const printPdf = () => {
    const date = new Intl.DateTimeFormat('fa-IR', { dateStyle: 'full' }).format(new Date());
    const grouped = [...new Map(visible.map((row) => [row.category.id, { category: row.category.name, rows: visible.filter((item) => item.category.id === row.category.id) }])).values()];
    const body = grouped.map((group) => `<tr class="category-row"><th colspan="4">${esc(group.category)}</th></tr>${group.rows.map((row) => `<tr><td>${row.image ? `<img src="${esc(row.image.path)}" alt="">` : '—'}</td><td>${esc(row.code)}</td><td>${esc(row.name)}</td><td>${row.items.map((item) => `${esc(item.brand)} — ${esc(formatRial(Number(item.price)))}`).join('<br>')}</td></tr>`).join('')}`).join('');
    const win = window.open('', '_blank', 'width=1100,height=800');
    if (!win) return;
    win.document.write(`<!doctype html><html dir="rtl"><head><meta charset="utf-8"><title>لیست محصولات عمده</title><style>@font-face{font-family:Vazirmatn;src:url('${location.origin}/fonts/Vazirmatn-Regular.woff2')}*{box-sizing:border-box}body{font-family:Vazirmatn,Tahoma,sans-serif;color:#17243b;padding:24px}.print-header{display:flex;justify-content:space-between;align-items:center;padding:16px 20px;margin-bottom:18px;border-bottom:3px solid #173b63;background:#f0f5fa}.brand{font-size:22px;font-weight:800;color:#173b63}.subtitle{font-size:11px;color:#60738a;margin-top:5px}.badge{padding:7px 13px;border:1px solid #d0dce8;border-radius:20px;color:#1e6aa8;font-size:11px;font-weight:700}.print-meta{display:flex;justify-content:space-between;align-items:end;border-bottom:1px solid #d9e1e9;margin-bottom:14px}.print-meta h1{font-size:18px;margin:0 0 5px}.print-meta p{font-size:10px;color:#68778d;margin:0 0 8px}table{width:100%;border-collapse:collapse;font-size:11px}th,td{border:1px solid #ccd5df;padding:8px;text-align:right;vertical-align:middle}th{background:#edf2f7}.category-row th{text-align:center;background:#dce7f2;font-size:13px;padding:10px}td:first-child{width:75px;text-align:center}td img{width:60px;height:60px;object-fit:contain} .print-footer{display:flex;justify-content:space-between;gap:14px;margin-top:22px;padding-top:10px;border-top:1px solid #ccd5df;color:#60738a;font-size:10px}.print-footer span{flex:1;text-align:center}@media print{body{padding:0}.print-header{break-inside:avoid}.print-footer{position:fixed;bottom:0;left:0;right:0;background:#fff}.print-meta{margin-bottom:10px}}</style></head><body><header class="print-header"><div><div class="brand">فروشگاه سلیم وند</div><div class="subtitle">کاتالوگ محصولات ویژهٔ خریداران عمده</div></div><div class="badge">لیست قیمت</div></header><div class="print-meta"><h1>لیست محصولات (عمده)</h1><p>تاریخ خروجی: ${esc(date)}</p></div><table><thead><tr><th>تصویر</th><th>کد محصول</th><th>نام محصول</th><th>برند و قیمت</th></tr></thead><tbody>${body}</tbody></table><footer class="print-footer"><span>${esc(store.address)}</span><span>${esc(store.phone)}</span><span dir="ltr">${esc(store.website)}</span></footer><script>window.onload=()=>{setTimeout(()=>window.print(),300)}</script></body></html>`);
    win.document.close();
  };

  const handleCreatePartner = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await api<{ data: PartnerRow }>('/wholesale-portal/partners', {
        method: 'POST',
        body: JSON.stringify({
          name: newPartner.name,
          shopName: newPartner.shopName || undefined,
          mobile: newPartner.mobile,
          portalCode: newPartner.portalCode || undefined,
          discountPercent: newPartner.discountPercent,
          creditLimit: toAsciiDigits(newPartner.creditLimit).replace(/\D/g, '') || '0',
          address: newPartner.address || undefined,
        }),
      });
      setNotice(`همکار «${res.data.name}» با کد ورود ${res.data.portalCode} ثبت شد.`);
      setNewPartner({ name: '', shopName: '', mobile: '', portalCode: '', discountPercent: 10, creditLimit: '0', address: '' });
      void loadPartners();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const openPartnerPrices = async (partner: PartnerRow) => {
    setError('');
    setSelectedPartner(partner);
    try {
      const res = await api<{ data: { products: PartnerPriceItem[] } }>(`/wholesale-portal/partners/${partner.id}/prices`);
      setPartnerPrices(res.data.products);
      const drafts: Record<string, string> = {};
      for (const p of res.data.products) {
        drafts[p.productId] = p.overridePrice ?? '';
      }
      setPriceDrafts(drafts);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleSavePartnerPrices = async () => {
    if (!selectedPartner) return;
    setError('');
    setNotice('');
    setSavingPrices(true);
    try {
      const overrides = Object.entries(priceDrafts).map(([productId, val]) => ({
        productId,
        wholesalePriceRial: val.trim() ? toAsciiDigits(val).replace(/\D/g, '') : null,
      }));
      await api(`/wholesale-portal/partners/${selectedPartner.id}/prices`, {
        method: 'PUT',
        body: JSON.stringify({ overrides }),
      });
      setNotice(`قیمت‌های اختصاصی برای «${selectedPartner.name}» ذخیره شد.`);
      await openPartnerPrices(selectedPartner);
      void loadPartners();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingPrices(false);
    }
  };

  const handleConvertToInvoice = async (order: WholesaleOrderRow) => {
    setError('');
    setNotice('');
    try {
      const res = await api<{
        data: {
          invoice: { number: string };
          share: { message: string; whatsappUrl: string; baleUrl: string };
        };
      }>(`/wholesale-portal/orders/${order.id}/convert-to-invoice`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setNotice(`سفارش ${order.number} به فاکتور رسمی ${res.data.invoice.number} تبدیل و موجودی انبار کسر شد.`);
      setShareModal({
        orderNumber: order.number,
        invoiceNumber: res.data.invoice.number,
        partnerName: order.partner.name,
        ...res.data.share,
      });
      void loadOrders();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleShareOrder = async (order: WholesaleOrderRow, channels: Array<'bale' | 'sms'>) => {
    setError('');
    setNotice('');
    try {
      const res = await api<{
        data: { message: string; whatsappUrl: string; baleUrl: string; deliveries: Array<{ channel: string; sent: boolean; error?: string }> };
      }>(`/wholesale-portal/orders/${order.id}/share`, {
        method: 'POST',
        body: JSON.stringify({ channels }),
      });
      setShareModal({
        orderNumber: order.number,
        invoiceNumber: order.invoiceNumber,
        partnerName: order.partner.name,
        message: res.data.message,
        whatsappUrl: res.data.whatsappUrl,
        baleUrl: res.data.baleUrl,
      });
      const detail = res.data.deliveries.map((d) => `${d.channel}: ${d.sent ? 'ارسال شد' : d.error}`).join(' · ');
      if (detail) setNotice(`وضعیت ارسال: ${detail}`);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const visiblePartnerPrices = partnerPrices.filter(
    (p) => !partnerPriceSearch.trim() || `${p.name} ${p.code} ${p.categoryName}`.includes(partnerPriceSearch.trim()),
  );

  return (
    <section className="wholesale-page np-page page-stack">
      <section className="panel">
        <div className="panel-header">
          <div>
            <span className="eyebrow">باشگاه تعمیرکاران و همکاران (عمده‌فروشی هوشمند)</span>
            <h1>عمده‌فروشی، پنل اختصاصی تعمیرکاران و لیست قیمت</h1>
          </div>
          <div className="row-actions" style={{ flexWrap: 'wrap' }}>
            <button
              type="button"
              className={tab === 'catalog' ? 'primary' : 'outline'}
              onClick={() => { setTab('catalog'); setNotice(''); setError(''); }}
            >
              <Icon name="printer" size={15} /> لیست محصولات و چاپ PDF
            </button>
            {canManagePartners && (
              <>
                <button
                  type="button"
                  className={tab === 'partners' ? 'primary' : 'outline'}
                  onClick={() => { setTab('partners'); setNotice(''); setError(''); }}
                >
                  <Icon name="users" size={15} /> اعضا و قیمت اختصاصی تعمیرکاران
                </button>
                <button
                  type="button"
                  className={tab === 'orders' ? 'primary' : 'outline'}
                  onClick={() => { setTab('orders'); setNotice(''); setError(''); }}
                >
                  <Icon name="shopping-bag" size={15} /> سفارش‌های مستقیم همکاران
                </button>
              </>
            )}
          </div>
        </div>
        {notice && <div className="notice success">{notice}</div>}
        {error && <div className="notice danger">{error}</div>}
      </section>

      {/* TAB 1: PRINTABLE WHOLESALE CATALOG */}
      {tab === 'catalog' && (
        <div>
          <div className="wholesale-filters">
            <input placeholder="جست‌وجوی نام یا کد محصول" value={q} onChange={(e) => setQ(e.target.value)} />
            <select value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">همه دسته‌ها</option>
              {categories.map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </select>
            <select value={vehicle} onChange={(e) => setVehicle(e.target.value)}>
              <option value="">همه خودروها</option>
              {vehicles.map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
            <button type="button" className="button-primary wholesale-print" onClick={printPdf}>
              <Icon name="printer" size={15} /> خروجی PDF
            </button>
          </div>
          <div className="wholesale-grouped-list">
            {visible.map((row) => (
              <article className="wholesale-group-card" key={row.id}>
                <div className="wholesale-group-head">
                  <span className="product-thumb">
                    {row.image ? <img src={row.image.path} alt={row.name} loading="lazy" /> : <span>قطعه</span>}
                  </span>
                  <div className="wholesale-group-info">
                    <b>{row.name}</b>
                    <small dir="ltr">{row.code} · {row.category.name} {row.vehicles.length ? `· ${row.vehicles.length} خودرو` : ''}</small>
                    <div className="inv-group-chips">
                      <span className="chip">{row.category.name}</span>
                      {row.vehicles.slice(0, 3).map((v) => (
                        <span className="chip vehicle-chip" key={v}>{v}</span>
                      ))}
                      {row.vehicles.length > 3 && <span className="chip">+{row.vehicles.length - 3}</span>}
                    </div>
                  </div>
                </div>
                <div className="wholesale-group-brands">
                  {row.items.length ? (
                    row.items.map((item) => (
                      <div className={`wholesale-brand-row${item.inStock ? '' : ' is-out'}`} key={`${row.id}-${item.brand}`}>
                        <b className="brand-name">{item.brand}</b>
                        <span className="brand-price">{Number(item.price) > 0 ? formatRial(Number(item.price)) : 'استعلام قیمت'}</span>
                        <span className={`badge ${item.inStock ? 'b-ok' : 'b-danger'}`}>{item.inStock ? 'موجود' : 'ناموجود'}</span>
                      </div>
                    ))
                  ) : (
                    <div className="wholesale-brand-row is-out">
                      <b>بدون برند</b>
                      <span>استعلام قیمت</span>
                      <span className="badge b-danger">ناموجود</span>
                    </div>
                  )}
                </div>
              </article>
            ))}
            {!visible.length && <p className="muted">محصولی یافت نشد.</p>}
          </div>
        </div>
      )}

      {/* TAB 2: MECHANICS & WHOLESALE PARTNERS + EXCLUSIVE PRICING */}
      {tab === 'partners' && canManagePartners && (
        <div className="page-stack">
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.4fr)', gap: 16 }}>
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h3>ثبت تعمیرکار یا همکار جدید</h3>
                  <p className="muted">ورود به پنل موبایل همکاران با شماره موبایل و کد همکاری در آدرس /wholesale</p>
                </div>
              </div>
              <form onSubmit={handleCreatePartner} className="form-grid">
                <label>
                  نام تعمیرکار / همکار
                  <input required value={newPartner.name} onChange={(e) => setNewPartner({ ...newPartner, name: e.target.value })} placeholder="مثلاً استاد احمد کریمی" />
                </label>
                <label>
                  نام تعمیرگاه / فروشگاه
                  <input value={newPartner.shopName} onChange={(e) => setNewPartner({ ...newPartner, shopName: e.target.value })} placeholder="مثلاً تعمیرگاه تخصصی پژو" />
                </label>
                <label>
                  شماره موبایل (نام کاربری ورود)
                  <input required value={newPartner.mobile} onChange={(e) => setNewPartner({ ...newPartner, mobile: e.target.value })} placeholder="0912..." />
                </label>
                <label>
                  کد ورود دلخواه (خالی = خودکار)
                  <input value={newPartner.portalCode} onChange={(e) => setNewPartner({ ...newPartner, portalCode: e.target.value })} placeholder="MK-1001" />
                </label>
                <label>
                  درصد تخفیف پایه همکاری (%)
                  <input type="number" min={0} max={70} value={newPartner.discountPercent} onChange={(e) => setNewPartner({ ...newPartner, discountPercent: Number(e.target.value) || 0 })} />
                </label>
                <label>
                  سقف اعتبار (ریال)
                  <input value={newPartner.creditLimit} onChange={(e) => setNewPartner({ ...newPartner, creditLimit: e.target.value })} />
                </label>
                <label className="span-2">
                  آدرس
                  <input value={newPartner.address} onChange={(e) => setNewPartner({ ...newPartner, address: e.target.value })} placeholder="میاندوآب..." />
                </label>
                <div className="span-2">
                  <button type="submit" className="primary">
                    <Icon name="plus" size={15} /> افزودن به باشگاه همکاران
                  </button>
                </div>
              </form>
            </section>

            <section className="panel">
              <div className="panel-header">
                <div>
                  <h3>اعضای باشگاه تعمیرکاران و همکاران ({partners.length.toLocaleString('fa-IR')})</h3>
                  <p className="muted">تعیین قیمت اختصاصی هر کالا، ارسال لینک ورود موبایل و مشاهده سفارش‌ها</p>
                </div>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>همکار / تعمیرگاه</th>
                      <th>موبایل و کد ورود</th>
                      <th>تخفیف / اختصاصی</th>
                      <th>سفارش‌ها</th>
                      <th>عملیات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {partners.map((p) => {
                      const digits = p.mobile.replace(/\D/g, '');
                      const intl = digits.startsWith('0') ? `98${digits.slice(1)}` : digits;
                      const loginMsg = `${p.name} عزیز، ورود به باشگاه تعمیرکاران و همکاران فروشگاه سلیم‌وند:\nآدرس: ${store.website}/wholesale\nشماره موبایل: ${p.mobile}\nکد همکاری: ${p.portalCode}`;
                      return (
                        <tr key={p.id}>
                          <td>
                            <strong>{p.name}</strong>
                            <small className="muted" style={{ display: 'block' }}>{p.shopName || '—'}</small>
                          </td>
                          <td>
                            <span dir="ltr">{p.mobile}</span>
                            <small style={{ display: 'block' }}><code>{p.portalCode}</code></small>
                          </td>
                          <td>
                            <span className="badge">{p.discountPercent}٪ پایه</span>
                            {p.overrideCount > 0 && <span className="badge" style={{ marginInlineStart: 4 }}>{p.overrideCount} قیمت اختصاصی</span>}
                          </td>
                          <td>
                            {p.orderCount.toLocaleString('fa-IR')} سفارش
                            <small className="muted" style={{ display: 'block' }}>{formatRial(p.totalOrderedRial)}</small>
                          </td>
                          <td>
                            <div className="row-actions" style={{ flexWrap: 'wrap' }}>
                              <button type="button" className="row-action" onClick={() => void openPartnerPrices(p)}>
                                قیمت اختصاصی کالاها
                              </button>
                              <a className="row-action" href={`https://wa.me/${intl}?text=${encodeURIComponent(loginMsg)}`} target="_blank" rel="noreferrer">
                                ارسال لینک ورود
                              </a>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {partners.length === 0 && (
                      <tr><td colSpan={5} className="muted">هنوز همکاری ثبت نشده است.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          {selectedPartner && (
            <section className="panel" style={{ borderColor: '#ea580c' }}>
              <div className="panel-header">
                <div>
                  <h3>قیمت همکاری اختصاصی برای «{selectedPartner.name}»</h3>
                  <p className="muted">
                    برای هر کالا می‌توانید قیمت اختصاصی وارد کنید؛ در صورت خالی بودن، قیمت عمده یا تخفیف پایه ({selectedPartner.discountPercent}٪) اعمال می‌شود.
                  </p>
                </div>
                <div className="row-actions">
                  <input
                    value={partnerPriceSearch}
                    onChange={(e) => setPartnerPriceSearch(e.target.value)}
                    placeholder="فیلتر نام یا کد کالا..."
                  />
                  <button type="button" className="primary" disabled={savingPrices} onClick={() => void handleSavePartnerPrices()}>
                    <Icon name="check" size={15} /> {savingPrices ? 'در حال ذخیره...' : 'ذخیره قیمت‌های اختصاصی'}
                  </button>
                  <button type="button" className="outline" onClick={() => setSelectedPartner(null)}>بستن</button>
                </div>
              </div>

              <div className="table-wrap" style={{ maxHeight: 420, overflowY: 'auto' }}>
                <table>
                  <thead>
                    <tr>
                      <th>محصول</th>
                      <th>موجودی</th>
                      <th>قیمت فروش عادی</th>
                      <th>قیمت مؤثر فعلی همکار</th>
                      <th>قیمت اختصاصی این همکار (ریال)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visiblePartnerPrices.map((item) => (
                      <tr key={item.productId}>
                        <td>
                          <strong>{item.name}</strong>
                          <small className="muted" style={{ display: 'block' }}>{item.code} · {item.categoryName}</small>
                        </td>
                        <td>{item.stockQty.toLocaleString('fa-IR')}</td>
                        <td>{formatRial(item.baseSalePrice)}</td>
                        <td>
                          <strong>{formatRial(item.effectivePrice)}</strong>
                          <small className="muted" style={{ display: 'block' }}>
                            {item.priceSource === 'override' ? 'قیمت اختصاصی' : item.priceSource === 'wholesale' ? 'قیمت عمده کالا' : item.priceSource === 'partner_discount' ? `تخفیف ${selectedPartner.discountPercent}٪` : 'فروش عادی'}
                          </small>
                        </td>
                        <td>
                          <input
                            value={priceDrafts[item.productId] ?? ''}
                            onChange={(e) => setPriceDrafts((prev) => ({ ...prev, [item.productId]: e.target.value }))}
                            placeholder="خالی = پیش‌فرض"
                            style={{ width: 150 }}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}

      {/* TAB 3: DIRECT MECHANIC ORDERS -> CONVERT TO INVOICE + BALE/WHATSAPP SHARE */}
      {tab === 'orders' && canManagePartners && (
        <div className="page-stack">
          <section className="panel">
            <div className="panel-header">
              <div>
                <h3>سفارش‌های ثبت‌شده توسط تعمیرکاران از موبایل</h3>
                <p className="muted">تبدیل یک‌کلیکی به فاکتور فروش رسمی + ارسال فاکتور در بله، پیامک و واتساپ</p>
              </div>
              <div className="row-actions">
                <select value={orderStatusFilter} onChange={(e) => setOrderStatusFilter(e.target.value)}>
                  <option value="all">همه سفارش‌ها</option>
                  <option value="pending">در انتظار بررسی</option>
                  <option value="confirmed">تأییدشده</option>
                  <option value="invoiced">تبدیل به فاکتور</option>
                  <option value="cancelled">لغوشده</option>
                </select>
                <button type="button" className="outline" onClick={() => void loadOrders()}>
                  <Icon name="refresh-cw" size={14} /> به‌روزرسانی
                </button>
              </div>
            </div>

            {shareModal && (
              <div style={{ padding: 14, borderRadius: 12, border: '1px solid #ea580c', background: 'var(--bg, #f8fafc)', marginBottom: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <strong>اشتراک‌گذاری فاکتور {shareModal.invoiceNumber || shareModal.orderNumber} برای {shareModal.partnerName}</strong>
                  <button type="button" className="outline" onClick={() => setShareModal(null)}>بستن</button>
                </div>
                <pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit', background: 'var(--surface, #fff)', padding: 10, borderRadius: 8, marginTop: 8 }}>
                  {shareModal.message}
                </pre>
                <div className="row-actions" style={{ marginTop: 10, flexWrap: 'wrap' }}>
                  <a className="primary" href={shareModal.whatsappUrl} target="_blank" rel="noreferrer">
                    <Icon name="send" size={14} /> ارسال در واتساپ
                  </a>
                  <a className="outline" href={shareModal.baleUrl} target="_blank" rel="noreferrer">
                    <Icon name="message-square" size={14} /> باز کردن در بله
                  </a>
                </div>
              </div>
            )}

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>شماره سفارش و تاریخ</th>
                    <th>همکار / تعمیرکار</th>
                    <th>اقلام سفارش</th>
                    <th>مبلغ کل</th>
                    <th>وضعیت</th>
                    <th>عملیات</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((ord) => (
                    <tr key={ord.id}>
                      <td>
                        <strong dir="ltr">{ord.number}</strong>
                        <small className="muted" style={{ display: 'block' }}>{new Date(ord.createdAt).toLocaleDateString('fa-IR')}</small>
                      </td>
                      <td>
                        <strong>{ord.partner.name}</strong>
                        <small className="muted" style={{ display: 'block' }}>{ord.partner.mobile}</small>
                      </td>
                      <td>
                        <small>
                          {ord.items.map((i) => `${i.productName} × ${i.quantity}`).join(' ، ')}
                          {ord.customerNote ? ` | یادداشت: ${ord.customerNote}` : ''}
                        </small>
                      </td>
                      <td><strong>{formatRial(ord.total)}</strong></td>
                      <td>
                        <span className="badge">
                          {ord.status === 'pending' ? 'جدید' : ord.status === 'confirmed' ? 'تأییدشده' : ord.status === 'invoiced' ? `فاکتور ${ord.invoiceNumber}` : ord.status === 'cancelled' ? 'لغو' : ord.status}
                        </span>
                      </td>
                      <td>
                        <div className="row-actions" style={{ flexWrap: 'wrap' }}>
                          {ord.status !== 'invoiced' && ord.status !== 'cancelled' && (
                            <button type="button" className="primary" onClick={() => void handleConvertToInvoice(ord)}>
                              <Icon name="receipt" size={13} /> تبدیل به فاکتور
                            </button>
                          )}
                          <button type="button" className="row-action" onClick={() => void handleShareOrder(ord, ['bale'])}>
                            ارسال در بله
                          </button>
                          <button type="button" className="row-action" onClick={() => void handleShareOrder(ord, ['sms'])}>
                            پیامک فاکتور
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {orders.length === 0 && (
                    <tr><td colSpan={6} className="muted">سفارشی از پنل موبایل همکاران ثبت نشده است.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
