import { useEffect, useMemo, useRef, useState } from 'react';
import '../products-workspace.css';
import '../invoices-workspace.css';
import { formatPersianNumber } from '@salimvand/shared';
import {
  discountedUnitPrice,
  invoiceTotals,
  isValidIranMobile,
  lineRemaining,
  paymentTotal as sumPayments,
  persianNumber,
  type PaymentRow,
} from '../lib/invoice-math';
import { api, downloadFile, fetchAllPages } from '../lib/api';
import { paramsFromHash } from '../lib/admin-route';
import { PwButton, PwIcon, PwIconButton } from '../components/products-ui';
import { ThermalReceiptModal } from '../components/ThermalReceiptModal';
import type { ThermalInvoiceData } from '../lib/thermal-receipt';
import {
  InvoiceArchivePanel,
} from './invoices/InvoiceArchivePanel';
import { InvoiceExportStudioModal } from './invoices/InvoiceExportStudioModal';
import {
  InvoiceIssuePanel,
} from './invoices/InvoiceIssuePanel';
import {
  InvoiceCreatedModal,
  InvoiceDetailModal,
  InvoiceLinkModal,
  InvoicePayModal,
  InvoiceReturnModal,
  InvoiceSmsSendModal,
  printReturnReceiptHtml,
} from './invoices/InvoiceModals';
import {
  emptyCheckDraft,
  formatCustomerMobileFa,
  invoiceNetAmount,
  invoiceRemainingDebt,
  resolveRegisteredInvoiceMobile,
  shortInvoiceLink,
  type CheckDraft,
  type CreatedInvoice,
  type CustomerOption,
  type DraftLine,
  type Invoice,
  type InvoiceItemRow,
  type InvoiceTab,
  type NoticeTone,
  type PaymentStatusFilter,
  type StockOption,
} from './invoices/InvoiceShared';

