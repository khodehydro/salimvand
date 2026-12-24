import {
  formatGroupedPersian,
  formatPersianNumber,
  normalizeDigits,
} from '@salimvand/shared';
import {
  money,
  netInvoiceAmount,
  persianNumber,
  paymentTotal as sumPayments,
  type PaymentRow,
} from '../../lib/invoice-math';
import { publicSiteUrl } from '../../lib/public-site';
import { FaNumberInput } from '../../components/FaNumberInput';
import { JalaliDateInput } from '../../components/JalaliDateInput';
import { PwButton, PwIcon, type PwIconName, type PwTone } from '../../components/products-ui';

export type Invoice = {
  id: string;
  number: string;
  customerName?: string | null;
  customerMobile?: string | null;
  customer?: { name?: string | null; mobile?: string | null } | null;
  storeAddress?: string | null;
  storePhone?: string | null;
  customerAddress?: string | null;
  subtotal: string;
  discount: string;
  discountPercent?: number;
  total: string;
  /** Sum of every return's refundAmount (serialized BigInt). */
  returnedTotal?: string;
  /** total - returnedTotal: what the customer effectively owes. */
  netTotal?: string;
  paidAmount: string;
  paymentStatus: string;
  status: string;
  issuedAt: string;
  /** Staff member who issued the invoice (summary rows carry their name). */
  issuedBy?: { name: string } | null;
  /** Archive rows are paginated summaries — line data only arrives with the
   * detail view (fetchInvoiceDetail). */
  items?: InvoiceItemRow[];
  /** Line count on summary rows; avoids loading every line of every invoice. */
  itemCount?: number;
  returns?: ReturnRow[];
  payments?: Array<{ amount: string; method: string; receivedAt?: string; paidAt?: string }>;
};

export type StockOption = {
  id: string;
  barcode: string;
  quantity: number;
  salePrice: string;
  location?: { code: string; name: string } | null;
  product: { name: string; code: string };
  /** brandId is nullable in the DB — legacy items can exist without a brand. */
  brand: { name: string } | null;
};

export type CustomerOption = {
  id: string;
  name: string;
  mobile: string;
  address?: string | null;
  debt?: string | number;
  invoiceCount?: number;
};

export type InvoiceItemRow = {
  id: string;
  productName: string;
  quantity: number;
  returnedQuantity?: number;
  unitPrice: string;
  lineTotal: string;
  inventoryItem?: { brand: { name: string } | null } | null;
};

export type ReturnRow = {
  id: string;
  invoiceItemId: string;
  quantity: number;
  refundAmount: string;
  reason: string;
  restock: boolean;
  createdAt: string;
};

export type DraftLine = {
  item: StockOption;
  quantity: number;
  lineDiscount: number;
  /** Editable unit price — starts at the stock option's sale price. */
  price: number;
};

export type CreatedInvoice = {
  id: string;
  number: string;
  publicToken: string;
  publicShortCode: string;
  total: number;
  paid: number;
  itemCount: number;
  qrDataUrl?: string;
  customerName?: string;
  customerMobile?: string;
  smsQueued?: boolean;
};

export function isValidIranMobile(raw?: string | null): boolean {
  return /^09\d{9}$/.test(normalizeIranMobileInput(raw ?? ''));
}

export function resolveRegisteredInvoiceMobile(
  invoice: Pick<Invoice, 'customerMobile' | 'customer'>,
): string {
  const direct = normalizeIranMobileInput(invoice.customerMobile ?? '');
  if (/^09\d{9}$/.test(direct)) return direct;
  const linked = normalizeIranMobileInput(invoice.customer?.mobile ?? '');
  if (/^09\d{9}$/.test(linked)) return linked;
  return '';
}

export type CheckDraft = {
  checkNumber: string;
  bank: string;
  branch: string;
  dueDate: string;
  amount: string;
};

export type NoticeTone = 'info' | 'ok' | 'warn' | 'danger';
export type PaymentStatusFilter = 'all' | 'unpaid' | 'partial' | 'paid';
export type InvoiceTab = 'issue' | 'list';

export const emptyCheckDraft = (): CheckDraft => ({
  checkNumber: '',
  bank: '',
  branch: '',
  dueDate: '',
  amount: '',
});

export const PAYMENT_METHODS: ReadonlyArray<{
  value: string;
  label: string;
  icon: PwIconName;
}> = [
  { value: 'cash', label: 'نقدی', icon: 'cash' },
  { value: 'card', label: 'کارت‌خوان', icon: 'credit-card' },
  { value: 'transfer', label: 'واریز بانکی', icon: 'bank' },
  { value: 'credit', label: 'نسیه / چک', icon: 'receipt' },
];

export const STATUS_LABELS: Record<string, string> = {
  paid: 'پرداخت کامل',
  partial: 'پرداخت بخشی',
  unpaid: 'پرداخت‌نشده',
  issued: 'صادرشده',
  voided: 'باطل‌شده',
};

