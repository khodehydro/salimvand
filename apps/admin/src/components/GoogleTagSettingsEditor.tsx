import {
  DEFAULT_GOOGLE_TAG_ID,
  DEFAULT_GOOGLE_TAG_SETTINGS,
  normalizeGoogleTagId,
  parseGoogleTagSettings,
  type GoogleTagSettings,
} from '@salimvand/shared';

export function GoogleTagSettingsEditor({
  value,
  onChange,
}: {
  value?: GoogleTagSettings;
  onChange: (value: GoogleTagSettings) => void;
}) {
  const current = value ?? DEFAULT_GOOGLE_TAG_SETTINGS;
  const parsed = parseGoogleTagSettings(current);
  const previewId = normalizeGoogleTagId(current.googleTagId) || DEFAULT_GOOGLE_TAG_ID;

  return (
    <div className="header-texts">
      <small>
        گوگل آنالیتیکس (Google Analytics / Tag Manager) — کد رهگیری در تمام صفحات سایت قرار می‌گیرد
      </small>
      <label className="switch-row">
        <input
          type="checkbox"
          checked={current.enabled}
          onChange={(e) =>
            onChange({
              enabled: e.target.checked,
              googleTagId: current.googleTagId,
            })
          }
        />
        فعال‌سازی تگ گوگل در سایت (Google Analytics)
      </label>
      <div className="two-fields">
        <div>
          <label htmlFor="google-tag-id">شناسهٔ تگ گوگل (Google Tag ID)</label>
          <input
            id="google-tag-id"
            dir="ltr"
            value={current.googleTagId}
            onChange={(e) =>
              onChange({
                enabled: current.enabled,
                googleTagId: e.target.value,
              })
            }
            onBlur={() => {
              const normalized = normalizeGoogleTagId(current.googleTagId);
              if (normalized && normalized !== current.googleTagId) {
                onChange({ ...current, googleTagId: normalized });
              }
            }}
            placeholder={`${DEFAULT_GOOGLE_TAG_ID} یا G-XXXXXXXXXX`}
          />
          <small className="field-hint">
            شناسهٔ کانتینر گوگل تگ منیجر (<span dir="ltr">GTM-...</span>) یا شناسهٔ اندازه‌گیری گوگل
            آنالیتیکس (<span dir="ltr">G-...</span>) را وارد کنید. حتی اگر کل کد{' '}
            <span dir="ltr">&lt;script&gt;</span> گوگل را اینجا بچسبانید، شناسه به‌طور خودکار
            استخراج می‌شود.
            {current.enabled ? (
              parsed?.enabled ? (
                <>
                  {' '}
                  شناسهٔ معتبر آمادهٔ نصب: <b dir="ltr">{parsed.googleTagId}</b>
                </>
              ) : (
                ' شناسهٔ واردشده هنوز معتبر نیست (نمونه: GTM-P4CGDZGR یا G-XXXXXXXXXX).'
              )
            ) : (
              ' در حالت غیرفعال، هیچ کدی از گوگل در سایت بارگذاری نمی‌شود.'
            )}
          </small>
        </div>
      </div>
      {current.enabled && parsed?.enabled && (
        <p className="settings-help">
          کد فعال در <span dir="ltr">&lt;head&gt;</span> سایت:{' '}
          <code dir="ltr">
            https://www.googletagmanager.com/{previewId.startsWith('GTM-') ? 'gtm.js' : 'gtag/js'}
            ?id={previewId}
          </code>
        </p>
      )}
    </div>
  );
}