export function InvoicesPage({
  canCreate = true,
  canPay = true,
  canResend = true,
  canVoid = false,
}: {
  canCreate?: boolean;
  canPay?: boolean;
  canResend?: boolean;
  canVoid?: boolean;
}) {
  const [rows, setRows] = useState<Invoice[]>([]);
  const [archiveLoading, setArchiveLoading] = useState(false);
  const [options, setOptions] = useState<StockOption[]>([]);
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [search, setSearch] = useState('');
  /** The customer picked from the lookup — drives the customer card chip. */
  const [pickedCustomer, setPickedCustomer] = useState<CustomerOption | null>(null);
  const [customerQuery, setCustomerQuery] = useState('');
  const [customerBusy, setCustomerBusy] = useState(false);
  /** True once the debounced lookup finished with zero matches. */
  const [noCustomerMatch, setNoCustomerMatch] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [mobile, setMobile] = useState('');
  const [discount, setDiscount] = useState('');
  const [payments, setPayments] = useState<PaymentRow[]>([{ method: 'cash', amount: '' }]);
  const [checksDraft, setChecksDraft] = useState<CheckDraft[]>([emptyCheckDraft()]);
  const [issuingBusy, setIssuingBusy] = useState(false);
  const [payBusy, setPayBusy] = useState(false);

  const [paying, setPaying] = useState<Invoice | null>(null);
  const [viewing, setViewing] = useState<Invoice | null>(null);
  const [viewingLoading, setViewingLoading] = useState(false);

  // Public-link dialog: shows the short tokenized link for one invoice.
  const [linkFor, setLinkFor] = useState<Invoice | null>(null);
  const [linkInfo, setLinkInfo] = useState<{
    shortCode: string;
    token: string;
    expiresAt: string | null;
    qrDataUrl?: string;
  } | null>(null);
  const [linkBusy, setLinkBusy] = useState(false);
  // Set when the invoice has no saved link to show (issued before links were stored, or expired).
  const [linkMissing, setLinkMissing] = useState<'not_stored' | 'expired' | null>(null);
  const [smsTarget, setSmsTarget] = useState<{
    invoice: Invoice;
    defaultMode: 'registered' | 'manual';
  } | null>(null);
  const [smsSendingId, setSmsSendingId] = useState<string | null>(null);
  const [exportStudioOpen, setExportStudioOpen] = useState(false);
  const [thermalInvoice, setThermalInvoice] = useState<ThermalInvoiceData | null>(null);

  const [statusFilter, setStatusFilter] = useState<PaymentStatusFilter>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [issuerFilter, setIssuerFilter] = useState('');
  const [invoiceQuery, setInvoiceQuery] = useState('');
  const [created, setCreated] = useState<CreatedInvoice | null>(null);

  const initialHashInvoice = paramsFromHash(window.location.hash).invoice;
  const [tab, setTab] = useState<InvoiceTab>(
    initialHashInvoice ? 'list' : canCreate ? 'issue' : 'list',
  );

  // Store contact block from settings (issue-form hint & header logo).
  const [storeAddress, setStoreAddress] = useState('');
  const [storePhone, setStorePhone] = useState('');
  const [storeLogoUrl, setStoreLogoUrl] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [addressDraft, setAddressDraft] = useState({ store: '', phone: '', customer: '' });
  const [addressBusy, setAddressBusy] = useState(false);

  // Partial return dialog: one invoice line, qty 1..remaining, reason + restock switch.
  const [returnLine, setReturnLine] = useState<{ invoice: Invoice; item: InvoiceItemRow } | null>(
    null,
  );
  const [returnQty, setReturnQty] = useState('1');
  const [returnReason, setReturnReason] = useState('');
  const [returnRestock, setReturnRestock] = useState(true);
  const [returnBusy, setReturnBusy] = useState(false);

  const [notice, setNotice] = useState<{ text: string; tone: NoticeTone } | null>(null);
  const [scanning, setScanning] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null!);

  const notify = (text: string, tone: NoticeTone = 'info') => {
    setNotice(text ? { text, tone } : null);
  };

  const load = () => {
    setArchiveLoading(true);
    return fetchAllPages<Invoice>('/invoices', { limit: 200 })
      .then((data) => {
        setRows(data);
        return data;
      })
      .catch((error: Error) => {
        notify(error.message, 'danger');
        return [] as Invoice[];
      })
      .finally(() => setArchiveLoading(false));
  };

  const showLinkInfo = async (info: {
    shortCode: string;
    token: string;
    expiresAt: string | null;
  }) => {
    try {
      const qr = await api<{ data: { dataUrl: string } }>(`/public/invoices/qr/${info.shortCode}`);
      setLinkInfo({ ...info, qrDataUrl: qr.data.dataUrl });
    } catch {
      setLinkInfo(info);
    }
  };

  /** Opening the link dialog only READS the link that was already sent. It never rotates it. */
  const loadLink = async (invoice: Invoice) => {
    setLinkBusy(true);
    setLinkInfo(null);
    setLinkMissing(null);
    try {
      const result = await api<{
        data: {
          publicShortCode: string | null;
          linkExpiresAt: string | null;
          available: boolean;
          reason: 'not_stored' | 'expired' | null;
        };
      }>(`/invoices/${invoice.id}/link`);
      if (!result.data.available || !result.data.publicShortCode) {
        setLinkMissing(result.data.reason ?? 'not_stored');
        return;
      }
      await showLinkInfo({
        shortCode: result.data.publicShortCode,
        token: '',
        expiresAt: result.data.linkExpiresAt,
      });
    } catch (error) {
      notify((error as Error).message, 'danger');
      setLinkFor(null);
    } finally {
      setLinkBusy(false);
    }
  };

  /** Explicit refresh: issues a NEW link and invalidates the previous one. */
  const issueLink = async (invoice: Invoice) => {
    const confirmed = window.confirm(
      'لینک فعلی باطل می‌شود و لینک جدید جایگزین آن می‌شود. ادامه می‌دهید؟',
    );
    if (!confirmed) return;
    setLinkBusy(true);
    setLinkInfo(null);
    setLinkMissing(null);
    try {
      const result = await api<{
        data: { publicToken: string; publicShortCode: string; linkExpiresAt: string | null };
      }>(`/invoices/${invoice.id}/link`, { method: 'POST' });
      await showLinkInfo({
        shortCode: result.data.publicShortCode,
        token: result.data.publicToken,
        expiresAt: result.data.linkExpiresAt,
      });
    } catch (error) {
      notify((error as Error).message, 'danger');
      setLinkFor(null);
    } finally {
      setLinkBusy(false);
    }
  };

  const copyInvoiceLinkText = (code: string) => {
    void navigator.clipboard?.writeText(shortInvoiceLink(code));
    notify('لینک فاکتور کپی شد.', 'ok');
  };

  const downloadInvoicePdf = (invoice: Invoice) =>
    downloadFile(`/invoices/${invoice.id}/pdf`, `invoice-${invoice.number}.pdf`).catch(
      (error: Error) => notify(error.message, 'danger'),
    );

  const fetchInvoiceDetail = (invoice: Invoice): Promise<Invoice | null> =>
    api<{ data: Invoice }>(`/invoices/${invoice.id}`)
      .then((result) => {
        const detail = result.data;
        const returnedPerLine = new Map<string, number>();
        let returnedTotal = 0;
        for (const record of detail.returns ?? []) {
          returnedPerLine.set(
            record.invoiceItemId,
            (returnedPerLine.get(record.invoiceItemId) ?? 0) + record.quantity,
          );
          returnedTotal += Number(record.refundAmount);
        }
        return {
          ...detail,
          itemCount: detail.items?.length ?? 0,
          returnedTotal: String(returnedTotal),
          netTotal: String(Number(detail.total) - returnedTotal),
          items: (detail.items ?? []).map((item) => ({
            ...item,
            returnedQuantity: returnedPerLine.get(item.id) ?? 0,
          })),
        };
      })
      .catch(() => null);

  const openViewing = (invoice: Invoice) => {
    setViewing(invoice);
    setViewingLoading(true);
    setAddressDraft({
      store: invoice.storeAddress ?? '',
      phone: invoice.storePhone ?? '',
      customer: invoice.customerAddress ?? '',
    });
    void fetchInvoiceDetail(invoice).then((detail) => {
      setViewingLoading(false);
      if (detail) {
        setViewing((current) => (current && current.id === invoice.id ? detail : current));
        setAddressDraft({
          store: detail.storeAddress ?? '',
          phone: detail.storePhone ?? '',
          customer: detail.customerAddress ?? '',
        });
      }
    });
  };

  // Deep link from the global palette or notifications (#/invoices?invoice=<id>).
  useEffect(() => {
    const openFromHash = () => {
      const invoiceId = paramsFromHash(window.location.hash).invoice;
      if (!invoiceId) return;
      setTab('list');
      const match = rows.find((row) => row.id === invoiceId);
      if (match) openViewing(match);
      else
        void fetchAllPages<Invoice>('/invoices', { limit: 200 })
          .then((data) => {
            setRows(data);
            const found = data.find((row) => row.id === invoiceId);
            if (found) openViewing(found);
          })
          .catch(() => undefined);
    };
    openFromHash();
    window.addEventListener('hashchange', openFromHash);
    return () => window.removeEventListener('hashchange', openFromHash);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);

  useEffect(() => {
    void load();
    if (canCreate)
      void api<{
        data: StockOption[];
        storeAddress?: string;
        storePhone?: string;
        storeLogoUrl?: string;
      }>('/invoices/options')
        .then((result) => {
          setOptions(result.data);
          if (result.storeAddress) setStoreAddress(result.storeAddress);
          if (result.storePhone) setStorePhone(result.storePhone);
          if (result.storeLogoUrl) setStoreLogoUrl(result.storeLogoUrl);
        })
        .catch((error: Error) => notify(error.message, 'danger'));
  }, [canCreate]);

  // Debounced customer lookup from the NAME/MOBILE inputs themselves.
  useEffect(() => {
    const query = customerQuery.trim();
    if (!canCreate || query.length < 2) {
      setCustomers([]);
      setNoCustomerMatch(false);
      return;
    }
    const handle = window.setTimeout(() => {
      void api<{ data: CustomerOption[] }>(`/customers?search=${encodeURIComponent(query)}`)
        .then((result) => {
          setCustomers(result.data);
          setNoCustomerMatch(result.data.length === 0);
        })
        .catch(() => {
          setCustomers([]);
          setNoCustomerMatch(false);
        });
    }, 250);
    return () => window.clearTimeout(handle);
  }, [canCreate, customerQuery]);

  const pickCustomer = (customer: CustomerOption) => {
    setPickedCustomer(customer);
    setCustomerName(customer.name);
    setMobile(customer.mobile);
    if (customer.address) setCustomerAddress(customer.address);
    setCustomerQuery('');
    setCustomers([]);
    setNoCustomerMatch(false);
  };

  const clearPickedCustomer = () => {
    setPickedCustomer(null);
    setCustomerName('');
    setMobile('');
    setCustomerQuery('');
    setCustomerAddress('');
    setNoCustomerMatch(false);
  };

  const registerCustomer = async () => {
    const name = customerName.trim();
    if (!name) return notify('نام مشتری را وارد کنید.', 'warn');
    if (!isValidIranMobile(mobile))
      return notify('شماره موبایل باید با ۰۹ شروع شود و ۱۱ رقم باشد.', 'warn');
    setCustomerBusy(true);
    try {
      const found = await api<{ data: CustomerOption[] }>(
        `/customers?search=${encodeURIComponent(mobile)}`,
      );
      const exact = found.data.find((entry) => entry.mobile === mobile);
      if (exact) {
        pickCustomer(exact);
        notify('این شماره قبلاً ثبت شده بود؛ همان پروندهٔ مشتری انتخاب شد.', 'info');
        return;
      }
      const createdRes = await api<{
        data: { id: string; name: string; mobile: string; address?: string | null };
      }>('/customers', {
        method: 'POST',
        body: JSON.stringify({ name, mobile, address: customerAddress.trim() || undefined }),
      });
      pickCustomer({ ...createdRes.data, debt: '0', invoiceCount: 0 });
      notify(`مشتری «${name}» ثبت شد و به فاکتور متصل گردید.`, 'ok');
    } catch (error) {
      try {
        const again = await api<{ data: CustomerOption[] }>(
          `/customers?search=${encodeURIComponent(mobile)}`,
        );
        const exact = again.data.find((entry) => entry.mobile === mobile);
        if (exact) {
          pickCustomer(exact);
          notify('این شماره هم‌اکنون ثبت شد؛ پروندهٔ مشتری انتخاب گردید.', 'info');
          return;
        }
      } catch {
        /* fall through to original error */
      }
      notify((error as Error).message, 'danger');
    } finally {
      setCustomerBusy(false);
    }
  };

  const discountPercent = Math.min(100, Math.max(0, Number(discount) || 0));
  const grossSubtotal = lines.reduce(
    (sum, line) => sum + Math.max(0, line.price) * Math.max(1, line.quantity),
    0,
  );
  const discountAmount = Math.round((grossSubtotal * discountPercent) / 100);
  const {
    subtotal,
    discount: discountValue,
    total,
  } = invoiceTotals(
    lines.map((line) => ({ salePrice: line.price, quantity: line.quantity, lineDiscount: 0 })),
    discountAmount,
  );
  const paymentTotal = sumPayments(payments);

  const addLine = (item: StockOption, qty = 1) => {
    if (!Number.isInteger(qty) || qty <= 0) return notify('تعداد باید عدد صحیح مثبت باشد', 'warn');
    const existing = lines.find((line) => line.item.id === item.id);
    const nextQty = (existing?.quantity ?? 0) + qty;
    if (nextQty > item.quantity)
      return notify(
        `موجودی ${item.product.name} فقط ${formatPersianNumber(item.quantity)} عدد است.`,
        'warn',
      );
    setLines((current) =>
      existing
        ? current.map((line) => (line.item.id === item.id ? { ...line, quantity: nextQty } : line))
        : [...current, { item, quantity: qty, lineDiscount: 0, price: Number(item.salePrice) }],
    );
    setSearch('');
    setNotice(null);
  };

  const patchLine = (id: string, patch: Partial<DraftLine>) =>
    setLines((current) =>
      current.map((line) => (line.item.id === id ? { ...line, ...patch } : line)),
    );

  const removeLine = (id: string) =>
    setLines((current) => current.filter((entry) => entry.item.id !== id));

  const resetForm = () => {
    setLines([]);
    setSearch('');
    setPickedCustomer(null);
    setCustomerName('');
    setMobile('');
    setCustomerQuery('');
    setCustomerAddress('');
    setNoCustomerMatch(false);
    setDiscount('');
    setPayments([{ method: 'cash', amount: '' }]);
    setChecksDraft([emptyCheckDraft()]);
    setScanning(false);
    setNotice(null);
    searchRef.current?.focus();
  };

  const onSearchEnterMiss = (hasCandidates: boolean) => {
    notify(
      hasCandidates ? 'چند قلم پیدا شد؛ یکی را از لیست انتخاب کنید.' : 'قلمی با این نام یا بارکد پیدا نشد.',
      'warn',
    );
  };

  const onScannedCode = (code: string) => {
    setScanning(false);
    const exact = options.find((item) => item.barcode === code.trim());
    if (!exact) return notify(`بارکد ${code} در موجودی ثبت نشده است.`, 'warn');
    addLine(exact, 1);
  };

  const createInvoice = async () => {
    if (!lines.length) return notify('حداقل یک قلم برای فاکتور انتخاب کنید.', 'warn');
    if (lines.some((line) => !Number.isFinite(line.price) || line.price <= 0))
      return notify('قیمت واحد همهٔ اقلام باید بیشتر از صفر باشد.', 'warn');
    if (discountValue > subtotal) return notify('تخفیف نمی‌تواند از جمع اقلام بیشتر باشد.', 'warn');
    if (paymentTotal > total) return notify('مجموع دریافتی از مبلغ فاکتور بیشتر است.', 'warn');
    if (mobile && !isValidIranMobile(mobile))
      return notify('شماره موبایل باید با ۰۹ شروع شود و ۱۱ رقم باشد.', 'warn');
    setIssuingBusy(true);
    try {
      const issuedMobile = mobile.trim() || undefined;
      const issuedName = customerName.trim() || undefined;
      const response = await api<{
        data: {
          id: string;
          number: string;
          publicToken: string;
          publicShortCode: string;
          smsQueued?: boolean;
        };
      }>('/invoices', {
        method: 'POST',
        body: JSON.stringify({
          customerName: issuedName,
          customerMobile: issuedMobile,
          customerAddress: customerAddress.trim() || undefined,
          discount: discountValue,
          discountPercent,
          items: lines.map((line) => ({
            inventoryItemId: line.item.id,
            quantity: line.quantity,
            unitPrice: discountedUnitPrice(line.price, line.quantity, line.lineDiscount),
          })),
        }),
      });
      for (const row of payments) {
        const amount = Math.round(Number(row.amount) || 0);
        if (amount <= 0) continue;
        await api(`/invoices/${response.data.id}/pay`, {
          method: 'POST',
          body: JSON.stringify({
            amount: String(amount),
            method: row.method,
            ...(row.method === 'credit'
              ? {
                  checks: checksDraft.map((check) => ({
                    ...check,
                    amount: check.amount || String(amount),
                  })),
                }
              : {}),
          }),
        });
      }
      const qr = await api<{ data: { dataUrl: string } }>(
        `/public/invoices/qr/${response.data.publicShortCode}`,
      ).catch(() => ({ data: { dataUrl: '' } }));
      setCreated({
        id: response.data.id,
        number: response.data.number,
        publicToken: response.data.publicToken,
        publicShortCode: response.data.publicShortCode,
        total,
        paid: paymentTotal,
        itemCount: lines.length,
        qrDataUrl: qr.data.dataUrl,
        customerName: issuedName,
        customerMobile: issuedMobile,
        smsQueued: response.data.smsQueued ?? Boolean(issuedMobile),
      });
      notify('فاکتور صادر شد و موجودی به‌صورت اتمیک در Ledger ثبت شد.', 'ok');
      setLines([]);
      setPickedCustomer(null);
      setCustomerName('');
      setMobile('');
      setCustomerQuery('');
      setCustomerAddress('');
      setNoCustomerMatch(false);
      setDiscount('');
      setPayments([{ method: 'cash', amount: '' }]);
      setChecksDraft([emptyCheckDraft()]);
      setScanning(false);
      await load();
    } catch (error) {
      notify((error as Error).message, 'danger');
    } finally {
      setIssuingBusy(false);
    }
  };

  const openQuickPay = (invoice: Invoice) => {
    setPaying(invoice);
    setPayments([
      {
        method: 'cash',
        amount: String(Math.max(0, invoiceNetAmount(invoice) - Number(invoice.paidAmount || 0))),
      },
    ]);
    setChecksDraft([emptyCheckDraft()]);
  };

  const closePayModal = () => {
    setPaying(null);
    setPayments([{ method: 'cash', amount: '' }]);
    setChecksDraft([emptyCheckDraft()]);
  };

  const submitPay = async () => {
    if (!paying || !payments.some((row) => Number(row.amount) > 0)) return;
    setPayBusy(true);
    try {
      for (const row of payments) {
        const amount = Math.round(Number(row.amount) || 0);
        if (amount <= 0) continue;
        await api(`/invoices/${paying.id}/pay`, {
          method: 'POST',
          body: JSON.stringify({
            amount: String(amount),
            method: row.method,
            ...(row.method === 'credit'
              ? {
                  checks: checksDraft.map((check) => ({
                    ...check,
                    amount: check.amount || String(amount),
                  })),
                }
              : {}),
          }),
        });
      }
      notify('پرداخت ثبت و در تاریخچه ثبت شد.', 'ok');
      closePayModal();
      await load();
    } catch (error) {
      notify((error as Error).message, 'danger');
    } finally {
      setPayBusy(false);
    }
  };

  const saveAddresses = async () => {
    if (!viewing) return;
    setAddressBusy(true);
    try {
      await api(`/invoices/${viewing.id}/addresses`, {
        method: 'PATCH',
        body: JSON.stringify({
          storeAddress: addressDraft.store,
          storePhone: addressDraft.phone,
          customerAddress: addressDraft.customer,
        }),
      });
      notify(`آدرس‌های فاکتور ${formatPersianNumber(viewing.number)} ذخیره شد.`, 'ok');
      await load();
      const detail = await fetchInvoiceDetail(viewing);
      if (detail) setViewing(detail);
    } catch (error) {
      notify((error as Error).message, 'danger');
    } finally {
      setAddressBusy(false);
    }
  };

  const openReturn = (invoice: Invoice, item: InvoiceItemRow) => {
    const remaining = lineRemaining(item.quantity, item.returnedQuantity);
    if (invoice.status === 'voided') return notify('فاکتور باطل‌شده قابل مرجوعی نیست.', 'warn');
    if (remaining <= 0) return notify('این قلم کاملاً برگشت خورده است.', 'warn');
    setReturnLine({ invoice, item });
    setReturnQty('1');
    setReturnReason('');
    setReturnRestock(true);
  };

  const submitReturn = async () => {
    if (!returnLine) return;
    const remaining = lineRemaining(returnLine.item.quantity, returnLine.item.returnedQuantity);
    const qty = Number(returnQty);
    const reason = returnReason.trim();
    if (!Number.isInteger(qty) || qty <= 0 || qty > remaining)
      return notify(`تعداد برگشت باید بین ۱ تا ${formatPersianNumber(remaining)} باشد.`, 'warn');
    if (!reason) return notify('دلیل مرجوعی الزامی است.', 'warn');
    setReturnBusy(true);
    try {
      await api(`/invoices/${returnLine.invoice.id}/returns`, {
        method: 'POST',
        body: JSON.stringify({
          invoiceItemId: returnLine.item.id,
          quantity: qty,
          reason,
          restock: returnRestock,
        }),
      });
      printReturnReceiptHtml(returnLine.invoice, returnLine.item, qty, reason, returnRestock);
      notify(
        `${formatPersianNumber(qty)} عدد «${returnLine.item.productName}» برگشت خورده شد؛ مبلغ فاکتور کم شد${returnRestock ? ' و قطعه به دارایی انبار برگشت.' : ' (خراب — به انبار برنگشت).'}`,
        'ok',
      );
      const updated = await load();
      const refreshed = updated.find((row) => row.id === returnLine.invoice.id);
      if (viewing && refreshed) {
        const detail = await fetchInvoiceDetail(refreshed);
        if (detail) setViewing(detail);
      }
      setReturnLine(null);
    } catch (error) {
      notify((error as Error).message, 'danger');
    } finally {
      setReturnBusy(false);
    }
  };

  const openSmsModal = (invoice: Invoice, defaultMode?: 'registered' | 'manual') => {
    const registered = resolveRegisteredInvoiceMobile(invoice);
    setSmsTarget({
      invoice,
      defaultMode: defaultMode ?? (registered ? 'registered' : 'manual'),
    });
  };

  const sendSmsRequest = async (
    invoice: Invoice,
    options: { mobile?: string; saveMobile?: boolean } = {},
  ) => {
    const registered = resolveRegisteredInvoiceMobile(invoice);
    const targetMobile = options.mobile?.trim();
    if (!targetMobile && !registered) {
      openSmsModal(invoice, 'manual');
      return;
    }
    if (targetMobile && !isValidIranMobile(targetMobile)) {
      notify('شماره موبایل باید با ۰۹ شروع شود و ۱۱ رقم باشد.', 'warn');
      return;
    }
    setSmsSendingId(invoice.id);
    try {
      const body: { mobile?: string; saveMobile?: boolean } = {};
      if (targetMobile) body.mobile = targetMobile;
      if (options.saveMobile === false) body.saveMobile = false;
      const result = await api<{ data: { publicShortCode: string; mobile?: string } }>(
        `/invoices/${invoice.id}/resend-sms`,
        { method: 'POST', body: JSON.stringify(body) },
      );
      const link = shortInvoiceLink(result.data.publicShortCode);
      const sentTo = result.data.mobile || targetMobile || registered;
      if (sentTo && options.saveMobile !== false) {
        setRows((current) =>
          current.map((row) => (row.id === invoice.id ? { ...row, customerMobile: sentTo } : row)),
        );
        setViewing((current) =>
          current && current.id === invoice.id ? { ...current, customerMobile: sentTo } : current,
        );
        setLinkFor((current) =>
          current && current.id === invoice.id ? { ...current, customerMobile: sentTo } : current,
        );
      }
      notify(
        sentTo
          ? `پیامک فاکتور ${formatPersianNumber(invoice.number)} به شمارهٔ ${formatCustomerMobileFa(sentTo)} در صف ارسال قرار گرفت.`
          : `پیامک فاکتور ${formatPersianNumber(invoice.number)} در صف ارسال قرار گرفت.`,
        'ok',
      );
      void navigator.clipboard?.writeText(link);
    } catch (error) {
      notify((error as Error).message, 'danger');
    } finally {
      setSmsSendingId(null);
    }
  };

  const resendSms = async (invoice: Invoice) => {
    const registered = resolveRegisteredInvoiceMobile(invoice);
    if (!registered) {
      openSmsModal(invoice, 'manual');
      return;
    }
    await sendSmsRequest(invoice);
  };

  const voidInvoice = async (invoice: Invoice) => {
    if (!window.confirm('فاکتور باطل شود و اقلام به موجودی انبار برگردند؟')) return;
    try {
      await api(`/invoices/${invoice.id}/void`, { method: 'POST' });
      notify('فاکتور باطل و موجودی اقلام به انبار برگشت داده شد.', 'ok');
      await load();
    } catch (error) {
      notify((error as Error).message, 'danger');
    }
  };

  const filteredRows = useMemo(() => {
    const query = invoiceQuery.trim().toLocaleLowerCase();
    const fromTime = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : null;
    const toTime = dateTo ? new Date(`${dateTo}T23:59:59.999`).getTime() : null;
    return rows
      .filter((invoice) => {
        if (statusFilter === 'all') return true;
        if (invoice.status === 'voided') return false;
        return invoice.paymentStatus === statusFilter;
      })
      .filter((invoice) => !issuerFilter || (invoice.issuedBy?.name ?? '') === issuerFilter)
      .filter((invoice) => {
        if (fromTime == null && toTime == null) return true;
        const issued = new Date(invoice.issuedAt).getTime();
        return (fromTime == null || issued >= fromTime) && (toTime == null || issued <= toTime);
      })
      .filter(
        (invoice) =>
          !query ||
          `${invoice.number} ${invoice.customerName ?? ''} ${invoice.customerMobile ?? ''}`
            .toLocaleLowerCase()
            .includes(query),
      );
  }, [rows, statusFilter, invoiceQuery, dateFrom, dateTo, issuerFilter]);

  const issuers = useMemo(
    () =>
      Array.from(
        new Set(
          rows.map((invoice) => invoice.issuedBy?.name).filter((name): name is string => !!name),
        ),
      ).sort((a, b) => a.localeCompare(b, 'fa')),
    [rows],
  );

  const clearArchiveFilters = () => {
    setInvoiceQuery('');
    setStatusFilter('all');
    setDateFrom('');
    setDateTo('');
    setIssuerFilter('');
  };

  const startNewInvoice = () => {
    if (!canCreate) return;
    setTab('issue');
    window.setTimeout(() => searchRef.current?.focus(), 20);
  };

  const openThermalForInvoice = async (invoice: Invoice) => {
    try {
      const detail = invoice.items?.length ? invoice : (await fetchInvoiceDetail(invoice)) ?? invoice;
      setThermalInvoice({
        id: detail.id,
        number: detail.number,
        issuedAt: detail.issuedAt,
        customerName: detail.customerName,
        customerMobile: detail.customerMobile,
        storeAddress: detail.storeAddress || storeAddress || null,
        storePhone: detail.storePhone || storePhone || null,
        subtotal: detail.subtotal,
        discount: detail.discount,
        discountPercent: detail.discountPercent,
        total: detail.total,
        paidAmount: detail.paidAmount,
        returnedTotal: detail.returnedTotal ?? '0',
        issuedByName: detail.issuedBy?.name ?? null,
        items: detail.items?.map((item) => ({
          productName: item.productName,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          lineTotal: item.lineTotal,
        })),
        payments: detail.payments,
      });
    } catch (error) {
      notify((error as Error).message, 'danger');
    }
  };

  const openThermalForCreated = (createdInv: CreatedInvoice) => {
    setThermalInvoice({
      id: createdInv.id,
      number: createdInv.number,
      issuedAt: new Date().toISOString(),
      customerName: customerName.trim() || pickedCustomer?.name || 'مشتری حضوری',
      customerMobile: mobile.trim() || pickedCustomer?.mobile || null,
      storeAddress: storeAddress || null,
      storePhone: storePhone || null,
      total: createdInv.total,
      paidAmount: createdInv.paid,
      publicShortCode: createdInv.publicShortCode,
      qrDataUrl: createdInv.qrDataUrl ?? null,
      items: lines.map((line) => {
        const unit = discountedUnitPrice(line.price, line.quantity, line.lineDiscount);
        return {
          productName: line.item.product.name,
          quantity: line.quantity,
          unitPrice: String(unit),
          lineTotal: String(Math.round(Number(unit) * line.quantity)),
        };
      }),
      payments: payments
        .filter((p) => Number(p.amount) > 0)
        .map((p) => ({ method: p.method, amount: p.amount })),
    });
  };

  return (
    <section className="invoices-page invoices-workspace">
      {/* 1) Unified Workspace Header — identical rhythm to «محصولات و انبار» */}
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
            <h1>فروش و فاکتورها</h1>
            <div className="pw-header-sub">
              <span>صدور فاکتور، پرداخت چندروشه، مرجوعی و آرشیو فروش</span>
              <span className="pw-header-dot">·</span>
              <span>
                <b>{persianNumber(rows.length)}</b> فاکتور
              </span>
            </div>
          </div>
        </div>

        <div className="pw-header-actions">
          {canCreate && (
            <PwButton variant="primary" size="md" icon="plus" onClick={startNewInvoice}>
              صدور فاکتور جدید
            </PwButton>
          )}
          <PwButton
            variant="secondary"
            size="md"
            icon="share"
            onClick={() => setExportStudioOpen(true)}
          >
            خروجی و گزارش
          </PwButton>
          <PwButton
            variant="secondary"
            size="md"
            icon="refresh"
            disabled={archiveLoading}
            onClick={() => void load()}
          >
            {archiveLoading ? 'در حال بارگذاری…' : 'بروزرسانی آرشیو'}
          </PwButton>
        </div>
      </header>

      {/* 2) Unified Tab Switcher — identical to «محصولات و انبار» */}
      <div className="pw-nav-bar">
        <div className="pw-nav-tabs" role="tablist" aria-label="بخش‌های فروش و فاکتورها">
          {canCreate && (
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'issue'}
              className={`pw-nav-tab ${tab === 'issue' ? 'is-active' : ''}`.trim()}
              onClick={() => setTab('issue')}
            >
              <PwIcon name="receipt" size={15} />
              <span>صدور فاکتور</span>
              {lines.length > 0 && (
                <span className="pw-nav-count">{persianNumber(lines.length)} قلم</span>
              )}
            </button>
          )}
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'list'}
            className={`pw-nav-tab ${tab === 'list' ? 'is-active' : ''}`.trim()}
            onClick={() => setTab('list')}
          >
            <PwIcon name="history" size={15} />
            <span>فاکتورهای صادر شده</span>
            <span className="pw-nav-count">{persianNumber(rows.length)}</span>
          </button>
        </div>

        <div className="pw-nav-meta">
          {tab === 'issue' && lines.length > 0 ? (
            <span>
              پیش‌نویس فعال: <b>{persianNumber(lines.length)}</b> قلم · جمع{' '}
              <b>{new Intl.NumberFormat('fa-IR').format(Math.round(total))} ریال</b>
            </span>
          ) : tab === 'list' && statusFilter !== 'all' ? (
            <span>
              فیلتر فعال: <b>{persianNumber(filteredRows.length)}</b> فاکتور
            </span>
          ) : (
            <span>
              {tab === 'issue'
                ? 'ثبت سریع فروش با بارکدخوان و پرداخت چندروشه'
                : 'جست‌وجو، پیگیری بدهی، برگشت جزیی و لینک امن مشتری'}
            </span>
          )}
        </div>
      </div>

      {/* 3) Dismissible Semantic Notice Banner */}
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
          <PwIconButton
            icon="x"
            size="xs"
            label="بستن پیام"
            onClick={() => setNotice(null)}
          />
        </div>
      )}

      {/* 4) Main Tab Content */}
      {tab === 'issue' && canCreate ? (
        <InvoiceIssuePanel
          search={search}
          onSearchChange={setSearch}
          searchRef={searchRef}
          options={options}
          lines={lines}
          onAddLine={addLine}
          onSearchEnterMiss={onSearchEnterMiss}
          onPatchLine={patchLine}
          onRemoveLine={removeLine}
          onResetForm={resetForm}
          pickedCustomer={pickedCustomer}
          onPickCustomer={pickCustomer}
          onClearPickedCustomer={clearPickedCustomer}
          customerQuery={customerQuery}
          onCustomerQueryChange={setCustomerQuery}
          customers={customers}
          noCustomerMatch={noCustomerMatch}
          customerName={customerName}
          onCustomerNameChange={setCustomerName}
          mobile={mobile}
          onMobileChange={setMobile}
          customerAddress={customerAddress}
          onCustomerAddressChange={setCustomerAddress}
          customerBusy={customerBusy}
          onRegisterCustomer={registerCustomer}
          storeAddress={storeAddress}
          storePhone={storePhone}
          discount={discount}
          onDiscountChange={setDiscount}
          discountPercent={discountPercent}
          discountValue={discountValue}
          subtotal={subtotal}
          total={total}
          payments={payments}
          onPaymentsChange={setPayments}
          checksDraft={checksDraft}
          onChecksDraftChange={setChecksDraft}
          scanning={scanning}
          onToggleScanning={() => setScanning((current) => !current)}
          onScannedCode={onScannedCode}
          issuingBusy={issuingBusy}
          onSubmitInvoice={createInvoice}
        />
      ) : (
        <InvoiceArchivePanel
          rows={rows}
          filteredRows={filteredRows}
          issuers={issuers}
          statusFilter={statusFilter}
          onStatusFilterChange={setStatusFilter}
          dateFrom={dateFrom}
          onDateFromChange={setDateFrom}
          dateTo={dateTo}
          onDateToChange={setDateTo}
          issuerFilter={issuerFilter}
          onIssuerFilterChange={setIssuerFilter}
          invoiceQuery={invoiceQuery}
          onInvoiceQueryChange={setInvoiceQuery}
          canCreate={canCreate}
          canPay={canPay}
          canResend={canResend}
          canVoid={canVoid}
          smsSendingId={smsSendingId}
          onClearFilters={clearArchiveFilters}
          onStartNewInvoice={startNewInvoice}
          onOpenExportStudio={() => setExportStudioOpen(true)}
          onOpenViewing={openViewing}
          onDownloadPdf={(invoice) => void downloadInvoicePdf(invoice)}
          onPrintThermal={(invoice) => void openThermalForInvoice(invoice)}
          onOpenLink={(invoice) => {
            setLinkFor(invoice);
            void loadLink(invoice);
          }}
          onQuickPay={openQuickPay}
          onResendSms={(invoice) => void resendSms(invoice)}
          onOpenSmsModal={(invoice) => openSmsModal(invoice)}
          onVoidInvoice={(invoice) => void voidInvoice(invoice)}
        />
      )}

      {/* 5) Unified Modals */}
      {created && (() => {
        const createdAsInvoice: Invoice = {
          id: created.id,
          number: created.number,
          customerName: created.customerName ?? null,
          customerMobile: created.customerMobile ?? null,
          subtotal: String(created.total),
          discount: '0',
          total: String(created.total),
          paidAmount: String(created.paid),
          paymentStatus: created.paid >= created.total ? 'paid' : created.paid > 0 ? 'partial' : 'unpaid',
          status: 'issued',
          issuedAt: new Date().toISOString(),
          itemCount: created.itemCount,
        };
        return (
          <InvoiceCreatedModal
            created={created}
            canResend={canResend}
            smsBusy={smsSendingId === created.id}
            onClose={() => {
              setCreated(null);
              searchRef.current?.focus();
            }}
            onCopyLink={() => copyInvoiceLinkText(created.publicShortCode)}
            onDownloadPdf={() =>
              downloadFile(`/invoices/${created.id}/pdf`, `invoice-${created.number}.pdf`).catch(
                (error: Error) => notify(error.message, 'danger'),
              )
            }
            onPrintThermal={() => openThermalForCreated(created)}
            onQuickSendSms={() => void sendSmsRequest(createdAsInvoice)}
            onOpenSmsModal={() => openSmsModal(createdAsInvoice, created.customerMobile ? 'registered' : 'manual')}
          />
        );
      })()}

      {viewing && (
        <InvoiceDetailModal
          viewing={viewing}
          viewingLoading={viewingLoading}
          canPay={canPay}
          canResend={canResend}
          smsBusy={smsSendingId === viewing.id}
          addressDraft={addressDraft}
          onAddressDraftChange={setAddressDraft}
          addressBusy={addressBusy}
          onSaveAddresses={() => void saveAddresses()}
          onClose={() => setViewing(null)}
          onDownloadPdf={(invoice) => void downloadInvoicePdf(invoice)}
          onPrintThermal={(invoice) => void openThermalForInvoice(invoice)}
          onOpenLink={(invoice) => {
            setLinkFor(invoice);
            void loadLink(invoice);
          }}
          onQuickPay={(invoice) => {
            setViewing(null);
            openQuickPay(invoice);
          }}
          onResendSms={(invoice) => void resendSms(invoice)}
          onOpenSmsModal={(invoice) => openSmsModal(invoice)}
          onOpenReturn={openReturn}
        />
      )}

      {paying && (
        <InvoicePayModal
          paying={paying}
          payments={payments}
          onPaymentsChange={setPayments}
          checksDraft={checksDraft}
          onChecksDraftChange={setChecksDraft}
          payBusy={payBusy}
          onClose={closePayModal}
          onSubmit={() => void submitPay()}
        />
      )}

      {linkFor && (
        <InvoiceLinkModal
          invoice={linkFor}
          linkBusy={linkBusy}
          linkInfo={linkInfo}
          linkMissing={linkMissing}
          canResend={canResend}
          smsBusy={smsSendingId === linkFor.id}
          onClose={() => setLinkFor(null)}
          onCopyLink={() => {
            if (linkInfo) copyInvoiceLinkText(linkInfo.shortCode);
          }}
          onRotateLink={() => void issueLink(linkFor)}
          onResendSms={(invoice) => void resendSms(invoice)}
          onOpenSmsModal={(invoice) => openSmsModal(invoice)}
        />
      )}

      {smsTarget && (
        <InvoiceSmsSendModal
          key={`${smsTarget.invoice.id}:${smsTarget.defaultMode}`}
          invoice={smsTarget.invoice}
          defaultMode={smsTarget.defaultMode}
          busy={smsSendingId === smsTarget.invoice.id}
          onClose={() => setSmsTarget(null)}
          onSend={async (payload) => {
            await sendSmsRequest(smsTarget.invoice, payload);
            setSmsTarget(null);
          }}
        />
      )}

      {returnLine && (
        <InvoiceReturnModal
          returnLine={returnLine}
          returnQty={returnQty}
          onReturnQtyChange={setReturnQty}
          returnReason={returnReason}
          onReturnReasonChange={setReturnReason}
          returnRestock={returnRestock}
          onReturnRestockToggle={() => setReturnRestock((current) => !current)}
          returnBusy={returnBusy}
          onClose={() => setReturnLine(null)}
          onSubmit={() => void submitReturn()}
        />
      )}

      {exportStudioOpen && (
        <InvoiceExportStudioModal
          initialInvoices={rows}
          initialStoreBrand={{
            address: storeAddress,
            phone: storePhone,
            logoUrl: storeLogoUrl,
          }}
          initialDateFrom={dateFrom}
          initialDateTo={dateTo}
          initialPaymentStatus={statusFilter}
          initialIssuer={issuerFilter}
          onInvoicesLoaded={setRows}
          onClose={() => setExportStudioOpen(false)}
        />
      )}

      {thermalInvoice && (
        <ThermalReceiptModal
          invoice={thermalInvoice}
          onClose={() => setThermalInvoice(null)}
        />
      )}
    </section>
  );
}