export const shortInvoiceLink = (code: string) => `${publicSiteUrl}/i/${code}`;

export const invoiceNetAmount = (invoice: Invoice) =>
  netInvoiceAmount(invoice.total, invoice.netTotal);

export const invoiceReturnedTotal = (invoice: Invoice) => Number(invoice.returnedTotal ?? 0);

export const invoiceRemainingDebt = (invoice: Invoice) =>
  invoice.status === 'voided'
    ? 0
    : Math.max(0, invoiceNetAmount(invoice) - Number(invoice.paidAmount || 0));

export function paymentStatusTone(invoice: Invoice): PwTone {
  if (invoice.status === 'voided') return 'danger';
  if (invoice.paymentStatus === 'paid') return 'ok';
  if (invoice.paymentStatus === 'partial') return 'warn';
  return 'danger';
}

export function normalizeIranMobileInput(raw: string): string {
  return normalizeDigits(String(raw ?? ''))
    .replace(/\D/g, '')
    .slice(0, 11);
}

export function jalaliDateTime(iso: string): { date: string; time: string } {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return { date: '—', time: '' };
  return {
    date: date.toLocaleDateString('fa-IR'),
    time: date.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }),
  };
}

export function escapeHtml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export type InvoiceArchiveStats = {
  totalCount: number;
  activeCount: number;
  voidedCount: number;
  todayCount: number;
  paidCount: number;
  partialCount: number;
  unpaidCount: number;
  netSales: number;
  totalPaid: number;
  totalDebt: number;
};

export function computeArchiveStats(rows: Invoice[]): InvoiceArchiveStats {
  const todayStr = new Date().toDateString();
  let activeCount = 0;
  let voidedCount = 0;
  let todayCount = 0;
  let paidCount = 0;
  let partialCount = 0;
  let unpaidCount = 0;
  let netSales = 0;
  let totalPaid = 0;
  let totalDebt = 0;

  for (const invoice of rows) {
    const issuedDate = new Date(invoice.issuedAt);
    if (!Number.isNaN(issuedDate.getTime()) && issuedDate.toDateString() === todayStr) {
      todayCount += 1;
    }
    if (invoice.status === 'voided') {
      voidedCount += 1;
      continue;
    }
    activeCount += 1;
    const net = invoiceNetAmount(invoice);
    const paid = Number(invoice.paidAmount || 0);
    const debt = Math.max(0, net - paid);
    netSales += net;
    totalPaid += paid;
    totalDebt += debt;
    if (invoice.paymentStatus === 'paid' || debt === 0) paidCount += 1;
    else if (invoice.paymentStatus === 'partial' || paid > 0) partialCount += 1;
    else unpaidCount += 1;
  }

  return {
    totalCount: rows.length,
    activeCount,
    voidedCount,
    todayCount,
    paidCount,
    partialCount,
    unpaidCount,
    netSales,
    totalPaid,
    totalDebt,
  };
}

export function formatRialCompact(value: string | number): string {
  return `${formatGroupedPersian(Math.round(Number(value) || 0))} ریال`;
}

/** Unified multi-method payment & multi-check editor used in both the Issue
 *  Invoice panel and the Quick Debt Payment modal — zero duplicated JSX. */
