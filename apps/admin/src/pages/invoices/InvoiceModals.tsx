import { useEffect, useState } from 'react';
import { formatPersianNumber } from '@salimvand/shared';
import {
  lineRemaining,
  money,
  persianNumber,
  paymentTotal as sumPayments,
  type PaymentRow,
} from '../../lib/invoice-math';
import { FaNumberInput } from '../../components/FaNumberInput';
import {
  PwBadge,
  PwButton,
  PwIcon,
  PwIconButton,
  PwModalBackdrop,
  PwSwitch,
} from '../../components/products-ui';
import {
  escapeHtml,
  formatCustomerMobileFa,
  invoiceNetAmount,
  invoiceRemainingDebt,
  invoiceReturnedTotal,
  isValidIranMobile,
  jalaliDateTime,
  normalizeIranMobileInput,
  PAYMENT_METHODS,
  paymentStatusTone,
  resolveRegisteredInvoiceMobile,
  shortInvoiceLink,
  STATUS_LABELS,
  type CheckDraft,
  type CreatedInvoice,
  type Invoice,
  type InvoiceItemRow,
} from './InvoiceShared';
import { InvoicePaymentBox } from './InvoiceShared';

/* ============================================================================
   1) Issued Invoice Success Modal («فاکتور صادر شد»)
   ============================================================================ */
export function InvoiceCreatedModal({
  created,
  canResend = false,
  smsBusy = false,
  onClose,
  onCopyLink,
  onDownloadPdf,
  onPrintThermal,
  onQuickSendSms,
  onOpenSmsModal,
}: {
  created: CreatedInvoice;
  canResend?: boolean;
  smsBusy?: boolean;
  onClose: () => void;
  onCopyLink: () => void;
  onDownloadPdf: () => void;
  onPrintThermal?: () => void;
  onQuickSendSms?: () => void;
  onOpenSmsModal?: () => void;
}) {
  const debt = Math.max(0, created.total - created.paid);
  const link = shortInvoiceLink(created.publicShortCode);
  const registeredMobile = isValidIranMobile(created.customerMobile)
    ? normalizeIranMobileInput(created.customerMobile ?? '')
    : '';

  return (
    <PwModalBackdrop onClose={onClose}>
      <div
        className="pw-modal inv-modal--sm"
        role="dialog"
        aria-modal="true"
        aria-label="فاکتور صادر شد"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="pw-modal-head">
          <div className="pw-modal-head-main">
            <span
              className="pw-modal-head-icon"
              style={{
                background: 'var(--sv-ok-soft)',
                borderColor: 'var(--pw-ok-border)',
                color: 'var(--sv-ok)',
              }}
            >
              <PwIcon name="check-circle" size={20} />
            </span>
            <div>
              <h2>فاکتور صادر شد</h2>
              <p>شمارهٔ فاکتور {formatPersianNumber(created.number)}</p>
            </div>
          </div>
          <PwIconButton icon="x" label="بستن" onClick={onClose} />
        </div>

        <div className="pw-modal-body">
          <div className="inv-success-hero">
            <span className="inv-success-badge-icon">
              <PwIcon name="check" size={26} />
            </span>
            <h3>فاکتور با موفقیت ثبت شد</h3>
            <p>
              شمارهٔ فاکتور <b>{formatPersianNumber(created.number)}</b>
            </p>

            <div className="inv-success-kv-list">
              <div className="inv-success-kv">
                <span>مبلغ کل فاکتور</span>
                <b>{money(created.total)}</b>
              </div>
              <div className="inv-success-kv">
                <span>مبلغ دریافتی</span>
                <b>{money(created.paid)}</b>
              </div>
              {debt > 0 && (
                <div className="inv-success-kv">
                  <span>باقی‌مانده (بدهی)</span>
                  <b className="is-warn">{money(debt)}</b>
                </div>
              )}
              {created.customerName && (
                <div className="inv-success-kv">
                  <span>مشتری</span>
                  <b>{created.customerName}</b>
                </div>
              )}
              {registeredMobile && (
                <div className="inv-success-kv">
                  <span>شمارهٔ ثبت‌شده</span>
                  <b dir="ltr">{formatCustomerMobileFa(registeredMobile)}</b>
                </div>
              )}
              <div className="inv-success-kv">
                <span>کسر از انبار</span>
                <b>{persianNumber(created.itemCount)} ردیف · ثبت در دفتر تراکنش‌ها</b>
              </div>
            </div>
          </div>

          {registeredMobile && (
            <div className={`inv-sms-created-note ${created.smsQueued ? 'is-ok' : ''}`.trim()}>
              <PwIcon name="sms" size={16} />
              <span>
                {created.smsQueued
                  ? `پیامک لینک فاکتور به شمارهٔ ثبت‌شده (${formatCustomerMobileFa(registeredMobile)}) در صف ارسال قرار گرفت.`
                  : `شمارهٔ ثبت‌شدهٔ مشتری: ${formatCustomerMobileFa(registeredMobile)} — آمادهٔ ارسال پیامک.`}
              </span>
            </div>
          )}

          {created.qrDataUrl && (
            <div className="inv-qr-card">
              <img src={created.qrDataUrl} alt={`QR فاکتور ${formatPersianNumber(created.number)}`} />
              <small>اسکن با دوربین موبایل برای مشاهدهٔ فاکتور آنلاین</small>
            </div>
          )}

          <div className="inv-link-box">
            <input
              readOnly
              dir="ltr"
              aria-label="لینک کوتاه فاکتور صادرشده"
              value={link}
              onFocus={(event) => event.currentTarget.select()}
            />
          </div>
        </div>

        <div className="pw-modal-foot">
          <PwButton variant="primary" size="md" icon="plus" onClick={onClose}>
            فاکتور بعدی
          </PwButton>
          <div className="pw-modal-foot-actions">
            {onPrintThermal && (
              <PwButton variant="primary" size="md" icon="receipt" onClick={onPrintThermal}>
                چاپ حرارتی ۸۰mm
              </PwButton>
            )}
            {canResend && registeredMobile && onQuickSendSms && (
              <PwButton
                variant="primary"
                size="md"
                icon="sms"
                disabled={smsBusy}
                onClick={onQuickSendSms}
              >
                {smsBusy ? 'در حال ارسال…' : `ارسال به ${formatCustomerMobileFa(registeredMobile)}`}
              </PwButton>
            )}
            {canResend && onOpenSmsModal && (
              <PwButton variant="secondary" size="md" icon="phone" onClick={onOpenSmsModal}>
                {registeredMobile ? 'ارسال به شماره دیگر' : 'ارسال پیامک'}
              </PwButton>
            )}
            <PwButton variant="secondary" size="md" icon="printer" onClick={onDownloadPdf}>
              دانلود PDF
            </PwButton>
            <PwButton variant="secondary" size="md" icon="copy" onClick={onCopyLink}>
              کپی لینک
            </PwButton>
            <a
              className="pw-btn pw-btn--accent pw-btn--md"
              href={link}
              target="_blank"
              rel="noreferrer"
            >
              <PwIcon name="external-link" size={15} />
              <span>مشاهده</span>
            </a>
          </div>
        </div>
      </div>
    </PwModalBackdrop>
  );
}

