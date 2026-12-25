import { FormEvent, useEffect, useState } from 'react';
import { extractMapEmbedUrl, formatPersianNumber, parseStoreSlider } from '@salimvand/shared';
import { FaNumberInput } from '../components/FaNumberInput';
import { api } from '../lib/api';
import { applyStoreFavicon } from '../lib/favicon';
import { isValidIranMobile } from '../lib/invoice-math';
import { MediaPicker, type PickerItem } from '../components/MediaPicker';
import { MediaImage } from '../components/MediaImage';
import { StoreSliderEditor } from '../components/StoreSliderEditor';
import { MiniAppSettingsEditor } from '../components/MiniAppSettingsEditor';
import { GoogleTagSettingsEditor } from '../components/GoogleTagSettingsEditor';
import { MerchantPoliciesSettingsEditor } from '../components/MerchantPoliciesSettingsEditor';
import {
  DEFAULT_GOOGLE_TAG_SETTINGS,
  DEFAULT_MERCHANT_POLICIES,
  DEFAULT_MINI_APP_SETTINGS,
  parseGoogleTagSettings,
  parseMiniAppSettings,
  parseStoreMerchantPolicies,
  validateStoreMerchantPolicies,
  type GoogleTagSettings,
  type MiniAppSettings,
  type StoreMerchantPolicies,
} from '@salimvand/shared';
import type { StoreSliderSettings } from '@salimvand/shared';

type BackupJob = {
  id: string;
  status: string;
  file?: string | null;
  sizeBytes?: string | number;
  encrypted: boolean;
  startedAt: string;
  finishedAt?: string | null;
  error?: string | null;
};
type GithubBackupConfig = {
  enabled: boolean;
  repo: string;
  branch: string;
  token?: string;
  tokenMasked?: string;
  hasToken?: boolean;
  intervalMinutes: number;
  pathPrefix: string;
  includeImages?: boolean;
  lastRunAt?: string | null;
  lastFile?: string | null;
  lastStatus?: string | null;
  lastError?: string | null;
  /** Scheduler diagnostics written by the API on every tick. */
  lastTrigger?: string | null;
  lastTickAt?: string | null;
  nextRunAt?: string | null;
  lastSkipReason?: string | null;
  schedulerBootedAt?: string | null;
  tickCount?: number;
  schedulerAlive?: boolean;
  schedulerOwnedHere?: boolean;
};

/** Live scheduler health (polled) — kept apart from the editable config so a
 *  refresh never overwrites half-typed settings. */
type GithubBackupStatus = {
  enabled: boolean;
  intervalMinutes: number;
  lastRunAt?: string | null;
  lastRunStatus?: string | null;
  lastError?: string | null;
  lastFile?: string | null;
  lastTrigger?: string | null;
  lastTickAt?: string | null;
  nextRunAt?: string | null;
  lastSkipReason?: string | null;
  tickCount?: number;
  schedulerBootedAt?: string | null;
  schedulerAlive?: boolean;
  schedulerOwnedHere?: boolean;
};

type Settings = {
  'store.profile'?: {
    name?: string;
    phones?: string;
    address?: string;
    open?: string;
    close?: string;
    mapUrl?: string;
    mapCode?: string;
    googleMapsUrl?: string;
    /** 'embed' = iframe pasted by the operator, 'coords' = automatic map
     * built from navLat/navLng (always renders, even where Google is slow). */
    mapSource?: 'embed' | 'coords';
    logoUrl?: string;
    faviconUrl?: string;
    shippingMethods?: string;
    navLat?: string;
    navLng?: string;
    navApp?: string;
    instagram?: string;
    /** Search-engine metadata: browser-tab title and the meta description
     * Google shows. Empty values fall back to the site defaults. */
    seo?: {
      title?: string;
      description?: string;
    };
    header?: {
      tagline?: string;
      cta?: string;
      navCatalog?: string;
      navVideo?: string;
      navContact?: string;
      heroHeadline?: string;
      heroSubheadline?: string;
      experienceYears?: string;
      experienceLabel?: string;
    };
  };
  'store.trust_video'?: string;
  'store.slider'?: StoreSliderSettings;
  'store.miniapp'?: MiniAppSettings;
  'store.analytics'?: GoogleTagSettings;
  /** Site-wide storefront price switch: off = inquiry-only (the default),
   * on = product prices render on the public site. */
  'store.pricing'?: { showPrices?: boolean };
  /** Google Merchant shipping & return policies for structured data. */
  'store.merchant_policies'?: StoreMerchantPolicies;
  'sms.templates'?: { invoice?: string; paid?: string; autoSend?: boolean };
  'integrations.telegram'?: { link?: string };
  'integrations.bale'?: { link?: string };
  'inventory.default_min_stock'?: number;
  'backup.schedule'?: { enabled?: boolean };
};
const initial: Settings = {
  'store.profile': {
    name: '',
    phones: '',
    address: '',
    open: '09:00',
    close: '20:00',
    mapUrl: '',
    mapCode: '',
    googleMapsUrl: '',
    mapSource: 'embed',
    logoUrl: '',
    faviconUrl: '',
    shippingMethods: '',
    navLat: '',
    navLng: '',
    navApp: 'both',
    instagram: '',
    seo: {
      title: '',
      description: '',
    },
    header: {
      tagline: '',
      cta: '',
      navCatalog: '',
      navVideo: '',
      navContact: '',
      heroHeadline: '',
      heroSubheadline: '',
      experienceYears: '',
      experienceLabel: '',
    },
  },
  'store.trust_video': '',
  'store.pricing': { showPrices: false },
  'store.merchant_policies': {
    shipping: { ...DEFAULT_MERCHANT_POLICIES.shipping },
    returns: { ...DEFAULT_MERCHANT_POLICIES.returns },
  },
  'store.analytics': { ...DEFAULT_GOOGLE_TAG_SETTINGS },
  'sms.templates': { invoice: '', paid: '', autoSend: true },
  'integrations.telegram': { link: '' },
  'integrations.bale': { link: '' },
  'inventory.default_min_stock': 3,
  'backup.schedule': { enabled: true },
};