export function InvoicePaymentBox({
  payments,
  onPaymentsChange,
  checksDraft,
  onChecksDraftChange,
  totalDue,
  showSettleRemaining = true,
}: {
  payments: PaymentRow[];
  onPaymentsChange: (updater: (current: PaymentRow[]) => PaymentRow[]) => void;
  checksDraft: CheckDraft[];
  onChecksDraftChange: (updater: (current: CheckDraft[]) => CheckDraft[]) => void;
  totalDue: number;
  showSettleRemaining?: boolean;
}) {
  const paidNow = sumPayments(payments);
  const remainingToFill = Math.max(0, totalDue - paidNow);
  const hasCredit = payments.some((entry) => entry.method === 'credit');

  const toggleMethod = (methodValue: string, currentlyOn: boolean) => {
    onPaymentsChange((current) =>
      currentlyOn
        ? current.filter((entry) => entry.method !== methodValue)
        : [...current, { method: methodValue, amount: '' }],
    );
  };

  const fillRemaining = () => {
    onPaymentsChange((current) => {
      if (!current.length) {
        return [{ method: 'cash', amount: String(remainingToFill) }];
      }
      const first = current[0];
      const existing = Math.max(0, Math.round(Number(first.amount) || 0));
      return [
        { ...first, amount: String(existing + remainingToFill) },
        ...current.slice(1),
      ];
    });
  };

  return (
    <div className="inv-pay-box">
      <div className="inv-pay-box-head">
        <b>روش‌های دریافت وجه</b>
        {totalDue > 0 && remainingToFill > 0 && showSettleRemaining && (
          <PwButton variant="accent" size="xs" icon="check" onClick={fillRemaining}>
            تسویه باقی‌مانده
          </PwButton>
        )}
      </div>

      {PAYMENT_METHODS.map((method) => {
        const row = payments.find((entry) => entry.method === method.value);
        const on = Boolean(row);
        return (
          <div className="inv-pay-method-row" key={method.value}>
            <button
              type="button"
              className={`inv-pay-toggle ${on ? 'is-on' : ''}`.trim()}
              aria-pressed={on}
              aria-label={method.label}
              onClick={() => toggleMethod(method.value, on)}
            >
              <span className="inv-pay-check" aria-hidden="true">
                <PwIcon name="check" size={12} />
              </span>
              <span className="inv-pay-label">
                <PwIcon name={method.icon} size={14} />
                <span>{method.label}</span>
              </span>
            </button>
            <span aria-hidden="true" />
            <FaNumberInput
              className="inv-money-input"
              aria-label={`مبلغ ${method.label}`}
              placeholder="۰"
              disabled={!on}
              value={row?.amount ?? ''}
              onChange={(plain) =>
                onPaymentsChange((current) =>
                  current.map((entry) =>
                    entry.method === method.value ? { ...entry, amount: plain } : entry,
                  ),
                )
              }
            />
          </div>
        );
      })}

      {hasCredit && (
        <div className="inv-checks-panel">
          <div className="inv-checks-head">
            <div className="inv-checks-head-main">
              <PwIcon name="bank" size={17} />
              <div>
                <b>جزئیات چک‌ها</b>
                <small>
                  {checksDraft.length > 1
                    ? `${persianNumber(checksDraft.length)} فقره چک ثبت شده`
                    : 'اطلاعات چک را وارد کنید'}
                </small>
              </div>
            </div>
            <PwButton
              variant="secondary"
              size="xs"
              icon="plus"
              onClick={() =>
                onChecksDraftChange((all) => [...all, emptyCheckDraft()])
              }
            >
              افزودن چک
            </PwButton>
          </div>

          {checksDraft.map((check, index) => (
            <div className="inv-check-card" key={index}>
              <div className="inv-check-card-head">
                <strong>چک {persianNumber(index + 1)}</strong>
                {checksDraft.length > 1 && (
                  <PwButton
                    variant="danger-ghost"
                    size="xs"
                    icon="trash"
                    onClick={() =>
                      onChecksDraftChange((all) => all.filter((_, i) => i !== index))
                    }
                  >
                    حذف
                  </PwButton>
                )}
              </div>
              <div className="inv-check-grid">
                <label className="inv-field">
                  <span>شماره چک</span>
                  <input
                    className="inv-input-sm"
                    placeholder="مثلاً ۱۲۳۴۵۶۷۸۹"
                    value={check.checkNumber}
                    onChange={(event) =>
                      onChecksDraftChange((all) =>
                        all.map((item, i) =>
                          i === index ? { ...item, checkNumber: event.target.value } : item,
                        ),
                      )
                    }
                  />
                </label>
                <label className="inv-field">
                  <span>بانک</span>
                  <input
                    className="inv-input-sm"
                    placeholder="مثلاً ملی، ملت…"
                    value={check.bank}
                    onChange={(event) =>
                      onChecksDraftChange((all) =>
                        all.map((item, i) =>
                          i === index ? { ...item, bank: event.target.value } : item,
                        ),
                      )
                    }
                  />
                </label>
                <label className="inv-field">
                  <span>شعبه</span>
                  <input
                    className="inv-input-sm"
                    placeholder="نام یا کد شعبه"
                    value={check.branch}
                    onChange={(event) =>
                      onChecksDraftChange((all) =>
                        all.map((item, i) =>
                          i === index ? { ...item, branch: event.target.value } : item,
                        ),
                      )
                    }
                  />
                </label>
                <label className="inv-field">
                  <span>تاریخ سررسید</span>
                  <JalaliDateInput
                    value={check.dueDate}
                    onChange={(value) =>
                      onChecksDraftChange((all) =>
                        all.map((item, i) => (i === index ? { ...item, dueDate: value } : item)),
                      )
                    }
                  />
                </label>
                <label className="inv-field is-span-2">
                  <span>مبلغ چک (ریال)</span>
                  <FaNumberInput
                    className="inv-money-input"
                    placeholder="مبلغ را وارد کنید"
                    value={check.amount}
                    onChange={(plain) =>
                      onChecksDraftChange((all) =>
                        all.map((item, i) => (i === index ? { ...item, amount: plain } : item)),
                      )
                    }
                  />
                </label>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="inv-pay-footer">
        <span>جمع دریافتی</span>
        <b>{money(paidNow)}</b>
      </div>
    </div>
  );
}

export function formatCustomerMobileFa(mobile?: string | null): string {
  if (!mobile) return '';
  const ascii = normalizeIranMobileInput(mobile);
  if (ascii.length === 11 && ascii.startsWith('09')) {
    return formatPersianNumber(`${ascii.slice(0, 4)} ${ascii.slice(4, 7)} ${ascii.slice(7)}`);
  }
  return formatPersianNumber(ascii);
}
