import { formatGroupedPersian, formatPersianNumber } from '@salimvand/shared';
import { publicSiteUrl } from './public-site';

export type ThermalPaperWidth = '80mm' | '58mm';

export type ThermalInvoiceLine = {
  productName: string;
  quantity: number;
  unitPrice: string | number;
  lineTotal: string | number;
};

export type ThermalInvoicePayment = {
  amount: string | number;
  method: string;
  receivedAt?: string;
  paidAt?: string;
  checks?: Array<{ checkNumber?: string | null; bank?: string | null; dueDate?: string }>;
};

export type ThermalInvoiceData = {
  id?: string;
  number: string;
  issuedAt?: string;
  customerName?: string | null;
  customerMobile?: string | null;
  storeName?: string | null;
  storePhone?: string | null;
  storeAddress?: string | null;
  subtotal?: string | number;
  discount?: string | number;
  discountPercent?: number;
  total: string | number;
  paidAmount: string | number;
  returnedTotal?: string | number;
  issuedByName?: string | null;
  publicShortCode?: string | null;
  qrDataUrl?: string | null;
  items?: ThermalInvoiceLine[];
  payments?: ThermalInvoicePayment[];
  footerNote?: string | null;
};

export type ThermalReceiptOptions = {
  width?: ThermalPaperWidth;
  copies?: 1 | 2;
  showQr?: boolean;
  showPhone?: boolean;
  showAddress?: boolean;
  footerNote?: string;
};

export type ThermalCashboxData = {
  storeName?: string;
  from: string;
  to: string;
  openingCash: number;
  cashBalance: number;
  bankCardBalance: number;
  totalLiquidBalance: number;
  autoInflow: { cash: number; card: number; transfer: number; total: number; returnsTotal: number };
  autoOutflow: { supplierCash: number; supplierCard: number; supplierTransfer: number; supplierTotal: number };
  manual: { totalOperatingExpenses: number; totalManualIncome: number; expenseCount: number; incomeCount: number };
  pnl: { grossRevenue: number; totalCost: number; grossProfit: number; totalOperatingExpenses: number; netOperatingProfit: number };
  expensesByCategory: Array<{ category: string; amount: number; count: number }>;
  dailyClosing?: { countedCash: number; expectedCash: number; difference: number; closedByName: string } | null;
};

const METHOD_FA: Record<string, string> = {
  cash: 'نقدی',
  card: 'کارت‌خوان',
  transfer: 'انتقال بانکی',
  credit: 'اعتباری / چک',
  check: 'چک',
};

export function escapeThermalHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatThermalRial(value: string | number | bigint | null | undefined): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return '۰ ریال';
  return `${formatGroupedPersian(Math.round(num))} ریال`;
}

