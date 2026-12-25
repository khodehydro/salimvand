import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Icon } from '@salimvand/ui';
import { formatRial, toAsciiDigits } from '@salimvand/shared';
import { api } from '../lib/api';
import './new-pages-workspace.css';

type AccountingTab = 'ledger' | 'checks' | 'pnl' | 'daki';

type LedgerRow = {
  partyType: 'customer' | 'supplier';
  partyId: string;
  name: string;
  mobile: string;
  address: string | null;
  totalBilled: string;
  totalPaid: string;
  balance: string;
  status: 'debtor' | 'creditor' | 'settled';
  creditLimit: string;
  availableCredit: string | null;
  overCreditLimit: boolean;
  isWholesalePartner: boolean;
  partnerDiscountPercent: number;
  invoiceCount: number;
  overdueInstallmentCount: number;
};

type LedgerResponse = {
  summary: {
    totalCustomerDebtors: string;
    debtorCustomersCount: number;
    totalSupplierCreditors: string;
    creditorSuppliersCount: number;
    netReceivableMinusPayable: string;
    overCreditLimitCount: number;
  };
  rows: LedgerRow[];
};

type PartyStatementData = {
  party: { type: 'customer' | 'supplier'; id: string; name: string; mobile: string; creditLimit?: string };
  summary: { totalDebitRial?: string; totalCreditRial?: string; totalBilledRial?: string; totalPaidRial?: string; balanceRial: string };
  events: Array<{ date: string; type: string; title: string; debitRial: string; creditRial: string; runningBalanceRial: string }>;
};

type CheckRow = {
  id: string;
  source: 'received' | 'issued';
  direction: 'received' | 'issued';
  checkNumber: string | null;
  bank: string | null;
  amount: string;
  dueDate: string;
  status: 'pending' | 'cleared' | 'bounced' | 'cancelled';
  isOverdue: boolean;
  isToday: boolean;
  daysUntilDue: number;
  partyName: string;
  partyMobile: string | null;
  invoiceNumber: string;
};

type ChecksResponse = {
  summary: {
    pendingReceivedCount: number;
    pendingReceivedAmount: string;
    pendingIssuedCount: number;
    pendingIssuedAmount: string;
    overdueCount: number;
    overdueAmount: string;
    dueNext7DaysCount: number;
    dueNext7DaysAmount: string;
  };
  rows: CheckRow[];
};

type PnlBucket = {
  key: string;
  label: string;
  qtySold: number;
  revenueRial: string;
  cogsRial: string;
  grossProfitRial: string;
  marginPercent: number;
};

type PnlResponse = {
  period: { from: string | null; to: string | null; invoiceCount: number; returnCount: number };
  summary: {
    grossSalesRial: string;
    discountRial: string;
    returnsRial: string;
    netSalesRial: string;
    cogsRial: string;
    grossProfitRial: string;
    grossMarginPercent: number;
    otherIncomeRial: string;
    operatingExpensesRial: string;
    netProfitRial: string;
    netMarginPercent: number;
  };
  expensesByCategory: Array<{ category: string; amountRial: string }>;
  byCategory: PnlBucket[];
  byBrand: PnlBucket[];
  bySupplier: PnlBucket[];
  bySeller: PnlBucket[];
};

type DakiResponse = {
  summary: {
    totalDakiDebtRial: string;
    customersWithDebtCount: number;
    overCreditLimitCount: number;
    activePlansCount: number;
    overdueInstallmentsCount: number;
    overdueInstallmentsRial: string;
    upcoming7DaysCount: number;
    upcoming7DaysRial: string;
  };
  customers: Array<{
    customerId: string;
    name: string;
    mobile: string;
    creditLimit: string;
    currentDebt: string;
    availableCredit: string | null;
    overCreditLimit: boolean;
    isWholesalePartner: boolean;
    partnerDiscountPercent: number;
    activePlansCount: number;
    overdueInstallmentsCount: number;
  }>;
  plans: Array<{
    id: string;
    title: string;
    totalAmount: string;
    downPayment: string;
    installmentCount: number;
    status: string;
    paidTotal: string;
    remainingTotal: string;
    overdueCount: number;
    customer: { id: string; name: string; mobile: string };
    installments: Array<{
      id: string;
      sequence: number;
      amount: string;
      paidAmount: string;
      dueDate: string;
      status: string;
    }>;
  }>;
};

