import { useEffect, useState } from 'react';
import '../products-workspace.css';
import './messaging-workspace.css';
import { api } from '../lib/api';
import { formatPersianNumber } from '@salimvand/shared';
import {
  PwBadge,
  PwButton,
  PwIcon,
  PwKpiCard,
  type PwIconName,
} from '../components/products-ui';

type SmsRow = {
  id: string;
  mobile: string | null;
  template: string;
  status: string;
  provider: string | null;
  error: string | null;
  createdAt: string;
};
type ChannelRow = {
  id: string;
  channel: string;
  status: string;
  preview: string;
  error: string | null;
  createdAt: string;
};
type FailedJob = {
  id: string;
  name: string;
  type: string;
  mobile: string | null;
  failedReason: string;
  attemptsMade: number;
};
type Health = {
  channels: Record<string, { configured: boolean; provider: string | null }>;
  queue: Record<string, number>;
};

const tabs: ReadonlyArray<{ id: Tab; label: string; icon: PwIconName }> = [
  { id: 'config', label: 'پیکربندی', icon: 'sliders' },
  { id: 'sms', label: 'پیامک‌ها', icon: 'sms' },
  { id: 'channels', label: 'تلگرام و بله', icon: 'send' },
  { id: 'send', label: 'ارسال آزمایشی', icon: 'megaphone' },
  { id: 'queue', label: 'صف و خطاها', icon: 'alert' },
];
type Tab = 'config' | 'sms' | 'channels' | 'send' | 'queue';

type MessagingConfig = {
  sms?: { apiKey?: string; lineNumber?: string };
  telegram?: {
    botToken?: string;
    chatId?: string;
    passwordRecoveryChatId?: string;
    apiBase?: string;
    proxySecret?: string;
    adminUsername?: string;
  };
  bale?: {
    botToken?: string;
    chatId?: string;
    botId?: string;
    apiAccessKey?: string;
    adminUsername?: string;
  };
};
type MessagingDraft = {
  smsApiKey: string;
  smsLineNumber: string;
  telegramBotToken: string;
  telegramChatId: string;
  telegramPasswordRecoveryChatId: string;
  telegramApiBase: string;
  telegramProxySecret: string;
  telegramAdminUsername: string;
  baleBotToken: string;
  baleBotId: string;
  baleApiAccessKey: string;
  baleChatId: string;
  baleAdminUsername: string;
};
const emptyDraft: MessagingDraft = {
  smsApiKey: '',
  smsLineNumber: '',
  telegramBotToken: '',
  telegramChatId: '',
  telegramPasswordRecoveryChatId: '8686398534',
  telegramApiBase: '',
  telegramProxySecret: '',
  telegramAdminUsername: '',
  baleBotToken: '',
  baleBotId: '',
  baleApiAccessKey: '',
  baleChatId: '',
  baleAdminUsername: '',
};

const channelLabels: Record<string, string> = { sms: 'پیامک', telegram: 'تلگرام', bale: 'بله' };
const channelIcons: Record<string, PwIconName> = { sms: 'sms', telegram: 'send', bale: 'megaphone' };
const time = (value: string) => new Date(value).toLocaleString('fa-IR');

