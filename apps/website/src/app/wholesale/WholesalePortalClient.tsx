'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { formatRial, formatPersianNumber, toAsciiDigits } from '@salimvand/shared';
import { UiIcon } from '../UiIcon';

type PartnerProfile = {
  id: string;
  name: string;
  shopName: string | null;
  mobile: string;
  discountPercent: number;
  creditLimit: string;
  address: string | null;
};

type CatalogItem = {
  productId: string;
  inventoryItemId: string | null;
  code: string;
  partNumber: string | null;
  name: string;
  category: { id: string; name: string };
  image: { path: string; alt: string | null } | null;
  brands: Array<{ inventoryItemId: string; name: string; quantity: number; salePrice: string }>;
  vehicles: string[];
  inStock: boolean;
  stockQty: number;
  baseSalePrice: string;
  partnerPrice: string;
  priceSource: 'override' | 'wholesale' | 'partner_discount' | 'sale';
};

type CartLine = {
  productId: string;
  inventoryItemId: string | null;
  name: string;
  code: string;
  partnerPrice: number;
  baseSalePrice: number;
  quantity: number;
};

type PartnerOrder = {
  id: string;
  number: string;
  status: string;
  total: string;
  invoiceNumber: string | null;
  createdAt: string;
  items: Array<{ id: string; productName: string; quantity: number; unitPrice: string; lineTotal: string }>;
  share: { whatsappUrl: string; baleUrl: string; message: string };
};