/* ============================================================================
   2) Invoice Detail Modal («جزئیات فاکتور»)
   ============================================================================ */
export function InvoiceDetailModal({
  viewing,
  viewingLoading,
  canPay,
  canResend,
  addressDraft,
  onAddressDraftChange,
  addressBusy,
  onSaveAddresses,
  onClose,
  onDownloadPdf,
  onPrintThermal,
  onOpenLink,
  onQuickPay,
  onResendSms,
  onOpenSmsModal,
  smsBusy = false,
  onOpenReturn,
}: {
  viewing: Invoice;
  viewingLoading: boolean;
  canPay: boolean;
  canResend: boolean;
  addressDraft: { store: string; phone: string; customer: string };
  onAddressDraftChange: (next: { store: string; phone: string; customer: string }) => void;
  addressBusy: boolean;
  onSaveAddresses: () => void;
  onClose: () => void;
  onDownloadPdf: (invoice: Invoice) => void;
  onPrintThermal?: (invoice: Invoice) => void;
  onOpenLink: (invoice: Invoice) => void;
  onQuickPay: (invoice: Invoice) => void;
  onResendSms: (invoice: Invoice) => void;
  onOpenSmsModal?: (invoice: Invoice) => void;
  smsBusy?: boolean;
  onOpenReturn: (invoice: Invoice, item: InvoiceItemRow) => void;
}) {
  const when = jalaliDateTime(viewing.issuedAt);
  const net = invoiceNetAmount(viewing);
  const returned = invoiceReturnedTotal(viewing);
  const debt = invoiceRemainingDebt(viewing);
  const registeredMobile = resolveRegisteredInvoiceMobile(viewing);
  const isVoided = viewing.status === 'voided';

  return (
    <PwModalBackdrop onClose={onClose}>
      <div
        className="pw-modal inv-modal--xl"
        role="dialog"
        aria-modal="true"
        aria-label={`جزئیات فاکتور ${formatPersianNumber(viewing.number)}`}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="pw-modal-head">
          <div className="pw-modal-head-main">
            <span className="pw-modal-head-icon">
              <PwIcon name="receipt" size={19} />
            </span>
            <div>
              <div className="inv-modal-title-row">
                <h2>فاکتور {formatPersianNumber(viewing.number)}</h2>
                <PwBadge tone={isVoided ? 'danger' : 'neutral'}>
                  {STATUS_LABELS[viewing.status] ?? viewing.status}
                </PwBadge>
                <PwBadge tone={paymentStatusTone(viewing)} dot>
                  {STATUS_LABELS[viewing.paymentStatus] ?? viewing.paymentStatus}
                </PwBadge>
                {Number(viewing.discountPercent ?? 0) > 0 && (
                  <PwBadge tone="warn">
                    تخفیف {persianNumber(viewing.discountPercent ?? 0)}٪
                  </PwBadge>
                )}
              </div>
              <div className="inv-detail-meta" style={{ marginTop: 4 }}>
                <span>
                  <PwIcon name="calendar" size={13} />
                  {when.date} {when.time ? `· ${when.time}` : ''}
                </span>
                {viewing.issuedBy?.name && (
                  <span>
                    <PwIcon name="user" size={13} />
                    {viewing.issuedBy.name}
                  </span>
                )}
                <span>
                  <PwIcon name="package" size={13} />
                  {persianNumber(viewing.itemCount ?? viewing.items?.length ?? 0)} قلم
                </span>
              </div>
            </div>
          </div>
          <PwIconButton icon="x" label="بستن جزئیات فاکتور" onClick={onClose} />
        </div>

        <div className="pw-modal-body">
          {viewingLoading && (
            <div className="notice">
              <span className="pw-notice-body">
                <PwIcon name="refresh" size={15} />
                <span>در حال بارگذاری اقلام، پرداخت‌ها و سوابق برگشتی فاکتور…</span>
              </span>
            </div>
          )}

          {/* 4 KPI tiles */}
          <div className="inv-detail-kpis">
            <div className="inv-detail-kpi">
              <small>جمع اقلام</small>
              <strong>{money(viewing.subtotal || viewing.total)}</strong>
            </div>
            <div className="inv-detail-kpi">
              <small>
                تخفیف{' '}
                {Number(viewing.discountPercent ?? 0) > 0
                  ? `(${persianNumber(viewing.discountPercent ?? 0)}٪)`
                  : ''}
              </small>
              <strong>
                {Number(viewing.discount) > 0 ? `−${money(viewing.discount)}` : '—'}
              </strong>
            </div>
            <div className="inv-detail-kpi is-primary">
              <small>مبلغ نهایی فاکتور</small>
              <strong>{money(viewing.total)}</strong>
              {returned > 0 && <em>خالص پس از برگشتی: {money(net)}</em>}
            </div>
            <div className={`inv-detail-kpi ${debt > 0 ? 'is-danger' : 'is-ok'}`.trim()}>
              <small>پرداخت / مانده</small>
              <strong>{money(viewing.paidAmount)}</strong>
              <em>{debt > 0 ? `مانده بدهی: ${money(debt)}` : 'تسویه کامل'}</em>
            </div>
          </div>

          {/* Customer & Store Info Cards */}
          <div className="inv-detail-grid-2">
            <div className="inv-detail-card">
              <div className="inv-detail-card-head">
                <b>
                  <PwIcon name="user" size={14} />
                  مشخصات مشتری
                </b>
                {viewing.customerMobile && (
                  <small dir="ltr">{formatCustomerMobileFa(viewing.customerMobile)}</small>
                )}
              </div>
              <div className="inv-detail-card-body">
                <div className="inv-kv-row">
                  <span>نام</span>
                  <b>{viewing.customerName ?? 'مشتری حضوری'}</b>
                </div>
                <div className="inv-kv-row">
                  <span>موبایل</span>
                  <b dir="ltr">
                    {viewing.customerMobile ? formatCustomerMobileFa(viewing.customerMobile) : '—'}
                  </b>
                </div>
                <div className="inv-kv-row">
                  <span>آدرس</span>
                  <p>{viewing.customerAddress || '—'}</p>
                </div>
                {!isVoided && canPay && debt > 0 && (
                  <div style={{ paddingTop: 4 }}>
                    <PwButton
                      variant="primary"
                      size="sm"
                      icon="wallet"
                      onClick={() => onQuickPay(viewing)}
                    >
                      دریافت بدهی ({money(debt)})
                    </PwButton>
                  </div>
                )}
              </div>
            </div>

            <div className="inv-detail-card">
              <div className="inv-detail-card-head">
                <b>
                  <PwIcon name="store" size={14} />
                  مشخصات فروشگاه
                </b>
                {viewing.storePhone && (
                  <small dir="ltr">{formatCustomerMobileFa(viewing.storePhone)}</small>
                )}
              </div>
              <div className="inv-detail-card-body">
                <div className="inv-kv-row">
                  <span>آدرس</span>
                  <p>{viewing.storeAddress || '—'}</p>
                </div>
                <div className="inv-kv-row">
                  <span>تلفن</span>
                  <p dir="ltr">
                    {viewing.storePhone ? formatCustomerMobileFa(viewing.storePhone) : '—'}
                  </p>
                </div>
                <div className="inv-kv-row">
                  <span>دریافتی</span>
                  <b>{money(viewing.paidAmount)}</b>
                </div>
              </div>
            </div>
          </div>

          {/* Editable Addresses */}
          <div className="inv-detail-card">
            <div className="inv-detail-card-head">
              <b>
                <PwIcon name="map-pin" size={14} />
                ویرایش آدرس‌ها
              </b>
              <small>پس از صدور قابل ویرایش — در PDF و لینک امن اعمال می‌شود</small>
            </div>
            <div className="inv-detail-card-body">
              <div className="inv-addr-grid">
                <label className="inv-field">
                  <span>آدرس فروشگاه</span>
                  <textarea
                    className="inv-textarea-sm"
                    rows={2}
                    value={addressDraft.store}
                    onChange={(event) =>
                      onAddressDraftChange({ ...addressDraft, store: event.target.value })
                    }
                    placeholder="آدرس فروشگاه"
                  />
                </label>
                <label className="inv-field">
                  <span>شماره تماس فروشگاه</span>
                  <input
                    className="inv-input-sm"
                    dir="ltr"
                    value={addressDraft.phone}
                    onChange={(event) =>
                      onAddressDraftChange({ ...addressDraft, phone: event.target.value })
                    }
                    placeholder="0912..."
                  />
                </label>
                <label className="inv-field">
                  <span>آدرس مشتری</span>
                  <textarea
                    className="inv-textarea-sm"
                    rows={2}
                    value={addressDraft.customer}
                    onChange={(event) =>
                      onAddressDraftChange({ ...addressDraft, customer: event.target.value })
                    }
                    placeholder="آدرس تحویل مشتری"
                  />
                </label>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <PwButton
                  variant="primary"
                  size="sm"
                  icon="check"
                  disabled={addressBusy}
                  onClick={onSaveAddresses}
                >
                  {addressBusy ? 'در حال ذخیره…' : 'ذخیره آدرس‌ها'}
                </PwButton>
              </div>
            </div>
          </div>

          {/* Invoice Items Table */}
          <div className="inv-detail-card">
            <div className="inv-detail-card-head">
              <b>
                <PwIcon name="basket" size={14} />
                اقلام فاکتور
              </b>
              <PwBadge tone="neutral">
                {persianNumber(viewing.items?.length ?? viewing.itemCount ?? 0)} ردیف
              </PwBadge>
            </div>
            <div className="inv-detail-tbl-wrap">
              <table className="inv-detail-tbl">
                <thead>
                  <tr>
                    <th>شرح کالا</th>
                    <th>برند</th>
                    <th className="is-c">تعداد</th>
                    <th className="is-l">فی (ریال)</th>
                    <th className="is-l">مبلغ ردیف</th>
                    <th className="is-c">عملیات</th>
                  </tr>
                </thead>
                <tbody>
                  {viewing.items && viewing.items.length > 0 ? (
                    viewing.items.map((item) => {
                      const rq = item.returnedQuantity ?? 0;
                      const rem = lineRemaining(item.quantity, rq);
                      return (
                        <tr key={item.id}>
                          <td>
                            <b>{item.productName}</b>
                            {rq > 0 && (
                              <span style={{ marginInlineStart: 8 }}>
                                <PwBadge tone="warn">{persianNumber(rq)} برگشتی</PwBadge>
                              </span>
                            )}
                          </td>
                          <td>
                            <PwBadge tone="brand">
                              {item.inventoryItem?.brand?.name ?? '—'}
                            </PwBadge>
                          </td>
                          <td className="is-c">{persianNumber(item.quantity)}</td>
                          <td className="is-l">{money(item.unitPrice)}</td>
                          <td className="is-l">
                            <b>{money(item.lineTotal)}</b>
                          </td>
                          <td className="is-c">
                            {!isVoided && rem > 0 ? (
                              <PwButton
                                variant="secondary"
                                size="xs"
                                icon="return"
                                onClick={() => onOpenReturn(viewing, item)}
                              >
                                برگشت
                              </PwButton>
                            ) : (
                              <span style={{ color: 'var(--sv-text-3)' }}>—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={6} className="is-c" style={{ padding: 20, color: 'var(--sv-text-3)' }}>
                        {viewing.items ? 'اقلامی ثبت نشده است' : 'در حال بارگذاری اقلام…'}
                      </td>
                    </tr>
                  )}
                </tbody>
                <tfoot>
                  <tr>
                    <td>جمع اقلام</td>
                    <td />
                    <td />
                    <td />
                    <td className="is-l">
                      <b>{money(viewing.subtotal || viewing.total)}</b>
                    </td>
                    <td />
                  </tr>
                  {Number(viewing.discount) > 0 && (
                    <tr className="is-disc">
                      <td>
                        تخفیف{' '}
                        {Number(viewing.discountPercent ?? 0) > 0
                          ? `${persianNumber(viewing.discountPercent ?? 0)}٪`
                          : ''}
                      </td>
                      <td>
                        {Number(viewing.discountPercent ?? 0) > 0
                          ? `${persianNumber(viewing.discountPercent ?? 0)}٪ از جمع`
                          : 'مبلغ ثابت'}
                      </td>
                      <td />
                      <td />
                      <td className="is-l">
                        <b>−{money(viewing.discount)}</b>
                      </td>
                      <td />
                    </tr>
                  )}
                  <tr className="is-grand">
                    <td>مبلغ نهایی فاکتور</td>
                    <td />
                    <td />
                    <td />
                    <td className="is-l">
                      <b>{money(viewing.total)}</b>
                    </td>
                    <td />
                  </tr>
                  {returned > 0 && (
                    <tr>
                      <td>خالص پس از برگشتی</td>
                      <td>
                        <PwBadge tone="warn">برگشتی {money(returned)}</PwBadge>
                      </td>
                      <td />
                      <td />
                      <td className="is-l">
                        <b>{money(net)}</b>
                      </td>
                      <td />
                    </tr>
                  )}
                </tfoot>
              </table>
            </div>
          </div>

          {/* Payments & Returns Lists */}
          <div className="inv-detail-grid-2">
            <div className="inv-detail-card">
              <div className="inv-detail-card-head">
                <b>
                  <PwIcon name="wallet" size={14} />
                  پرداخت‌های ثبت‌شده
                </b>
                <PwBadge tone="neutral">{persianNumber(viewing.payments?.length ?? 0)}</PwBadge>
              </div>
              <div className="inv-detail-card-body">
                {viewing.payments?.length ? (
                  <div className="inv-detail-list">
                    {viewing.payments.map((payment, idx) => (
                      <div className="inv-detail-list-row" key={idx}>
                        <div>
                          <b>
                            {PAYMENT_METHODS.find((m) => m.value === payment.method)?.label ??
                              payment.method}
                          </b>
                          <small>
                            {payment.receivedAt || payment.paidAt
                              ? new Date((payment.receivedAt ?? payment.paidAt) as string).toLocaleDateString('fa-IR')
                              : '—'}
                          </small>
                        </div>
                        <strong>{money(payment.amount)}</strong>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p style={{ margin: 0, fontSize: 12, color: 'var(--sv-text-3)' }}>
                    پرداختی ثبت نشده است.
                  </p>
                )}
              </div>
            </div>

            <div className="inv-detail-card">
              <div className="inv-detail-card-head">
                <b>
                  <PwIcon name="return" size={14} />
                  برگشتی‌های کالا
                </b>
                {returned > 0 ? (
                  <PwBadge tone="warn">{money(returned)}</PwBadge>
                ) : (
                  <PwBadge tone="neutral">۰</PwBadge>
                )}
              </div>
              <div className="inv-detail-card-body">
                {viewing.returns?.length ? (
                  <div className="inv-detail-list">
                    {viewing.returns.map((record) => {
                      const line = (viewing.items ?? []).find(
                        (it) => it.id === record.invoiceItemId,
                      );
                      return (
                        <div className="inv-detail-list-row" key={record.id}>
                          <div>
                            <b>
                              {line?.productName ?? '—'} · {persianNumber(record.quantity)} عدد
                            </b>
                            <small>
                              {new Date(record.createdAt).toLocaleDateString('fa-IR')} ·{' '}
                              {record.restock ? 'بازگشت به انبار' : 'ضایعات (خراب)'} · {record.reason}
                            </small>
                          </div>
                          <strong>{money(record.refundAmount)}</strong>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p style={{ margin: 0, fontSize: 12, color: 'var(--sv-text-3)' }}>
                    برگشتی ثبت نشده است.
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="pw-modal-foot">
          <PwButton variant="secondary" size="md" onClick={onClose}>
            بستن
          </PwButton>
          <div className="pw-modal-foot-actions">
            {onPrintThermal && (
              <PwButton
                variant="primary"
                size="md"
                icon="receipt"
                onClick={() => onPrintThermal(viewing)}
              >
                چاپ حرارتی ۸۰mm
              </PwButton>
            )}
            <PwButton
              variant="secondary"
              size="md"
              icon="printer"
              onClick={() => onDownloadPdf(viewing)}
            >
              دانلود PDF
            </PwButton>
            {!isVoided && canResend && registeredMobile && (
              <PwButton
                variant="primary"
                size="md"
                icon="sms"
                disabled={smsBusy}
                onClick={() => onResendSms(viewing)}
              >
                {smsBusy
                  ? 'در حال ارسال…'
                  : `ارسال پیامک به ${formatCustomerMobileFa(registeredMobile)}`}
              </PwButton>
            )}
            {!isVoided && canResend && (
              <PwButton
                variant="secondary"
                size="md"
                icon={registeredMobile ? 'phone' : 'sms'}
                onClick={() => (onOpenSmsModal ? onOpenSmsModal(viewing) : onResendSms(viewing))}
              >
                {registeredMobile ? 'ارسال به شماره دیگر' : 'ارسال پیامک'}
              </PwButton>
            )}
            {!isVoided && (
              <PwButton
                variant="accent"
                size="md"
                icon="link"
                onClick={() => onOpenLink(viewing)}
              >
                لینک امن مشتری
              </PwButton>
            )}
            {!isVoided && canPay && debt > 0 && (
              <PwButton
                variant="primary"
                size="md"
                icon="wallet"
                onClick={() => onQuickPay(viewing)}
              >
                دریافت بدهی
              </PwButton>
            )}
          </div>
        </div>
      </div>
    </PwModalBackdrop>
  );
}

/* ============================================================================
   3) Quick Debt Payment Modal («ثبت پرداخت فاکتور»)
   ============================================================================ */
export function InvoicePayModal({
  paying,
  payments,
  onPaymentsChange,
  checksDraft,
  onChecksDraftChange,
  payBusy,
  onClose,
  onSubmit,
}: {
  paying: Invoice;
  payments: PaymentRow[];
  onPaymentsChange: (updater: (current: PaymentRow[]) => PaymentRow[]) => void;
  checksDraft: CheckDraft[];
  onChecksDraftChange: (updater: (current: CheckDraft[]) => CheckDraft[]) => void;
  payBusy: boolean;
  onClose: () => void;
  onSubmit: () => void;
}) {
  const net = invoiceNetAmount(paying);
  const returned = invoiceReturnedTotal(paying);
  const paidAlready = Number(paying.paidAmount || 0);
  const remaining = Math.max(0, net - paidAlready);
  const enteredNow = sumPayments(payments);
  const valid = payments.some((row) => Number(row.amount) > 0) && enteredNow <= remaining;

  return (
    <PwModalBackdrop onClose={onClose} closeDisabled={payBusy}>
      <div
        className="pw-modal inv-modal--md"
        role="dialog"
        aria-modal="true"
        aria-label="ثبت پرداخت"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="pw-modal-head">
          <div className="pw-modal-head-main">
            <span className="pw-modal-head-icon">
              <PwIcon name="wallet" size={19} />
            </span>
            <div>
              <h2>ثبت پرداخت فاکتور {formatPersianNumber(paying.number)}</h2>
              <p>ثبت دریافت نقدی، کارت‌خوان، واریز بانکی یا چک برای مانده فاکتور</p>
            </div>
          </div>
          <PwIconButton icon="x" label="بستن" disabled={payBusy} onClick={onClose} />
        </div>

        <div className="pw-modal-body">
          <div className="inv-pay-summary">
            <div className="inv-sum-row">
              <span>مبلغ خالص فاکتور</span>
              <b>{money(net)}</b>
            </div>
            {returned > 0 && (
              <div className="inv-sum-row">
                <span>کسر مرجوعی‌ها</span>
                <b>{money(returned)}</b>
              </div>
            )}
            <div className="inv-sum-row">
              <span>دریافت‌شده تاکنون</span>
              <b>{money(paidAlready)}</b>
            </div>
            <div className="inv-grand-box">
              <span>مانده قابل تسویه</span>
              <strong>{money(remaining)}</strong>
            </div>
          </div>

          <InvoicePaymentBox
            payments={payments}
            onPaymentsChange={onPaymentsChange}
            checksDraft={checksDraft}
            onChecksDraftChange={onChecksDraftChange}
            totalDue={remaining}
          />

          {enteredNow > remaining && (
            <div className="pw-notice pw-notice--danger" role="alert">
              <span className="pw-notice-body">
                <PwIcon name="alert" size={15} />
                <span>مبلغ واردشده ({money(enteredNow)}) بیشتر از ماندهٔ فاکتور است.</span>
              </span>
            </div>
          )}
        </div>

        <div className="pw-modal-foot">
          <PwButton
            variant="primary"
            size="md"
            icon="check-circle"
            disabled={!valid || payBusy}
            onClick={onSubmit}
          >
            {payBusy ? 'در حال ثبت پرداخت…' : 'ثبت پرداخت'}
          </PwButton>
          <PwButton variant="secondary" size="md" disabled={payBusy} onClick={onClose}>
            انصراف
          </PwButton>
        </div>
      </div>
    </PwModalBackdrop>
  );
}

/* ============================================================================
   4) Secure Public Link Modal («لینک امن فاکتور»)
   ============================================================================ */
export function InvoiceLinkModal({
  invoice,
  linkBusy,
  linkInfo,
  linkMissing = null,
  canResend = false,
  smsBusy = false,
  onClose,
  onCopyLink,
  onRotateLink,
  onResendSms,
  onOpenSmsModal,
}: {
  invoice: Invoice;
  linkBusy: boolean;
  linkInfo: {
    shortCode: string;
    token: string;
    expiresAt: string | null;
    qrDataUrl?: string;
  } | null;
  linkMissing?: 'not_stored' | 'expired' | null;
  canResend?: boolean;
  smsBusy?: boolean;
  onClose: () => void;
  onCopyLink: () => void;
  onRotateLink: () => void;
  onResendSms?: (invoice: Invoice) => void;
  onOpenSmsModal?: (invoice: Invoice) => void;
}) {
  const registeredMobile = resolveRegisteredInvoiceMobile(invoice);
  const isVoided = invoice.status === 'voided';
  return (
    <PwModalBackdrop onClose={onClose}>
      <div
        className="pw-modal inv-modal--sm"
        role="dialog"
        aria-modal="true"
        aria-label={`لینک فاکتور ${formatPersianNumber(invoice.number)}`}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="pw-modal-head">
          <div className="pw-modal-head-main">
            <span className="pw-modal-head-icon">
              <PwIcon name="link" size={18} />
            </span>
            <div>
              <h2>لینک امن فاکتور {formatPersianNumber(invoice.number)}</h2>
              <p>لینک کوتاه اختصاصی و قابل اسکن برای مشتری</p>
            </div>
          </div>
          <PwIconButton icon="x" label="بستن" onClick={onClose} />
        </div>

        <div className="pw-modal-body">
          {linkBusy && !linkInfo && (
            <p style={{ margin: 0, color: 'var(--sv-text-2)', fontSize: 13 }}>
              در حال صدور لینک امن…
            </p>
          )}
          {!linkBusy && !linkInfo && linkMissing && (
            <>
              <div className="pw-notice pw-notice--info">
                <span className="pw-notice-body">
                  <PwIcon name="info" size={15} />
                  <span>
                    {linkMissing === 'expired'
                      ? 'مهلت لینک این فاکتور تمام شده است. برای ساخت لینک تازه از دکمهٔ زیر استفاده کنید.'
                      : 'لینک ذخیره‌شدهٔ این فاکتور در دسترس نیست (فاکتور قبل از ذخیرهٔ لینک صادر شده). برای ساخت لینک تازه از دکمهٔ زیر استفاده کنید.'}
                  </span>
                </span>
              </div>
              <div>
                <PwButton
                  variant="accent"
                  size="sm"
                  icon="refresh"
                  disabled={linkBusy}
                  onClick={onRotateLink}
                >
                  ساخت لینک تازه
                </PwButton>
              </div>
            </>
          )}
          {!linkBusy && !linkInfo && !linkMissing && (
            <p style={{ margin: 0, color: 'var(--sv-text-3)', fontSize: 13 }}>
              لینکی صادر نشد.
            </p>
          )}
          {linkInfo && (
            <>
              <div className="pw-notice pw-notice--info">
                <span className="pw-notice-body">
                  <PwIcon name="info" size={15} />
                  <span>
                    این همان لینکی است که با فاکتور برای مشتری ارسال شده است. لینک فقط با دکمهٔ
                    «لینک جدید» عوض می‌شود و در آن صورت لینک قبلی باطل می‌شود.
                  </span>
                </span>
              </div>

              <div className="inv-link-box">
                <code>{shortInvoiceLink(linkInfo.shortCode)}</code>
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <PwButton variant="primary" size="sm" icon="copy" onClick={onCopyLink}>
                  کپی لینک
                </PwButton>
                <a
                  className="pw-btn pw-btn--secondary pw-btn--sm"
                  href={shortInvoiceLink(linkInfo.shortCode)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <PwIcon name="external-link" size={14} />
                  <span>بازکردن آنلاین</span>
                </a>
                <PwButton
                  variant="accent"
                  size="sm"
                  icon="refresh"
                  disabled={linkBusy}
                  onClick={onRotateLink}
                >
                  لینک جدید (ابطال قبلی)
                </PwButton>
              </div>

              {linkInfo.qrDataUrl && (
                <div className="inv-qr-card">
                  <img
                    src={linkInfo.qrDataUrl}
                    alt={`QR لینک فاکتور ${formatPersianNumber(invoice.number)}`}
                  />
                  <small>اسکن با دوربین موبایل مشتری</small>
                </div>
              )}

              {!isVoided && canResend && (onResendSms || onOpenSmsModal) && (
                <div className="inv-sms-quick-row">
                  {registeredMobile && onResendSms && (
                    <PwButton
                      variant="primary"
                      size="sm"
                      icon="sms"
                      disabled={smsBusy}
                      onClick={() => onResendSms(invoice)}
                    >
                      {smsBusy
                        ? 'در حال ارسال…'
                        : `ارسال پیامک به ${formatCustomerMobileFa(registeredMobile)}`}
                    </PwButton>
                  )}
                  {onOpenSmsModal && (
                    <PwButton
                      variant="secondary"
                      size="sm"
                      icon="phone"
                      onClick={() => onOpenSmsModal(invoice)}
                    >
                      {registeredMobile ? 'ارسال به شماره دیگر / دستی' : 'ارسال پیامک به مشتری'}
                    </PwButton>
                  )}
                </div>
              )}

              <p style={{ margin: 0, fontSize: 12.5, color: 'var(--sv-text-2)' }}>
                اعتبار لینک تا:{' '}
                <b>
                  {linkInfo.expiresAt
                    ? new Date(linkInfo.expiresAt).toLocaleDateString('fa-IR')
                    : '—'}
                </b>{' '}
                (۳۰ روز)
              </p>
            </>
          )}
        </div>
      </div>
    </PwModalBackdrop>
  );
}

/* ============================================================================
   4.5) Smart Invoice SMS Send Modal («ارسال پیامک فاکتور»)
   Two clear options when mobile is registered:
     - ارسال به شماره ثبت‌شده در فاکتور
     - ارسال به شماره دستی
   ============================================================================ */
export function InvoiceSmsSendModal({
  invoice,
  defaultMode,
  busy,
  onClose,
  onSend,
}: {
  invoice: Invoice;
  defaultMode?: 'registered' | 'manual';
  busy: boolean;
  onClose: () => void;
  onSend: (payload: { mobile?: string; saveMobile: boolean }) => Promise<void> | void;
}) {
  const registeredMobile = resolveRegisteredInvoiceMobile(invoice);
  const customerName = invoice.customerName?.trim() || invoice.customer?.name?.trim() || '';
  const [mode, setMode] = useState<'registered' | 'manual'>(() => {
    if (defaultMode === 'manual') return 'manual';
    if (defaultMode === 'registered' && registeredMobile) return 'registered';
    return registeredMobile ? 'registered' : 'manual';
  });
  const [manualMobile, setManualMobile] = useState('');
  const [saveManualOnInvoice, setSaveManualOnInvoice] = useState(!registeredMobile);
  const [localError, setLocalError] = useState('');
  const isVoided = invoice.status === 'voided';

  useEffect(() => {
    setLocalError('');
  }, [mode, manualMobile]);

  const handleSubmit = () => {
    if (isVoided) {
      setLocalError('برای فاکتور باطل‌شده پیامک ارسال نمی‌شود.');
      return;
    }
    if (mode === 'registered') {
      if (!registeredMobile) {
        setLocalError('شمارهٔ معتبری روی فاکتور ثبت نشده است.');
        return;
      }
      void onSend({ saveMobile: true });
      return;
    }
    const normalized = normalizeIranMobileInput(manualMobile);
    if (!/^09\d{9}$/.test(normalized)) {
      setLocalError('شماره موبایل باید با ۰۹ شروع شود و ۱۱ رقم باشد.');
      return;
    }
    void onSend({ mobile: normalized, saveMobile: saveManualOnInvoice });
  };

  return (
    <PwModalBackdrop onClose={busy ? () => undefined : onClose} closeDisabled={busy}>
      <div
        className="pw-modal inv-modal--sm"
        role="dialog"
        aria-modal="true"
        aria-label={`ارسال پیامک فاکتور ${formatPersianNumber(invoice.number)}`}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="pw-modal-head">
          <div className="pw-modal-head-main">
            <span className="pw-modal-head-icon">
              <PwIcon name="sms" size={18} />
            </span>
            <div>
              <h2>ارسال پیامک فاکتور {formatPersianNumber(invoice.number)}</h2>
              <p>
                {customerName ? `مشتری: ${customerName}` : 'انتخاب شمارهٔ گیرنده برای ارسال لینک فاکتور'}
              </p>
            </div>
          </div>
          <PwIconButton icon="x" label="بستن" disabled={busy} onClick={onClose} />
        </div>

        <div className="pw-modal-body">
          {isVoided ? (
            <div className="pw-notice pw-notice--warn">
              <span className="pw-notice-body">
                <PwIcon name="alert" size={15} />
                <span>این فاکتور باطل شده است و امکان ارسال پیامک ندارد.</span>
              </span>
            </div>
          ) : (
            <>
              {registeredMobile && (
                <div className="inv-sms-options" role="radiogroup" aria-label="نحوهٔ ارسال پیامک">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={mode === 'registered'}
                    className={`inv-sms-option ${mode === 'registered' ? 'is-selected' : ''}`.trim()}
                    onClick={() => setMode('registered')}
                  >
                    <span className="inv-sms-radio-dot" aria-hidden="true" />
                    <span className="inv-sms-option-body">
                      <span className="inv-sms-option-title">
                        ارسال به شماره ثبت‌شده در فاکتور
                        <PwBadge tone="ok" icon="check">
                          ثبت‌شده
                        </PwBadge>
                      </span>
                      <span className="inv-sms-option-desc">
                        {customerName ? `${customerName} · ` : ''}
                        <b dir="ltr">{formatCustomerMobileFa(registeredMobile)}</b>
                      </span>
                    </span>
                  </button>

                  <button
                    type="button"
                    role="radio"
                    aria-checked={mode === 'manual'}
                    className={`inv-sms-option ${mode === 'manual' ? 'is-selected' : ''}`.trim()}
                    onClick={() => setMode('manual')}
                  >
                    <span className="inv-sms-radio-dot" aria-hidden="true" />
                    <span className="inv-sms-option-body">
                      <span className="inv-sms-option-title">ارسال به شماره دستی</span>
                      <span className="inv-sms-option-desc">
                        وارد کردن شمارهٔ دیگر بدون نیاز به تغییر شمارهٔ اصلی (یا با ذخیره روی فاکتور)
                      </span>
                    </span>
                  </button>
                </div>
              )}

              {!registeredMobile && (
                <div className="pw-notice pw-notice--info">
                  <span className="pw-notice-body">
                    <PwIcon name="info" size={15} />
                    <span>برای این فاکتور شماره موبایلی ثبت نشده است؛ شمارهٔ گیرنده را وارد کنید.</span>
                  </span>
                </div>
              )}

              {mode === 'manual' && (
                <div className="inv-sms-manual-box">
                  <label className="inv-field">
                    <span>شمارهٔ موبایل گیرنده</span>
                    <input
                      className="inv-input-sm"
                      dir="ltr"
                      inputMode="tel"
                      autoFocus
                      aria-label="شماره موبایل دستی گیرنده"
                      placeholder="09123456789"
                      value={formatPersianNumber(manualMobile)}
                      onChange={(event) =>
                        setManualMobile(normalizeIranMobileInput(event.target.value))
                      }
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' && !busy) {
                          event.preventDefault();
                          handleSubmit();
                        }
                      }}
                    />
                  </label>
                  {registeredMobile && (
                    <PwSwitch
                      checked={saveManualOnInvoice}
                      onChange={() => setSaveManualOnInvoice((cur) => !cur)}
                      labelOn="ذخیره به‌عنوان شمارهٔ فاکتور"
                      labelOff="فقط ارسال به این شماره (بدون تغییر شمارهٔ فاکتور)"
                      ariaLabel="ذخیره شمارهٔ دستی روی فاکتور"
                    />
                  )}
                </div>
              )}

              {localError && (
                <div className="pw-notice pw-notice--danger" role="alert">
                  <span className="pw-notice-body">
                    <PwIcon name="alert" size={15} />
                    <span>{localError}</span>
                  </span>
                </div>
              )}
            </>
          )}
        </div>

        <div className="pw-modal-foot">
          <PwButton variant="secondary" size="md" disabled={busy} onClick={onClose}>
            انصراف
          </PwButton>
          {!isVoided && (
            <PwButton
              variant="primary"
              size="md"
              icon="sms"
              disabled={busy}
              onClick={handleSubmit}
            >
              {busy
                ? 'در حال ارسال…'
                : mode === 'registered' && registeredMobile
                  ? `ارسال به ${formatCustomerMobileFa(registeredMobile)}`
                  : 'ارسال پیامک فاکتور'}
            </PwButton>
          )}
        </div>
      </div>
    </PwModalBackdrop>
  );
}

/* ============================================================================
   5) Partial Return Modal («برگشت جزیی قلم»)
   ============================================================================ */
export function InvoiceReturnModal({
  returnLine,
  returnQty,
  onReturnQtyChange,
  returnReason,
  onReturnReasonChange,
  returnRestock,
  onReturnRestockToggle,
  returnBusy,
  onClose,
  onSubmit,
}: {
  returnLine: { invoice: Invoice; item: InvoiceItemRow };
  returnQty: string;
  onReturnQtyChange: (next: string) => void;
  returnReason: string;
  onReturnReasonChange: (next: string) => void;
  returnRestock: boolean;
  onReturnRestockToggle: () => void;
  returnBusy: boolean;
  onClose: () => void;
  onSubmit: () => void;
}) {
  const item = returnLine.item;
  const alreadyReturned = item.returnedQuantity ?? 0;
  const maxReturnable = Math.max(0, item.quantity - alreadyReturned);
  const refundAmount = Number(item.unitPrice) * (Number(returnQty) || 0);

  return (
    <PwModalBackdrop onClose={onClose} closeDisabled={returnBusy}>
      <div
        className="pw-modal inv-modal--md"
        role="dialog"
        aria-modal="true"
        aria-label={`ثبت برگشت ${item.productName}`}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="pw-modal-head">
          <div className="pw-modal-head-main">
            <span className="pw-modal-head-icon">
              <PwIcon name="return" size={18} />
            </span>
            <div>
              <h2>برگشت جزیی قلم</h2>
              <p>{item.productName}</p>
            </div>
          </div>
          <PwIconButton icon="x" label="بستن" disabled={returnBusy} onClick={onClose} />
        </div>

        <div className="pw-modal-body">
          <div className="pw-notice pw-notice--info">
            <span className="pw-notice-body">
              <PwIcon name="info" size={15} />
              <span>
                از {persianNumber(item.quantity)} عددِ این قلم در فاکتور،{' '}
                {persianNumber(alreadyReturned)} عدد برگشت خورده است. حداکثر{' '}
                {persianNumber(maxReturnable)} عدد می‌توانید برگشت بزنید و باقی در فاکتور می‌ماند.
              </span>
            </span>
          </div>

          <div className="inv-return-form">
            <label className="inv-field">
              <span>تعداد برگشتی (حداکثر {persianNumber(maxReturnable)})</span>
              <FaNumberInput
                className="inv-money-input"
                value={returnQty}
                placeholder="۱"
                onChange={(plain) => onReturnQtyChange(plain)}
              />
            </label>

            <label className="inv-field">
              <span>دلیل مرجوعی (الزامی)</span>
              <input
                className="pw-input"
                value={returnReason}
                onChange={(event) => onReturnReasonChange(event.target.value)}
                placeholder="مثلاً: ناسازگاری با خودرو / خرابی / توافق با مشتری"
              />
            </label>

            <div className="inv-restock-box">
              <div className="inv-restock-box-text">
                <b>
                  {returnRestock
                    ? 'قطعه سالم است و به موجودی انبار برمی‌گردد'
                    : 'قطعه خراب است و به انبار برنمی‌گردد'}
                </b>
                <small>
                  {returnRestock
                    ? 'با ثبت برگشت، موجودی فروشندگی این قلم دوباره افزایش می‌یابد.'
                    : 'در حالت ضایعات، موجودی انبار زیاد نمی‌شود و فقط مبلغ فاکتور کسر می‌گردد.'}
                </small>
              </div>
              <PwSwitch
                checked={returnRestock}
                onChange={onReturnRestockToggle}
                labelOn="بازگشت به انبار"
                labelOff="ضایعات / خراب"
                ariaLabel="بازگشت کالا به موجودی انبار"
              />
            </div>

            <div className="inv-refund-preview">
              <span>مبلغ کسرشده از فاکتور</span>
              <strong>{money(refundAmount)}</strong>
            </div>
          </div>
        </div>

        <div className="pw-modal-foot">
          <PwButton
            variant="primary"
            size="md"
            icon="return"
            disabled={returnBusy}
            onClick={onSubmit}
          >
            {returnBusy ? 'در حال ثبت…' : 'ثبت برگشت و چاپ رسید'}
          </PwButton>
          <PwButton variant="secondary" size="md" disabled={returnBusy} onClick={onClose}>
            انصراف
          </PwButton>
        </div>
      </div>
    </PwModalBackdrop>
  );
}

/** Safe printable Persian return receipt (escapes customer/reason text). */
export function printReturnReceiptHtml(
  invoice: Invoice,
  item: InvoiceItemRow,
  quantity: number,
  reason: string,
  restock: boolean,
) {
  const win = window.open('', '_blank', 'width=800,height=700');
  if (!win) return;
  const date = new Intl.DateTimeFormat('fa-IR', { dateStyle: 'full', timeStyle: 'short' }).format(
    new Date(),
  );
  win.document.write(
    `<!doctype html><html dir="rtl"><head><meta charset="utf-8"><title>رسید مرجوعی ${escapeHtml(invoice.number)}</title><style>body{font-family:Vazirmatn,Tahoma,sans-serif;color:#0b1c2f;padding:28px;max-width:760px;margin:auto}.head{display:flex;justify-content:space-between;border-bottom:3px solid #0d2b4b;padding-bottom:14px}.brand{font-size:21px;font-weight:800;color:#0d2b4b}h1{font-size:19px;margin:28px 0 8px}.meta{color:#4a5f79;font-size:12px;margin-bottom:20px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #dce4ee;padding:10px;text-align:right}th{background:#f3f6fa}.note{margin-top:20px;padding:12px;background:#f7fafd;border:1px solid #dce4ee;border-radius:8px;font-size:12px}.sign{display:flex;justify-content:space-between;margin-top:70px;font-size:12px;color:#4a5f79}@media print{body{padding:0}}</style></head><body><div class="head"><span class="brand">فروشگاه سلیم وند</span><span>رسید مرجوعی کالا</span></div><h1>رسید مرجوعی فاکتور ${escapeHtml(invoice.number)}</h1><div class="meta">مشتری: ${escapeHtml(invoice.customerName ?? 'حضوری')} · تاریخ ثبت: ${escapeHtml(date)}</div><table><thead><tr><th>محصول</th><th>تعداد</th><th>مبلغ برگشت</th><th>مقصد کالا</th></tr></thead><tbody><tr><td>${escapeHtml(item.productName)}</td><td>${quantity}</td><td>${escapeHtml(money(Number(item.unitPrice) * quantity))}</td><td>${restock ? 'بازگشت به انبار' : 'ضایعات'}</td></tr></tbody></table><div class="note"><b>دلیل مرجوعی:</b> ${escapeHtml(reason)}</div><div class="sign"><span>امضای مشتری</span><span>امضای فروشگاه</span></div><script>window.onload=()=>setTimeout(()=>window.print(),250)</script></body></html>`,
  );
  win.document.close();
}