export function AccountingPage() {
  const [tab, setTab] = useState<AccountingTab>('ledger');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // --- People Ledger ---
  const [ledger, setLedger] = useState<LedgerResponse | null>(null);
  const [partyFilter, setPartyFilter] = useState<'all' | 'debtor' | 'creditor' | 'overlimit'>('all');
  const [partyQuery, setPartyQuery] = useState('');
  const [selectedStatement, setSelectedStatement] = useState<PartyStatementData | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'cash' | 'card' | 'transfer' | 'credit'>('cash');
  const [payNotes, setPayNotes] = useState('');

  // --- Checks ---
  const [checks, setChecks] = useState<ChecksResponse | null>(null);
  const [checkDir, setCheckDir] = useState<'all' | 'received' | 'issued'>('all');
  const [checkHorizon, setCheckHorizon] = useState<'all' | 'overdue' | 'today' | 'next7days'>('all');
  const [remindSmsToo, setRemindSmsToo] = useState(true);
  const [remindingChecks, setRemindingChecks] = useState(false);

  // --- Net P&L ---
  const [pnl, setPnl] = useState<PnlResponse | null>(null);
  const [pnlFrom, setPnlFrom] = useState('');
  const [pnlTo, setPnlTo] = useState('');
  const [pnlBreakdown, setPnlBreakdown] = useState<'category' | 'brand' | 'supplier' | 'seller'>('category');

  // --- Daki & Installments ---
  const [daki, setDaki] = useState<DakiResponse | null>(null);
  const [creditModal, setCreditModal] = useState<{ customerId: string; name: string; creditLimit: string; partnerDiscountPercent: number; isWholesalePartner: boolean } | null>(null);
  const [newPlan, setNewPlan] = useState({
    customerId: '',
    title: '',
    totalAmount: '',
    downPayment: '0',
    installmentCount: 3,
    intervalDays: 30,
    firstDueDate: '',
    notes: '',
  });
  const [statementPreview, setStatementPreview] = useState<{
    customerId: string;
    customerName: string;
    message: string;
    whatsappUrl: string;
    baleUrl: string;
  } | null>(null);
  const [statementChannels, setStatementChannels] = useState<Array<'sms' | 'bale' | 'telegram'>>(['sms']);

  const loadLedger = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({ filter: partyFilter, ...(partyQuery.trim() ? { q: partyQuery.trim() } : {}) });
      const res = await api<{ data: LedgerResponse }>(`/accounting/ledger?${qs.toString()}`);
      setLedger(res.data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [partyFilter, partyQuery]);

  const loadChecks = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({ direction: checkDir, horizon: checkHorizon });
      const res = await api<{ data: ChecksResponse }>(`/accounting/checks?${qs.toString()}`);
      setChecks(res.data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [checkDir, checkHorizon]);

  const loadPnl = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (pnlFrom) qs.set('from', pnlFrom);
      if (pnlTo) qs.set('to', pnlTo);
      const res = await api<{ data: PnlResponse }>(`/accounting/pnl?${qs.toString()}`);
      setPnl(res.data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [pnlFrom, pnlTo]);

  const loadDaki = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api<{ data: DakiResponse }>('/accounting/daki');
      setDaki(res.data);
      if (res.data.customers.length > 0 && !newPlan.customerId) {
        setNewPlan((cur) => ({ ...cur, customerId: res.data.customers[0].customerId }));
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [newPlan.customerId]);

  useEffect(() => {
    if (tab === 'ledger') void loadLedger();
    else if (tab === 'checks') void loadChecks();
    else if (tab === 'pnl') void loadPnl();
    else if (tab === 'daki') void loadDaki();
  }, [tab, loadLedger, loadChecks, loadPnl, loadDaki]);

  const openStatement = async (partyType: 'customer' | 'supplier', partyId: string) => {
    setError('');
    try {
      const res = await api<{ data: PartyStatementData }>(`/accounting/ledger/${partyType}/${partyId}`);
      setSelectedStatement(res.data);
      setPayAmount('');
      setPayNotes('');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleRecordPayment = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedStatement || selectedStatement.party.type !== 'customer') return;
    setError('');
    setNotice('');
    try {
      await api('/accounting/ledger/payment', {
        method: 'POST',
        body: JSON.stringify({
          customerId: selectedStatement.party.id,
          amount: toAsciiDigits(payAmount).replace(/\D/g, ''),
          method: payMethod,
          notes: payNotes.trim() || undefined,
        }),
      });
      setNotice(`دریافت وجه به مبلغ ${formatRial(payAmount)} در دفتر معین ${selectedStatement.party.name} ثبت شد.`);
      await openStatement('customer', selectedStatement.party.id);
      void loadLedger();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleCheckStatusChange = async (source: 'received' | 'issued', checkId: string, status: 'cleared' | 'bounced' | 'pending' | 'cancelled') => {
    setError('');
    setNotice('');
    try {
      await api(`/accounting/checks/${source}/${checkId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setNotice('وضعیت چک به‌روزرسانی شد.');
      void loadChecks();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleSendCheckReminders = async (check?: CheckRow) => {
    setError('');
    setNotice('');
    setRemindingChecks(true);
    try {
      const res = await api<{ data: { matchedChecks: number; message: string; deliveries: Array<{ target: string; results: Array<{ channel: string; sent: boolean; error?: string }> }> } }>(
        check ? '/accounting/checks/remind' : '/accounting/checks/auto-remind',
        {
          method: 'POST',
          body: JSON.stringify(
            check
              ? { source: check.source, checkId: check.id, sendToTelegram: true, sendToSms: true }
              : { horizonDays: 3, sendToSms: remindSmsToo },
          ),
        },
      );
      const summaryStr = res.data.deliveries
        .flatMap((d) => d.results.map((r) => `${r.channel}: ${r.sent ? 'ارسال شد' : r.error || 'پیکربندی نشده'}`))
        .join(' · ');
      setNotice(`${res.data.message}${summaryStr ? ` (${summaryStr})` : ''}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setRemindingChecks(false);
    }
  };

  const handleSaveCreditLimit = async (event: FormEvent) => {
    event.preventDefault();
    if (!creditModal) return;
    setError('');
    setNotice('');
    try {
      await api(`/accounting/customers/${creditModal.customerId}/credit`, {
        method: 'PUT',
        body: JSON.stringify({
          creditLimit: toAsciiDigits(creditModal.creditLimit).replace(/\D/g, '') || '0',
          isWholesalePartner: creditModal.isWholesalePartner,
          partnerDiscountPercent: creditModal.partnerDiscountPercent,
        }),
      });
      setNotice(`سقف اعتبار برای ${creditModal.name} ذخیره شد.`);
      setCreditModal(null);
      void loadDaki();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleCreateInstallmentPlan = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setNotice('');
    try {
      await api('/accounting/installments', {
        method: 'POST',
        body: JSON.stringify({
          customerId: newPlan.customerId,
          title: newPlan.title.trim() || undefined,
          totalAmount: toAsciiDigits(newPlan.totalAmount).replace(/\D/g, ''),
          downPayment: toAsciiDigits(newPlan.downPayment).replace(/\D/g, '') || '0',
          installmentCount: newPlan.installmentCount,
          intervalDays: newPlan.intervalDays,
          firstDueDate: newPlan.firstDueDate || undefined,
          notes: newPlan.notes.trim() || undefined,
        }),
      });
      setNotice('طرح اقساط جدید با سررسید خودکار ثبت شد.');
      setNewPlan((p) => ({ ...p, title: '', totalAmount: '', downPayment: '0', notes: '' }));
      void loadDaki();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handlePayInstallment = async (installmentId: string) => {
    setError('');
    setNotice('');
    try {
      await api(`/accounting/installments/${installmentId}/pay`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setNotice('پرداخت قسط با موفقیت ثبت شد.');
      void loadDaki();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const openStatementSend = async (customerId: string, customerName: string) => {
    setError('');
    try {
      const res = await api<{ data: { message: string; whatsappUrl: string; baleUrl: string } }>(
        `/accounting/customers/${customerId}/statement-send`,
        {
          method: 'POST',
          body: JSON.stringify({ dryRun: true }),
        },
      );
      setStatementPreview({ customerId, customerName, ...res.data });
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleDispatchStatement = async () => {
    if (!statementPreview) return;
    setError('');
    setNotice('');
    try {
      const res = await api<{ data: { deliveries: Array<{ channel: string; sent: boolean; error?: string }> } }>(
        `/accounting/customers/${statementPreview.customerId}/statement-send`,
        {
          method: 'POST',
          body: JSON.stringify({ channels: statementChannels, dryRun: false }),
        },
      );
      const detail = res.data.deliveries.map((d) => `${d.channel}: ${d.sent ? 'ارسال شد' : d.error}`).join(' · ');
      setNotice(`ارسال صورتحساب به ${statementPreview.customerName}: ${detail}`);
      setStatementPreview(null);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const activePnlBuckets =
    pnlBreakdown === 'category'
      ? pnl?.byCategory ?? []
      : pnlBreakdown === 'brand'
        ? pnl?.byBrand ?? []
        : pnlBreakdown === 'supplier'
          ? pnl?.bySupplier ?? []
          : pnl?.bySeller ?? [];

  return (
    <div className="cashbox-workspace np-page page-stack">
      <section className="panel">
        <div className="panel-header">
          <div>
            <span className="eyebrow">حسابداری و خزانه‌داری پیشرفته</span>
            <h2>دفتر معین، چک‌ها، سود و زیان خالص و دفتر دَکی و اقساط</h2>
            <p className="muted">
              مدیریت یکپارچه مطالبات و بدهی‌ها، یادآور خودکار سررسید چک در تلگرام و پیامک، سود خالص تفکیکی و اقساط با سقف اعتبار
            </p>
          </div>
          <div className="row-actions" style={{ flexWrap: 'wrap' }}>
            {(
              [
                { id: 'ledger', label: 'دفتر معین اشخاص', icon: 'book-open' },
                { id: 'checks', label: 'دفتر چک‌ها و یادآور', icon: 'landmark' },
                { id: 'pnl', label: 'سود و زیان خالص', icon: 'trending-up' },
                { id: 'daki', label: 'اقساط و دفتر دَکی', icon: 'calendar' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                className={tab === item.id ? 'primary' : 'outline'}
                onClick={() => { setTab(item.id); setNotice(''); setError(''); }}
              >
                <Icon name={item.icon} size={15} /> {item.label}
              </button>
            ))}
          </div>
        </div>
        {notice && <div className="notice success">{notice}</div>}
        {error && <div className="notice danger">{error}</div>}
      </section>

      {/* TAB 1: PEOPLE LEDGER */}
      {tab === 'ledger' && (
        <div className="page-stack">
          {ledger && (
            <div className="kpi-grid">
              <div className="kpi-card">
                <small>مجموع مطالبات از مشتریان (بدهکاران)</small>
                <strong>{formatRial(ledger.summary.totalCustomerDebtors)}</strong>
                <span>{ledger.summary.debtorCustomersCount.toLocaleString('fa-IR')} مشتری دارای مانده بدهی</span>
              </div>
              <div className="kpi-card">
                <small>مجموع بدهی به تأمین‌کنندگان (بستانکاران)</small>
                <strong>{formatRial(ledger.summary.totalSupplierCreditors)}</strong>
                <span>{ledger.summary.creditorSuppliersCount.toLocaleString('fa-IR')} تأمین‌کننده دارای طلب</span>
              </div>
              <div className="kpi-card">
                <small>تراز خالص مطالبات منهای بدهی</small>
                <strong>{formatRial(ledger.summary.netReceivableMinusPayable)}</strong>
                <span>وضعیت خالص دفتر معین</span>
              </div>
              <div className="kpi-card">
                <small>هشدار عبور از سقف اعتبار</small>
                <strong>{ledger.summary.overCreditLimitCount.toLocaleString('fa-IR')} مشتری</strong>
                <span>بیش از سقف اعتبار تعریف‌شده</span>
              </div>
            </div>
          )}

          <section className="panel">
            <div className="panel-header">
              <div className="row-actions" style={{ flexWrap: 'wrap' }}>
                {(
                  [
                    { id: 'all', label: 'همه اشخاص' },
                    { id: 'debtor', label: 'مشتریان بدهکار' },
                    { id: 'creditor', label: 'تأمین‌کنندگان بستانکار' },
                    { id: 'overlimit', label: 'عبور از سقف اعتبار' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className={partyFilter === f.id ? 'primary' : 'outline'}
                    onClick={() => setPartyFilter(f.id)}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <div className="row-actions">
                <input
                  value={partyQuery}
                  onChange={(e) => setPartyQuery(e.target.value)}
                  placeholder="جست‌وجوی نام یا موبایل..."
                />
                <button type="button" className="outline" onClick={() => void loadLedger()}>
                  <Icon name="search" size={14} /> جست‌وجو
                </button>
              </div>
            </div>

            {selectedStatement && (
              <div style={{ padding: 14, borderRadius: 12, border: '1px solid #ea580c', background: 'var(--bg, #f8fafc)', marginBottom: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <div>
                    <h3 style={{ margin: 0 }}>دفتر معین تفصیلی: {selectedStatement.party.name}</h3>
                    <small className="muted">
                      {selectedStatement.party.mobile} · مانده حساب: <strong>{formatRial(selectedStatement.summary.balanceRial)}</strong>
                    </small>
                  </div>
                  <div className="row-actions">
                    {selectedStatement.party.type === 'customer' && (
                      <button
                        type="button"
                        className="outline"
                        onClick={() => void openStatementSend(selectedStatement.party.id, selectedStatement.party.name)}
                      >
                        <Icon name="send" size={14} /> ارسال صورتحساب و یادآوری بدهی
                      </button>
                    )}
                    <button type="button" className="outline" onClick={() => setSelectedStatement(null)}>
                      بستن
                    </button>
                  </div>
                </div>

                {selectedStatement.party.type === 'customer' && (
                  <form onSubmit={handleRecordPayment} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '12px 0', alignItems: 'center' }}>
                    <input
                      required
                      value={payAmount}
                      onChange={(e) => setPayAmount(e.target.value)}
                      placeholder="مبلغ دریافت وجه (ریال)"
                      style={{ width: 170 }}
                    />
                    <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as typeof payMethod)}>
                      <option value="cash">نقد</option>
                      <option value="card">کارت‌خوان</option>
                      <option value="transfer">کارت‌به‌کارت</option>
                      <option value="credit">چک</option>
                    </select>
                    <input
                      value={payNotes}
                      onChange={(e) => setPayNotes(e.target.value)}
                      placeholder="توضیحات سند (اختیاری)"
                      style={{ flex: 1, minWidth: 160 }}
                    />
                    <button type="submit" className="primary">ثبت دریافت در دفتر معین</button>
                  </form>
                )}

                <div className="table-wrap" style={{ maxHeight: 260, overflowY: 'auto' }}>
                  <table>
                    <thead>
                      <tr>
                        <th>تاریخ</th>
                        <th>شرح سند</th>
                        <th>بدهکار</th>
                        <th>بستانکار</th>
                        <th>مانده</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedStatement.events.map((ev, idx) => (
                        <tr key={idx}>
                          <td>{new Date(ev.date).toLocaleDateString('fa-IR')}</td>
                          <td>{ev.title}</td>
                          <td>{ev.debitRial !== '0' ? formatRial(ev.debitRial) : '—'}</td>
                          <td>{ev.creditRial !== '0' ? formatRial(ev.creditRial) : '—'}</td>
                          <td><strong>{formatRial(ev.runningBalanceRial)}</strong></td>
                        </tr>
                      ))}
                      {selectedStatement.events.length === 0 && (
                        <tr><td colSpan={5} className="muted">گردشی ثبت نشده است.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>شخص</th>
                    <th>نوع حساب</th>
                    <th>مجموع اسناد</th>
                    <th>پرداختی</th>
                    <th>مانده حساب</th>
                    <th>سقف اعتبار</th>
                    <th>عملیات</th>
                  </tr>
                </thead>
                <tbody>
                  {loading && !ledger ? (
                    <tr><td colSpan={7} className="muted">در حال بارگذاری...</td></tr>
                  ) : (
                    (ledger?.rows ?? []).map((row) => (
                      <tr key={`${row.partyType}-${row.partyId}`}>
                        <td>
                          <strong>{row.name}</strong>
                          <small className="muted" style={{ display: 'block' }}>
                            {row.mobile}
                            {row.isWholesalePartner ? ` · همکار (${row.partnerDiscountPercent}٪)` : ''}
                          </small>
                        </td>
                        <td>
                          <span className="badge">
                            {row.partyType === 'customer' ? 'مشتری (بدهکار)' : 'تأمین‌کننده (بستانکار)'}
                          </span>
                        </td>
                        <td>{formatRial(row.totalBilled)}</td>
                        <td>{formatRial(row.totalPaid)}</td>
                        <td>
                          <strong style={{ color: row.overCreditLimit ? '#b91c1c' : undefined }}>
                            {formatRial(row.balance)}
                          </strong>
                          {row.overCreditLimit && <span className="badge" style={{ marginInlineStart: 6, color: '#b91c1c' }}>عبور از سقف</span>}
                        </td>
                        <td>
                          {BigInt(row.creditLimit) > 0n ? formatRial(row.creditLimit) : 'بدون سقف'}
                        </td>
                        <td>
                          <div className="row-actions">
                            <button
                              type="button"
                              className="row-action"
                              onClick={() => void openStatement(row.partyType, row.partyId)}
                            >
                              دفتر معین
                            </button>
                            {row.partyType === 'customer' && (
                              <button
                                type="button"
                                className="row-action"
                                onClick={() => void openStatementSend(row.partyId, row.name)}
                              >
                                صورتحساب
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: CHECKS REGISTER & REMINDERS */}
      {tab === 'checks' && (
        <div className="page-stack">
          {checks && (
            <div className="kpi-grid">
              <div className="kpi-card">
                <small>چک‌های دریافتی (نزد صندوق)</small>
                <strong>{formatRial(checks.summary.pendingReceivedAmount)}</strong>
                <span>{checks.summary.pendingReceivedCount.toLocaleString('fa-IR')} فقره</span>
              </div>
              <div className="kpi-card">
                <small>چک‌های پرداختی (عهده فروشگاه)</small>
                <strong>{formatRial(checks.summary.pendingIssuedAmount)}</strong>
                <span>{checks.summary.pendingIssuedCount.toLocaleString('fa-IR')} فقره</span>
              </div>
              <div className="kpi-card">
                <small>چک‌های معوق (گذشته از سررسید)</small>
                <strong style={{ color: '#b91c1c' }}>{formatRial(checks.summary.overdueAmount)}</strong>
                <span>{checks.summary.overdueCount.toLocaleString('fa-IR')} فقره</span>
              </div>
              <div className="kpi-card">
                <small>سررسید تا ۷ روز آینده</small>
                <strong>{formatRial(checks.summary.dueNext7DaysAmount)}</strong>
                <span>{checks.summary.dueNext7DaysCount.toLocaleString('fa-IR')} فقره</span>
              </div>
            </div>
          )}

          <section className="panel">
            <div className="panel-header">
              <div className="row-actions" style={{ flexWrap: 'wrap' }}>
                <select value={checkDir} onChange={(e) => setCheckDir(e.target.value as typeof checkDir)}>
                  <option value="all">همه چک‌ها (دریافتی و پرداختی)</option>
                  <option value="received">فقط چک‌های دریافتی از مشتریان</option>
                  <option value="issued">فقط چک‌های پرداختی به تأمین‌کننده</option>
                </select>
                <select value={checkHorizon} onChange={(e) => setCheckHorizon(e.target.value as typeof checkHorizon)}>
                  <option value="all">همه سررسیدها</option>
                  <option value="overdue">معوق‌ها</option>
                  <option value="today">سررسید امروز</option>
                  <option value="next7days">۷ روز آینده</option>
                </select>
              </div>
              <div className="row-actions" style={{ flexWrap: 'wrap' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
                  <input type="checkbox" checked={remindSmsToo} onChange={(e) => setRemindSmsToo(e.target.checked)} />
                  ارسال پیامک به مشتریان دارای چک
                </label>
                <button
                  type="button"
                  className="primary"
                  disabled={remindingChecks}
                  onClick={() => void handleSendCheckReminders()}
                >
                  <Icon name="bell" size={15} /> {remindingChecks ? 'در حال ارسال...' : 'ارسال یادآور خودکار سررسید در تلگرام و پیامک'}
                </button>
              </div>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>نوع</th>
                    <th>طرف حساب و فاکتور</th>
                    <th>بانک / شماره چک</th>
                    <th>مبلغ</th>
                    <th>تاریخ سررسید</th>
                    <th>وضعیت</th>
                    <th>عملیات</th>
                  </tr>
                </thead>
                <tbody>
                  {(checks?.rows ?? []).map((chk) => (
                    <tr key={`${chk.source}-${chk.id}`}>
                      <td>
                        <span className="badge">{chk.direction === 'received' ? 'دریافتی' : 'پرداختی'}</span>
                      </td>
                      <td>
                        <strong>{chk.partyName}</strong>
                        <small className="muted" style={{ display: 'block' }}>
                          فاکتور {chk.invoiceNumber}{chk.partyMobile ? ` · ${chk.partyMobile}` : ''}
                        </small>
                      </td>
                      <td>{chk.bank || '—'} {chk.checkNumber ? `(${chk.checkNumber})` : ''}</td>
                      <td><strong>{formatRial(chk.amount)}</strong></td>
                      <td>
                        {new Date(chk.dueDate).toLocaleDateString('fa-IR')}
                        {chk.isOverdue && <span className="badge" style={{ marginInlineStart: 6, color: '#b91c1c' }}>معوق</span>}
                        {chk.isToday && <span className="badge" style={{ marginInlineStart: 6, color: '#b45309' }}>امروز</span>}
                      </td>
                      <td>
                        {chk.status === 'pending' ? 'در جریان' : chk.status === 'cleared' ? 'وصول / پاس شد' : chk.status === 'bounced' ? 'برگشتی' : 'لغو'}
                      </td>
                      <td>
                        <div className="row-actions">
                          {chk.status === 'pending' && (
                            <>
                              <button
                                type="button"
                                className="row-action"
                                onClick={() => void handleCheckStatusChange(chk.source, chk.id, 'cleared')}
                              >
                                وصول شد
                              </button>
                              <button
                                type="button"
                                className="row-action"
                                onClick={() => void handleCheckStatusChange(chk.source, chk.id, 'bounced')}
                              >
                                برگشتی
                              </button>
                              <button
                                type="button"
                                className="row-action"
                                onClick={() => void handleSendCheckReminders(chk)}
                              >
                                یادآور
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {(checks?.rows ?? []).length === 0 && (
                    <tr><td colSpan={7} className="muted">چکی با این فیلتر ثبت نشده است.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: NET PROFIT & LOSS */}
      {tab === 'pnl' && (
        <div className="page-stack">
          <section className="panel">
            <div className="panel-header">
              <div>
                <h3>صورت سود و زیان خالص واقعی (Net P&L)</h3>
                <p className="muted">محاسبه دقیق فروش خالص، بهای تمام‌شده کالای فروش‌رفته، برگشتی‌ها، هزینه‌های جاری صندوق و سود خالص</p>
              </div>
              <div className="row-actions" style={{ flexWrap: 'wrap' }}>
                <input type="date" value={pnlFrom} onChange={(e) => setPnlFrom(e.target.value)} title="از تاریخ" />
                <input type="date" value={pnlTo} onChange={(e) => setPnlTo(e.target.value)} title="تا تاریخ" />
                <button type="button" className="primary" onClick={() => void loadPnl()}>
                  محاسبه بازه
                </button>
              </div>
            </div>

            {pnl && (
              <>
                <div className="kpi-grid" style={{ marginBottom: 16 }}>
                  <div className="kpi-card">
                    <small>فروش خالص (پس از تخفیف و برگشتی)</small>
                    <strong>{formatRial(pnl.summary.netSalesRial)}</strong>
                    <span>{pnl.period.invoiceCount.toLocaleString('fa-IR')} فاکتور · {pnl.period.returnCount.toLocaleString('fa-IR')} مرجوعی</span>
                  </div>
                  <div className="kpi-card">
                    <small>بهای تمام‌شده کالای فروش‌رفته (COGS)</small>
                    <strong>{formatRial(pnl.summary.cogsRial)}</strong>
                    <span>بر اساس میانگین موزون قیمت خرید</span>
                  </div>
                  <div className="kpi-card">
                    <small>سود ناخالص فروش</small>
                    <strong>{formatRial(pnl.summary.grossProfitRial)}</strong>
                    <span>حاشیه سود ناخالص: {pnl.summary.grossMarginPercent.toLocaleString('fa-IR')}٪</span>
                  </div>
                  <div className="kpi-card">
                    <small>سود خالص واقعی (پس از کسر هزینه‌ها)</small>
                    <strong style={{ color: BigInt(pnl.summary.netProfitRial) >= 0n ? '#15803d' : '#b91c1c' }}>
                      {formatRial(pnl.summary.netProfitRial)}
                    </strong>
                    <span>
                      هزینه‌های جاری: {formatRial(pnl.summary.operatingExpensesRial)} · حاشیه خالص {pnl.summary.netMarginPercent.toLocaleString('fa-IR')}٪
                    </span>
                  </div>
                </div>

                <div className="row-actions" style={{ marginBottom: 12, flexWrap: 'wrap' }}>
                  {(
                    [
                      { id: 'category', label: 'به تفکیک دسته‌بندی' },
                      { id: 'brand', label: 'به تفکیک برند' },
                      { id: 'supplier', label: 'به تفکیک تأمین‌کننده' },
                      { id: 'seller', label: 'به تفکیک فروشنده' },
                    ] as const
                  ).map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      className={pnlBreakdown === b.id ? 'primary' : 'outline'}
                      onClick={() => setPnlBreakdown(b.id)}
                    >
                      {b.label}
                    </button>
                  ))}
                </div>

                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>عنوان</th>
                        <th>تعداد فروش</th>
                        <th>فروش خالص</th>
                        <th>بهای تمام‌شده</th>
                        <th>سود ناخالص</th>
                        <th>حاشیه سود</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activePnlBuckets.map((b) => (
                        <tr key={b.key}>
                          <td><strong>{b.label}</strong></td>
                          <td>{b.qtySold.toLocaleString('fa-IR')}</td>
                          <td>{formatRial(b.revenueRial)}</td>
                          <td>{formatRial(b.cogsRial)}</td>
                          <td><strong>{formatRial(b.grossProfitRial)}</strong></td>
                          <td><span className="badge">{b.marginPercent.toLocaleString('fa-IR')}٪</span></td>
                        </tr>
                      ))}
                      {activePnlBuckets.length === 0 && (
                        <tr><td colSpan={6} className="muted">داده‌ای در این بازه ثبت نشده است.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {/* TAB 4: INSTALLMENTS & DAKI (CREDIT) */}
      {tab === 'daki' && (
        <div className="page-stack">
          {daki && (
            <div className="kpi-grid">
              <div className="kpi-card">
                <small>مجموع مانده دفتر دَکی (نسیه)</small>
                <strong>{formatRial(daki.summary.totalDakiDebtRial)}</strong>
                <span>{daki.summary.customersWithDebtCount.toLocaleString('fa-IR')} مشتری بدهکار</span>
              </div>
              <div className="kpi-card">
                <small>هشدار عبور از سقف اعتبار</small>
                <strong style={{ color: daki.summary.overCreditLimitCount > 0 ? '#b91c1c' : undefined }}>
                  {daki.summary.overCreditLimitCount.toLocaleString('fa-IR')} مشتری
                </strong>
                <span>نیازمند پیگیری یا افزایش سقف اعتبار</span>
              </div>
              <div className="kpi-card">
                <small>اقساط معوق</small>
                <strong>{formatRial(daki.summary.overdueInstallmentsRial)}</strong>
                <span>{daki.summary.overdueInstallmentsCount.toLocaleString('fa-IR')} قسط گذشته از سررسید</span>
              </div>
              <div className="kpi-card">
                <small>اقساط ۷ روز آینده</small>
                <strong>{formatRial(daki.summary.upcoming7DaysRial)}</strong>
                <span>{daki.summary.activePlansCount.toLocaleString('fa-IR')} طرح اقساط فعال</span>
              </div>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 16 }}>
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h3>تعریف طرح اقساط جدید</h3>
                  <p className="muted">تقسیم خودکار مانده به اقساط مساوی با سررسید دوره‌ای</p>
                </div>
              </div>
              <form onSubmit={handleCreateInstallmentPlan} className="form-grid">
                <label className="span-2">
                  مشتری
                  <select
                    required
                    value={newPlan.customerId}
                    onChange={(e) => setNewPlan({ ...newPlan, customerId: e.target.value })}
                  >
                    <option value="">انتخاب مشتری</option>
                    {(daki?.customers ?? []).map((c) => (
                      <option key={c.customerId} value={c.customerId}>{c.name} ({c.mobile})</option>
                    ))}
                  </select>
                </label>
                <label className="span-2">
                  عنوان طرح (اختیاری)
                  <input value={newPlan.title} onChange={(e) => setNewPlan({ ...newPlan, title: e.target.value })} placeholder="مثلاً خرید لوازم یدکی پژو ۲۰۶" />
                </label>
                <label>
                  مبلغ کل (ریال)
                  <input required value={newPlan.totalAmount} onChange={(e) => setNewPlan({ ...newPlan, totalAmount: e.target.value })} />
                </label>
                <label>
                  پیش‌پرداخت (ریال)
                  <input value={newPlan.downPayment} onChange={(e) => setNewPlan({ ...newPlan, downPayment: e.target.value })} />
                </label>
                <label>
                  تعداد اقساط
                  <input type="number" min={1} max={36} value={newPlan.installmentCount} onChange={(e) => setNewPlan({ ...newPlan, installmentCount: Math.max(1, Number(e.target.value) || 1) })} />
                </label>
                <label>
                  فاصله هر قسط (روز)
                  <input type="number" min={7} max={120} value={newPlan.intervalDays} onChange={(e) => setNewPlan({ ...newPlan, intervalDays: Math.max(7, Number(e.target.value) || 30) })} />
                </label>
                <label className="span-2">
                  تاریخ اولین سررسید (اختیاری — میلادی)
                  <input type="date" value={newPlan.firstDueDate} onChange={(e) => setNewPlan({ ...newPlan, firstDueDate: e.target.value })} />
                </label>
                <div className="span-2">
                  <button type="submit" className="primary">
                    <Icon name="plus" size={15} /> ثبت طرح اقساط
                  </button>
                </div>
              </form>
            </section>

            <section className="panel">
              <div className="panel-header">
                <div>
                  <h3>مشتریان دفتر دَکی و سقف اعتبار</h3>
                  <p className="muted">تعیین سقف اعتبار، ارسال صورتحساب دوره‌ای و یادآوری بدهی در بله/تلگرام/پیامک</p>
                </div>
              </div>

              {creditModal && (
                <form onSubmit={handleSaveCreditLimit} style={{ padding: 12, borderRadius: 10, border: '1px solid #ea580c', marginBottom: 12, display: 'grid', gap: 8 }}>
                  <strong>تنظیم سقف اعتبار برای {creditModal.name}</strong>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <input
                      value={creditModal.creditLimit}
                      onChange={(e) => setCreditModal({ ...creditModal, creditLimit: e.target.value })}
                      placeholder="سقف اعتبار (ریال، ۰ = بدون سقف)"
                      style={{ flex: 1 }}
                    />
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <input
                        type="checkbox"
                        checked={creditModal.isWholesalePartner}
                        onChange={(e) => setCreditModal({ ...creditModal, isWholesalePartner: e.target.checked })}
                      />
                      همکار / تعمیرکار
                    </label>
                  </div>
                  <div className="row-actions">
                    <button type="submit" className="primary">ذخیره سقف اعتبار</button>
                    <button type="button" className="outline" onClick={() => setCreditModal(null)}>انصراف</button>
                  </div>
                </form>
              )}

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>مشتری</th>
                      <th>بدهی دَکی</th>
                      <th>سقف اعتبار</th>
                      <th>عملیات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(daki?.customers ?? []).map((c) => (
                      <tr key={c.customerId}>
                        <td>
                          <strong>{c.name}</strong>
                          <small className="muted" style={{ display: 'block' }}>{c.mobile}</small>
                        </td>
                        <td>
                          <strong style={{ color: c.overCreditLimit ? '#b91c1c' : undefined }}>{formatRial(c.currentDebt)}</strong>
                        </td>
                        <td>{BigInt(c.creditLimit) > 0n ? formatRial(c.creditLimit) : 'بدون سقف'}</td>
                        <td>
                          <div className="row-actions">
                            <button
                              type="button"
                              className="row-action"
                              onClick={() =>
                                setCreditModal({
                                  customerId: c.customerId,
                                  name: c.name,
                                  creditLimit: c.creditLimit,
                                  isWholesalePartner: c.isWholesalePartner,
                                  partnerDiscountPercent: c.partnerDiscountPercent,
                                })
                              }
                            >
                              سقف اعتبار
                            </button>
                            <button
                              type="button"
                              className="row-action"
                              onClick={() => void openStatementSend(c.customerId, c.name)}
                            >
                              ارسال صورتحساب
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                    {(daki?.customers ?? []).length === 0 && (
                      <tr><td colSpan={4} className="muted">مشتری با مانده دَکی ثبت نشده است.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          {daki && daki.plans.length > 0 && (
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h3>طرح‌های اقساط ثبت‌شده</h3>
                </div>
              </div>
              <div style={{ display: 'grid', gap: 12 }}>
                {daki.plans.map((plan) => (
                  <div key={plan.id} style={{ padding: 12, borderRadius: 10, border: '1px solid var(--border, #e2e8f0)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                      <div>
                        <strong>{plan.title}</strong> — {plan.customer.name} ({plan.customer.mobile})
                        <small className="muted" style={{ display: 'block' }}>
                          کل: {formatRial(plan.totalAmount)} · پرداخت‌شده: {formatRial(plan.paidTotal)} · مانده: {formatRial(plan.remainingTotal)}
                        </small>
                      </div>
                      <span className="badge">{plan.status === 'completed' ? 'تسویه کامل' : 'فعال'}</span>
                    </div>
                    <div className="table-wrap" style={{ marginTop: 8 }}>
                      <table>
                        <thead>
                          <tr>
                            <th>قسط</th>
                            <th>سررسید</th>
                            <th>مبلغ</th>
                            <th>پرداخت‌شده</th>
                            <th>وضعیت</th>
                            <th></th>
                          </tr>
                        </thead>
                        <tbody>
                          {plan.installments.map((inst) => (
                            <tr key={inst.id}>
                              <td>قسط {inst.sequence.toLocaleString('fa-IR')}</td>
                              <td>{new Date(inst.dueDate).toLocaleDateString('fa-IR')}</td>
                              <td>{formatRial(inst.amount)}</td>
                              <td>{formatRial(inst.paidAmount)}</td>
                              <td>{inst.status === 'paid' ? 'تسویه' : inst.status === 'partial' ? 'پرداخت جزئی' : 'در انتظار'}</td>
                              <td>
                                {inst.status !== 'paid' && (
                                  <button type="button" className="row-action" onClick={() => void handlePayInstallment(inst.id)}>
                                    ثبت پرداخت قسط
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* STATEMENT SEND MODAL */}
      {statementPreview && (
        <section className="panel" style={{ borderColor: '#ea580c' }}>
          <div className="panel-header">
            <div>
              <h3>ارسال صورتحساب دوره‌ای و یادآوری بدهی — {statementPreview.customerName}</h3>
              <p className="muted">متن آماده ارسال از طریق پیامک، بله، تلگرام یا اشتراک مستقیم در واتساپ</p>
            </div>
            <button type="button" className="outline" onClick={() => setStatementPreview(null)}>بستن</button>
          </div>
          <pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit', background: 'var(--bg, #f8fafc)', padding: 12, borderRadius: 10, border: '1px solid var(--border, #e2e8f0)' }}>
            {statementPreview.message}
          </pre>
          <div className="row-actions" style={{ marginTop: 12, flexWrap: 'wrap' }}>
            {(['sms', 'bale', 'telegram'] as const).map((ch) => (
              <label key={ch} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <input
                  type="checkbox"
                  checked={statementChannels.includes(ch)}
                  onChange={(e) =>
                    setStatementChannels((prev) =>
                      e.target.checked ? [...prev, ch] : prev.filter((x) => x !== ch),
                    )
                  }
                />
                {ch === 'sms' ? 'پیامک (sms.ir)' : ch === 'bale' ? 'بله' : 'تلگرام'}
              </label>
            ))}
            <button type="button" className="primary" onClick={() => void handleDispatchStatement()}>
              <Icon name="send" size={15} /> ارسال مستقیم
            </button>
            <a className="outline" href={statementPreview.whatsappUrl} target="_blank" rel="noreferrer">
              اشتراک در واتساپ
            </a>
            <a className="outline" href={statementPreview.baleUrl} target="_blank" rel="noreferrer">
              باز کردن در بله
            </a>
          </div>
        </section>
      )}
    </div>
  );
}