/** «۳ دقیقه پیش» — برای نمایش وضعیت زمان‌بندِ بکاپ. */
const relativeTime = (value?: string | null) => {
  if (!value) return 'هرگز';
  const diff = Date.now() - new Date(value).getTime();
  const minutes = Math.round(diff / 60_000);
  if (minutes < 1) return 'همین لحظه';
  if (minutes < 60) return `${minutes.toLocaleString('fa-IR')} دقیقه پیش`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours.toLocaleString('fa-IR')} ساعت پیش`;
  return `${Math.round(hours / 24).toLocaleString('fa-IR')} روز پیش`;
};

const tehranTime = (value?: string | null) =>
  value ? new Date(value).toLocaleString('fa-IR', { timeZone: 'Asia/Tehran', hour12: false }) : '—';

export function SettingsPage() {
  const [testChannel, setTestChannel] = useState('sms');
  const [testMobile, setTestMobile] = useState('');
  const [testMessage, setTestMessage] = useState('پیام آزمایشی فروشگاه سلیم‌وند');
  const [testSending, setTestSending] = useState(false);
  const [backupJobs, setBackupJobs] = useState<BackupJob[]>([]);
  const [backupRunning, setBackupRunning] = useState(false);
  const [importInspecting, setImportInspecting] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importRestoring, setImportRestoring] = useState(false);
  const [importPreview, setImportPreview] = useState<{
    filename: string;
    sizeBytes: number;
    entries: number;
    version: number | null;
    mediaIncluded: boolean;
  } | null>(null);
  const [backupStatus, setBackupStatus] = useState<{
    status: string;
    createdAt: string;
    file: string;
    encrypted: boolean;
  } | null>(null);
  const [githubCfg, setGithubCfg] = useState<GithubBackupConfig | null>(null);
  const [githubJobs, setGithubJobs] = useState<BackupJob[]>([]);
  const [githubStatus, setGithubStatus] = useState<GithubBackupStatus | null>(null);
  const [githubRunning, setGithubRunning] = useState(false);
  const [githubChecking, setGithubChecking] = useState(false);
  const [githubTokenInput, setGithubTokenInput] = useState('');
  const [settings, setSettings] = useState<Settings>(initial);
  // Settings are grouped into focused tabs so a first-time operator lands on
  // one clear task at a time instead of a wall of mixed fields.
  const [tab, setTab] = useState<'store' | 'map' | 'contact' | 'system'>('store');
  // Which site asset the media picker is choosing for ('logo' | 'favicon').
  const [pickerFor, setPickerFor] = useState<'logo' | 'favicon' | null>(null);
  const [integrationHealth, setIntegrationHealth] = useState<{
    channels: {
      sms: { configured: boolean; provider: string | null };
      telegram: { configured: boolean; provider: string };
      bale: { configured: boolean; provider: string };
    };
    queue: { waiting: number; active: number; completed: number; failed: number };
  } | null>(null);
  const [queue, setQueue] = useState<{
    waiting: number;
    active: number;
    completed: number;
    failed: number;
  } | null>(null);
  const [failedJobs, setFailedJobs] = useState<
    Array<{
      id: string;
      type: string;
      mobile: string | null;
      failedReason: string;
      attemptsMade: number;
    }>
  >([]);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  // When /settings fails to load (network blip, expired session, API restart
  // mid-deploy) the form must NOT render with the in-code defaults — saving
  // that state would wipe the operator's real settings back to defaults.
  const [loadFailed, setLoadFailed] = useState(false);
  useEffect(() => {
    void api<{ data: Settings }>('/settings')
      .then((result) =>
        setSettings({
          ...initial,
          ...result.data,
          'store.slider': parseStoreSlider(result.data['store.slider']) ?? { slides: [] },
          'store.miniapp':
            parseMiniAppSettings(result.data['store.miniapp']) ?? DEFAULT_MINI_APP_SETTINGS,
          'store.analytics':
            parseGoogleTagSettings(result.data['store.analytics']) ?? {
              ...DEFAULT_GOOGLE_TAG_SETTINGS,
            },
          'store.merchant_policies': parseStoreMerchantPolicies(
            result.data['store.merchant_policies'],
          ) ?? {
            shipping: { ...DEFAULT_MERCHANT_POLICIES.shipping },
            returns: { ...DEFAULT_MERCHANT_POLICIES.returns },
          },
        }),
      )
      .catch((error: Error) => {
        setLoadFailed(true);
        setMessage(error.message);
      })
      .finally(() => setLoading(false));
    void api<{ data: typeof integrationHealth }>('/notifications/health')
      .then((result) => {
        setIntegrationHealth(result.data);
        setQueue(result.data!.queue);
      })
      .catch(() => undefined);
    void api<{ data: typeof backupStatus }>('/settings/backup/status')
      .then((result) => setBackupStatus(result.data))
      .catch(() => undefined);
    void api<{ data: BackupJob[] }>('/settings/backup/jobs')
      .then((result) => setBackupJobs(result.data))
      .catch(() => undefined);
    void api<{ data: typeof failedJobs }>('/notifications/failed')
      .then((result) => setFailedJobs(result.data))
      .catch(() => undefined);
    void api<{ data: GithubBackupConfig }>('/settings/github-backup')
      .then((result) => setGithubCfg(result.data))
      .catch(() => undefined);
    void api<{ data: BackupJob[] }>('/settings/github-backup/jobs')
      .then((result) => setGithubJobs(result.data))
      .catch(() => undefined);
  }, []);

  // The GitHub scheduler status is polled separately: refreshing the editable
  // config mid-typing would throw away the operator's input.
  useEffect(() => {
    const load = () =>
      void api<{ data: GithubBackupStatus }>('/settings/github-backup/status')
        .then((result) => setGithubStatus(result.data))
        .catch(() => undefined);
    load();
    const poll = setInterval(load, 30_000);
    return () => clearInterval(poll);
  }, []);
  useEffect(() => {
    if (!backupJobs.some((job) => job.status === 'running')) return;
    const timer = window.setInterval(() => {
      void Promise.all([
        api<{ data: BackupJob[] }>('/settings/backup/jobs'),
        api<{ data: typeof backupStatus }>('/settings/backup/status'),
      ])
        .then(([jobs, status]) => {
          setBackupJobs(jobs.data);
          setBackupStatus(status.data);
        })
        .catch(() => undefined);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [backupJobs]);
  const updateProfile = (key: keyof NonNullable<Settings['store.profile']>, value: string) =>
    setSettings((current) => ({
      ...current,
      'store.profile': { ...current['store.profile'], [key]: value },
    }));
  const updateHeaderText = (
    key: keyof NonNullable<NonNullable<Settings['store.profile']>['header']>,
    value: string,
  ) =>
    setSettings((current) => ({
      ...current,
      'store.profile': {
        ...current['store.profile'],
        header: { ...(current['store.profile']?.header ?? {}), [key]: value },
      },
    }));
  const updateSeoText = (
    key: keyof NonNullable<NonNullable<Settings['store.profile']>['seo']>,
    value: string,
  ) =>
    setSettings((current) => ({
      ...current,
      'store.profile': {
        ...current['store.profile'],
        seo: { ...(current['store.profile']?.seo ?? {}), [key]: value },
      },
    }));
  const sendTest = async () => {
    if (!testMessage.trim() || (testChannel === 'sms' && !isValidIranMobile(testMobile)))
      return setMessage('برای تست، متن و مقصد معتبر وارد کنید.');
    setTestSending(true);
    try {
      await api('/notifications/test', {
        method: 'POST',
        body: JSON.stringify({
          channel: testChannel,
          mobile: testChannel === 'sms' ? testMobile : undefined,
          message: testMessage,
        }),
      });
      setMessage('پیام آزمایشی در صف ارسال قرار گرفت.');
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setTestSending(false);
    }
  };
  const runBackup = async () => {
    setBackupRunning(true);
    try {
      const result = await api<{ data: { jobId: string; status: string } }>(
        '/settings/backup/run',
        { method: 'PUT' },
      );
      setBackupJobs((current) => [
        {
          id: result.data.jobId,
          status: result.data.status,
          encrypted: true,
          startedAt: new Date().toISOString(),
        },
        ...current,
      ]);
      setMessage('پشتیبان‌گیری در سرور آغاز شد؛ نتیجه در تاریخچه ثبت می‌شود.');
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBackupRunning(false);
    }
  };

  const saveGithubConfig = async () => {
    if (!githubCfg) return;
    try {
      const payload: any = {
        enabled: githubCfg.enabled,
        repo: githubCfg.repo,
        branch: githubCfg.branch,
        intervalMinutes: githubCfg.intervalMinutes,
        pathPrefix: githubCfg.pathPrefix,
        includeImages: githubCfg.includeImages ?? true,
      };
      if (githubTokenInput.trim()) payload.token = githubTokenInput.trim();
      const result = await api<{ data: GithubBackupConfig }>('/settings/github-backup', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      setGithubCfg(result.data);
      setGithubTokenInput('');
      setMessage('تنظیمات بکاپ گیت‌هاب ذخیره شد.');
    } catch (error) {
      setMessage((error as Error).message);
    }
  };

  const checkGithubSchedule = async () => {
    setGithubChecking(true);
    try {
      const result = await api<{ data: { ran: boolean; reason: string | null } }>(
        '/settings/github-backup/tick',
        { method: 'POST' },
      );
      const reasons: Record<string, string> = {
        'not-due': 'هنوز زمانِ بکاپ بعدی نرسیده — طبق زمان‌بندی صبر کنید.',
        disabled: 'بکاپ خودکار غیرفعال است.',
        'missing-config': 'توکن یا ریپازیتوری تنظیم نشده است.',
        busy: 'یک بکاپ هم‌اکنون در حال اجرا است.',
        failed: 'اجرا شد اما خطا خورد — پیام خطا را در بالا ببینید.',
        'config-error': 'خواندن تنظیمات از دیتابیس ناموفق بود.',
      };
      setMessage(
        result.data.ran
          ? 'زمان‌بند بکاپ را اجرا کرد — فایل جدید در ریپازیتوری قرار گرفت.'
          : `زمان‌بند اجرا نکرد: ${reasons[result.data.reason ?? ''] ?? result.data.reason}`,
      );
      void api<{ data: GithubBackupConfig }>('/settings/github-backup')
        .then((r) => setGithubCfg(r.data))
        .catch(() => undefined);
      void api<{ data: BackupJob[] }>('/settings/github-backup/jobs')
        .then((r) => setGithubJobs(r.data))
        .catch(() => undefined);
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setGithubChecking(false);
    }
  };
  const runGithubBackup = async () => {
    setGithubRunning(true);
    try {
      const result = await api<{ data: { file: string; url: string; sizeMB: number } }>('/settings/github-backup/run', {
        method: 'POST',
      });
      setMessage(`بکاپ محصولات به گیت‌هاب ارسال شد: ${result.data.file} (${result.data.sizeMB}MB)`);
      void api<{ data: GithubBackupConfig }>('/settings/github-backup')
        .then((r) => setGithubCfg(r.data))
        .catch(() => undefined);
      void api<{ data: BackupJob[] }>('/settings/github-backup/jobs')
        .then((r) => setGithubJobs(r.data))
        .catch(() => undefined);
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setGithubRunning(false);
    }
  };
  const inspectImport = async (file: File) => {
    setImportInspecting(true);
    setImportPreview(null);
    try {
      const body = new FormData();
      body.append('file', file);
      const result = await api<{
        data: {
          filename: string;
          sizeBytes: number;
          entries: number;
          version: number | null;
          mediaIncluded: boolean;
        };
      }>('/settings/backup/inspect', { method: 'POST', body });
      setImportPreview(result.data);
      setMessage('فایل Backup معتبر است؛ قبل از Restore باید Preview بررسی شود.');
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setImportInspecting(false);
    }
  };
  const restoreImport = async () => {
    if (
      !importFile ||
      !importPreview ||
      !window.confirm('این عملیات اطلاعات فعلی را جایگزین می‌کند. ادامه می‌دهید؟')
    )
      return;
    setImportRestoring(true);
    try {
      const body = new FormData();
      body.append('file', importFile);
      await api('/settings/backup/restore', { method: 'POST', body });
      setMessage('Restore با موفقیت انجام شد. برای امنیت، دوباره وارد پنل شوید.');
      setImportFile(null);
      setImportPreview(null);
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setImportRestoring(false);
    }
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (sliderBusy) return;
    const analyticsDraft = settings['store.analytics'] ?? DEFAULT_GOOGLE_TAG_SETTINGS;
    const parsedAnalytics = parseGoogleTagSettings(analyticsDraft);
    if (!parsedAnalytics) {
      setMessage(
        'شناسهٔ تگ گوگل نامعتبر است؛ نمونه معتبر: GTM-P4CGDZGR یا G-XXXXXXXXXX (یا تیک فعال‌سازی را بردارید).',
      );
      return;
    }
    const merchantPoliciesDraft = settings['store.merchant_policies'] ?? DEFAULT_MERCHANT_POLICIES;
    const validatedPolicies = validateStoreMerchantPolicies(merchantPoliciesDraft);
    if (!validatedPolicies.ok) {
      setMessage(validatedPolicies.error);
      return;
    }
    const payload: Settings = {
      ...settings,
      'store.analytics': parsedAnalytics,
      'store.merchant_policies': validatedPolicies.value,
    };
    try {
      await api('/settings', { method: 'PUT', body: JSON.stringify(payload) });
      setSettings(payload);
      // The tab icon follows the saved favicon immediately — no manual refresh.
      void applyStoreFavicon();
      setMessage('تنظیمات با موفقیت ذخیره شد.');
    } catch (error) {
      setMessage((error as Error).message);
    }
  };
  // Mirrors the website's fullMapUrl(): accepts the full iframe code, a bare
  // embed URL or a bare Google Maps pb code, exactly like the storefront.
  const mapInput = () =>
    (settings['store.profile']?.mapUrl ?? '').trim() ||
    (settings['store.profile']?.mapCode ?? '').trim();
  const mapResolvedUrl = () =>
    extractMapEmbedUrl(
      settings['store.profile']?.mapUrl ?? '',
      settings['store.profile']?.mapCode ?? '',
    ) ||
    'https://www.openstreetmap.org/export/embed.html?bbox=46.06%2C36.94%2C46.16%2C37.00&layer=mapnik&marker=36.9692%2C46.1027';
  const mapIsEmbeddable = () => !mapInput() || Boolean(mapResolvedUrl().match(/^https?:\/\//));
  // Automatic OpenStreetMap embed centered on the store coordinates — used
  // when the operator picks «نقشهٔ خودکار» (Google embeds do not load for
  // every visitor, coordinates always render).
  const autoMapUrl = () => {
    const lat = Number(settings['store.profile']?.navLat ?? '');
    const lng = Number(settings['store.profile']?.navLng ?? '');
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !lat || !lng) return '';
    return `https://www.openstreetmap.org/export/embed.html?bbox=${lng - 0.012}%2C${lat - 0.008}%2C${lng + 0.012}%2C${lat + 0.008}&layer=mapnik&marker=${lat}%2C${lng}`;
  };
  const mapSource = () => (settings['store.profile']?.mapSource ?? 'embed') as 'embed' | 'coords';
  const activeMapUrl = () =>
    mapSource() === 'coords' ? autoMapUrl() || mapResolvedUrl() : mapResolvedUrl();

  const [sliderBusy, setSliderBusy] = useState(false);
  const [assetBusy, setAssetBusy] = useState<'logo' | 'favicon' | null>(null);
  const uploadSiteAsset = async (kind: 'logo' | 'favicon', file: File | null) => {
    if (!file) return setMessage('ابتدا یک فایل تصویر انتخاب کنید.');
    setAssetBusy(kind);
    try {
      const data = new FormData();
      data.append('file', file);
      const result = await api<{ data: { path: string } }>(`/media/settings/${kind}/upload`, {
        method: 'POST',
        body: data,
      });
      updateProfile(kind === 'logo' ? 'logoUrl' : 'faviconUrl', result.data.path);
      setMessage('فایل آپلود شد — برای اعمال روی سایت، تنظیمات را ذخیره کنید.');
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setAssetBusy(null);
    }
  };
  const clearSiteAsset = (kind: 'logo' | 'favicon') => {
    updateProfile(kind === 'logo' ? 'logoUrl' : 'faviconUrl', '');
    setMessage('برای حذف کامل، تنظیمات را ذخیره کنید.');
  };

  if (loading)
    return (
      <section>
        <div className="skeleton-block" />
        <div className="skeleton-block" />
      </section>
    );

  if (loadFailed)
    return (
      <section>
        <h1>تنظیمات</h1>
        <p className="field-error">
          تنظیمات از سرور بارگذاری نشد؛ برای جلوگیری از بازنویسیٔ تصادفی مقادیر پیش‌فرض روی تنظیمات
          واقعی، فرم نمایش داده نمی‌شود.
        </p>
        {message && <p className="muted">{message}</p>}
        <button className="button-primary" onClick={() => window.location.reload()}>
          تلاش دوباره
        </button>
      </section>
    );

  const tabs = [
    {
      id: 'store',
      label: 'اطلاعات فروشگاه',
      hint: 'نام، تماس‌ها، ساعت کاری، لوگو و متن‌های سایت',
    },
    {
      id: 'map',
      label: 'نقشه و مسیریابی',
      hint: 'نقشهٔ بخش تماس سایت و دکمهٔ مسیریابی موبایل',
    },
    {
      id: 'contact',
      label: 'ارتباطات و پیامک',
      hint: 'تلگرام، بله، قالب پیامک‌ها و تست ارسال',
    },
    {
      id: 'system',
      label: 'سیستم و پشتیبان',
      hint: 'آستانهٔ انبار، پشتیبان‌گیری و صف پیام‌ها',
    },
  ] as const;
  const activeTab = tabs.find((item) => item.id === tab) ?? tabs[0];

  // Live scheduler box: the polled status when available, otherwise the config
  // loaded with the page.
  const ghStatus: GithubBackupStatus | null =
    githubStatus ??
    (githubCfg
      ? {
          enabled: githubCfg.enabled,
          intervalMinutes: githubCfg.intervalMinutes,
          lastRunAt: githubCfg.lastRunAt ?? null,
          lastRunStatus: githubCfg.lastStatus ?? null,
          lastError: githubCfg.lastError ?? null,
          lastFile: githubCfg.lastFile ?? null,
          lastTrigger: githubCfg.lastTrigger ?? null,
          lastTickAt: githubCfg.lastTickAt ?? null,
          nextRunAt: githubCfg.nextRunAt ?? null,
          lastSkipReason: githubCfg.lastSkipReason ?? null,
          tickCount: githubCfg.tickCount ?? 0,
          schedulerBootedAt: githubCfg.schedulerBootedAt ?? null,
          schedulerAlive: githubCfg.schedulerAlive,
          schedulerOwnedHere: githubCfg.schedulerOwnedHere,
        }
      : null);

  return (
    <section className="settings-page">
      <div className="page-title">
        <div>
          <span className="eyebrow">مدیریت</span>
          <h1>تنظیمات سیستم</h1>
          <p className="muted">{activeTab.hint}</p>
        </div>
        <button className="button-primary" form="settings-form" disabled={sliderBusy}>
          ✓ ذخیره تنظیمات
        </button>
      </div>
      {message && <div className="notice">{message}</div>}
      <nav className="settings-tabs" aria-label="بخش‌های تنظیمات">
        {tabs.map((item) => (
          <button
            type="button"
            key={item.id}
            className={tab === item.id ? 'active' : ''}
            disabled={sliderBusy}
            onClick={() => setTab(item.id)}
            aria-current={tab === item.id ? 'true' : undefined}
          >
            <b>{item.label}</b>
            <small>{item.hint}</small>
          </button>
        ))}
      </nav>
      <form id="settings-form" className="settings-grid" onSubmit={submit}>
        {tab === 'store' && (
          <>
            <fieldset>
              <legend>مشخصات فروشگاه</legend>
              <div className="two-fields">
                <label>
                  نام فروشگاه
                  <input
                    value={settings['store.profile']?.name ?? ''}
                    onChange={(e) => updateProfile('name', e.target.value)}
                  />
                </label>
                <label>
                  شماره‌های تماس (با «،» جدا کنید)
                  <input
                    value={settings['store.profile']?.phones ?? ''}
                    onChange={(e) => updateProfile('phones', e.target.value)}
                    placeholder="۰۹۱۲...، ۰۴۴..."
                  />
                </label>
              </div>
              <label>
                آدرس
                <input
                  value={settings['store.profile']?.address ?? ''}
                  onChange={(e) => updateProfile('address', e.target.value)}
                />
              </label>
              <div className="two-fields">
                <label>
                  شروع کار
                  <input
                    type="time"
                    value={settings['store.profile']?.open ?? ''}
                    onChange={(e) => updateProfile('open', e.target.value)}
                  />
                </label>
                <label>
                  پایان کار
                  <input
                    type="time"
                    value={settings['store.profile']?.close ?? ''}
                    onChange={(e) => updateProfile('close', e.target.value)}
                  />
                </label>
              </div>
              <div className="two-fields">
                <label>
                  روش‌های ارسال شهرستان (با «،» جدا کنید)
                  <input
                    value={settings['store.profile']?.shippingMethods ?? ''}
                    onChange={(e) => updateProfile('shippingMethods', e.target.value)}
                    placeholder="باربری، پست پیشتاز، اتوبار"
                  />
                </label>
                <label>
                  اینستاگرام
                  <input
                    dir="ltr"
                    value={settings['store.profile']?.instagram ?? ''}
                    onChange={(e) => updateProfile('instagram', e.target.value)}
                    placeholder="https://instagram.com/..."
                  />
                </label>
              </div>
                <div className="header-texts">
                  <small>موتور جستجو (SEO) — عنوان تب مرورگر و توضیح گوگل؛ خالی بماند، پیش‌فرض استفاده می‌شود</small>
                  <div className="two-fields">
                    <label>
                      عنوان تب مرورگر سایت (Title)
                      <input
                        value={settings['store.profile']?.seo?.title ?? ''}
                        onChange={(e) => updateSeoText('title', e.target.value)}
                        placeholder="قطعات یدکی خودرو | فروشگاه سلیم وند"
                      />
                      <small className="field-hint">
                        همین متن در تب مرورگر و نتیجهٔ گوگل نمایش داده می‌شود. برای دیدن نتیجه، صفحهٔ
                        سایت را یک‌بار رفرش کنید.
                      </small>
                    </label>
                    <label>
                      توضیح متا (Meta Description)
                      <input
                        value={settings['store.profile']?.seo?.description ?? ''}
                        onChange={(e) => updateSeoText('description', e.target.value)}
                        placeholder="کاتالوگ قطعات یدکی خودرو با اعلام وضعیت موجودی و برندهای موجود در میاندوآب."
                      />
                      <small className="field-hint">
                        توضیحی که زیر نام سایت در نتایج جستجوی گوگل می‌آید (پیشنهاد: ۱۲۰ تا ۱۶۰ نویسه).
                      </small>
                    </label>
                  </div>
                </div>
                <GoogleTagSettingsEditor
                  value={settings['store.analytics'] ?? DEFAULT_GOOGLE_TAG_SETTINGS}
                  onChange={(value) =>
                    setSettings((current) => ({ ...current, 'store.analytics': value }))
                  }
                />
                <MerchantPoliciesSettingsEditor
                  value={settings['store.merchant_policies'] ?? DEFAULT_MERCHANT_POLICIES}
                  onChange={(value) =>
                    setSettings((current) => ({ ...current, 'store.merchant_policies': value }))
                  }
                />
              <div className="header-texts">
                <small>متن‌های هدر سایت — خالی بماند، پیش‌فرض استفاده می‌شود</small>
                <div className="two-fields">
                  <label>
                    زیرنویس لوگو
                    <input
                      value={settings['store.profile']?.header?.tagline ?? ''}
                      onChange={(e) => updateHeaderText('tagline', e.target.value)}
                      placeholder="قطعات یدکی خودرو"
                    />
                  </label>
                  <label>
                    متن دکمهٔ هدر
                    <input
                      value={settings['store.profile']?.header?.cta ?? ''}
                      onChange={(e) => updateHeaderText('cta', e.target.value)}
                      placeholder="تماس سریع"
                    />
                  </label>
                </div>
                <div className="two-fields">
                  <label>
                    منو: کاتالوگ
                    <input
                      value={settings['store.profile']?.header?.navCatalog ?? ''}
                      onChange={(e) => updateHeaderText('navCatalog', e.target.value)}
                      placeholder="کاتالوگ"
                    />
                  </label>
                  <label>
                    منو: تصاویر فروشگاه
                    <input
                      value={settings['store.profile']?.header?.navVideo ?? ''}
                      onChange={(e) => updateHeaderText('navVideo', e.target.value)}
                      placeholder="تصاویر فروشگاه"
                    />
                  </label>
                </div>
                <div className="two-fields">
                  <label>
                    تیتر اصلی هدر
                    <input
                      value={settings['store.profile']?.header?.heroHeadline ?? ''}
                      onChange={(e) => updateHeaderText('heroHeadline', e.target.value)}
                      placeholder="قطعهٔ ماشینت رو پیدا کن، بقیه‌اش با ماست"
                    />
                  </label>
                  <label>
                    توضیح زیر تیتر هدر
                    <input
                      value={settings['store.profile']?.header?.heroSubheadline ?? ''}
                      onChange={(e) => updateHeaderText('heroSubheadline', e.target.value)}
                      placeholder="کاتالوگ قطعات یدکی خودرو"
                    />
                  </label>
                </div>
                <div className="two-fields">
                  <label>
                    عدد سابقه
                    <input
                      value={settings['store.profile']?.header?.experienceYears ?? ''}
                      onChange={(e) => updateHeaderText('experienceYears', e.target.value)}
                      placeholder="۱۸ سال"
                    />
                  </label>
                  <label>
                    توضیح سابقه
                    <input
                      value={settings['store.profile']?.header?.experienceLabel ?? ''}
                      onChange={(e) => updateHeaderText('experienceLabel', e.target.value)}
                      placeholder="سابقهٔ تأمین قطعات یدکی"
                    />
                  </label>
                </div>
                <div className="two-fields">
                  <label>
                    منو: تماس
                    <input
                      value={settings['store.profile']?.header?.navContact ?? ''}
                      onChange={(e) => updateHeaderText('navContact', e.target.value)}
                      placeholder="تماس"
                    />
                  </label>
                </div>
              </div>
            </fieldset>
            <StoreSliderEditor
              value={settings['store.slider'] ?? { slides: [] }}
              onBusyChange={setSliderBusy}
              onChange={(value) => setSettings((current) => ({ ...current, 'store.slider': value }))}
            />
            <MiniAppSettingsEditor
              value={settings['store.miniapp'] ?? DEFAULT_MINI_APP_SETTINGS}
              onChange={(value) => setSettings((current) => ({ ...current, 'store.miniapp': value }))}
            />
            <fieldset>
              <legend>قیمت‌ها در سایت</legend>
              <label className="switch-row">
                <input
                  type="checkbox"
                  checked={settings['store.pricing']?.showPrices ?? false}
                  onChange={(e) =>
                    setSettings((current) => ({
                      ...current,
                      'store.pricing': {
                        ...(current['store.pricing'] ?? {}),
                        showPrices: e.target.checked,
                      },
                    }))
                  }
                />
                نمایش قیمت محصولات در سایت
              </label>
              <p className="settings-help">
                خاموش: قیمت‌ها فقط با استعلام اعلام می‌شوند (حالت پیش‌فرض). روشن: ارزان‌ترین قیمت
                اقلام فعال هر محصول روی سایت نمایش داده می‌شود. هر محصول می‌تواند در تب «پایه و سئو»
                این حالت را برای خودش بازنویسی کند (مطابق سایت / همیشه نمایش / همیشه پنهان).
              </p>
            </fieldset>
            <fieldset>
              <legend>لوگو و آیکون سایت</legend>
              <div className="site-assets">
                <div className="asset-field">
                  <small>لوگوی سایت (هدر صفحهٔ اصلی و صفحات محصول)</small>
                  <div className="asset-preview">
                    {settings['store.profile']?.logoUrl ? (
                      <MediaImage src={settings['store.profile'].logoUrl} alt="لوگوی سایت" />
                    ) : (
                      <span>س</span>
                    )}
                  </div>
                  <div className="asset-actions">
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => void uploadSiteAsset('logo', e.target.files?.[0] ?? null)}
                    />
                    <button
                      type="button"
                      className="outline"
                      disabled={assetBusy === 'logo'}
                      onClick={() => setPickerFor('logo')}
                    >
                      انتخاب از رسانه‌ها
                    </button>
                    {settings['store.profile']?.logoUrl && (
                      <button
                        type="button"
                        className="asset-clear outline"
                        onClick={() => clearSiteAsset('logo')}
                      >
                        حذف
                      </button>
                    )}
                  </div>
                </div>
                <div className="asset-field">
                  <small>آیکون سایت (نشانک تب مرورگر)</small>
                  <div className="asset-preview asset-preview-sq">
                    {settings['store.profile']?.faviconUrl ? (
                      <MediaImage src={settings['store.profile'].faviconUrl} alt="آیکون سایت" />
                    ) : (
                      <span>س</span>
                    )}
                  </div>
                  <div className="asset-actions">
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/x-icon"
                      onChange={(e) => void uploadSiteAsset('favicon', e.target.files?.[0] ?? null)}
                    />
                    <button
                      type="button"
                      className="outline"
                      disabled={assetBusy === 'favicon'}
                      onClick={() => setPickerFor('favicon')}
                    >
                      انتخاب از رسانه‌ها
                    </button>
                    {settings['store.profile']?.faviconUrl && (
                      <button
                        type="button"
                        className="asset-clear outline"
                        onClick={() => clearSiteAsset('favicon')}
                      >
                        حذف
                      </button>
                    )}
                  </div>
                </div>
              </div>
              <p className="settings-help">
                فرمت‌های مجاز: PNG، JPG، WebP و ICO — حداکثر ۹۰۰ کیلوبایت. لوگو به‌صورت مربعی در هدر
                نمایش داده می‌شود؛ آیکون مربعی ۶۴×۶۴ یا فایل ico بهترین نتیجه را می‌دهد.
              </p>
              <div className="site-visibility">
                <small>پس از ذخیره، این اطلاعات در سایت عمومی دیده می‌شود:</small>
                <ul>
                  <li>
                    تلفن‌ها در دکمهٔ «تماس سریع»، بخش تماس و صفحهٔ هر محصول:{' '}
                    <b dir="ltr">{settings['store.profile']?.phones || 'ثبت نشده'}</b>
                  </li>
                  <li>آدرس و نقشه در بخش «تماس و آدرس» صفحهٔ اصلی و صفحات دسته‌بندی و خودرو</li>
                  <li>لوگو در هدر سایت و آیکون در تب مرورگر (پس از آپلود و ذخیره)</li>
                  <li>
                    روش‌های ارسال در بخش تماس:{' '}
                    <b>{settings['store.profile']?.shippingMethods || 'باربری و پست پیشتاز'}</b>
                  </li>
                  <li>
                    ساعات کاری:{' '}
                    <b>
                      {settings['store.profile']?.open || '—'} تا{' '}
                      {settings['store.profile']?.close || '—'}
                    </b>
                  </li>
                  <li>
                    تلگرام و بله در دکمه‌های تماس و فوتر سایت — در صورت خالی بودن، دکمه‌ها پنهان
                    می‌شوند
                  </li>
                  <li>اسلایدر تصاویر فروشگاه در صفحهٔ اصلی و ویدئوی اختصاصی هر محصول در صفحهٔ آن محصول</li>
                </ul>
              </div>
            </fieldset>
          </>
        )}

        {tab === 'map' && (
          <fieldset>
            <legend>نقشه و مسیریابی</legend>
            <div className="map-source-row" role="radiogroup" aria-label="منبع نقشهٔ سایت">
              <label className={mapSource() === 'embed' ? 'active' : ''}>
                <input
                  type="radio"
                  name="mapSource"
                  checked={mapSource() === 'embed'}
                  onChange={() => updateProfile('mapSource', 'embed')}
                />
                <span>
                  <b>کد iframe نقشه</b>
                  <small>کد جاسازی گوگل‌مپ یا هر سرویس دیگر را خودتان وارد می‌کنید</small>
                </span>
              </label>
              <label className={mapSource() === 'coords' ? 'active' : ''}>
                <input
                  type="radio"
                  name="mapSource"
                  checked={mapSource() === 'coords'}
                  onChange={() => updateProfile('mapSource', 'coords')}
                />
                <span>
                  <b>نقشهٔ خودکار از مختصات</b>
                  <small>
                    همیشه نمایش داده می‌شود؛ مناسب وقتی iframe گوگل‌مپ برای بازدیدکننده باز نمی‌شود
                  </small>
                </span>
              </label>
            </div>
            {mapSource() === 'embed' && (
              <>
                <label className="wide-row">
                  کد یا لینک iframe نقشه (گوگل‌مپ یا هر سرویس دیگر)
                  <textarea
                    dir="ltr"
                    rows={3}
                    value={settings['store.profile']?.mapUrl ?? ''}
                    onChange={(e) => updateProfile('mapUrl', e.target.value)}
                    placeholder={`<iframe src="https://www.google.com/maps/embed?pb=..." ...></iframe>`}
                  />
                </label>
                {!mapIsEmbeddable() && (
                  <p className="settings-help map-warn">
                    این لینک برای جاسازی مناسب نیست — لینک‌های اشتراکی گوگل‌مپ (maps.app.goo.gl یا
                    /maps/place) داخل سایت باز نمی‌شوند. در گوگل‌مپ روی «اشتراک‌گذاری ← Embed a map»
                    کلیک کنید و کل کد iframe را همین‌جا بچسبانید.
                  </p>
                )}
              </>
            )}
            {mapSource() === 'coords' && (
              <p className="settings-help">
                نقشه از مختصات همین صفحه ساخته می‌شود
                {autoMapUrl() ? '' : ' — مختصات را در پایین همین بخش وارد کنید'}.
              </p>
            )}
            <div className="map-preview">
              <small>
                پیش‌نمایش نقشهٔ سایت — پس از ذخیره، همین نقشه در بخش «تماس و آدرس» صفحهٔ اصلی و
                صفحات عمومی نمایش داده می‌شود.
              </small>
              <div className="map-preview-frame">
                <iframe
                  title="پیش‌نمایش نقشه"
                  src={activeMapUrl()}
                  loading="lazy"
                  referrerPolicy="no-referrer-when-downgrade"
                />
              </div>
            </div>
            <div className="header-texts">
              <label className="wide-row">
                لینک مستقیم فروشگاه در گوگل‌مپ (دکمهٔ «مشاهده در گوگل‌مپ» و سئوی محلی)
                <input
                  dir="ltr"
                  value={settings['store.profile']?.googleMapsUrl ?? ''}
                  onChange={(e) => updateProfile('googleMapsUrl', e.target.value)}
                  placeholder="https://maps.app.goo.gl/ZEqomRn36pcoajEg7"
                />
              </label>
              <small>
                مسیریابی موبایل — دکمهٔ «مسیریابی» کنار دکمهٔ تماس سریع نسخهٔ موبایل سایت
              </small>
              <div className="two-fields">
                <label>
                  عرض جغرافیایی فروشگاه (Latitude)
                  <input
                    dir="ltr"
                    value={settings['store.profile']?.navLat ?? ''}
                    onChange={(e) => updateProfile('navLat', e.target.value)}
                    placeholder="36.9692"
                  />
                </label>
                <label>
                  طول جغرافیایی فروشگاه (Longitude)
                  <input
                    dir="ltr"
                    value={settings['store.profile']?.navLng ?? ''}
                    onChange={(e) => updateProfile('navLng', e.target.value)}
                    placeholder="46.0885"
                  />
                </label>
              </div>
              <label>
                برنامهٔ مسیریابی
                <select
                  value={settings['store.profile']?.navApp ?? 'both'}
                  onChange={(e) => updateProfile('navApp', e.target.value)}
                >
                  <option value="both">هر دو — بازدیدکننده انتخاب کند (نشان / بلد)</option>
                  <option value="neshan">فقط نشان</option>
                  <option value="balad">فقط بلد</option>
                </select>
              </label>
              <small>
                مختصات را از گوگل‌مپ کپی کنید: روی موقعیت فروشگاه راست‌کلیک → عدد اول Latitude و عدد
                دوم Longitude است. سفر به‌صورت خودکار از موقعیت فعلی بازدیدکننده شروع می‌شود؛ اگر
                مختصات خالی باشد دکمهٔ مسیریابی نمایش داده نمی‌شود.
              </small>
            </div>
          </fieldset>
        )}

        {tab === 'contact' && (
          <>
            <fieldset>
              <legend>پیام‌رسان‌ها</legend>
              <div className="two-fields">
                <label>
                  لینک تلگرام
                  <input
                    dir="ltr"
                    value={settings['integrations.telegram']?.link ?? ''}
                    onChange={(e) =>
                      setSettings((current) => ({
                        ...current,
                        'integrations.telegram': { link: e.target.value },
                      }))
                    }
                    placeholder="https://t.me/..."
                  />
                </label>
                <label>
                  لینک کانال بله
                  <input
                    dir="ltr"
                    value={settings['integrations.bale']?.link ?? ''}
                    onChange={(e) =>
                      setSettings((current) => ({
                        ...current,
                        'integrations.bale': { link: e.target.value },
                      }))
                    }
                    placeholder="https://ble.ir/..."
                  />
                </label>
              </div>
              <p className="settings-help">
                لینک تلگرام و بله در دکمه‌های تماس و فوتر سایت نمایش داده می‌شود؛ توکن ربات و chat
                id فقط در Environment سرور نگهداری می‌شود.
              </p>
            </fieldset>
            <fieldset>
              <legend>قالب پیامک</legend>
              <label>
                قالب فاکتور
                <textarea
                  value={settings['sms.templates']?.invoice ?? ''}
                  onChange={(e) =>
                    setSettings((current) => ({
                      ...current,
                      'sms.templates': { ...current['sms.templates'], invoice: e.target.value },
                    }))
                  }
                  placeholder={
                    '{customer_name}\n\nفاکتور شماره {invoice_number} شما صادر شد\n\nمشاهده:\n{link}\n\nبا تشکر از خرید شما'
                  }
                  rows={4}
                />
              </label>
              <p className="settings-help">
                متغیرهای قابل استفاده: <code dir="ltr">{'{customer_name}'}</code>{' '}
                <code dir="ltr">{'{invoice_number}'}</code> <code dir="ltr">{'{amount}'}</code>{' '}
                <code dir="ltr">{'{link}'}</code> <code dir="ltr">{'{store}'}</code>. متغیر{' '}
                <code dir="ltr">{'{customer_name}'}</code> به شکل «نام + عزیز» جایگذاری می‌شود و اگر
                نام مشتری ثبت نشده باشد، «مشتری گرامی» قرار می‌گیرد. برای جدا کردن خطوط، بین آن‌ها
                اینتر بزنید (خط خالی هم مجاز است). قالب خالی باشد، متن پیش‌فرض ارسال می‌شود. پیامک
                فقط هنگام صدور فاکتور و ارسال مجدد (یادآوری بدهی) فرستاده می‌شود؛ با ثبت پرداخت،
                پیامکی ارسال نمی‌شود.
              </p>
              <label className="switch-row">
                <input
                  type="checkbox"
                  checked={settings['sms.templates']?.autoSend ?? false}
                  onChange={(e) =>
                    setSettings((current) => ({
                      ...current,
                      'sms.templates': { ...current['sms.templates'], autoSend: e.target.checked },
                    }))
                  }
                />{' '}
                ارسال خودکار لینک فاکتور
              </label>
            </fieldset>
            <fieldset>
              <legend>ارسال پیام آزمایشی</legend>
              <div className="two-fields">
                <label>
                  provider
                  <select value={testChannel} onChange={(e) => setTestChannel(e.target.value)}>
                    <option value="sms">پیامک</option>
                    <option value="telegram">تلگرام</option>
                    <option value="bale">بله</option>
                  </select>
                </label>
                {testChannel === 'sms' && (
                  <label>
                    شماره مقصد
                    <input
                      dir="ltr"
                      placeholder="09123456789"
                      value={testMobile}
                      onChange={(e) => setTestMobile(e.target.value)}
                    />
                  </label>
                )}
              </div>
              <label>
                متن پیام
                <textarea
                  rows={3}
                  maxLength={500}
                  value={testMessage}
                  onChange={(e) => setTestMessage(e.target.value)}
                />
              </label>
              <button
                type="button"
                className="outline"
                disabled={testSending}
                onClick={() => void sendTest()}
              >
                {testSending ? 'در حال ارسال...' : 'قرار دادن در صف تست'}
              </button>
              <p className="settings-help">
                برای Telegram و Bale پیام به chat id تنظیم‌شده در Environment ارسال می‌شود.
              </p>
            </fieldset>
            <fieldset>
              <legend>صف پیام‌رسانی</legend>
              <div className="queue-stats">
                در انتظار: {queue ? formatPersianNumber(queue.waiting) : '—'} · فعال:{' '}
                {queue ? formatPersianNumber(queue.active) : '—'} · انجام‌شده:{' '}
                {queue ? formatPersianNumber(queue.completed) : '—'} · ناموفق:{' '}
                {queue ? formatPersianNumber(queue.failed) : '—'}
              </div>
              {failedJobs.length ? (
                failedJobs.map((job) => (
                  <div className="queue-job" key={job.id}>
                    <span>
                      {job.type} · {formatPersianNumber(job.mobile ?? 'بدون شماره')}
                      <small>
                        {job.failedReason} · تلاش {formatPersianNumber(job.attemptsMade)}
                      </small>
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await api(`/notifications/failed/${job.id}/retry`, { method: 'POST' });
                          setFailedJobs((current) => current.filter((item) => item.id !== job.id));
                          setMessage('ارسال مجدد در صف قرار گرفت.');
                        } catch (error) {
                          setMessage((error as Error).message);
                        }
                      }}
                    >
                      تلاش مجدد
                    </button>
                  </div>
                ))
              ) : (
                <p className="settings-help">پیام ناموفقی در صف وجود ندارد.</p>
              )}
            </fieldset>
            <fieldset>
              <legend>سلامت یکپارچه‌سازی‌ها</legend>
              <div className="integration-health">
                {(['sms', 'telegram', 'bale'] as const).map((channel) => {
                  const item = integrationHealth?.channels[channel];
                  return (
                    <div key={channel}>
                      <span>
                        {channel === 'sms' ? 'پیامک' : channel === 'telegram' ? 'تلگرام' : 'بله'}
                      </span>
                      <b className={item?.configured ? 'status-chip' : 'low-stock'}>
                        {item?.configured ? 'پیکربندی شده' : 'تنظیم نشده'}
                      </b>
                      <small>{item?.provider ?? '—'}</small>
                    </div>
                  );
                })}
              </div>
              <p className="settings-help">
                وضعیت بالا بدون نمایش کلیدها و اطلاعات محرمانه گزارش می‌شود.
              </p>
            </fieldset>
          </>
        )}

        {tab === 'system' && (
          <>
          <fieldset>
            <legend>انبار و پشتیبان‌گیری</legend>
            <label>
              آستانهٔ پیش‌فرض کمبود
              <FaNumberInput
                group={false}
                value={String(settings['inventory.default_min_stock'] ?? 0)}
                onChange={(plain) =>
                  setSettings((current) => ({
                    ...current,
                    'inventory.default_min_stock': Number(plain || 0),
                  }))
                }
              />
            </label>
            {backupStatus ? (
              <div className="backup-status">
                <b className={backupStatus.status === 'success' ? 'status-chip' : 'low-stock'}>
                  {backupStatus.status === 'success' ? 'آخرین Backup موفق' : 'آخرین Backup ناموفق'}
                </b>
                <span>{new Date(backupStatus.createdAt).toLocaleString('fa-IR')}</span>
                <small>
                  {backupStatus.file || 'فایل ثبت نشده'} ·{' '}
                  {backupStatus.encrypted ? 'رمزنگاری‌شده' : 'بدون رمزنگاری'}
                </small>
              </div>
            ) : (
              <p className="settings-help">هنوز وضعیت Backup ثبت نشده است.</p>
            )}
            <button
              type="button"
              className="outline"
              disabled={backupRunning || backupJobs.some((job) => job.status === 'running')}
              onClick={() => void runBackup()}
            >
              {backupRunning ? 'در حال آغاز…' : 'اجرای پشتیبان‌گیری اکنون'}
            </button>
            <label className="outline" style={{ display: 'inline-flex', cursor: 'pointer' }}>
              {importInspecting ? 'در حال بررسی فایل…' : 'واردکردن فایل پشتیبان'}
              <input
                type="file"
                accept=".tar.gz,.gpg"
                hidden
                disabled={importInspecting}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) {
                    setImportFile(file);
                    void inspectImport(file);
                  }
                  event.currentTarget.value = '';
                }}
              />
            </label>
            {importPreview && (
              <div className="backup-status">
                <b className="status-chip">Backup معتبر</b>
                <span>{importPreview.filename}</span>
                <small>
                  {formatPersianNumber(importPreview.entries)} فایل · نسخهٔ{' '}
                  {formatPersianNumber(importPreview.version ?? 0)} ·{' '}
                  {importPreview.mediaIncluded ? 'رسانه دارد' : 'بدون رسانه'}
                </small>
                <p className="settings-help">
                  Restore واقعی فقط با فعال‌سازی امن روی سرور اجرا می‌شود.
                </p>
                <button
                  type="button"
                  className="outline"
                  disabled={importRestoring}
                  onClick={() => void restoreImport()}
                >
                  {importRestoring ? 'در حال Restore…' : 'تأیید و Restore اطلاعات'}
                </button>
              </div>
            )}
            <label className="switch-row">
              <input
                type="checkbox"
                checked={settings['backup.schedule']?.enabled ?? false}
                onChange={(e) =>
                  setSettings((current) => ({
                    ...current,
                    'backup.schedule': { enabled: e.target.checked },
                  }))
                }
              />{' '}
              پشتیبان‌گیری روزانه
            </label>
            {backupJobs.length > 0 && (
              <div className="backup-jobs">
                <h3>تاریخچه اجرا</h3>
                {backupJobs.slice(0, 5).map((job) => (
                  <div key={job.id}>
                    <span>
                      <b>
                        {job.status === 'success'
                          ? 'موفق'
                          : job.status === 'running'
                            ? 'در حال اجرا'
                            : 'ناموفق'}
                      </b>
                      <small>{new Date(job.startedAt).toLocaleString('fa-IR')}</small>
                    </span>
                    <code>{job.file || job.error || `#${job.id}`}</code>
                  </div>
                ))}
              </div>
            )}
            <p className="settings-help">
              فایل‌های پشتیبان پس از انتقال امن به مقصد خارجی از VPS حذف می‌شوند.
            </p>
          </fieldset>

          <fieldset>
            <legend>پشتیبان‌گیری خودکار محصولات به GitHub (private)</legend>
            <p className="settings-help">
              هر {githubCfg?.intervalMinutes ?? 30} دقیقه یک فایل ZIP از محصولات (products.json + references.json {githubCfg?.includeImages ? '+ تصاویر' : 'بدون تصاویر'}) ساخته شده و با نام تاریخ و ساعت به ریپازیتوری خصوصی <code>khodehydro/salimvand-backup</code> پوش می‌شود. مسیر: <code>backups/YYYY/MM/DD/products[-noimg]-YYYY-MM-DD_HH-mm-ss.zip</code> بر اساس ساعت تهران. اگر حجم تصاویر زیاد شد، تیک تصاویر را بردارید تا بکاپ سبک‌تر شود.
            </p>
            {githubCfg ? (
              <>
                <label className="switch-row">
                  <input
                    type="checkbox"
                    checked={githubCfg.enabled}
                    onChange={(e) => setGithubCfg({ ...githubCfg, enabled: e.target.checked })}
                  />{' '}
                  فعال‌سازی بکاپ خودکار GitHub (هر {githubCfg.intervalMinutes} دقیقه)
                </label>
                <label className="switch-row">
                  <input
                    type="checkbox"
                    checked={githubCfg.includeImages ?? true}
                    onChange={(e) => setGithubCfg({ ...githubCfg, includeImages: e.target.checked })}
                  />{' '}
                  شامل تصاویر محصولات در بکاپ (اگر تصاویر زیاد شد تیک را بردارید تا بکاپ بدون تصویر و سبک‌تر باشد)
                </label>
                <div className="two-fields">
                  <label>
                    ریپازیتوری (owner/repo)
                    <input
                      dir="ltr"
                      value={githubCfg.repo}
                      onChange={(e) => setGithubCfg({ ...githubCfg, repo: e.target.value })}
                      placeholder="khodehydro/salimvand-backup"
                    />
                  </label>
                  <label>
                    شاخه
                    <input
                      dir="ltr"
                      value={githubCfg.branch}
                      onChange={(e) => setGithubCfg({ ...githubCfg, branch: e.target.value })}
                      placeholder="main"
                    />
                  </label>
                </div>
                <div className="two-fields">
                  <label>
                    مسیر پوشه در ریپو
                    <input
                      dir="ltr"
                      value={githubCfg.pathPrefix}
                      onChange={(e) => setGithubCfg({ ...githubCfg, pathPrefix: e.target.value })}
                      placeholder="backups"
                    />
                  </label>
                  <label>
                    بازه زمانی (دقیقه)
                    <input
                      type="number"
                      min={5}
                      max={1440}
                      value={githubCfg.intervalMinutes}
                      onChange={(e) => setGithubCfg({ ...githubCfg, intervalMinutes: Number(e.target.value) || 30 })}
                    />
                  </label>
                </div>
                <label>
                  توکن GitHub (PAT با دسترسی repo) - خصوصی، نمایش داده نمی‌شود
                  <input
                    dir="ltr"
                    type="password"
                    value={githubTokenInput}
                    onChange={(e) => setGithubTokenInput(e.target.value)}
                    placeholder={githubCfg.hasToken ? `موجود: ${githubCfg.tokenMasked} - برای تغییر توکن جدید وارد کنید` : 'ghp_...'}
                  />
                  {githubCfg.hasToken && <small className="muted">توکن فعلی: {githubCfg.tokenMasked} - خالی بگذارید تا تغییر نکند</small>}
                </label>
                <div className="two-fields">
                  <button type="button" className="button-primary" onClick={() => void saveGithubConfig()}>
                    ذخیره تنظیمات GitHub
                  </button>
                  <button
                    type="button"
                    className="outline"
                    disabled={githubRunning}
                    onClick={() => void runGithubBackup()}
                  >
                    {githubRunning ? 'در حال ارسال...' : 'اجرای دستی بکاپ اکنون'}
                  </button>
                </div>
                {(githubCfg.lastRunAt || githubCfg.lastFile) && (
                  <div className="backup-status">
                    <b className={githubCfg.lastStatus === 'success' ? 'status-chip' : 'low-stock'}>
                      {githubCfg.lastStatus === 'success' ? 'آخرین ارسال موفق' : githubCfg.lastStatus === 'failed' ? 'آخرین ارسال ناموفق' : 'وضعیت'}
                    </b>
                    {githubCfg.lastRunAt && <span>{new Date(githubCfg.lastRunAt).toLocaleString('fa-IR')}</span>}
                    {githubCfg.lastFile && <small dir="ltr">{githubCfg.lastFile}</small>}
                    {githubCfg.lastError && <small className="low-stock">{githubCfg.lastError}</small>}
                    {githubCfg.lastFile && githubCfg.lastStatus === 'success' && (
                      <a
                        className="row-action"
                        target="_blank"
                        rel="noreferrer"
                        href={`https://github.com/${githubCfg.repo}/blob/${githubCfg.branch}/${githubCfg.lastFile}`}
                      >
                        مشاهده در GitHub
                      </a>
                    )}
                  </div>
                )}
                  {ghStatus && (
                    <div className="backup-scheduler" aria-live="polite">
                      <div className="bs-row">
                        <b>زمان‌بند خودکار</b>
                        <span
                          className={`status-chip ${ghStatus.schedulerAlive ? 'ok' : 'stale'}`}
                          title={
                            ghStatus.schedulerBootedAt
                              ? `آخرین راه‌اندازی: ${new Date(ghStatus.schedulerBootedAt).toLocaleString('fa-IR')}`
                              : undefined
                          }
                        >
                          {ghStatus.enabled
                            ? ghStatus.schedulerAlive
                              ? 'فعال · در حال بررسی'
                              : 'فعال اما بررسی نمی‌شود!'
                            : 'خاموش'}
                        </span>
                      </div>
                      <div className="bs-grid">
                        <span>آخرین بررسی</span>
                        <b>{relativeTime(ghStatus.lastTickAt)}</b>
                        <span>اجرای بعدی</span>
                        <b>{ghStatus.nextRunAt ? tehranTime(ghStatus.nextRunAt) : '—'}</b>
                        <span>آخرین اجرا</span>
                        <b>
                          {ghStatus.lastRunAt
                            ? `${relativeTime(ghStatus.lastRunAt)} (${
                                ghStatus.lastTrigger === 'manual' ? 'دستی' : 'خودکار'
                              })`
                            : '—'}
                        </b>
                        <span>تعداد بررسی</span>
                        <b>{(ghStatus.tickCount ?? 0).toLocaleString('fa-IR')}</b>
                      </div>
                      {ghStatus.enabled && ghStatus.lastSkipReason && !ghStatus.schedulerAlive && (
                        <small className="low-stock">
                          زمان‌بند در این لحظه پاس نمی‌دهد — سرویس API را بررسی کنید (journalctl -u
                          salimvand-api).
                        </small>
                      )}
                      {ghStatus.enabled && !ghStatus.schedulerOwnedHere && (
                        <small className="muted">
                          این پاسخ از پردازهٔ worker است؛ زمان‌بند فقط در سرویس salimvand-api اجرا
                          می‌شود.
                        </small>
                      )}
                      <button
                        type="button"
                        className="outline"
                        disabled={githubChecking}
                        onClick={() => void checkGithubSchedule()}
                      >
                        {githubChecking ? 'در حال بررسی…' : 'بررسی حالا (تست زمان‌بند)'}
                      </button>
                      <small className="muted">
                        «بررسی حالا» همان تصمیمِ زمان‌بند را فوراً می‌گیرد: اگر وقتِ بکاپ رسیده باشد
                        آرشیو را می‌سازد و علت را همین‌جا می‌نویسد.
                      </small>
                    </div>
                  )}
                {githubJobs.length > 0 && (
                  <div className="backup-jobs">
                    <h3>تاریخچه بکاپ GitHub</h3>
                    {githubJobs.slice(0, 8).map((job) => (
                      <div key={job.id}>
                        <span>
                          <b>{job.status === 'success' ? 'موفق' : job.status === 'running' ? 'در حال اجرا' : 'ناموفق'}</b>
                          <small>{new Date(job.startedAt).toLocaleString('fa-IR')}</small>
                        </span>
                        <code dir="ltr">{job.file || job.error || `#${job.id}`}</code>
                      </div>
                    ))}
                  </div>
                )}
                <p className="settings-help">
                  برای ساخت توکن: GitHub → Settings → Developer settings → Personal access tokens → Tokens (classic) → Generate new token → تیک repo را بزنید. توکن را کپی و اینجا وارد کنید. ریپازیتوری <code>salimvand-backup</code> را private بسازید.
                </p>
              </>
            ) : (
              <p className="muted">در حال بارگذاری تنظیمات GitHub...</p>
            )}
          </fieldset>
          </>
        )}

        <div className="settings-save-bar">
          <span>تغییرات پس از فشردن دکمهٔ ذخیره روی سایت اعمال می‌شود.</span>
          <button type="submit" className="button-primary" disabled={sliderBusy}>
            ✓ ذخیره تنظیمات
          </button>
        </div>
      </form>
      <MediaPicker
        open={pickerFor !== null}
        title={
          pickerFor === 'logo' ? 'انتخاب لوگوی سایت از رسانه‌ها' : 'انتخاب آیکون سایت از رسانه‌ها'
        }
        onClose={() => setPickerFor(null)}
        onSelect={(item: PickerItem) => {
          if (!item.path.startsWith('/uploads/'))
            return setMessage('این رسانه برای استفاده در سایت مناسب نیست.');
          updateProfile(pickerFor === 'logo' ? 'logoUrl' : 'faviconUrl', item.path);
          setMessage('انتخاب شد — برای اعمال روی سایت، تنظیمات را ذخیره کنید.');
        }}
      />
    </section>
  );
}