export function MessagingPage() {
  const [tab, setTab] = useState<Tab>('config');
  const [smsRows, setSmsRows] = useState<SmsRow[]>([]);
  const [channelRows, setChannelRows] = useState<ChannelRow[]>([]);
  const [failed, setFailed] = useState<FailedJob[]>([]);
  const [health, setHealth] = useState<Health | null>(null);
  const [message, setMessage] = useState('');
  const [channel, setChannel] = useState('sms');
  const [mobile, setMobile] = useState('');
  const [text, setText] = useState('فاکتور {invoice_number} به مبلغ {amount} ریال — {link}');
  const [busy, setBusy] = useState(false);
  const [messaging, setMessaging] = useState<MessagingConfig>({});
  const [draft, setDraft] = useState<MessagingDraft>(emptyDraft);

  const loadConfig = () => {
    void api<{ data: Record<string, unknown> }>('/settings')
      .then((result) => {
        const config = (result.data['integrations.messaging'] ?? {}) as MessagingConfig;
        setMessaging(config);
        setDraft({
          smsApiKey: '',
          smsLineNumber: config.sms?.lineNumber ?? '',
          telegramBotToken: '',
          telegramChatId: config.telegram?.chatId ?? '',
          telegramPasswordRecoveryChatId: config.telegram?.passwordRecoveryChatId ?? '8686398534',
          telegramApiBase: config.telegram?.apiBase ?? '',
          telegramProxySecret: '',
          telegramAdminUsername: config.telegram?.adminUsername ?? '',
          baleBotToken: '',
          baleBotId: config.bale?.botId ?? '',
          baleApiAccessKey: '',
          baleChatId: config.bale?.chatId ?? '',
          baleAdminUsername: config.bale?.adminUsername ?? '',
        });
      })
      .catch(() => undefined);
  };

  const updateDraft = (key: keyof MessagingDraft, value: string) =>
    setDraft((current) => ({ ...current, [key]: value }));

  const saveConfig = async () => {
    setBusy(true);
    setMessage('');
    try {
      const payload: MessagingConfig = {
        sms: { lineNumber: draft.smsLineNumber.trim() || undefined },
        telegram: {
          chatId: draft.telegramChatId.trim() || undefined,
          passwordRecoveryChatId: draft.telegramPasswordRecoveryChatId.trim() || undefined,
          apiBase: draft.telegramApiBase.trim() || undefined,
          adminUsername: draft.telegramAdminUsername.trim() || undefined,
        },
        bale: {
          chatId: draft.baleChatId.trim() || undefined,
          botId: draft.baleBotId.trim() || undefined,
          adminUsername: draft.baleAdminUsername.trim() || undefined,
        },
      };
      // Secrets are only sent when the operator typed a fresh value; an empty
      // field keeps the stored credential (the server merges masked values).
      if (draft.smsApiKey.trim()) payload.sms!.apiKey = draft.smsApiKey.trim();
      if (draft.telegramBotToken.trim()) payload.telegram!.botToken = draft.telegramBotToken.trim();
      if (draft.telegramProxySecret.trim())
        payload.telegram!.proxySecret = draft.telegramProxySecret.trim();
      if (draft.baleBotToken.trim()) payload.bale!.botToken = draft.baleBotToken.trim();
      if (draft.baleApiAccessKey.trim()) payload.bale!.apiAccessKey = draft.baleApiAccessKey.trim();
      await api('/settings', {
        method: 'PUT',
        body: JSON.stringify({ 'integrations.messaging': payload }),
      });
      setMessage('پیکربندی ذخیره شد؛ برای اطمینان از تب «ارسال آزمایشی» استفاده کنید.');
      load();
      loadConfig();
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const load = () => {
    void api<{ data: SmsRow[] }>('/notifications/sms/logs?limit=50')
      .then((result) => setSmsRows(result.data))
      .catch((error: Error) => setMessage(error.message));
    void api<{ data: ChannelRow[] }>('/notifications/telegram/logs?limit=50')
      .then((result) => setChannelRows(result.data))
      .catch((error: Error) => setMessage(error.message));
    void api<{ data: FailedJob[] }>('/notifications/failed')
      .then((result) => setFailed(result.data))
      .catch(() => undefined);
    void api<{ data: Health }>('/notifications/health')
      .then((result) => setHealth(result.data))
      .catch(() => undefined);
  };

  useEffect(() => {
    load();
    loadConfig();
  }, []);

  const send = async () => {
    if (channel === 'sms' && !/^09\d{9}$/.test(mobile))
      return setMessage('برای پیامک شمارهٔ معتبر (۰۹xxxxxxxxx) لازم است');
    setBusy(true);
    try {
      await api('/notifications/test', {
        method: 'POST',
        body: JSON.stringify({ channel, mobile: mobile || undefined, message: text }),
      });
      setMessage('پیام در صف ارسال قرار گرفت.');
      load();
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const totalQueued = health
    ? Object.values(health.queue).reduce((sum, value) => sum + value, 0)
    : null;

  return (
    <section className="messaging-workspace">
      {/* 1) Workspace Header */}
      <header className="pw-header">
        <div className="pw-header-main">
          <span className="mw-eyebrow">
            <PwIcon name="sms" size={14} />
            <span>ارتباطات و اعلان‌ها</span>
            <span>·</span>
            <span>مدیریت پیامک، تلگرام و بله</span>
          </span>
          <h1>پیامک و کانال‌ها</h1>
          <p className="pw-header-sub">
            گزارش ارسال پیامک، تلگرام و بله، پیکربندی ربات‌ها، صف پیام‌رسانی و سلامت سرویس‌دهنده‌ها
          </p>
        </div>

        <div className="pw-header-actions">
          <PwButton variant="secondary" size="md" icon="refresh" onClick={load}>
            به‌روزرسانی
          </PwButton>
        </div>
      </header>

      {message && (
        <div className="notice is-info" role="status">
          <span className="pw-notice-body">
            <PwIcon name="info" size={16} />
            <span>{message}</span>
          </span>
        </div>
      )}

      {/* 2) Channel Health & Queue KPI Strip */}
      <div className="pw-kpis">
        {health ? (
          Object.entries(health.channels).map(([key, state]) => (
            <PwKpiCard
              key={key}
              icon={channelIcons[key] ?? 'send'}
              tone={state.configured ? 'ok' : 'warn'}
              label={channelLabels[key] ?? key}
              value={state.configured ? 'پیکربندی شده' : 'پیکربندی نشده'}
              hint={
                state.provider
                  ? `سرویس‌دهنده: ${state.provider}`
                  : 'از تب «پیکربندی» یا متغیرهای ‎.env تنظیم کنید'
              }
              alert={!state.configured}
            />
          ))
        ) : (
          <PwKpiCard icon="activity" tone="neutral" label="سلامت یکپارچه‌سازی" value="—" />
        )}
        <PwKpiCard
          icon="clock"
          tone={failed.length > 0 ? 'danger' : 'brand'}
          label="صف پیام‌رسانی"
          value={totalQueued != null ? formatPersianNumber(totalQueued) : '—'}
          hint={
            health && Object.keys(health.queue).length
              ? Object.entries(health.queue)
                  .map(
                    ([state, count]) =>
                      `${state}: ${new Intl.NumberFormat('fa-IR').format(count)}`,
                  )
                  .join(' · ')
              : 'صف خالی است'
          }
          alert={failed.length > 0}
          onClick={() => setTab('queue')}
        />
      </div>

      {/* 3) Workspace Navigation Tabs */}
      <div className="pw-nav-bar">
        <div className="pw-nav-tabs" role="tablist" aria-label="بخش‌های پیام‌رسانی">
          {tabs.map((entry) => {
            const badgeCount =
              entry.id === 'sms'
                ? smsRows.length
                : entry.id === 'channels'
                  ? channelRows.length
                  : entry.id === 'queue'
                    ? failed.length
                    : null;
            return (
              <button
                key={entry.id}
                type="button"
                role="tab"
                aria-selected={tab === entry.id}
                className={`pw-nav-tab ${tab === entry.id ? 'is-active' : ''}`.trim()}
                onClick={() => setTab(entry.id)}
              >
                <PwIcon name={entry.icon} size={15} />
                <span>{entry.label}</span>
                {badgeCount != null && badgeCount > 0 && (
                  <span
                    className={`pw-nav-count ${entry.id === 'queue' ? 'is-danger' : ''}`.trim()}
                  >
                    {formatPersianNumber(badgeCount)}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <div className="pw-nav-meta">
          {failed.length > 0 ? (
            <span>
              <b>{formatPersianNumber(failed.length)}</b> پیام ناموفق نیازمند تلاش مجدد
            </span>
          ) : (
            <span>وضعیت صف ارسال پایدار است</span>
          )}
        </div>
      </div>

      {/* 4) Tab: پیکربندی */}
      {tab === 'config' && (
        <div className="mw-config-stack">
          <div className="mw-info-box">
            <PwIcon name="info" size={17} />
            <span>
              این مقادیر در دیتابیس ذخیره می‌شوند و بر متغیرهای ‎.env اولویت دارند؛ برای تغییرشان نیازی
              به ورود به سرور نیست. فیلدهای محرمانه فقط به‌صورت ماسک‌شده نمایش داده می‌شوند — برای
              تغییر، مقدار جدید را کامل وارد کنید؛ فیلد خالی یعنی مقدار فعلی حفظ شود.
            </span>
          </div>

          <div className="mw-config-grid">
            <section className="pw-panel">
              <div className="pw-panel-head">
                <div className="pw-panel-head-title">
                  <span className="pw-panel-icon is-ok">
                    <PwIcon name="sms" size={17} />
                  </span>
                  <div className="pw-panel-head-text">
                    <h2>پیامک (sms.ir)</h2>
                    <small>ارسال فاکتور، یادآوری بدهی و اعلان‌های مشتریان</small>
                  </div>
                </div>
                {health?.channels.sms?.configured ? (
                  <PwBadge tone="ok" dot>
                    فعال
                  </PwBadge>
                ) : (
                  <PwBadge tone="warn">نیازمند تنظیم</PwBadge>
                )}
              </div>
              <div className="pw-panel-body">
                <div className="mw-fields">
                  <label className="pw-field">
                    <span>کلید API — از پنل کاربری sms.ir «تنظیمات ← کلید API»</span>
                    <input
                      dir="ltr"
                      type="password"
                      value={draft.smsApiKey}
                      placeholder={messaging.sms?.apiKey || 'مثال: a1b2c3d4...'}
                      onChange={(event) => updateDraft('smsApiKey', event.target.value)}
                    />
                  </label>
                  <label className="pw-field">
                    <span>شمارهٔ خط ارسال (برای متد «ارسال گروهی»)</span>
                    <input
                      dir="ltr"
                      value={draft.smsLineNumber}
                      placeholder="مثال: 30005157000000"
                      onChange={(event) => updateDraft('smsLineNumber', event.target.value)}
                    />
                  </label>
                </div>
              </div>
            </section>

            <section className="pw-panel">
              <div className="pw-panel-head">
                <div className="pw-panel-head-title">
                  <span className="pw-panel-icon">
                    <PwIcon name="send" size={17} />
                  </span>
                  <div className="pw-panel-head-text">
                    <h2>ربات تلگرام</h2>
                    <small>انتشار خودکار محصولات در کانال و بازیابی رمز مدیر</small>
                  </div>
                </div>
                {health?.channels.telegram?.configured ? (
                  <PwBadge tone="ok" dot>
                    فعال
                  </PwBadge>
                ) : (
                  <PwBadge tone="neutral">اختیاری</PwBadge>
                )}
              </div>
              <div className="pw-panel-body">
                <div className="mw-fields">
                  <label className="pw-field">
                    <span>توکن ربات — از @BotFather</span>
                    <input
                      dir="ltr"
                      type="password"
                      value={draft.telegramBotToken}
                      placeholder={messaging.telegram?.botToken || 'مثال: 123456:ABC-...'}
                      onChange={(event) => updateDraft('telegramBotToken', event.target.value)}
                    />
                  </label>
                  <label className="pw-field">
                    <span>شناسهٔ چت/کانال مقصد اعلان‌ها</span>
                    <input
                      dir="ltr"
                      value={draft.telegramChatId}
                      placeholder="مثال: -1001234567890"
                      onChange={(event) => updateDraft('telegramChatId', event.target.value)}
                    />
                  </label>
                  <label className="pw-field">
                    <span>شناسهٔ عددی مدیر برای بازیابی رمز</span>
                    <input
                      dir="ltr"
                      inputMode="numeric"
                      value={draft.telegramPasswordRecoveryChatId}
                      placeholder="مثال: 8686398534"
                      onChange={(event) =>
                        updateDraft('telegramPasswordRecoveryChatId', event.target.value)
                      }
                    />
                    <small className="mw-field-hint">
                      لینک فراموشی رمز فقط به این شناسه ارسال می‌شود.
                    </small>
                  </label>
                  <label className="pw-field">
                    <span>آیدی ادمین پاسخگویی تلگرام (دکمه استعلام و خرید)</span>
                    <input
                      dir="ltr"
                      value={draft.telegramAdminUsername}
                      placeholder={messaging.telegram?.adminUsername || 'مثال: salimvandiradmin2'}
                      onChange={(event) => updateDraft('telegramAdminUsername', event.target.value)}
                    />
                    <small className="mw-field-hint">
                      نام کاربری ادمین تلگرام برای لینک «🛒 استعلام و خرید» در کانال (بدون @)
                    </small>
                  </label>
                  <label className="pw-field">
                    <span>آدرس تلگرام — وورکر کلادفلر (برای انتشار در کانال)</span>
                    <input
                      dir="ltr"
                      value={draft.telegramApiBase}
                      placeholder={
                        messaging.telegram?.apiBase || 'https://salimvand-telegram-proxy….workers.dev'
                      }
                      onChange={(event) => updateDraft('telegramApiBase', event.target.value)}
                    />
                  </label>
                  <label className="pw-field">
                    <span>رمز پروکسی وورکر (باید با رمز خود وورکر یکی باشد)</span>
                    <input
                      dir="ltr"
                      type="password"
                      value={draft.telegramProxySecret}
                      placeholder={messaging.telegram?.proxySecret || 'رمز مشترک'}
                      onChange={(event) => updateDraft('telegramProxySecret', event.target.value)}
                    />
                  </label>
                </div>
              </div>
            </section>

            <section className="pw-panel">
              <div className="pw-panel-head">
                <div className="pw-panel-head-title">
                  <span className="pw-panel-icon">
                    <PwIcon name="megaphone" size={17} />
                  </span>
                  <div className="pw-panel-head-text">
                    <h2>ربات بله</h2>
                    <small>کانال بله و سرویس پیام‌رسان سفیر</small>
                  </div>
                </div>
                {health?.channels.bale?.configured ? (
                  <PwBadge tone="ok" dot>
                    فعال
                  </PwBadge>
                ) : (
                  <PwBadge tone="neutral">اختیاری</PwBadge>
                )}
              </div>
              <div className="pw-panel-body">
                <div className="mw-fields">
                  <label className="pw-field">
                    <span>توکن ربات بله</span>
                    <input
                      dir="ltr"
                      type="password"
                      value={draft.baleBotToken}
                      placeholder={messaging.bale?.botToken || 'مثال: 123456:ABC-...'}
                      onChange={(event) => updateDraft('baleBotToken', event.target.value)}
                    />
                  </label>
                  <label className="pw-field">
                    <span>شناسهٔ عددی ربات بله (bot_id)</span>
                    <input
                      dir="ltr"
                      value={draft.baleBotId}
                      placeholder="مثال: 123456789"
                      onChange={(event) => updateDraft('baleBotId', event.target.value)}
                    />
                  </label>
                  <label className="pw-field">
                    <span>آیدی ادمین پاسخگویی بله (دکمه استعلام و خرید)</span>
                    <input
                      dir="ltr"
                      value={draft.baleAdminUsername}
                      placeholder={messaging.bale?.adminUsername || 'مثال: salimvandiradmin2'}
                      onChange={(event) => updateDraft('baleAdminUsername', event.target.value)}
                    />
                    <small className="mw-field-hint">
                      نام کاربری ادمین بله برای لینک «🛒 استعلام و خرید» در کانال (بدون @)
                    </small>
                  </label>
                  <label className="pw-field">
                    <span>API Access Key سرویس سفیر بله</span>
                    <input
                      dir="ltr"
                      type="password"
                      value={draft.baleApiAccessKey}
                      placeholder={messaging.bale?.apiAccessKey || 'از business.bale.ai'}
                      onChange={(event) => updateDraft('baleApiAccessKey', event.target.value)}
                    />
                  </label>
                  <label className="pw-field">
                    <span>شناسهٔ چت/کانال مقصد برای اعلان‌های قدیمی</span>
                    <input
                      dir="ltr"
                      value={draft.baleChatId}
                      placeholder="اختیاری؛ برای تست یا اعلان کانال"
                      onChange={(event) => updateDraft('baleChatId', event.target.value)}
                    />
                  </label>
                </div>
              </div>
            </section>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <PwButton
              variant="primary"
              size="md"
              icon="check-circle"
              disabled={busy}
              onClick={() => void saveConfig()}
            >
              {busy ? 'در حال ذخیره…' : 'ذخیرهٔ پیکربندی'}
            </PwButton>
            <small style={{ color: 'var(--sv-text-2)', fontSize: 12.5 }}>
              پس از ذخیره، بدون ری‌استارت سرویس‌ها اعمال می‌شود؛ وضعیت هر کانال در کارت‌های بالای همین
              صفحه قابل بررسی است.
            </small>
          </div>
        </div>
      )}

      {/* 5) Tab: پیامک‌ها */}
      {tab === 'sms' && (
        <section className="pw-panel">
          <div className="pw-panel-head">
            <div className="pw-panel-head-title">
              <span className="pw-panel-icon">
                <PwIcon name="sms" size={17} />
              </span>
              <div className="pw-panel-head-text">
                <h2>گزارش ارسال پیامک‌ها</h2>
                <small>۵۰ پیامک اخیر ثبت‌شده در سیستم</small>
              </div>
            </div>
            <PwBadge tone="neutral">{formatPersianNumber(smsRows.length)} پیامک</PwBadge>
          </div>
          <div className="pw-panel-body pw-panel-body--flush">
            {smsRows.length ? (
              <div className="pw-table-wrap">
                <table className="pw-table">
                  <thead>
                    <tr>
                      <th>شماره</th>
                      <th>قالب</th>
                      <th>وضعیت</th>
                      <th>provider</th>
                      <th>زمان</th>
                    </tr>
                  </thead>
                  <tbody>
                    {smsRows.map((row) => (
                      <tr key={row.id}>
                        <td>
                          <code dir="ltr">{formatPersianNumber(row.mobile ?? '—')}</code>
                        </td>
                        <td>{row.template}</td>
                        <td>
                          <PwBadge
                            tone={
                              row.status === 'sent'
                                ? 'ok'
                                : row.status === 'failed'
                                  ? 'danger'
                                  : 'warn'
                            }
                          >
                            {row.status === 'sent'
                              ? 'ارسال شد'
                              : row.status === 'failed'
                                ? `ناموفق · ${row.error ?? ''}`
                                : 'در صف'}
                          </PwBadge>
                        </td>
                        <td>{row.provider ?? '—'}</td>
                        <td>
                          <time>{time(row.createdAt)}</time>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="mw-empty">هنوز پیامکی ارسال نشده است.</p>
            )}
          </div>
        </section>
      )}

      {/* 6) Tab: تلگرام و بله */}
      {tab === 'channels' && (
        <section className="pw-panel">
          <div className="pw-panel-head">
            <div className="pw-panel-head-title">
              <span className="pw-panel-icon">
                <PwIcon name="send" size={17} />
              </span>
              <div className="pw-panel-head-text">
                <h2>گزارش کانال‌های تلگرام و بله</h2>
                <small>۵۰ پیام اخیر ثبت‌شده در ربات‌ها و کانال‌ها</small>
              </div>
            </div>
            <PwBadge tone="neutral">{formatPersianNumber(channelRows.length)} پیام</PwBadge>
          </div>
          <div className="pw-panel-body pw-panel-body--flush">
            {channelRows.length ? (
              <div className="pw-table-wrap">
                <table className="pw-table">
                  <thead>
                    <tr>
                      <th>کانال</th>
                      <th>پیام</th>
                      <th>وضعیت</th>
                      <th>خطا</th>
                      <th>زمان</th>
                    </tr>
                  </thead>
                  <tbody>
                    {channelRows.map((row) => (
                      <tr key={row.id}>
                        <td>
                          <b>{channelLabels[row.channel] ?? row.channel}</b>
                        </td>
                        <td>{row.preview}</td>
                        <td>
                          <PwBadge tone={row.status === 'sent' ? 'ok' : 'danger'}>
                            {row.status === 'sent' ? 'ارسال شد' : 'ناموفق'}
                          </PwBadge>
                        </td>
                        <td>{row.error ?? '—'}</td>
                        <td>
                          <time>{time(row.createdAt)}</time>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="mw-empty">پیامی در کانال‌ها ثبت نشده است.</p>
            )}
          </div>
        </section>
      )}

      {/* 7) Tab: ارسال آزمایشی */}
      {tab === 'send' && (
        <section className="pw-panel">
          <div className="pw-panel-head">
            <div className="pw-panel-head-title">
              <span className="pw-panel-icon is-ok">
                <PwIcon name="megaphone" size={17} />
              </span>
              <div className="pw-panel-head-text">
                <h2>ارسال پیام آزمایشی</h2>
                <small>بررسی صحت اتصال پیامک، ربات تلگرام یا ربات بله</small>
              </div>
            </div>
          </div>
          <div className="pw-panel-body">
            <div className="mw-send-grid">
              <div className="pw-field-grid">
                <label className="pw-field">
                  <span>کانال</span>
                  <select value={channel} onChange={(event) => setChannel(event.target.value)}>
                    <option value="sms">پیامک</option>
                    <option value="telegram">تلگرام</option>
                    <option value="bale">بله</option>
                  </select>
                </label>
                <label className="pw-field">
                  <span>شمارهٔ مقصد (فقط پیامک)</span>
                  <input
                    dir="ltr"
                    value={mobile}
                    onChange={(event) => setMobile(event.target.value)}
                    placeholder="09123456789"
                  />
                </label>
                <label className="pw-field pw-field--full">
                  <span>متن پیام</span>
                  <textarea
                    rows={4}
                    value={text}
                    onChange={(event) => setText(event.target.value)}
                  />
                </label>
                <div className="pw-field--full">
                  <PwButton
                    variant="primary"
                    size="md"
                    icon="send"
                    disabled={busy}
                    onClick={() => void send()}
                  >
                    {busy ? 'در حال ثبت…' : 'قرار دادن در صف'}
                  </PwButton>
                </div>
              </div>

              <div className="mw-info-box" style={{ flexDirection: 'column' }}>
                <strong style={{ color: 'var(--sv-text)' }}>متغیرهای قالب پیامک فاکتور</strong>
                <div className="mw-vars-list">
                  <code className="mw-var-chip" dir="ltr">{'{invoice_number}'}</code>
                  <code className="mw-var-chip" dir="ltr">{'{amount}'}</code>
                  <code className="mw-var-chip" dir="ltr">{'{link}'}</code>
                  <code className="mw-var-chip" dir="ltr">{'{store}'}</code>
                </div>
                <p style={{ margin: '8px 0 0' }}>
                  قالب اصلی فاکتور در صفحهٔ تنظیمات ذخیره می‌شود و هنگام صدور فاکتور به‌جای متن
                  پیش‌فرض استفاده می‌گردد.
                </p>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 8) Tab: صف و خطاها */}
      {tab === 'queue' && (
        <section className="pw-panel">
          <div className="pw-panel-head">
            <div className="pw-panel-head-title">
              <span className="pw-panel-icon">
                <PwIcon name="alert" size={17} />
              </span>
              <div className="pw-panel-head-text">
                <h2>صف پیام‌های ناموفق</h2>
                <small>موارد ناموفق صف ارسال با امکان تلاش مجدد فوری</small>
              </div>
            </div>
            <PwBadge tone={failed.length > 0 ? 'danger' : 'ok'}>
              {formatPersianNumber(failed.length)} مورد
            </PwBadge>
          </div>
          <div className="pw-panel-body pw-panel-body--flush">
            {failed.length ? (
              <div className="pw-table-wrap">
                <table className="pw-table">
                  <thead>
                    <tr>
                      <th>نوع</th>
                      <th>شماره</th>
                      <th>دلیل</th>
                      <th>تلاش</th>
                      <th>عملیات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {failed.map((job) => (
                      <tr key={job.id}>
                        <td>
                          <b>{job.type}</b>
                        </td>
                        <td>
                          <code dir="ltr">{formatPersianNumber(job.mobile ?? '—')}</code>
                        </td>
                        <td>{job.failedReason}</td>
                        <td>{new Intl.NumberFormat('fa-IR').format(job.attemptsMade)}</td>
                        <td>
                          <PwButton
                            variant="secondary"
                            size="xs"
                            icon="refresh"
                            onClick={async () => {
                              try {
                                await api(`/notifications/failed/${job.id}/retry`, { method: 'POST' });
                                setMessage('تلاش مجدد در صف قرار گرفت.');
                                setFailed((current) => current.filter((entry) => entry.id !== job.id));
                              } catch (error) {
                                setMessage((error as Error).message);
                              }
                            }}
                          >
                            تلاش مجدد
                          </PwButton>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="mw-empty">پیام ناموفقی در صف نیست.</p>
            )}
          </div>
        </section>
      )}
    </section>
  );
}
