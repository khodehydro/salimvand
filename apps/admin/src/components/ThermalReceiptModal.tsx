import { useEffect, useState } from 'react';
import { formatGroupedPersian, formatPersianNumber } from '@salimvand/shared';
import {
  PwButton,
  PwIcon,
  PwIconButton,
  PwModalBackdrop,
  PwSegmented,
} from './products-ui';
import {
  buildThermalInvoiceHtml,
  buildThermalInvoiceText,
  formatThermalJalaliDateTime,
  formatThermalRial,
  printThermalHtml,
  type ThermalInvoiceData,
  type ThermalPaperWidth,
} from '../lib/thermal-receipt';
import '../pages/cashbox-workspace.css';

const FOOTER_STORAGE_KEY = 'salimvand.thermal.footerNote';

export function ThermalReceiptModal({
  invoice,
  onClose,
  storeName,
}: {
  invoice: ThermalInvoiceData;
  onClose: () => void;
  storeName?: string;
}) {
  const [width, setWidth] = useState<ThermalPaperWidth>('80mm');
  const [copies, setCopies] = useState<'1' | '2'>('1');
  const [showQr, setShowQr] = useState(true);
  const [showPhone, setShowPhone] = useState(true);
  const [showAddress, setShowAddress] = useState(true);
  const [footerNote, setFooterNote] = useState(() => {
    try {
      return (
        localStorage.getItem(FOOTER_STORAGE_KEY) ||
        invoice.footerNote ||
        'از خرید شما سپاسگزاریم · کالای فروخته‌شده تا ۷ روز با فاکتور باز و پلمپ قابل تعویض است.'
      );
    } catch {
      return 'از خرید شما سپاسگزاریم · کالای فروخته‌شده تا ۷ روز با فاکتور باز و پلمپ قابل تعویض است.';
    }
  });
  const [feedback, setFeedback] = useState<{ text: string; tone: 'ok' | 'danger' } | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(FOOTER_STORAGE_KEY, footerNote);
    } catch {
      // Storage unavailable in private browsing
    }
  }, [footerNote]);

  const mergedInvoice: ThermalInvoiceData = {
    ...invoice,
    storeName: invoice.storeName || storeName || 'فروشگاه لوازم یدکی سلیم‌وند',
  };

  const totalNum = Math.max(0, Math.round(Number(mergedInvoice.total) || 0));
  const discountNum = Math.max(0, Math.round(Number(mergedInvoice.discount) || 0));
  const paidNum = Math.max(0, Math.round(Number(mergedInvoice.paidAmount) || 0));
  const returnedNum = Math.max(0, Math.round(Number(mergedInvoice.returnedTotal) || 0));
  const netPayable = Math.max(0, totalNum - returnedNum);
  const debtNum = Math.max(0, netPayable - paidNum);

  const handlePrint = () => {
    const html = buildThermalInvoiceHtml(mergedInvoice, {
      width,
      copies: copies === '2' ? 2 : 1,
      showQr,
      showPhone,
      showAddress,
      footerNote,
    });
    const res = printThermalHtml(html, width === '58mm' ? 58 : 80);
    if (!res.ok) {
      setFeedback({ text: res.error ?? 'خطا در باز کردن پنجرهٔ چاپ', tone: 'danger' });
    } else {
      setFeedback({ text: `پنجرهٔ چاپ حرارتی ${width} آماده شد.`, tone: 'ok' });
    }
  };

  const handleCopyText = async () => {
    const text = buildThermalInvoiceText({ ...mergedInvoice, footerNote });
    try {
      await navigator.clipboard.writeText(text);
      setFeedback({ text: 'متن رسید حرارتی کپی شد.', tone: 'ok' });
    } catch {
      setFeedback({ text: 'کپی خودکار ممکن نشد.', tone: 'danger' });
    }
  };

  return (
    <PwModalBackdrop onClose={onClose}>
      <div
        className="pw-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`چاپ فاکتور حرارتی ۸۰mm شماره ${formatPersianNumber(mergedInvoice.number)}`}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="pw-modal-head">
          <div className="pw-modal-head-main">
            <span className="pw-modal-head-icon">
              <PwIcon name="printer" size={19} />
            </span>
            <div>
              <h2>چاپ فاکتور حرارتی ({width === '80mm' ? '۸۰mm' : '۵۸mm'})</h2>
              <p>پیش‌نمایش رسید پرینتر حرارتی · فاکتور {formatPersianNumber(mergedInvoice.number)}</p>
            </div>
          </div>
          <PwIconButton icon="x" label="بستن" onClick={onClose} />
        </div>

        <div className="pw-modal-body">
          {feedback && (
            <div className={`notice is-${feedback.tone}`} role={feedback.tone === 'danger' ? 'alert' : 'status'}>
              <span className="pw-notice-body">
                <PwIcon name={feedback.tone === 'ok' ? 'check-circle' : 'alert'} size={15} />
                <span>{feedback.text}</span>
              </span>
            </div>
          )}

          <div className="tr-modal-grid">
            <div className="tr-controls">
              <div className="pw-field">
                <span>عرض رول کاغذ</span>
                <PwSegmented
                  value={width}
                  onChange={setWidth}
                  ariaLabel="عرض کاغذ پرینتر حرارتی"
                  size="sm"
                  options={[
                    { value: '80mm', label: '۸۰ میلی‌متر' },
                    { value: '58mm', label: '۵۸ میلی‌متر' },
                  ]}
                />
              </div>

              <div className="pw-field">
                <span>تعداد نسخه چاپی</span>
                <PwSegmented
                  value={copies}
                  onChange={setCopies}
                  ariaLabel="تعداد نسخه فاکتور حرارتی"
                  size="sm"
                  options={[
                    { value: '1', label: '۱ نسخه' },
                    { value: '2', label: '۲ نسخه (مشتری + فروشگاه)' },
                  ]}
                />
              </div>

              <div className="tr-options-list">
                <label className="tr-check-row">
                  <input
                    type="checkbox"
                    checked={showPhone}
                    onChange={(e) => setShowPhone(e.target.checked)}
                  />
                  <span>نمایش تلفن فروشگاه</span>
                </label>
                <label className="tr-check-row">
                  <input
                    type="checkbox"
                    checked={showAddress}
                    onChange={(e) => setShowAddress(e.target.checked)}
                  />
                  <span>نمایش آدرس فروشگاه</span>
                </label>
                <label className="tr-check-row">
                  <input
                    type="checkbox"
                    checked={showQr}
                    onChange={(e) => setShowQr(e.target.checked)}
                  />
                  <span>نمایش QR / لینک استعلام فاکتور</span>
                </label>
              </div>

              <label className="pw-field">
                <span>متن پاورقی رسید</span>
                <textarea
                  rows={3}
                  value={footerNote}
                  onChange={(e) => setFooterNote(e.target.value)}
                  aria-label="متن پاورقی رسید حرارتی"
                />
              </label>
            </div>

            <div className="tr-preview-stage" aria-label="پیش‌نمایش رسید حرارتی">
              <div className={`tr-paper ${width === '58mm' ? 'is-58' : ''}`.trim()}>
                <div className="tr-paper-head">
                  <h3>{mergedInvoice.storeName}</h3>
                  {showAddress && mergedInvoice.storeAddress && <small>{mergedInvoice.storeAddress}</small>}
                  {showPhone && mergedInvoice.storePhone && (
                    <small>تلفن: {formatPersianNumber(mergedInvoice.storePhone)}</small>
                  )}
                </div>
                <div className="tr-dashed" />
                <div className="tr-kv">
                  <span>شماره فاکتور:</span>
                  <b>{formatPersianNumber(mergedInvoice.number)}</b>
                </div>
                <div className="tr-kv">
                  <span>تاریخ:</span>
                  <b>{formatThermalJalaliDateTime(mergedInvoice.issuedAt)}</b>
                </div>
                <div className="tr-kv">
                  <span>خریدار:</span>
                  <b>{mergedInvoice.customerName?.trim() || 'مشتری حضوری'}</b>
                </div>
                {mergedInvoice.customerMobile && (
                  <div className="tr-kv">
                    <span>موبایل:</span>
                    <b>{formatPersianNumber(mergedInvoice.customerMobile)}</b>
                  </div>
                )}
                <div className="tr-dashed" />
                {mergedInvoice.items && mergedInvoice.items.length > 0 ? (
                  <table className="tr-items">
                    <thead>
                      <tr>
                        <th>شرح کالا</th>
                        <th>تعداد</th>
                        <th className="num">مبلغ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {mergedInvoice.items.map((item, index) => (
                        <tr key={`${item.productName}-${index}`}>
                          <td>{item.productName}</td>
                          <td>{formatPersianNumber(item.quantity)}</td>
                          <td className="num">{formatGroupedPersian(Number(item.lineTotal) || 0)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <div className="tr-kv">
                    <span>اقلام فاکتور</span>
                    <b>ثبت‌شده در سیستم</b>
                  </div>
                )}
                <div className="tr-dashed" />
                {discountNum > 0 && (
                  <div className="tr-kv">
                    <span>تخفیف</span>
                    <span>−{formatThermalRial(discountNum)}</span>
                  </div>
                )}
                <div className="tr-kv is-grand">
                  <span>مبلغ قابل پرداخت</span>
                  <b>{formatThermalRial(netPayable)}</b>
                </div>
                <div className="tr-kv">
                  <span>پرداختی</span>
                  <b>{formatThermalRial(paidNum)}</b>
                </div>
                {debtNum > 0 ? (
                  <div className="tr-kv is-debt">
                    <span>مانده بدهی</span>
                    <b>{formatThermalRial(debtNum)}</b>
                  </div>
                ) : (
                  <div className="tr-kv is-paid">
                    <span>وضعیت</span>
                    <b className="pw-inline-icon"><PwIcon name="check" size={14} /> تسویه کامل</b>
                  </div>
                )}
                {showQr && mergedInvoice.qrDataUrl && (
                  <>
                    <div className="tr-dashed" />
                    <div className="tr-qr">
                      <img src={mergedInvoice.qrDataUrl} alt="QR فاکتور" />
                      <small>استعلام نسخهٔ آنلاین</small>
                    </div>
                  </>
                )}
                <div className="tr-dashed" />
                <div className="tr-footer-note">{footerNote}</div>
              </div>
            </div>
          </div>
        </div>

        <div className="pw-modal-foot">
          <PwButton variant="primary" size="md" icon="printer" onClick={handlePrint}>
            چاپ فاکتور حرارتی ({width === '80mm' ? '۸۰mm' : '۵۸mm'})
          </PwButton>
          <div className="pw-modal-foot-actions">
            <PwButton variant="secondary" size="md" icon="copy" onClick={() => void handleCopyText()}>
              کپی متن رسید
            </PwButton>
            <PwButton variant="secondary" size="md" onClick={onClose}>
              بستن
            </PwButton>
          </div>
        </div>
      </div>
    </PwModalBackdrop>
  );
}
