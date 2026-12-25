import {
  DEFAULT_MERCHANT_POLICIES,
  formatGroupedPersian,
  validateStoreMerchantPolicies,
  type StoreMerchantPolicies,
} from '@salimvand/shared';
import { FaNumberInput } from './FaNumberInput';

export function MerchantPoliciesSettingsEditor({
  value,
  onChange,
}: {
  value?: StoreMerchantPolicies;
  onChange: (value: StoreMerchantPolicies) => void;
}) {
  const current: StoreMerchantPolicies = value ?? {
    shipping: { ...DEFAULT_MERCHANT_POLICIES.shipping },
    returns: { ...DEFAULT_MERCHANT_POLICIES.returns },
  };
  const validation = validateStoreMerchantPolicies(current);

  const updateShipping = (patch: Partial<StoreMerchantPolicies['shipping']>) => {
    onChange({
      ...current,
      shipping: { ...current.shipping, ...patch },
    });
  };

  const updateReturns = (patch: Partial<StoreMerchantPolicies['returns']>) => {
    onChange({
      ...current,
      returns: { ...current.returns, ...patch },
    });
  };

  const parseNonNegative = (plain: string, fallback: number) => {
    if (!plain.trim()) return fallback;
    const parsed = Number(plain);
    return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : fallback;
  };

  return (
    <div className="header-texts">
      <small>
        سیاست ارسال و مرجوعی در گوگل (Google Search Console — Merchant Listings) — فقط در صورت تأیید
        شرایط واقعی فروشگاه فعال کنید
      </small>

      <label className="switch-row">
        <input
          type="checkbox"
          checked={current.shipping.enabled}
          onChange={(e) => updateShipping({ enabled: e.target.checked })}
        />
        درج ساختار شرایط ارسال به سراسر ایران در گوگل (shippingDetails)
      </label>

      {current.shipping.enabled && (
        <>
          <div className="two-fields">
            <label>
              هزینه ارسال مصوب به ریال (۰ = رایگان)
              <FaNumberInput
                value={String(current.shipping.rateRial)}
                onChange={(plain) => updateShipping({ rateRial: parseNonNegative(plain, 0) })}
                placeholder="۰ یا ۶۵۰۰۰۰"
              />
              <small className="field-hint">
                {current.shipping.rateRial === 0
                  ? 'در گوگل به عنوان «ارسال رایگان» ثبت می‌شود — فقط در صورت واقعی بودن انتخاب کنید.'
                  : `مبلغ ثبت‌شده: ${formatGroupedPersian(current.shipping.rateRial)} ریال`}
              </small>
            </label>
            <label>
              کشور مقصد (کد دو حرفی ISO)
              <input
                dir="ltr"
                value={current.shipping.country}
                onChange={(e) => updateShipping({ country: e.target.value.toUpperCase().slice(0, 2) })}
                placeholder="IR"
              />
              <small className="field-hint">پیشنهاد برای ایران: IR</small>
            </label>
          </div>
          <div className="two-fields">
            <label>
              زمان آماده‌سازی سفارش — حداقل (روز کاری)
              <FaNumberInput
                group={false}
                value={String(current.shipping.handlingMinDays)}
                onChange={(plain) => updateShipping({ handlingMinDays: parseNonNegative(plain, 0) })}
              />
            </label>
            <label>
              زمان آماده‌سازی سفارش — حداکثر (روز کاری)
              <FaNumberInput
                group={false}
                value={String(current.shipping.handlingMaxDays)}
                onChange={(plain) => updateShipping({ handlingMaxDays: parseNonNegative(plain, 1) })}
              />
            </label>
          </div>
          <div className="two-fields">
            <label>
              زمان تحویل به مقصد — حداقل (روز کاری)
              <FaNumberInput
                group={false}
                value={String(current.shipping.transitMinDays)}
                onChange={(plain) => updateShipping({ transitMinDays: parseNonNegative(plain, 1) })}
              />
            </label>
            <label>
              زمان تحویل به مقصد — حداکثر (روز کاری)
              <FaNumberInput
                group={false}
                value={String(current.shipping.transitMaxDays)}
                onChange={(plain) => updateShipping({ transitMaxDays: parseNonNegative(plain, 4) })}
              />
            </label>
          </div>
        </>
      )}

      <label className="switch-row">
        <input
          type="checkbox"
          checked={current.returns.enabled}
          onChange={(e) => updateReturns({ enabled: e.target.checked })}
        />
        درج ساختار سیاست مرجوعی قطعات در گوگل (hasMerchantReturnPolicy)
      </label>

      {current.returns.enabled && (
        <>
          <div className="two-fields">
            <label>
              نوع سیاست مرجوعی واقعی فروشگاه
              <select
                value={current.returns.policyType}
                onChange={(e) =>
                  updateReturns({
                    policyType: e.target.value as StoreMerchantPolicies['returns']['policyType'],
                  })
                }
              >
                <option value="finite_window">
                  مهلت مشخص پس از تحویل (مثلاً بررسی قطعه معیوب یا عدم تطابق)
                </option>
                <option value="not_permitted">عدم امکان مرجوعی کالا</option>
                <option value="unlimited">مرجوعی بدون محدودیت زمانی (با هماهنگی)</option>
                <option value="link_only">فقط لینک صفحهٔ قوانین مرجوعی</option>
              </select>
            </label>
            <label>
              کشور مشمول سیاست مرجوعی
              <input
                dir="ltr"
                value={current.returns.country}
                onChange={(e) => updateReturns({ country: e.target.value.toUpperCase().slice(0, 2) })}
                placeholder="IR"
              />
            </label>
          </div>

          {current.returns.policyType === 'finite_window' && (
            <div className="two-fields">
              <label>
                مهلت مرجوعی (روز از زمان تحویل)
                <FaNumberInput
                  group={false}
                  value={String(current.returns.returnDays)}
                  onChange={(plain) =>
                    updateReturns({ returnDays: Math.max(1, parseNonNegative(plain, 1)) })
                  }
                />
              </label>
              <label>
                روش دریافت کالای مرجوعی
                <select
                  value={current.returns.returnMethod}
                  onChange={(e) =>
                    updateReturns({
                      returnMethod: e.target.value as StoreMerchantPolicies['returns']['returnMethod'],
                    })
                  }
                >
                  <option value="both">حضوری در فروشگاه یا ارسال با پست/باربری</option>
                  <option value="in_store">فقط حضوری در فروشگاه</option>
                  <option value="mail">فقط از طریق پست/باربری</option>
                </select>
              </label>
            </div>
          )}

          {(current.returns.policyType === 'finite_window' ||
            current.returns.policyType === 'unlimited') && (
            <div className="two-fields">
              <label>
                هزینه ارسال مرجوعی
                <select
                  value={current.returns.returnFees}
                  onChange={(e) =>
                    updateReturns({
                      returnFees: e.target.value as StoreMerchantPolicies['returns']['returnFees'],
                    })
                  }
                >
                  <option value="customer_responsibility">بر عهده خریدار (پس‌کرایه)</option>
                  <option value="free">رایگان (بدون کسر هزینه از خریدار)</option>
                </select>
              </label>
              <label>
                لینک صفحه قوانین (اختیاری)
                <input
                  dir="ltr"
                  value={current.returns.policyUrl}
                  onChange={(e) => updateReturns({ policyUrl: e.target.value })}
                  placeholder="https://salimvand.ir/policies"
                />
                <small className="field-hint">خالی بماند، صفحهٔ /policies سایت استفاده می‌شود.</small>
              </label>
            </div>
          )}

          {current.returns.policyType === 'link_only' && (
            <div className="two-fields">
              <label>
                آدرس اینترنتی صفحه قوانین مرجوعی
                <input
                  dir="ltr"
                  value={current.returns.policyUrl}
                  onChange={(e) => updateReturns({ policyUrl: e.target.value })}
                  placeholder="https://salimvand.ir/policies"
                />
              </label>
            </div>
          )}
        </>
      )}

      <p className="settings-help">
        {validation.ok ? (
          current.shipping.enabled || current.returns.enabled ? (
            <>
              ساختار دادهٔ گوگل آمادهٔ انتشار است و در صفحات محصول، هویت فروشگاه و صفحهٔ{' '}
              <code dir="ltr">/policies</code> اعمال می‌شود.
            </>
          ) : (
            'در حالت غیرفعال، هیچ هزینهٔ ارسال یا شرط مرجوعی حدسی به گوگل ارسال نمی‌شود. برای رفع هشدارهای غیربحرانی Merchant listings گوگل، تنها در صورت تطابق با رویهٔ واقعی فروشگاه یکی یا هر دو گزینه را تکمیل و فعال کنید.'
          )
        ) : (
          <span style={{ color: 'var(--sv-danger, #dc2626)', fontWeight: 600 }}>
            {validation.error}
          </span>
        )}
      </p>
    </div>
  );
}
