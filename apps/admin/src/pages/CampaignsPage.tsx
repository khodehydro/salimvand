import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Icon } from '@salimvand/ui';
import { api } from '../lib/api';
import { formatRial } from '@salimvand/shared';
import './new-pages-workspace.css';

type ProductOption = { id: string; name: string; code: string };
type VehicleMake = { id: string; name: string; models: Array<{ id: string; name: string }> };
type FlashCampaign = {
  id: string;
  title: string;
  slug: string;
  description: string | null;
  startsAt: string;
  endsAt: string;
  discountPercent: number;
  isActive: boolean;
  status: 'active' | 'scheduled' | 'expired' | 'inactive';
  remainingSeconds: number;
  items: Array<{
    id: string;
    productId: string;
    productName: string;
    productCode: string;
    discountPercent: number;
    originalPriceRial: string;
    finalPriceRial: string;
  }>;
};
type SmsCampaignRow = {
  id: string;
  title: string;
  segmentType: string;
  message: string;
  recipientCount: number;
  sentCount: number;
  failedCount: number;
  status: string;
  createdAt: string;
};
type AudienceSample = { id: string; name: string; mobile: string; debtRial?: string; vehicleLabel?: string };

const SEGMENT_LABELS: Record<string, string> = {
  all: 'همه مشتریان فعال',
  vehicle: 'مشتریان یک خودروی خاص',
  debtors: 'بدهکاران دفتر دکی (نسیه)',
  wholesale: 'تعمیرکاران و همکاران',
  inactive: 'مشتریان بدون خرید اخیر',
  category_buyers: 'خریداران یک دسته‌بندی خاص',
};