export function formatThermalJalaliDateTime(iso?: string): string {
  const date = iso ? new Date(iso) : new Date();
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('fa-IR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatThermalJalaliDay(isoDay: string): string {
  const date = new Date(`${isoDay}T12:00:00`);
  if (Number.isNaN(date.getTime())) return isoDay;
  return new Intl.DateTimeFormat('fa-IR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function thermalInvoiceUrl(shortCode?: string | null): string | null {
  if (!shortCode) return null;
  return `${publicSiteUrl}/i/${encodeURIComponent(shortCode)}`;
}

function paymentMethodFa(method: string): string {
  return METHOD_FA[method] ?? method;
}

/** Builds print-ready 80mm or 58mm POS thermal receipt HTML for an invoice. */
export function buildThermalInvoiceHtml(
  invoice: ThermalInvoiceData,
  options: ThermalReceiptOptions = {},
): string {
  const width: ThermalPaperWidth = options.width ?? '80mm';
  const copies: 1 | 2 = options.copies === 2 ? 2 : 1;
  const showQr = options.showQr !== false;
  const showPhone = options.showPhone !== false;
  const showAddress = options.showAddress !== false;

  const storeName = invoice.storeName?.trim() || 'فروشگاه لوازم یدکی سلیم‌وند';
  const storePhone = invoice.storePhone?.trim() || '';
  const storeAddress = invoice.storeAddress?.trim() || '';
  const footerNote =
    options.footerNote?.trim() ||
    invoice.footerNote?.trim() ||
    'از خرید شما سپاسگزاریم · کالای فروخته‌شده تا ۷ روز با فاکتور باز و پلمپ قابل تعویض است.';
  const is58 = width === '58mm';
  const fontSize = is58 ? '10px' : '11.5px';
  const titleSize = is58 ? '13px' : '15.5px';
  const totalSize = is58 ? '12px' : '13.5px';

  const totalNum = Math.max(0, Math.round(Number(invoice.total) || 0));
  const discountNum = Math.max(0, Math.round(Number(invoice.discount) || 0));
  const paidNum = Math.max(0, Math.round(Number(invoice.paidAmount) || 0));
  const returnedNum = Math.max(0, Math.round(Number(invoice.returnedTotal) || 0));
  const netPayable = Math.max(0, totalNum - returnedNum);
  const debtNum = Math.max(0, netPayable - paidNum);

  const items = invoice.items ?? [];
  const itemsHtml = items.length
    ? items
        .map((item, index) => {
          const qty = Math.max(1, Number(item.quantity) || 1);
          const unitPrice = Number(item.unitPrice) || 0;
          const lineTotal = Number(item.lineTotal) || unitPrice * qty;
          return `<tr>
            <td class="c-idx">${formatPersianNumber(index + 1)}</td>
            <td class="c-name">
              <div class="p-name">${escapeThermalHtml(item.productName)}</div>
              ${qty > 1 ? `<div class="p-unit">${formatGroupedPersian(unitPrice)} × ${formatPersianNumber(qty)}</div>` : ''}
            </td>
            <td class="c-qty">${formatPersianNumber(qty)}</td>
            <td class="c-total">${formatGroupedPersian(lineTotal)}</td>
          </tr>`;
        })
        .join('')
    : `<tr><td colspan="4" class="empty-row">اقلام در خلاصه ثبت شده‌اند</td></tr>`;

  const payments = invoice.payments ?? [];
  const paymentsHtml = payments.length
    ? `<div class="sec">
        <div class="sec-title">پرداخت‌ها</div>
        ${payments
          .map((p) => {
            const checkInfo =
              p.checks && p.checks.length
                ? ` (${p.checks
                    .map((c) => [c.bank, c.checkNumber].filter(Boolean).join(' '))
                    .filter(Boolean)
                    .join('، ')})`
                : '';
            return `<div class="kv">
              <span>${escapeThermalHtml(paymentMethodFa(p.method) + checkInfo)}</span>
              <b>${formatThermalRial(p.amount)}</b>
            </div>`;
          })
          .join('')}
      </div>`
    : '';

  const invoiceUrl = thermalInvoiceUrl(invoice.publicShortCode);
  const qrHtml =
    showQr && invoice.qrDataUrl
      ? `<div class="qr-wrap">
          <img src="${escapeThermalHtml(invoice.qrDataUrl)}" alt="QR فاکتور" />
          <div class="qr-caption">استعلام و مشاهدهٔ نسخهٔ آنلاین فاکتور</div>
        </div>`
      : showQr && invoiceUrl
        ? `<div class="qr-link" dir="ltr">${escapeThermalHtml(invoiceUrl)}</div>`
        : '';

  const singleSlip = (copyIndex: number) => `
    <div class="slip ${copyIndex === 1 ? 'page-break' : ''}">
      <div class="head">
        <div class="store-name">${escapeThermalHtml(storeName)}</div>
        ${showAddress && storeAddress ? `<div class="store-sub">${escapeThermalHtml(storeAddress)}</div>` : ''}
        ${showPhone && storePhone ? `<div class="store-sub">تلفن: ${escapeThermalHtml(formatPersianNumber(storePhone))}</div>` : ''}
        ${copies === 2 ? `<div class="copy-tag">${copyIndex === 0 ? 'نسخهٔ مشتری' : 'نسخهٔ فروشگاه'}</div>` : ''}
      </div>

      <div class="divider"></div>

      <div class="meta">
        <div class="kv"><span>شماره فاکتور:</span><b>${escapeThermalHtml(formatPersianNumber(invoice.number))}</b></div>
        <div class="kv"><span>تاریخ و ساعت:</span><b>${escapeThermalHtml(formatThermalJalaliDateTime(invoice.issuedAt))}</b></div>
        <div class="kv"><span>خریدار:</span><b>${escapeThermalHtml(invoice.customerName?.trim() || 'مشتری حضوری')}</b></div>
        ${invoice.customerMobile ? `<div class="kv"><span>موبایل:</span><b>${escapeThermalHtml(formatPersianNumber(invoice.customerMobile))}</b></div>` : ''}
        ${invoice.issuedByName ? `<div class="kv"><span>صادرکننده:</span><b>${escapeThermalHtml(invoice.issuedByName)}</b></div>` : ''}
      </div>

      <div class="divider"></div>

      <table class="items">
        <thead>
          <tr>
            <th class="c-idx">#</th>
            <th class="c-name">شرح کالا</th>
            <th class="c-qty">تعداد</th>
            <th class="c-total">مبلغ</th>
          </tr>
        </thead>
        <tbody>${itemsHtml}</tbody>
      </table>

      <div class="divider"></div>

      <div class="totals">
        ${discountNum > 0 ? `<div class="kv"><span>جمع قبل از تخفیف</span><span>${formatThermalRial(invoice.subtotal ?? totalNum + discountNum)}</span></div>` : ''}
        ${discountNum > 0 ? `<div class="kv"><span>تخفیف${invoice.discountPercent ? ` (${formatPersianNumber(invoice.discountPercent)}٪)` : ''}</span><span>−${formatThermalRial(discountNum)}</span></div>` : ''}
        ${returnedNum > 0 ? `<div class="kv"><span>مرجوعی کسرشده</span><span>−${formatThermalRial(returnedNum)}</span></div>` : ''}
        <div class="kv grand"><span>مبلغ قابل پرداخت</span><b>${formatThermalRial(netPayable)}</b></div>
        <div class="kv"><span>مبلغ پرداختی</span><b>${formatThermalRial(paidNum)}</b></div>
        ${debtNum > 0 ? `<div class="kv debt"><span>مانده بدهی</span><b>${formatThermalRial(debtNum)}</b></div>` : `<div class="kv paid-ok"><span>وضعیت</span><b>تسویه کامل ✓</b></div>`}
      </div>

      ${paymentsHtml}
      ${qrHtml}

      <div class="divider"></div>
      <div class="footer">${escapeThermalHtml(footerNote)}</div>
    </div>
  `;

  const slips = copies === 2 ? singleSlip(0) + singleSlip(1) : singleSlip(0);

  return `<!doctype html>
<html dir="rtl" lang="fa">
<head>
  <meta charset="utf-8" />
  <title>رسید حرارتی ${escapeThermalHtml(invoice.number)}</title>
  <style>
    @page { size: ${width} auto; margin: 0; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    html, body {
      margin: 0;
      padding: 0;
      background: #fff;
      color: #000;
      font-family: Vazirmatn, Tahoma, Arial, sans-serif;
      font-size: ${fontSize};
      line-height: 1.5;
    }
    .slip {
      width: ${width};
      max-width: 100%;
      margin: 0 auto;
      padding: ${is58 ? '3mm 3mm' : '4mm 4.5mm'};
      color: #000;
      background: #fff;
    }
    .page-break { page-break-after: always; break-after: page; }
    .head { text-align: center; display: grid; gap: 2px; }
    .store-name { font-size: ${titleSize}; font-weight: 900; letter-spacing: -0.2px; }
    .store-sub { font-size: ${is58 ? '9.5px' : '10.5px'}; }
    .copy-tag {
      display: inline-block;
      justify-self: center;
      margin-top: 3px;
      padding: 1px 8px;
      border: 1px dashed #000;
      font-size: 10px;
      font-weight: 700;
    }
    .divider {
      border-top: 1px dashed #000;
      margin: 6px 0;
    }
    .meta, .totals, .sec { display: grid; gap: 2.5px; }
    .kv { display: flex; justify-content: space-between; align-items: baseline; gap: 6px; }
    .kv span { color: #111; }
    .kv b { font-weight: 800; }
    table.items {
      width: 100%;
      border-collapse: collapse;
      font-size: ${is58 ? '9.5px' : '11px'};
    }
    table.items th {
      border-bottom: 1px solid #000;
      padding: 3px 2px;
      font-weight: 800;
      text-align: right;
    }
    table.items td {
      padding: 4px 2px;
      border-bottom: 1px dotted #888;
      vertical-align: top;
    }
    .c-idx { width: 18px; text-align: center; }
    .c-qty { width: 30px; text-align: center; }
    .c-total { width: ${is58 ? '58px' : '76px'}; text-align: left; white-space: nowrap; font-weight: 700; }
    .p-name { font-weight: 700; word-break: break-word; }
    .p-unit { font-size: 9.5px; color: #333; margin-top: 1px; }
    .empty-row { text-align: center; padding: 8px 0 !important; }
    .grand {
      font-size: ${totalSize};
      font-weight: 900;
      padding: 4px 0;
      border-top: 1px solid #000;
      border-bottom: 1px solid #000;
      margin: 3px 0;
    }
    .debt { font-weight: 900; border: 1px solid #000; padding: 3px 5px; margin-top: 2px; }
    .paid-ok { font-weight: 700; }
    .sec { margin-top: 6px; padding-top: 4px; border-top: 1px dotted #000; }
    .sec-title { font-weight: 800; font-size: 10.5px; margin-bottom: 2px; }
    .qr-wrap { text-align: center; margin-top: 8px; display: grid; justify-items: center; gap: 3px; }
    .qr-wrap img { width: ${is58 ? '22mm' : '26mm'}; height: ${is58 ? '22mm' : '26mm'}; object-fit: contain; }
    .qr-caption { font-size: 9.5px; font-weight: 600; }
    .qr-link { text-align: center; font-size: 9px; margin-top: 6px; word-break: break-all; }
    .footer { text-align: center; font-size: 10px; font-weight: 600; line-height: 1.6; }
    @media screen {
      body { background: #eef2f6; padding: 12px 0; }
      .slip { box-shadow: 0 4px 18px rgba(0, 0, 0, 0.12); border: 1px solid #d5dce4; }
    }
  </style>
</head>
<body>
  ${slips}
</body>
</html>`;
}

/** Plain-text receipt representation for instant copy-to-clipboard in POS counters. */
export function buildThermalInvoiceText(invoice: ThermalInvoiceData): string {
  const lines: string[] = [
    invoice.storeName?.trim() || 'فروشگاه لوازم یدکی سلیم‌وند',
    '--------------------------------',
    `شماره فاکتور: ${formatPersianNumber(invoice.number)}`,
    `تاریخ: ${formatThermalJalaliDateTime(invoice.issuedAt)}`,
    `خریدار: ${invoice.customerName?.trim() || 'مشتری حضوری'}`,
  ];
  if (invoice.customerMobile) lines.push(`موبایل: ${formatPersianNumber(invoice.customerMobile)}`);
  lines.push('--------------------------------');
  for (const item of invoice.items ?? []) {
    lines.push(
      `• ${item.productName} (${formatPersianNumber(item.quantity)} عدد) — ${formatThermalRial(item.lineTotal)}`,
    );
  }
  lines.push('--------------------------------');
  const totalNum = Number(invoice.total) || 0;
  const paidNum = Number(invoice.paidAmount) || 0;
  const debtNum = Math.max(0, totalNum - paidNum);
  lines.push(`مبلغ کل: ${formatThermalRial(totalNum)}`);
  lines.push(`پرداختی: ${formatThermalRial(paidNum)}`);
  if (debtNum > 0) lines.push(`مانده بدهی: ${formatThermalRial(debtNum)}`);
  lines.push('از خرید شما سپاسگزاریم.');
  return lines.join('\n');
}

/** Builds an 80mm thermal Z-report for daily cashbox closing. */
export function buildThermalCashboxReportHtml(
  data: ThermalCashboxData,
  width: ThermalPaperWidth = '80mm',
): string {
  const closing = data.dailyClosing;
  return `<!doctype html>
<html dir="rtl" lang="fa">
<head>
  <meta charset="utf-8" />
  <title>گزارش صندوق ${escapeThermalHtml(data.from)}</title>
  <style>
    @page { size: ${width} auto; margin: 0; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 4mm;
      width: ${width};
      font-family: Vazirmatn, Tahoma, sans-serif;
      font-size: 11.5px;
      color: #000;
      line-height: 1.55;
    }
    .center { text-align: center; }
    h1 { margin: 0; font-size: 15px; font-weight: 900; }
    .sub { font-size: 10.5px; font-weight: 700; margin-top: 2px; }
    .divider { border-top: 1px dashed #000; margin: 7px 0; }
    .kv { display: flex; justify-content: space-between; gap: 6px; padding: 1.5px 0; }
    .strong { font-weight: 900; font-size: 12.5px; }
    .box { border: 1px solid #000; padding: 5px 6px; margin-top: 5px; display: grid; gap: 2px; }
  </style>
</head>
<body>
  <div class="center">
    <h1>${escapeThermalHtml(data.storeName || 'فروشگاه سلیم‌وند')}</h1>
    <div class="sub">گزارش صندوق و هزینه‌های جاری (Z-Report)</div>
    <div class="sub">بازه: ${escapeThermalHtml(formatThermalJalaliDay(data.from))} تا ${escapeThermalHtml(formatThermalJalaliDay(data.to))}</div>
  </div>
  <div class="divider"></div>
  <div class="kv"><span>موجودی اول دوره</span><b>${formatThermalRial(data.openingCash)}</b></div>
  <div class="kv"><span>فروش نقدی</span><b>${formatThermalRial(data.autoInflow.cash)}</b></div>
  <div class="kv"><span>فروش کارت‌خوان</span><b>${formatThermalRial(data.autoInflow.card)}</b></div>
  <div class="kv"><span>فروش انتقال بانکی</span><b>${formatThermalRial(data.autoInflow.transfer)}</b></div>
  <div class="kv"><span>پرداخت به تأمین‌کننده (نقد)</span><b>${formatThermalRial(data.autoOutflow.supplierCash)}</b></div>
  <div class="kv"><span>جمع هزینه‌های جاری (${formatPersianNumber(data.manual.expenseCount)} مورد)</span><b>${formatThermalRial(data.manual.totalOperatingExpenses)}</b></div>
  <div class="kv"><span>واریز دستی به صندوق</span><b>${formatThermalRial(data.manual.totalManualIncome)}</b></div>
  <div class="divider"></div>
  <div class="box">
    <div class="kv strong"><span>مانده نقدی صندوق</span><b>${formatThermalRial(data.cashBalance)}</b></div>
    <div class="kv"><span>مانده کارت‌خوان و بانک</span><b>${formatThermalRial(data.bankCardBalance)}</b></div>
    <div class="kv"><span>جمع نقد و بانک</span><b>${formatThermalRial(data.totalLiquidBalance)}</b></div>
  </div>
  <div class="divider"></div>
  <div class="kv"><span>سود ناخالص</span><b>${formatThermalRial(data.pnl.grossProfit)}</b></div>
  <div class="kv"><span>هزینه‌های جاری</span><b>${formatThermalRial(data.pnl.totalOperatingExpenses)}</b></div>
  <div class="kv strong"><span>سود خالص عملیاتی</span><b>${formatThermalRial(data.pnl.netOperatingProfit)}</b></div>
  ${
    data.expensesByCategory.length
      ? `<div class="divider"></div>
         <div><b>ریز هزینه‌های جاری:</b></div>
         ${data.expensesByCategory
           .map(
             (row) =>
               `<div class="kv"><span>${escapeThermalHtml(row.category)} (${formatPersianNumber(row.count)})</span><b>${formatThermalRial(row.amount)}</b></div>`,
           )
           .join('')}`
      : ''
  }
  ${
    closing
      ? `<div class="divider"></div>
         <div class="box">
           <div class="kv"><span>شمارش صندوق (${escapeThermalHtml(closing.closedByName)})</span><b>${formatThermalRial(closing.countedCash)}</b></div>
           <div class="kv strong"><span>مغایرت صندوق</span><b>${formatThermalRial(closing.difference)}</b></div>
         </div>`
      : ''
  }
</body>
</html>`;
}

/** Opens a clean print window with the generated thermal HTML. */
export function printThermalHtml(html: string, widthMm: 80 | 58 = 80): { ok: boolean; error?: string } {
  const win = window.open('', '_blank', `width=${widthMm === 58 ? 360 : 440},height=720`);
  if (!win) {
    return {
      ok: false,
      error: 'مرورگر پنجرهٔ چاپ را مسدود کرد؛ لطفاً اجازهٔ پاپ‌آپ بدهید.',
    };
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  window.setTimeout(() => {
    try {
      win.print();
    } catch {
      // User may have closed the print tab early.
    }
  }, 220);
  return { ok: true };
}