export function WholesalePortalClient() {
  const [token, setToken] = useState('');
  const [partner, setPartner] = useState<PartnerProfile | null>(null);
  const [storeInfo, setStoreInfo] = useState({ name: 'فروشگاه سلیم‌وند', phone: '09355217757', address: 'میاندوآب' });
  const [tab, setTab] = useState<'catalog' | 'cart' | 'orders'>('catalog');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Login form
  const [mobile, setMobile] = useState('');
  const [portalCode, setPortalCode] = useState('');

  // Catalog & cart
  const [categories, setCategories] = useState<Array<{ id: string; name: string }>>([]);
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [q, setQ] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [inStockOnly, setInStockOnly] = useState(false);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [customerNote, setCustomerNote] = useState('');
  const [orders, setOrders] = useState<PartnerOrder[]>([]);
  const [lastSubmittedOrder, setLastSubmittedOrder] = useState<{ number: string; total: string; whatsappUrl: string; baleUrl: string } | null>(null);

  useEffect(() => {
    // Storage may be blocked (in-app browsers); an uncaught error here would
    // take the whole portal down, so treat it as "not signed in".
    try {
      const savedToken = localStorage.getItem('salimvand.wholesale.token');
      const savedPartner = localStorage.getItem('salimvand.wholesale.partner');
      if (savedToken && savedPartner) {
        try {
          setToken(savedToken);
          setPartner(JSON.parse(savedPartner) as PartnerProfile);
        } catch {
          localStorage.removeItem('salimvand.wholesale.token');
          localStorage.removeItem('salimvand.wholesale.partner');
        }
      }
    } catch {
      /* Storage unavailable: start signed out. */
    }
  }, []);

  const loadCatalog = useCallback(
    async (authToken: string, search = q, catId = categoryId, stockOnly = inStockOnly) => {
      setLoading(true);
      setError('');
      try {
        const qs = new URLSearchParams();
        if (search.trim()) qs.set('q', search.trim());
        if (catId) qs.set('categoryId', catId);
        if (stockOnly) qs.set('inStock', 'true');
        const res = await fetch(`/wholesale/api/catalog${qs.toString() ? `?${qs.toString()}` : ''}`, {
          headers: { Authorization: `Bearer ${authToken}` },
        });
        const body = (await res.json()) as {
          ok: boolean;
          error?: string;
          data?: { partner: PartnerProfile; store: typeof storeInfo; categories: Array<{ id: string; name: string }>; items: CatalogItem[] };
        };
        if (!res.ok || !body.data) {
          if (res.status === 401) {
            setToken('');
            setPartner(null);
            localStorage.removeItem('salimvand.wholesale.token');
          }
          throw new Error(body.error || 'خطا در دریافت لیست قیمت همکاری');
        }
        setPartner(body.data.partner);
        setStoreInfo(body.data.store);
        setCategories(body.data.categories);
        setItems(body.data.items);
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setLoading(false);
      }
    },
    [q, categoryId, inStockOnly],
  );

  const loadOrders = useCallback(async (authToken: string) => {
    try {
      const res = await fetch('/wholesale/api/orders', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const body = (await res.json()) as { ok: boolean; data?: PartnerOrder[] };
      if (res.ok && body.data) setOrders(body.data);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!token) return;
    void loadCatalog(token);
  }, [token, loadCatalog]);

  useEffect(() => {
    if (token && tab === 'orders') void loadOrders(token);
  }, [token, tab, loadOrders]);

  const handleLogin = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/wholesale/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mobile, portalCode }),
      });
      const body = (await res.json()) as { ok: boolean; error?: string; data?: { token: string; partner: PartnerProfile } };
      if (!res.ok || !body.data) throw new Error(body.error || 'ورود ناموفق بود');
      setToken(body.data.token);
      setPartner(body.data.partner);
      localStorage.setItem('salimvand.wholesale.token', body.data.token);
      localStorage.setItem('salimvand.wholesale.partner', JSON.stringify(body.data.partner));
      setNotice(`خوش آمدید، ${body.data.partner.name} عزیز`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = () => {
    setToken('');
    setPartner(null);
    setItems([]);
    setCart([]);
    localStorage.removeItem('salimvand.wholesale.token');
    localStorage.removeItem('salimvand.wholesale.partner');
  };

  const addToCart = (item: CatalogItem) => {
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.productId === item.productId);
      if (idx >= 0) {
        return prev.map((c, i) => (i === idx ? { ...c, quantity: c.quantity + 1 } : c));
      }
      return [
        ...prev,
        {
          productId: item.productId,
          inventoryItemId: item.inventoryItemId,
          name: item.name,
          code: item.code,
          partnerPrice: Number(item.partnerPrice) || 0,
          baseSalePrice: Number(item.baseSalePrice) || 0,
          quantity: 1,
        },
      ];
    });
  };

  const cartTotal = useMemo(() => cart.reduce((s, c) => s + c.partnerPrice * c.quantity, 0), [cart]);
  const cartSavings = useMemo(
    () => cart.reduce((s, c) => s + Math.max(0, c.baseSalePrice - c.partnerPrice) * c.quantity, 0),
    [cart],
  );

  const handleSubmitOrder = async (event: FormEvent) => {
    event.preventDefault();
    if (!cart.length) return;
    setError('');
    setNotice('');
    setLoading(true);
    try {
      const res = await fetch('/wholesale/api/orders/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          items: cart.map((c) => ({ productId: c.productId, inventoryItemId: c.inventoryItemId, quantity: c.quantity })),
          customerNote: customerNote.trim() || undefined,
        }),
      });
      const body = (await res.json()) as {
        ok: boolean;
        error?: string;
        data?: { order: { number: string; total: string }; share: { whatsappUrl: string; baleUrl: string } };
      };
      if (!res.ok || !body.data) throw new Error(body.error || 'ثبت سفارش انجام نشد');
      setLastSubmittedOrder({
        number: body.data.order.number,
        total: body.data.order.total,
        whatsappUrl: body.data.share.whatsappUrl,
        baleUrl: body.data.share.baleUrl,
      });
      setCart([]);
      setCustomerNote('');
      setNotice(`سفارش شما به شماره ${body.data.order.number} با موفقیت برای فروشگاه ارسال شد.`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  // LOGIN SCREEN (Mobile-first)
  if (!token || !partner) {
    return (
      <div className="wh-portal-wrap">
        <div className="wh-portal-card">
          <div className="wh-portal-head">
            <span className="wh-portal-badge">
              <UiIcon name="users" size={16} /> باشگاه تعمیرکاران و همکاران
            </span>
            <h1>ورود به پنل سفارش مستقیم همکاران</h1>
            <p>
              تعمیرکاران و همکاران گرامی فروشگاه سلیم‌وند میاندوآب، برای مشاهده قیمت‌های اختصاصی و ثبت سفارش مستقیم با موبایل وارد شوید.
            </p>
          </div>

          {error && <div className="notice danger">{error}</div>}
          {notice && <div className="notice success">{notice}</div>}

          <form onSubmit={handleLogin} className="wh-portal-form">
            <label>
              شماره موبایل ثبت‌شده
              <input
                type="tel"
                inputMode="tel"
                required
                placeholder="0912..."
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
              />
            </label>
            <label>
              کد همکاری (دریافت‌شده از فروشگاه)
              <input
                type="text"
                required
                placeholder="مثلاً MK-1234"
                value={portalCode}
                onChange={(e) => setPortalCode(e.target.value)}
                style={{ textTransform: 'uppercase' }}
              />
            </label>
            <button type="submit" className="button button-primary" disabled={loading} style={{ width: '100%' }}>
              {loading ? 'در حال بررسی...' : 'ورود به پنل همکاران'}
              {!loading && <UiIcon name="arrow-left" size={15} />}
            </button>
          </form>

          <div className="wh-portal-help">
            <span>هنوز کد همکاری ندارید؟ با فروشگاه تماس بگیرید:</span>
            <a className="button button-outline" href={`tel:${storeInfo.phone.replace(/[^\d+]/g, '')}`}>
              <UiIcon name="phone" size={15} /> {storeInfo.phone}
            </a>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="wh-portal-wrap">
      <div className="wh-portal-topbar">
        <div>
          <strong>{partner.name}</strong>
          <small>
            {partner.shopName ? `${partner.shopName} · ` : ''}
            تخفیف همکاری: {formatPersianNumber(partner.discountPercent)}٪
          </small>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button type="button" className="smart-search-reset" onClick={handleLogout}>
            خروج
          </button>
        </div>
      </div>

      <div className="wh-portal-tabs">
        <button type="button" className={tab === 'catalog' ? 'active' : ''} onClick={() => setTab('catalog')}>
          <UiIcon name="package" size={15} /> لیست قیمت اختصاصی
        </button>
        <button type="button" className={tab === 'cart' ? 'active' : ''} onClick={() => setTab('cart')}>
          <UiIcon name="shopping-cart" size={15} /> سبد سفارش ({formatPersianNumber(cart.length)})
        </button>
        <button type="button" className={tab === 'orders' ? 'active' : ''} onClick={() => setTab('orders')}>
          <UiIcon name="receipt" size={15} /> سفارش‌های من
        </button>
      </div>

      {notice && <div className="notice success" style={{ marginBottom: 12 }}>{notice}</div>}
      {error && <div className="notice danger" style={{ marginBottom: 12 }}>{error}</div>}

      {lastSubmittedOrder && (
        <div className="wh-order-success">
          <div>
            <strong>سفارش {lastSubmittedOrder.number} ثبت شد ({formatRial(lastSubmittedOrder.total)})</strong>
            <small>برای هماهنگی یا پیگیری سریع می‌توانید خلاصه سفارش را در واتساپ یا بله ارسال کنید.</small>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <a className="button button-primary" href={lastSubmittedOrder.whatsappUrl} target="_blank" rel="noreferrer">
              <UiIcon name="send" size={14} /> ارسال در واتساپ
            </a>
            <a className="button button-outline" href={lastSubmittedOrder.baleUrl} target="_blank" rel="noreferrer">
              <UiIcon name="message-square" size={14} /> باز کردن در بله
            </a>
          </div>
        </div>
      )}

      {tab === 'catalog' && (
        <div>
          <div className="wh-portal-filters">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void loadCatalog(token, q, categoryId, inStockOnly);
              }}
              placeholder="جست‌وجوی نام قطعه یا کد فنی..."
            />
            <select
              value={categoryId}
              onChange={(e) => {
                setCategoryId(e.target.value);
                void loadCatalog(token, q, e.target.value, inStockOnly);
              }}
            >
              <option value="">همه دسته‌بندی‌ها</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={inStockOnly}
                onChange={(e) => {
                  setInStockOnly(e.target.checked);
                  void loadCatalog(token, q, categoryId, e.target.checked);
                }}
              />
              فقط موجود
            </label>
            <button type="button" className="button button-primary" onClick={() => void loadCatalog(token, q, categoryId, inStockOnly)}>
              <UiIcon name="search" size={14} /> جست‌وجو
            </button>
          </div>

          {loading && <p className="muted">در حال دریافت قیمت‌های به‌روز انبار...</p>}

          <div className="wh-portal-grid">
            {items.map((item) => {
              const hasDiscount = Number(item.baseSalePrice) > Number(item.partnerPrice) && Number(item.partnerPrice) > 0;
              return (
                <article key={item.productId} className="wh-item-card">
                  <div className="wh-item-head">
                    <div>
                      <strong>{item.name}</strong>
                      <small>
                        {item.code} · {item.category.name}
                        {item.brands.length > 0 ? ` · ${item.brands.map((b) => b.name).join('، ')}` : ''}
                      </small>
                      {item.vehicles.length > 0 && (
                        <small style={{ display: 'block', marginTop: 2 }}>{item.vehicles.slice(0, 3).join('، ')}</small>
                      )}
                    </div>
                    <span className={`status-badge ${item.inStock ? 'in_stock' : 'out_of_stock'}`}>
                      {item.inStock ? `موجود (${formatPersianNumber(item.stockQty)})` : 'ناموجود'}
                    </span>
                  </div>

                  <div className="wh-item-price-row">
                    <div>
                      <span className="wh-partner-price">{Number(item.partnerPrice) > 0 ? formatRial(item.partnerPrice) : 'استعلام'}</span>
                      {hasDiscount && (
                        <small className="wh-base-price">فروش عادی: {formatRial(item.baseSalePrice)}</small>
                      )}
                    </div>
                    {item.priceSource === 'override' && <span className="smart-chip">قیمت اختصاصی شما</span>}
                  </div>

                  <button type="button" className="button button-primary" style={{ width: '100%' }} onClick={() => addToCart(item)}>
                    <UiIcon name="plus" size={15} /> افزودن به سبد سفارش
                  </button>
                </article>
              );
            })}
            {!loading && items.length === 0 && <p className="muted">قطعه‌ای با این مشخصات یافت نشد.</p>}
          </div>

          {cart.length > 0 && (
            <div className="wh-sticky-cart">
              <span>
                {formatPersianNumber(cart.length)} قلم در سبد · جمع: <strong>{formatRial(cartTotal)}</strong>
              </span>
              <button type="button" className="button button-primary" onClick={() => setTab('cart')}>
                ثبت سفارش <UiIcon name="arrow-left" size={14} />
              </button>
            </div>
          )}
        </div>
      )}

      {tab === 'cart' && (
        <form onSubmit={handleSubmitOrder} className="wh-portal-card">
          <h2 style={{ marginTop: 0 }}>سبد سفارش مستقیم همکار</h2>
          {cart.length === 0 ? (
            <p className="muted">سبد سفارش خالی است. از تب «لیست قیمت اختصاصی» کالا اضافه کنید.</p>
          ) : (
            <>
              <div style={{ display: 'grid', gap: 10, marginBottom: 14 }}>
                {cart.map((line, idx) => (
                  <div key={line.productId} className="wh-cart-row">
                    <div>
                      <strong>{line.name}</strong>
                      <small className="muted" style={{ display: 'block' }}>
                        {formatRial(line.partnerPrice)} × {formatPersianNumber(line.quantity)} = {formatRial(line.partnerPrice * line.quantity)}
                      </small>
                    </div>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <button
                        type="button"
                        className="button button-outline"
                        style={{ padding: '4px 10px' }}
                        onClick={() => setCart((prev) => prev.map((c, i) => (i === idx ? { ...c, quantity: Math.max(1, c.quantity - 1) } : c)))}
                      >
                        <UiIcon name="minus" size={13} />
                      </button>
                      <span>{formatPersianNumber(line.quantity)}</span>
                      <button
                        type="button"
                        className="button button-outline"
                        style={{ padding: '4px 10px' }}
                        onClick={() => setCart((prev) => prev.map((c, i) => (i === idx ? { ...c, quantity: c.quantity + 1 } : c)))}
                      >
                        <UiIcon name="plus" size={13} />
                      </button>
                      <button
                        type="button"
                        className="smart-search-reset"
                        onClick={() => setCart((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        <UiIcon name="trash-2" size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <label style={{ display: 'block', marginBottom: 12 }}>
                یادداشت سفارش (اختیاری — مثلاً نام خودرو، رنگ یا زمان تحویل)
                <textarea
                  rows={2}
                  value={customerNote}
                  onChange={(e) => setCustomerNote(e.target.value)}
                  style={{ width: '100%', marginTop: 6 }}
                />
              </label>

              <div className="wh-cart-summary">
                <span>جمع کل سفارش: <strong>{formatRial(cartTotal)}</strong></span>
                {cartSavings > 0 && <small style={{ color: '#15803d' }}>سود خرید همکاری شما: {formatRial(cartSavings)}</small>}
              </div>

              <button type="submit" className="button button-primary" disabled={loading} style={{ width: '100%', marginTop: 12 }}>
                {loading ? 'در حال ثبت سفارش...' : 'ارسال مستقیم سفارش به فروشگاه'}
              </button>
            </>
          )}
        </form>
      )}

      {tab === 'orders' && (
        <div className="wh-portal-card">
          <h2 style={{ marginTop: 0 }}>سفارش‌های قبلی من</h2>
          {orders.length === 0 ? (
            <p className="muted">هنوز سفارشی ثبت نکرده‌اید.</p>
          ) : (
            <div style={{ display: 'grid', gap: 10 }}>
              {orders.map((ord) => (
                <div key={ord.id} className="wh-cart-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <strong>سفارش {ord.invoiceNumber || ord.number}</strong>
                    <span className="smart-chip">
                      {ord.status === 'pending' ? 'در انتظار تأیید' : ord.status === 'invoiced' ? `فاکتور ${ord.invoiceNumber}` : ord.status}
                    </span>
                  </div>
                  <small className="muted">
                    {new Date(ord.createdAt).toLocaleDateString('fa-IR')} · {ord.items.map((i) => `${i.productName} × ${i.quantity}`).join(' ، ')}
                  </small>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <strong>{formatRial(ord.total)}</strong>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <a className="smart-example-chip" href={ord.share.whatsappUrl} target="_blank" rel="noreferrer">واتساپ</a>
                      <a className="smart-example-chip" href={ord.share.baleUrl} target="_blank" rel="noreferrer">بله</a>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