function formatCountdownFa(seconds: number): string {
  if (seconds <= 0) return 'پایان‌یافته';
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d.toLocaleString('fa-IR')} روز و ${h.toLocaleString('fa-IR')} ساعت`;
  return `${h.toLocaleString('fa-IR')} ساعت و ${m.toLocaleString('fa-IR')} دقیقه`;
}

export function CampaignsPage() {
  const [tab, setTab] = useState<'flash-sales' | 'sms'>('flash-sales');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // Shared pickers
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [makes, setMakes] = useState<VehicleMake[]>([]);

  // Flash sales state
  const [flashList, setFlashList] = useState<FlashCampaign[]>([]);
  const [flashForm, setFlashForm] = useState({
    title: '',
    description: '',
    discountPercent: 20,
    durationHours: 48,
    notifyTelegram: true,
    notifyBale: true,
  });
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [loadingDeadstock, setLoadingDeadstock] = useState(false);

  // SMS state
  const [smsHistory, setSmsHistory] = useState<SmsCampaignRow[]>([]);
  const [smsForm, setSmsForm] = useState({
    title: '',
    segmentType: 'vehicle' as 'all' | 'vehicle' | 'debtors' | 'wholesale' | 'inactive' | 'category_buyers',
    vehicleModelId: '',
    inactiveDays: 90,
    message: '{name} عزیز، موجودی لنت و فیلتر روغن متناسب با خودروی شما در {store} تکمیل شد. برای سفارش با ما تماس بگیرید.',
  });
  const [audiencePreview, setAudiencePreview] = useState<{ count: number; sample: AudienceSample[]; previews?: Array<{ name: string; mobile: string; text: string }> } | null>(null);
  const [sendingSms, setSendingSms] = useState(false);

  const loadFlashSales = useCallback(async () => {
    try {
      const res = await api<{ data: FlashCampaign[] }>('/campaigns/flash-sales');
      setFlashList(res.data ?? []);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  const loadSmsHistory = useCallback(async () => {
    try {
      const res = await api<{ data: SmsCampaignRow[] }>('/campaigns/sms');
      setSmsHistory(res.data ?? []);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    void loadFlashSales();
    void loadSmsHistory();
    void api<{ data: ProductOption[] }>('/products?pageSize=100').then((r) => setProducts(r.data ?? [])).catch(() => undefined);
    void api<{ data: VehicleMake[] }>('/reference/vehicles').then((r) => setMakes(r.data ?? [])).catch(() => undefined);
  }, [loadFlashSales, loadSmsHistory]);

  const allVehicleModels = useMemo(
    () => makes.flatMap((mk) => mk.models.map((m) => ({ id: m.id, label: `${mk.name} ${m.name}` }))),
    [makes],
  );

  const filteredProducts = useMemo(
    () => products.filter((p) => !productSearch.trim() || `${p.name} ${p.code}`.includes(productSearch.trim())).slice(0, 30),
    [products, productSearch],
  );

  const handleAddDeadstockToFlash = async () => {
    setError('');
    setNotice('');
    setLoadingDeadstock(true);
    try {
      const res = await api<{ data: { items: Array<{ productId: string; productName: string }> } }>(
        '/ai-copilot/analytics/deadstock?minDays=45&limit=15',
      );
      const ids = (res.data.items ?? []).map((i) => i.productId);
      setSelectedProductIds((prev) => [...new Set([...prev, ...ids])]);
      setNotice(`${ids.length.toLocaleString('fa-IR')} محصول از فهرست انبار خوابیده به حراج اضافه شد.`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoadingDeadstock(false);
    }
  };

  const handleCreateFlashSale = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setNotice('');
    try {
      await api('/campaigns/flash-sales', {
        method: 'POST',
        body: JSON.stringify({
          ...flashForm,
          productIds: selectedProductIds,
        }),
      });
      setNotice('کمپین حراج زمان‌دار با موفقیت فعال شد و همین حالا روی سایت نمایش داده می‌شود.');
      setFlashForm({ title: '', description: '', discountPercent: 20, durationHours: 48, notifyTelegram: true, notifyBale: true });
      setSelectedProductIds([]);
      void loadFlashSales();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleToggleFlash = async (camp: FlashCampaign) => {
    setError('');
    setNotice('');
    try {
      await api(`/campaigns/flash-sales/${camp.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !camp.isActive }),
      });
      setNotice(!camp.isActive ? `کمپین «${camp.title}» فعال شد.` : `کمپین «${camp.title}» متوقف شد.`);
      void loadFlashSales();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleExtendFlash = async (camp: FlashCampaign) => {
    setError('');
    try {
      await api(`/campaigns/flash-sales/${camp.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ extendHours: 24 }),
      });
      setNotice('زمان کمپین ۲۴ ساعت تمدید شد.');
      void loadFlashSales();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handlePreviewSms = async () => {
    setError('');
    setNotice('');
    try {
      const res = await api<{
        data: { recipientCount: number; sample: AudienceSample[]; previewMessages?: Array<{ name: string; mobile: string; text: string }> };
      }>('/campaigns/sms/send', {
        method: 'POST',
        body: JSON.stringify({ ...smsForm, dryRun: true }),
      });
      setAudiencePreview({
        count: res.data.recipientCount,
        sample: res.data.sample,
        previews: res.data.previewMessages,
      });
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleSendSms = async () => {
    if (!smsForm.message.trim()) return;
    setError('');
    setNotice('');
    setSendingSms(true);
    try {
      const res = await api<{ data: { recipientCount: number; sentCount: number; failedCount: number; message?: string } }>(
        '/campaigns/sms/send',
        {
          method: 'POST',
          body: JSON.stringify({ ...smsForm, dryRun: false }),
        },
      );
      setNotice(
        res.data.message ||
          `کمپین پیامکی ثبت و اجرا شد: ${res.data.sentCount.toLocaleString('fa-IR')} ارسال موفق از ${res.data.recipientCount.toLocaleString('fa-IR')} مخاطب.`,
      );
      setAudiencePreview(null);
      void loadSmsHistory();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSendingSms(false);
    }
  };

  return (
    <section className="cashbox-workspace np-page page-stack">
      <section className="panel">
        <div className="panel-header">
          <div>
            <span className="eyebrow">کمپین‌های پیامکی هدفمند و فروش خودکار</span>
            <h1>استودیو حراج زمان‌دار (Flash Sale) و پیامک هدفمند</h1>
          </div>
          <div className="row-actions">
            <button
              type="button"
              className={tab === 'flash-sales' ? 'primary' : 'outline'}
              onClick={() => { setTab('flash-sales'); setNotice(''); setError(''); }}
            >
              <Icon name="zap" size={15} /> حراج زمان‌دار روی سایت (Flash Sale)
            </button>
            <button
              type="button"
              className={tab === 'sms' ? 'primary' : 'outline'}
              onClick={() => { setTab('sms'); setNotice(''); setError(''); }}
            >
              <Icon name="message-square" size={15} /> پیامک هدفمند به مشتریان خودروی خاص
            </button>
          </div>
        </div>
        {notice && <div className="notice success">{notice}</div>}
        {error && <div className="notice danger">{error}</div>}
      </section>

      {/* TAB 1: FLASH SALES */}
      {tab === 'flash-sales' && (
        <div className="page-stack">
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.3fr)', gap: 16 }}>
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h3>ایجاد کمپین حراج زمان‌دار جدید</h3>
                  <p className="muted">بلافاصله با بج «٪ تخفیف» و شمارش معکوس روی کارت محصولات سایت نمایش داده می‌شود.</p>
                </div>
              </div>
              <form onSubmit={handleCreateFlashSale} className="form-grid">
                <label className="span-2">
                  عنوان کمپین حراج
                  <input
                    required
                    value={flashForm.title}
                    onChange={(e) => setFlashForm({ ...flashForm, title: e.target.value })}
                    placeholder="مثلاً حراج ۴۸ ساعته لنت و فیلتر پژو ۲۰۶"
                  />
                </label>
                <label className="span-2">
                  توضیح کوتاه روی بنر سایت
                  <input
                    value={flashForm.description}
                    onChange={(e) => setFlashForm({ ...flashForm, description: e.target.value })}
                    placeholder="تخفیف ویژه تا پایان موجودی انبار"
                  />
                </label>
                <label>
                  درصد تخفیف پیش‌فرض (%)
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={flashForm.discountPercent}
                    onChange={(e) => setFlashForm({ ...flashForm, discountPercent: Number(e.target.value) || 10 })}
                  />
                </label>
                <label>
                  مدت زمان حراج (ساعت)
                  <input
                    type="number"
                    min={1}
                    max={720}
                    value={flashForm.durationHours}
                    onChange={(e) => setFlashForm({ ...flashForm, durationHours: Number(e.target.value) || 24 })}
                  />
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <input
                    type="checkbox"
                    checked={flashForm.notifyTelegram}
                    onChange={(e) => setFlashForm({ ...flashForm, notifyTelegram: e.target.checked })}
                  />
                  اطلاع‌رسانی خودکار در تلگرام
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <input
                    type="checkbox"
                    checked={flashForm.notifyBale}
                    onChange={(e) => setFlashForm({ ...flashForm, notifyBale: e.target.checked })}
                  />
                  اطلاع‌رسانی خودکار در بله
                </label>

                <div className="span-2" style={{ borderTop: '1px solid var(--border)', paddingTop: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                    <strong>انتخاب محصولات حراج ({selectedProductIds.length.toLocaleString('fa-IR')} انتخاب‌شده)</strong>
                    <button type="button" className="outline" disabled={loadingDeadstock} onClick={() => void handleAddDeadstockToFlash()}>
                      <Icon name="sparkles" size={14} /> انتخاب خودکار انبار خوابیده
                    </button>
                  </div>
                  <input
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    placeholder="جست‌وجوی محصول برای افزودن به حراج..."
                    style={{ width: '100%', marginBottom: 8 }}
                  />
                  <div style={{ maxHeight: 180, overflowY: 'auto', display: 'grid', gap: 4 }}>
                    {filteredProducts.map((p) => {
                      const checked = selectedProductIds.includes(p.id);
                      return (
                        <label key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setSelectedProductIds((prev) => (e.target.checked ? [...prev, p.id] : prev.filter((id) => id !== p.id)))
                            }
                          />
                          <span>{p.name}</span>
                          <small className="muted" dir="ltr">({p.code})</small>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="span-2">
                  <button type="submit" className="primary" disabled={!selectedProductIds.length}>
                    <Icon name="zap" size={15} /> فعال‌سازی حراج زمان‌دار
                  </button>
                </div>
              </form>
            </section>

            <section className="panel">
              <div className="panel-header">
                <div>
                  <h3>کمپین‌های حراج ({flashList.length.toLocaleString('fa-IR')})</h3>
                  <p className="muted">مدیریت وضعیت فعال/متوقف، تمدید زمان و مشاهده قیمت پس از تخفیف</p>
                </div>
              </div>
              <div style={{ display: 'grid', gap: 10 }}>
                {flashList.map((c) => (
                  <article key={c.id} style={{ border: '1px solid var(--border)', borderRadius: 12, padding: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <div>
                        <strong>{c.title}</strong>
                        <small className="muted" style={{ display: 'block' }}>
                          تخفیف پایه {c.discountPercent}٪ · {c.items.length.toLocaleString('fa-IR')} محصول ·{' '}
                          {c.status === 'active' ? `باقی‌مانده: ${formatCountdownFa(c.remainingSeconds)}` : c.status === 'expired' ? 'منقضی‌شده' : c.status === 'scheduled' ? 'زمان‌بندی‌شده' : 'متوقف'}
                        </small>
                      </div>
                      <div className="row-actions">
                        <span className="badge">{c.status === 'active' ? 'فعال روی سایت' : c.status}</span>
                        <button type="button" className="row-action" onClick={() => void handleToggleFlash(c)}>
                          {c.isActive ? 'توقف' : 'فعال‌سازی'}
                        </button>
                        <button type="button" className="row-action" onClick={() => void handleExtendFlash(c)}>
                          +۲۴ ساعت
                        </button>
                      </div>
                    </div>
                    <div style={{ marginTop: 8, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {c.items.map((it) => (
                        <span key={it.id} className="badge">
                          {it.productName} ({it.discountPercent}٪ ← {formatRial(it.finalPriceRial)})
                        </span>
                      ))}
                    </div>
                  </article>
                ))}
                {flashList.length === 0 && <p className="muted">هنوز کمپین حراج ثبت نشده است.</p>}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* TAB 2: TARGETED SMS CAMPAIGNS */}
      {tab === 'sms' && (
        <div className="page-stack">
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.2fr) minmax(0, 1fr)', gap: 16 }}>
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h3>ارسال پیامک هدفمند بر اساس خودرو یا گروه مشتریان</h3>
                  <p className="muted">
                    از متغیرهای <code dir="ltr">{'{name}'}</code> و <code dir="ltr">{'{store}'}</code> برای شخصی‌سازی استفاده کنید.
                  </p>
                </div>
              </div>
              <div className="form-grid">
                <label className="span-2">
                  عنوان کمپین
                  <input
                    value={smsForm.title}
                    onChange={(e) => setSmsForm({ ...smsForm, title: e.target.value })}
                    placeholder="مثلاً موجود شدن لنت تیپ ۵ برای مالکان پژو ۲۰۶"
                  />
                </label>
                <label className="span-2">
                  گروه هدف (مخاطبان)
                  <select
                    value={smsForm.segmentType}
                    onChange={(e) => {
                      setSmsForm({ ...smsForm, segmentType: e.target.value as typeof smsForm.segmentType });
                      setAudiencePreview(null);
                    }}
                  >
                    {Object.entries(SEGMENT_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>{label}</option>
                    ))}
                  </select>
                </label>

                {smsForm.segmentType === 'vehicle' && (
                  <label className="span-2">
                    انتخاب خودروی مشتریان
                    <select
                      value={smsForm.vehicleModelId}
                      onChange={(e) => {
                        setSmsForm({ ...smsForm, vehicleModelId: e.target.value });
                        setAudiencePreview(null);
                      }}
                    >
                      <option value="">همه خودروهای ثبت‌شده در پرونده مشتریان</option>
                      {allVehicleModels.map((m) => (
                        <option key={m.id} value={m.id}>{m.label}</option>
                      ))}
                    </select>
                  </label>
                )}

                {smsForm.segmentType === 'inactive' && (
                  <label className="span-2">
                    حداقل روزهای بدون خرید
                    <input
                      type="number"
                      min={7}
                      max={720}
                      value={smsForm.inactiveDays}
                      onChange={(e) => setSmsForm({ ...smsForm, inactiveDays: Number(e.target.value) || 90 })}
                    />
                  </label>
                )}

                <label className="span-2">
                  متن پیامک ({smsForm.message.length.toLocaleString('fa-IR')} کاراکتر)
                  <textarea
                    rows={4}
                    value={smsForm.message}
                    onChange={(e) => setSmsForm({ ...smsForm, message: e.target.value })}
                  />
                </label>

                <div className="span-2 row-actions" style={{ flexWrap: 'wrap' }}>
                  <button type="button" className="outline" onClick={() => void handlePreviewSms()}>
                    <Icon name="users" size={15} /> پیش‌نمایش مخاطبان و متن
                  </button>
                  <button type="button" className="primary" disabled={sendingSms} onClick={() => void handleSendSms()}>
                    <Icon name="send" size={15} /> {sendingSms ? 'در حال ارسال...' : 'ارسال کمپین پیامکی'}
                  </button>
                </div>
              </div>
            </section>

            <section className="panel">
              <div className="panel-header">
                <div>
                  <h3>پیش‌نمایش مخاطبان و تاریخچه ارسال</h3>
                </div>
              </div>
              {audiencePreview && (
                <div style={{ padding: 12, borderRadius: 10, border: '1px solid #ea580c', marginBottom: 14 }}>
                  <strong>تعداد مخاطبان هدف: {audiencePreview.count.toLocaleString('fa-IR')} نفر</strong>
                  {audiencePreview.previews && audiencePreview.previews.length > 0 && (
                    <div style={{ marginTop: 8, display: 'grid', gap: 6 }}>
                      {audiencePreview.previews.map((p, i) => (
                        <div key={i} style={{ fontSize: 12, background: 'var(--bg)', padding: 8, borderRadius: 8 }}>
                          <b>{p.name}</b> ({p.mobile}): {p.text}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>کمپین</th>
                      <th>گروه هدف</th>
                      <th>موفق / کل</th>
                      <th>تاریخ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {smsHistory.map((c) => (
                      <tr key={c.id}>
                        <td>
                          <strong>{c.title}</strong>
                          <small className="muted" style={{ display: 'block' }}>{c.message.slice(0, 65)}...</small>
                        </td>
                        <td>{SEGMENT_LABELS[c.segmentType] ?? c.segmentType}</td>
                        <td>{c.sentCount.toLocaleString('fa-IR')} / {c.recipientCount.toLocaleString('fa-IR')}</td>
                        <td>{new Date(c.createdAt).toLocaleDateString('fa-IR')}</td>
                      </tr>
                    ))}
                    {smsHistory.length === 0 && (
                      <tr><td colSpan={4} className="muted">هنوز کمپین پیامکی ثبت نشده است.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </div>
      )}
    </section>
  );
}
