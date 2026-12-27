import { useEffect, useRef, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import '../products-workspace.css';
import './reports-workspace.css';
import { api } from '../lib/api';
import { formatGroupedPersian, formatPersianNumber } from '@salimvand/shared';
import { JalaliDateInput } from '../components/JalaliDateInput';
import { PwBadge, PwButton, PwIcon, PwKpiCard, PwSegmented } from '../components/products-ui';
import {
  capitalPresetRange,
  formatDeltaPercent,
  formatJalaliDay,
  formatRial,
  formatSignedNumber,
  formatSignedRial,
  isIsoDay,
  type CapitalCompare,
  type CapitalDay,
  type CapitalPreset,
  type CapitalSeries,
} from '../lib/capital-history';

type MetricKey = 'saleValue' | 'totalQuantity' | 'productCount' | 'itemCount';

const METRICS: Record<
  MetricKey,
  { label: string; chartValue: (day: CapitalDay) => number; display: (day: CapitalDay) => string }
> = {
  saleValue: {
    label: 'ارزش فروش',
    chartValue: (day) => Number(day.saleValue) / 1e9,
    display: (day) => formatRial(day.saleValue),
  },
  totalQuantity: {
    label: 'تعداد قطعات',
    chartValue: (day) => day.totalQuantity,
    display: (day) => `${formatPersianNumber(day.totalQuantity)} قطعه`,
  },
  productCount: {
    label: 'تعداد محصولات',
    chartValue: (day) => day.productCount,
    display: (day) => `${formatPersianNumber(day.productCount)} محصول`,
  },
  itemCount: {
    label: 'تعداد اقلام',
    chartValue: (day) => day.itemCount,
    display: (day) => `${formatPersianNumber(day.itemCount)} قلم`,
  },
};

const PRESETS: Array<{ value: CapitalPreset | 'custom'; label: string }> = [
  { value: 'thisMonth', label: 'ماه جاری' },
  { value: 'lastMonth', label: 'ماه گذشته' },
  { value: 'thisYear', label: 'سال جاری' },
  { value: 'lastYear', label: 'سال گذشته' },
  { value: 'last30', label: '۳۰ روز اخیر' },
  { value: 'custom', label: 'بازهٔ دلخواه' },
];

export function CapitalHistoryPage() {
  const initial = capitalPresetRange('thisMonth');
  const [preset, setPreset] = useState<CapitalPreset | 'custom'>('thisMonth');
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [compareFrom, setCompareFrom] = useState(initial.from);
  const [compareTo, setCompareTo] = useState(initial.to);
  const [metric, setMetric] = useState<MetricKey>('saleValue');
  const [series, setSeries] = useState<CapitalSeries | null>(null);
  const [compare, setCompare] = useState<CapitalCompare | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadedRef = useRef(false);

  const load = async (
    rangeFrom = from,
    rangeTo = to,
    cmpFrom = compareFrom,
    cmpTo = compareTo,
  ) => {
    if (![rangeFrom, rangeTo, cmpFrom, cmpTo].every(isIsoDay)) {
      setError('تاریخ‌ها را کامل و معتبر وارد کنید.');
      return;
    }
    if (rangeFrom > rangeTo || cmpFrom > cmpTo) {
      setError('بازهٔ تاریخ نامعتبر است؛ تاریخ شروع باید پیش از پایان باشد.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const query = `from=${rangeFrom}&to=${rangeTo}`;
      const compareQuery = `from=${cmpFrom}&to=${cmpTo}&limit=25`;
      const [seriesBody, compareBody] = await Promise.all([
        api<{ data: CapitalSeries }>(`/capital-history/series?${query}`),
        api<{ data: CapitalCompare }>(`/capital-history/compare?${compareQuery}`),
      ]);
      setSeries(seriesBody.data);
      setCompare(compareBody.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'دریافت روند سرمایه ناموفق بود.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (loadedRef.current) return;
    loadedRef.current = true;
    void load(initial.from, initial.to, initial.from, initial.to);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applyPreset = (next: CapitalPreset | 'custom') => {
    setPreset(next);
    if (next === 'custom') return;
    const range = capitalPresetRange(next);
    setFrom(range.from);
    setTo(range.to);
    setCompareFrom(range.from);
    setCompareTo(range.to);
    void load(range.from, range.to, range.from, range.to);
  };

  const deltaPositive = compare ? Number(compare.deltaValue) >= 0 : true;
  const metricConfig = METRICS[metric];
  const chartData = (series?.days ?? []).map((day) => ({
    label: formatJalaliDay(day.date, 'short'),
    value: metricConfig.chartValue(day),
    display: metricConfig.display(day),
  }));
  const countRows: Array<{ label: string; start: number; end: number }> = compare
    ? [
        { label: 'محصولات', start: compare.start.productCount, end: compare.end.productCount },
        { label: 'اقلام انبار', start: compare.start.itemCount, end: compare.end.itemCount },
        { label: 'قطعات (تعداد کل)', start: compare.start.totalQuantity, end: compare.end.totalQuantity },
        { label: 'کم‌موجود', start: compare.start.lowStockCount, end: compare.end.lowStockCount },
        { label: 'ناموجود', start: compare.start.outOfStockCount, end: compare.end.outOfStockCount },
      ]
    : [];

  return (
    <section className="reports-workspace">
      <div className="rw-toolbar">
        <div className="rw-filter-row">
          <PwSegmented
            value={preset}
            onChange={applyPreset}
            ariaLabel="بازهٔ آماده"
            options={PRESETS}
          />
        </div>
        <div className="rw-filter-row">
          <div className="rw-date-pair" aria-label="بازهٔ نمودار روزانه">
            <label className="rw-date-field">
              <span>از تاریخ (نمودار)</span>
              <JalaliDateInput
                value={from}
                onChange={(val) => {
                  setFrom(val);
                  setPreset('custom');
                }}
                aria-label="از تاریخ نمودار (شمسی)"
              />
            </label>
            <label className="rw-date-field">
              <span>تا تاریخ (نمودار)</span>
              <JalaliDateInput
                value={to}
                onChange={(val) => {
                  setTo(val);
                  setPreset('custom');
                }}
                aria-label="تا تاریخ نمودار (شمسی)"
              />
            </label>
          </div>
          <div className="rw-date-pair" aria-label="دو تاریخ مقایسه">
            <label className="rw-date-field">
              <span>مقایسه از</span>
              <JalaliDateInput
                value={compareFrom}
                onChange={(val) => {
                  setCompareFrom(val);
                  setPreset('custom');
                }}
                aria-label="تاریخ شروع مقایسه (شمسی)"
              />
            </label>
            <label className="rw-date-field">
              <span>مقایسه تا</span>
              <JalaliDateInput
                value={compareTo}
                onChange={(val) => {
                  setCompareTo(val);
                  setPreset('custom');
                }}
                aria-label="تاریخ پایان مقایسه (شمسی)"
              />
            </label>
          </div>
          <PwButton
            variant="primary"
            onClick={() => void load()}
            disabled={loading}
          >
            {loading ? 'در حال دریافت…' : 'نمایش'}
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

      <div className="pw-kpis">
        <PwKpiCard
          icon="cash"
          tone="brand"
          label="ارزش فروش در تاریخ شروع"
          value={compare ? formatRial(compare.start.saleValue) : '—'}
          hint={compare ? formatJalaliDay(compare.start.date) : '—'}
        />
        <PwKpiCard
          icon="trend-up"
          tone="ok"
          label="ارزش فروش در تاریخ پایان"
          value={compare ? formatRial(compare.end.saleValue) : '—'}
          hint={compare ? formatJalaliDay(compare.end.date) : '—'}
        />
        <PwKpiCard
          icon="layers"
          tone={deltaPositive ? 'ok' : 'danger'}
          label="تغییر ارزش فروش"
          value={
            compare ? (
              <span className={deltaPositive ? 'rw-num-ok' : 'rw-num-danger'}>
                {formatSignedRial(compare.deltaValue)}
              </span>
            ) : (
              '—'
            )
          }
          hint="تفکیک اثرها در ادامه آمده است"
        />
        <PwKpiCard
          icon="award"
          tone={deltaPositive ? 'ok' : 'danger'}
          label="درصد تغییر"
          value={compare ? formatDeltaPercent(compare.deltaPercent) : '—'}
          hint="نسبت به تاریخ شروع مقایسه"
        />
      </div>

      <div className="rw-grid-2">
        <article className="pw-panel">
          <div className="pw-panel-head">
            <div className="pw-panel-head-title">
              <span className="pw-panel-icon">
                <PwIcon name="trend-up" size={17} />
              </span>
              <div className="pw-panel-head-text">
                <h3>روند روزانهٔ {metricConfig.label}</h3>
              </div>
            </div>
            <PwSegmented
              value={metric}
              onChange={setMetric}
              ariaLabel="شاخص نمودار"
              size="sm"
              options={(Object.keys(METRICS) as MetricKey[]).map((key) => ({
                value: key,
                label: METRICS[key].label,
              }))}
            />
          </div>
          <div className="pw-panel-body">
            {chartData.length ? (
              <div style={{ width: '100%', height: 300 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                    <defs>
                      <linearGradient id="capitalFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#1d6fb8" stopOpacity={0.35} />
                        <stop offset="100%" stopColor="#1d6fb8" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
                    <YAxis
                      tick={{ fontSize: 11 }}
                      width={72}
                      tickFormatter={(value: number) => formatGroupedPersian(Math.round(value))}
                    />
                    <Tooltip
                      formatter={(_value, _name, item) =>
                        (item?.payload as { display?: string } | undefined)?.display ?? ''
                      }
                    />
                    <Area
                      type="monotone"
                      dataKey="value"
                      stroke="#1d6fb8"
                      strokeWidth={2}
                      fill="url(#capitalFill)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <p className="rw-empty">{loading ? 'در حال دریافت…' : 'داده‌ای در این بازه وجود ندارد.'}</p>
            )}
            {metric === 'saleValue' && chartData.length > 0 && (
              <p className="rw-empty">محور عمودی به میلیارد ریال است.</p>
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
                <h3>تغییر از کجا آمد؟</h3>
              </div>
            </div>
            <PwBadge tone="brand">تفکیک اثر تعداد و قیمت</PwBadge>
          </div>
          <div className="pw-panel-body">
            {compare ? (
              <>
                <div className="pw-table-wrap">
                  <table className="pw-table">
                    <thead>
                      <tr>
                        <th>شاخص</th>
                        <th>ابتدا</th>
                        <th>انتها</th>
                        <th>تغییر</th>
                      </tr>
                    </thead>
                    <tbody>
                      {countRows.map((row) => (
                        <tr key={row.label}>
                          <td>{row.label}</td>
                          <td>{formatPersianNumber(row.start)}</td>
                          <td>{formatPersianNumber(row.end)}</td>
                          <td>{formatSignedNumber(row.end - row.start)}</td>
                        </tr>
                      ))}
                      <tr>
                        <td>ارزش فروش (ریال)</td>
                        <td>{formatRial(compare.start.saleValue)}</td>
                        <td>{formatRial(compare.end.saleValue)}</td>
                        <td>{formatSignedRial(compare.deltaValue)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <p>
                  اثر تغییر تعداد (خرید، فروش و انبارگردانی):{' '}
                  <b>{formatSignedRial(compare.quantityEffect)}</b>
                </p>
                <p>
                  اثر تغییر قیمت فروش: <b>{formatSignedRial(compare.priceEffect)}</b>
                </p>
                <p>
                  اثر مشترک تعداد و قیمت: <b>{formatSignedRial(compare.interactionEffect)}</b>
                </p>
                <p className="rw-empty">
                  جمع سه اثر دقیقاً برابر تغییر کل ارزش فروش است؛ کالاهای جدید در اثر تعداد
                  شمرده می‌شوند.
                </p>
              </>
            ) : (
              <p className="rw-empty">{loading ? 'در حال دریافت…' : 'داده‌ای برای مقایسه نیست.'}</p>
            )}
          </div>
        </article>
      </div>

      <article className="pw-panel">
        <div className="pw-panel-head">
          <div className="pw-panel-head-title">
            <span className="pw-panel-icon">
              <PwIcon name="package" size={17} />
            </span>
            <div className="pw-panel-head-text">
              <h3>بیشترین نوسان کالا در بازهٔ مقایسه</h3>
            </div>
          </div>
          <PwBadge tone="neutral">۲۵ قلم اول بر اساس قدر مطلق تغییر ارزش</PwBadge>
        </div>
        <div className="pw-panel-body pw-panel-body--flush">
          {compare?.movers.length ? (
            <div className="pw-table-wrap">
              <table className="pw-table">
                <thead>
                  <tr>
                    <th>کالا</th>
                    <th>تعداد ابتدا ← انتها</th>
                    <th>قیمت فروش ابتدا ← انتها (ریال)</th>
                    <th>ارزش ابتدا ← انتها (ریال)</th>
                    <th>تغییر ارزش</th>
                    <th>اثر تعداد</th>
                    <th>اثر قیمت</th>
                  </tr>
                </thead>
                <tbody>
                  {compare.movers.map((row) => {
                    const positive = Number(row.deltaValue) >= 0;
                    return (
                      <tr key={row.itemId}>
                        <td>
                          <b>{row.productName}</b>
                          <small>
                            {' '}
                            · {row.productCode}
                            {row.brandName ? ` · ${row.brandName}` : ''} · {row.barcode}
                          </small>
                        </td>
                        <td>
                          {formatPersianNumber(row.quantityFrom)} ← {formatPersianNumber(row.quantityTo)}
                        </td>
                        <td>
                          {formatRial(row.salePriceFrom)} ← {formatRial(row.salePriceTo)}
                        </td>
                        <td>
                          {formatRial(row.valueFrom)} ← {formatRial(row.valueTo)}
                        </td>
                        <td className={positive ? 'rw-num-ok' : 'rw-num-danger'}>
                          {formatSignedRial(row.deltaValue)}
                        </td>
                        <td>{formatSignedRial(row.quantityEffect)}</td>
                        <td>{formatSignedRial(row.priceEffect)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="rw-empty">
              {loading ? 'در حال دریافت…' : 'در این بازه تغییر ارزشی برای هیچ کالایی ثبت نشده است.'}
            </p>
          )}
        </div>
      </article>

      <article className="pw-panel">
        <div className="pw-panel-head">
          <div className="pw-panel-head-title">
            <span className="pw-panel-icon">
              <PwIcon name="file-text" size={17} />
            </span>
            <div className="pw-panel-head-text">
              <h3>روزبه‌روز سرمایه</h3>
            </div>
          </div>
          <PwBadge tone="neutral">
            {series ? `${formatPersianNumber(series.days.length)} روز` : '—'}
          </PwBadge>
        </div>
        <div className="pw-panel-body pw-panel-body--flush">
          {series?.days.length ? (
            <div className="pw-table-wrap" style={{ maxHeight: 420, overflowY: 'auto' }}>
              <table className="pw-table">
                <thead>
                  <tr>
                    <th>تاریخ</th>
                    <th>ارزش فروش (ریال)</th>
                    <th>قطعات</th>
                    <th>محصول</th>
                    <th>قلم انبار</th>
                    <th>کم‌موجود</th>
                    <th>ناموجود</th>
                  </tr>
                </thead>
                <tbody>
                  {[...series.days].reverse().map((day) => (
                    <tr key={day.date}>
                      <td>{formatJalaliDay(day.date)}</td>
                      <td>{formatRial(day.saleValue)}</td>
                      <td>{formatPersianNumber(day.totalQuantity)}</td>
                      <td>{formatPersianNumber(day.productCount)}</td>
                      <td>{formatPersianNumber(day.itemCount)}</td>
                      <td>{formatPersianNumber(day.lowStockCount)}</td>
                      <td>{formatPersianNumber(day.outOfStockCount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="rw-empty">{loading ? 'در حال دریافت…' : 'داده‌ای در این بازه وجود ندارد.'}</p>
          )}
        </div>
      </article>

      <article className="pw-panel">
        <div className="pw-panel-body">
          <p>
            <b>مبنای محاسبه:</b> ارزش هر روز در پایان همان روز (به وقت تهران) از دفتر تراکنش‌های
            موجودی و تاریخچهٔ تغییر قیمت فروش بازسازی می‌شود؛ بنابراین مقایسهٔ ابتدای ماه، انتهای
            ماه، ابتدای سال و مانند آن روی عدد واقعی همان تاریخ انجام می‌شود، نه قیمت امروز.
          </p>
          <p className="rw-empty">
            فقط اقلام فعالِ محصولات حذف‌نشده شمرده می‌شوند و قلم از نخستین فعالیت ثبت‌شده‌اش (اولین
            ورود/خروج یا تغییر قیمت) به بعد در شمارش می‌آید. تاریخچهٔ ارزش خرید ثبت نمی‌شود، پس
            ارزش خرید تاریخی در دسترس نیست؛ ارزش این صفحه «ارزش فروش موجودی» است.
          </p>
        </div>
      </article>
    </section>
  );
}
