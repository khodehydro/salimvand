import { FormEvent, useEffect, useState } from 'react';
import '../products-workspace.css';
import './settings-workspace.css';
import {
  DEFAULT_MEDIA_WATERMARK,
  extractMapEmbedUrl,
  formatPersianNumber,
  parseMediaWatermark,
  parseStoreSlider,
  parseVehicleStoryLogos,
  parseSiteVerification,
  type MediaWatermarkSettings,
  type SiteVerificationSettings,
  type VehicleStoryLogosSettings,
} from '@salimvand/shared';
import { FaNumberInput } from '../components/FaNumberInput';
import { api } from '../lib/api';
import { applyStoreFavicon } from '../lib/favicon';
import { isValidIranMobile } from '../lib/invoice-math';
import { MediaPicker, type PickerItem } from '../components/MediaPicker';
import { MediaImage } from '../components/MediaImage';
import { StoreSliderEditor } from '../components/StoreSliderEditor';
import { VehicleLogosEditor } from '../components/VehicleLogosEditor';
import { WatermarkSettingsEditor } from '../components/WatermarkSettingsEditor';
import { MiniAppSettingsEditor } from '../components/MiniAppSettingsEditor';
import { GoogleTagSettingsEditor } from '../components/GoogleTagSettingsEditor';
import { MerchantPoliciesSettingsEditor } from '../components/MerchantPoliciesSettingsEditor';
import {
  PwBadge,
  PwButton,
  PwIcon,
  PwIconButton,
  PwModalBackdrop,
  type PwIconName,
  type PwTone,
} from '../components/products-ui';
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
  type StoreSliderSettings,
} from '@salimvand/shared';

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
      showHeroActions?: boolean;
    };
  };
  'store.trust_video'?: string;
  'store.slider'?: StoreSliderSettings;
  /** Mobile vehicle story logos above the storefront search box. */
  'store.vehicle_logos'?: VehicleStoryLogosSettings;
  /** Watermark stamped on product photos; applied on upload and on every save. */
  'media.watermark'?: MediaWatermarkSettings;
  'store.miniapp'?: MiniAppSettings;
  /** Search Console / Bing Webmaster verification tokens (meta tags). */
  'store.verification'?: SiteVerificationSettings;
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
      showHeroActions: false,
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

const SMS_VARS = [
  { token: '{customer_name}', label: 'نام مشتری' },
  { token: '{invoice_number}', label: 'شماره فاکتور' },
  { token: '{amount}', label: 'مبلغ فاکتور' },
  { token: '{link}', label: 'لینک فاکتور' },
  { token: '{store}', label: 'نام فروشگاه' },
] as const;

export type SettingsSectionId =
  | 'profile'
  | 'branding'
  | 'seo'
  | 'catalog'
  | 'map'
  | 'messaging'
  | 'system';

/** One entry per sidebar item. Grouping decides the sidebar order. */
const SETTINGS_SECTIONS: Array<{
  id: SettingsSectionId;
  label: string;
  hint: string;
  icon: PwIconName;
}> = [
  { id: 'profile', label: 'هویت فروشگاه', hint: 'نام، متن‌های هدر، ساعت کاری و اطلاعات تماس', icon: 'store' },
  { id: 'branding', label: 'لوگو و نمایش', hint: 'لوگو، آیکون سایت و نمایش قیمت محصولات', icon: 'award' },
  { id: 'seo', label: 'سئو و تحلیل', hint: 'عنوان و توضیح سئو، گوگل آنالیتیکس و سیاست‌های Merchant', icon: 'search' },
  { id: 'catalog', label: 'تصاویر و اسلایدر', hint: 'واترمارک تصاویر محصولات، اسلایدر صفحهٔ اصلی و لوگوهای خودرو', icon: 'image' },
  { id: 'map', label: 'نقشه و مسیریابی', hint: 'نقشهٔ بخش تماس سایت و دکمهٔ مسیریابی موبایل', icon: 'map-pin' },
  { id: 'messaging', label: 'پیام‌رسانی', hint: 'مینی‌اپ، کانال‌های تلگرام و بله، قالب پیامک و تست ارسال', icon: 'sms' },
  { id: 'system', label: 'انبار و پشتیبان', hint: 'آستانهٔ انبار، پشتیبان‌گیری محلی و پشتیبان GitHub', icon: 'database' },
];

const SETTINGS_SECTION_GROUPS: Array<{ label: string; ids: SettingsSectionId[] }> = [
  { label: 'فروشگاه', ids: ['profile', 'branding', 'seo', 'catalog'] },
  { label: 'ارتباطات', ids: ['map', 'messaging'] },
  { label: 'سیستم', ids: ['system'] },
];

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
  const [restoreConfirmOpen, setRestoreConfirmOpen] = useState(false);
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
  const [section, setSection] = useState<SettingsSectionId>('profile');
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
          'store.vehicle_logos':
            parseVehicleStoryLogos(result.data['store.vehicle_logos']) ?? { logos: [] },
          'store.verification':
            parseSiteVerification(result.data['store.verification']) ?? { google: '', bing: '' },
          'media.watermark': parseMediaWatermark(result.data['media.watermark']),
          'store.miniapp':
            parseMiniAppSettings(result.data['store.miniapp']) ?? DEFAULT_MINI_APP_SETTINGS,
          'store.analytics': parseGoogleTagSettings(result.data['store.analytics']) ?? {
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

  const updateHeaderFlag = (key: 'showHeroActions', value: boolean) =>
    setSettings((current) => ({
      ...current,
      'store.profile': {
        ...current['store.profile'],
        header: { ...(current['store.profile']?.header ?? {}), [key]: value },
      },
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

  const insertSmsVar = (token: string) => {
    setSettings((current) => ({
      ...current,
      'sms.templates': {
        ...current['sms.templates'],
        invoice: `${current['sms.templates']?.invoice ?? ''}${token}`,
      },
    }));
  };

  const sendTest = async () => {
    if (!testMessage.trim() || (testChannel === 'sms' && !isValidIranMobile(testMobile))) {
      setMessage('برای تست، متن و مقصد معتبر وارد کنید.');
      return;
    }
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
      const payload: Record<string, unknown> = {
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
      const result = await api<{ data: { file: string; url: string; sizeMB: number } }>(
        '/settings/github-backup/run',
        { method: 'POST' },
      );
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

  const executeRestore = async () => {
    if (!importFile || !importPreview) return;
    setRestoreConfirmOpen(false);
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
    if (sliderBusy || logosBusy) return;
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
  const [logosBusy, setLogosBusy] = useState(false);
  const [assetBusy, setAssetBusy] = useState<'logo' | 'favicon' | null>(null);

  const uploadSiteAsset = async (kind: 'logo' | 'favicon', file: File | null) => {
    if (!file) {
      setMessage('ابتدا یک فایل تصویر انتخاب کنید.');
      return;
    }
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

  if (loading) {
    return (
      <section className="settings-workspace">
        <header className="pw-header">
          <div className="pw-header-title">
            <span className="pw-header-emblem" aria-hidden="true">
              <PwIcon name="settings" size={20} />
            </span>
            <div className="pw-header-text">
              <span className="sw-eyebrow">مدیریت · پیکربندی</span>
              <h1>تنظیمات سیستم</h1>
              <p className="pw-header-sub">در حال بارگذاری پیکربندی فروشگاه و سیستم...</p>
            </div>
          </div>
        </header>
        <div className="sw-skeleton" />
        <div className="sw-skeleton" />
      </section>
    );
  }

  if (loadFailed) {
    return (
      <section className="settings-workspace">
        <header className="pw-header">
          <div className="pw-header-title">
            <span className="pw-header-emblem" aria-hidden="true">
              <PwIcon name="settings" size={20} />
            </span>
            <div className="pw-header-text">
              <span className="sw-eyebrow">مدیریت · پیکربندی</span>
              <h1>تنظیمات سیستم</h1>
              <p className="pw-header-sub">خطا در دریافت تنظیمات از سرور</p>
            </div>
          </div>
        </header>
        <div className="notice is-danger" role="alert">
          <span className="pw-notice-body">
            <PwIcon name="alert" size={16} />
            <span>
              تنظیمات از سرور بارگذاری نشد؛ برای جلوگیری از بازنویسیٔ تصادفی مقادیر پیش‌فرض روی
              تنظیمات واقعی، فرم نمایش داده نمی‌شود.
              {message ? ` (${message})` : ''}
            </span>
          </span>
          <PwButton variant="secondary" size="sm" icon="refresh" onClick={() => window.location.reload()}>
            تلاش دوباره
          </PwButton>
        </div>
      </section>
    );
  }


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


  const configuredChannelsCount = integrationHealth
    ? (['sms', 'telegram', 'bale'] as const).filter(
        (ch) => integrationHealth.channels[ch]?.configured,
      ).length
    : 0;
  const showPrices = settings['store.pricing']?.showPrices ?? false;
  const hasCoords = Boolean(settings['store.profile']?.navLat && settings['store.profile']?.navLng);

  const activeSection = SETTINGS_SECTIONS.find((item) => item.id === section) ?? SETTINGS_SECTIONS[0];
  // Sidebar status dots: only conditions that need the operator's attention.
  const sectionAlerts: Partial<Record<SettingsSectionId, boolean>> = {
    map: !hasCoords,
    messaging: (queue?.failed ?? 0) > 0,
    system:
      backupStatus?.status === 'failed' || Boolean(ghStatus?.enabled && !ghStatus.schedulerAlive),
  };
  const isErrorMessage =
    /نامعتبر|ناموفق|نشد|خطا|وارد کنید|مناسب نیست/.test(message);

  const seoPreviewTitle =
    settings['store.profile']?.seo?.title?.trim() || 'قطعات یدکی خودرو | فروشگاه سلیم‌وند';
  const seoPreviewDesc =
    settings['store.profile']?.seo?.description?.trim() ||
    'کاتالوگ قطعات یدکی خودرو با اعلام وضعیت موجودی و برندهای موجود در میاندوآب.';

  return (
    <section className="settings-workspace">
      <header className="pw-header">
        <div className="pw-header-title">
          <span className="pw-header-emblem" aria-hidden="true">
            <PwIcon name="settings" size={20} />
          </span>
          <div className="pw-header-text">
            <span className="sw-eyebrow">
              <span>مدیریت</span>
              <span className="sw-eyebrow-sep">·</span>
              <span>پیکربندی فروشگاه و سیستم</span>
            </span>
            <h1>تنظیمات</h1>
            <p className="pw-header-sub">هویت سایت، پیام‌رسان‌ها، نقشه و پشتیبان‌گیری در یک جا</p>
          </div>
        </div>

        <div className="pw-header-actions">
          <PwButton
            type="submit"
            form="settings-form"
            variant="primary"
            icon="check-circle"
            disabled={sliderBusy || logosBusy}
          >
            {sliderBusy || logosBusy ? 'در حال آپلود تصویر…' : 'ذخیره تنظیمات'}
          </PwButton>
        </div>
      </header>

      {/* Notice */}
      {message && (
        <div className={`notice ${isErrorMessage ? 'is-danger' : 'is-ok'}`} role={isErrorMessage ? 'alert' : 'status'}>
          <span className="pw-notice-body">
            <PwIcon name={isErrorMessage ? 'alert' : 'check-circle'} size={16} />
            <span>{message}</span>
          </span>
          <PwIconButton icon="x" size="xs" label="بستن پیام" onClick={() => setMessage('')} />
        </div>
      )}

      <div className="sw-shell">
        <aside className="sw-sidebar">
          <nav className="sw-nav" aria-label="بخش‌های تنظیمات">
            {SETTINGS_SECTION_GROUPS.map((group) => (
              <div className="sw-nav-group" key={group.label}>
                <span className="sw-nav-group-title">{group.label}</span>
                {group.ids.map((id) => {
                  const item = SETTINGS_SECTIONS.find((entry) => entry.id === id);
                  if (!item) return null;
                  const active = section === id;
                  return (
                    <button
                      type="button"
                      key={id}
                      className={`sw-nav-item${active ? ' is-active' : ''}`}
                      disabled={sliderBusy}
                      onClick={() => setSection(id)}
                      aria-current={active ? 'true' : undefined}
                    >
                      <PwIcon name={item.icon} size={16} />
                      <span>{item.label}</span>
                      {sectionAlerts[id] && <span className="sw-nav-alert" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
        </aside>

        <div className="sw-main">
          <form id="settings-form" className="sw-form" onSubmit={submit}>
            <header className="sw-section-head">
              <h2>{activeSection.label}</h2>
              <p>{activeSection.hint}</p>
            </header>
        {section === 'profile' && (
          <>
            <article className="pw-panel">
              <div className="pw-panel-head">
                <div className="pw-panel-title">
                  <span className="pw-panel-icon">
                    <PwIcon name="store" size={17} />
                  </span>
                  <div>
                    <h2>مشخصات فروشگاه و متن‌های هدر سایت</h2>
                    <p>اطلاعات تماس، ساعات کاری، روش‌های ارسال، شبکهٔ اجتماعی و تیترهای صفحهٔ اصلی</p>
                  </div>
                </div>
              </div>
              <div className="pw-panel-body">
                <div className="pw-field-grid">
                  <label className="pw-field">
                    <span>نام فروشگاه</span>
                    <input
                      value={settings['store.profile']?.name ?? ''}
                      onChange={(e) => updateProfile('name', e.target.value)}
                    />
                  </label>
                  <label className="pw-field">
                    <span>شماره‌های تماس (با «،» جدا کنید)</span>
                    <input
                      value={settings['store.profile']?.phones ?? ''}
                      onChange={(e) => updateProfile('phones', e.target.value)}
                      placeholder="۰۹۱۲...، ۰۴۴..."
                    />
                  </label>
                  <label className="pw-field pw-field--full">
                    <span>آدرس فروشگاه</span>
                    <input
                      value={settings['store.profile']?.address ?? ''}
                      onChange={(e) => updateProfile('address', e.target.value)}
                    />
                  </label>
                  <label className="pw-field">
                    <span>ساعت شروع کار</span>
                    <input
                      type="time"
                      value={settings['store.profile']?.open ?? ''}
                      onChange={(e) => updateProfile('open', e.target.value)}
                    />
                  </label>
                  <label className="pw-field">
                    <span>ساعت پایان کار</span>
                    <input
                      type="time"
                      value={settings['store.profile']?.close ?? ''}
                      onChange={(e) => updateProfile('close', e.target.value)}
                    />
                  </label>
                  <label className="pw-field">
                    <span>روش‌های ارسال شهرستان (با «،» جدا کنید)</span>
                    <input
                      value={settings['store.profile']?.shippingMethods ?? ''}
                      onChange={(e) => updateProfile('shippingMethods', e.target.value)}
                      placeholder="باربری، پست پیشتاز، اتوبار"
                    />
                  </label>
                  <label className="pw-field">
                    <span>صفحهٔ اینستاگرام</span>
                    <input
                      dir="ltr"
                      value={settings['store.profile']?.instagram ?? ''}
                      onChange={(e) => updateProfile('instagram', e.target.value)}
                      placeholder="salimvand یا https://www.instagram.com/salimvand/"
                    />
                    <small className="settings-help">
                      نام کاربری یا لینک پروفایل عمومی را وارد کنید. این لینک در نتایج گوگل و فوتر سایت استفاده می‌شود.
                    </small>
                  </label>
                </div>

                <div className="header-texts">
                  <div className="sw-subblock-head">
                    <div>
                      <strong>متن‌های هدر سایت</strong>
                      <small>در صورت خالی گذاشتن هر مورد، متن پیش‌فرض فروشگاه استفاده می‌شود.</small>
                    </div>
                  </div>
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
                  <label className="switch-row">
                    <input
                      type="checkbox"
                      checked={settings['store.profile']?.header?.showHeroActions === true}
                      onChange={(e) => updateHeaderFlag('showHeroActions', e.target.checked)}
                    />
                    <span>
                      نمایش دکمه‌های «جست‌وجوی قطعه» و «تماس سریع» و سابقه زیر تیتر هدر سایت
                      <small className="settings-help"> — پیش‌فرض: مخفی</small>
                    </span>
                  </label>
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
              </div>
            </article>
          </>
        )}

        {section === 'branding' && (
          <>
            <article className="pw-panel">
              <div className="pw-panel-head">
                <div className="pw-panel-title">
                  <span className="pw-panel-icon">
                    <PwIcon name="image" size={17} />
                  </span>
                  <div>
                    <h2>لوگو، آیکون و نمایش قیمت‌ها در سایت</h2>
                    <p>هویت بصری سایت عمومی و شیوهٔ نمایش قیمت محصولات</p>
                  </div>
                </div>
                <PwBadge tone={showPrices ? 'ok' : 'neutral'}>
                  {showPrices ? 'نمایش قیمت فعال' : 'فقط استعلام'}
                </PwBadge>
              </div>
              <div className="pw-panel-body">
                <label className="sw-switch-card">
                  <input
                    type="checkbox"
                    checked={showPrices}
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
                  <span>
                    <b>نمایش قیمت محصولات در سایت</b>
                    <small>
                      خاموش: قیمت‌ها فقط با استعلام اعلام می‌شوند (حالت پیش‌فرض). روشن: ارزان‌ترین
                      قیمت اقلام فعال هر محصول روی سایت نمایش داده می‌شود. هر محصول می‌تواند در تب
                      «پایه و سئو» این حالت را بازنویسی کند.
                    </small>
                  </span>
                </label>

                <div className="sw-subblock">
                  <div className="sw-subblock-head">
                    <div>
                      <strong>لوگو و آیکون سایت</strong>
                      <small>
                        فرمت‌های مجاز: PNG، JPG، WebP و ICO — حداکثر ۹۰۰ کیلوبایت. آیکون مربعی
                        ۶۴×۶۴ یا فایل ico بهترین نتیجه را می‌دهد.
                      </small>
                    </div>
                  </div>

                  <div className="sw-assets-grid">
                    <div className="sw-asset-card">
                      <small>لوگوی سایت (هدر صفحهٔ اصلی و صفحات محصول)</small>
                      <div className="sw-asset-preview">
                        {settings['store.profile']?.logoUrl ? (
                          <MediaImage src={settings['store.profile'].logoUrl} alt="لوگوی سایت" />
                        ) : (
                          <span>س</span>
                        )}
                      </div>
                      <div className="sw-asset-controls">
                        <input
                          className="sw-file-input"
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={(e) => void uploadSiteAsset('logo', e.target.files?.[0] ?? null)}
                        />
                        <div className="sw-asset-actions">
                          <PwButton
                            type="button"
                            variant="secondary"
                            size="xs"
                            icon="image"
                            disabled={assetBusy === 'logo'}
                            onClick={() => setPickerFor('logo')}
                          >
                            انتخاب از رسانه‌ها
                          </PwButton>
                          {settings['store.profile']?.logoUrl && (
                            <PwButton
                              type="button"
                              variant="danger"
                              size="xs"
                              icon="trash"
                              onClick={() => clearSiteAsset('logo')}
                            >
                              حذف
                            </PwButton>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="sw-asset-card">
                      <small>آیکون سایت (نشانک تب مرورگر)</small>
                      <div className="sw-asset-preview is-sq">
                        {settings['store.profile']?.faviconUrl ? (
                          <MediaImage
                            src={settings['store.profile'].faviconUrl}
                            alt="آیکون سایت"
                          />
                        ) : (
                          <span>س</span>
                        )}
                      </div>
                      <div className="sw-asset-controls">
                        <input
                          className="sw-file-input"
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/x-icon"
                          onChange={(e) =>
                            void uploadSiteAsset('favicon', e.target.files?.[0] ?? null)
                          }
                        />
                        <div className="sw-asset-actions">
                          <PwButton
                            type="button"
                            variant="secondary"
                            size="xs"
                            icon="image"
                            disabled={assetBusy === 'favicon'}
                            onClick={() => setPickerFor('favicon')}
                          >
                            انتخاب از رسانه‌ها
                          </PwButton>
                          {settings['store.profile']?.faviconUrl && (
                            <PwButton
                              type="button"
                              variant="danger"
                              size="xs"
                              icon="trash"
                              onClick={() => clearSiteAsset('favicon')}
                            >
                              حذف
                            </PwButton>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="sw-visibility-box">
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
                    <li>
                      اسلایدر تصاویر فروشگاه در صفحهٔ اصلی و ویدئوی اختصاصی هر محصول در صفحهٔ آن
                      محصول
                    </li>
                  </ul>
                </div>
              </div>
            </article>
          </>
        )}

        {section === 'seo' && (
          <>
            <article className="pw-panel">
              <div className="pw-panel-head">
                <div className="pw-panel-title">
                  <span className="pw-panel-icon">
                    <PwIcon name="globe" size={17} />
                  </span>
                  <div>
                    <h2>سئو (SEO)، گوگل آنالیتیکس و سیاست‌های Merchant</h2>
                    <p>عنوان و توضیح گوگل، تگ رهگیری Google Analytics و ساختار شرایط ارسال و مرجوعی</p>
                  </div>
                </div>
              </div>
              <div className="pw-panel-body">
                <div className="sw-subblock">
                  <div className="sw-subblock-head">
                    <div>
                      <strong>موتور جستجو (SEO)</strong>
                      <small>عنوان تب مرورگر و توضیح متا؛ خالی بماند، مقادیر پیش‌فرض سایت استفاده می‌شود.</small>
                    </div>
                  </div>
                  <div className="two-fields">
                    <label>
                      عنوان تب مرورگر سایت (Title)
                      <input
                        value={settings['store.profile']?.seo?.title ?? ''}
                        onChange={(e) => updateSeoText('title', e.target.value)}
                        placeholder="قطعات یدکی خودرو | فروشگاه سلیم وند"
                      />
                      <small className="field-hint">
                        پیشنهاد: ۳۰ تا ۶۰ نویسه ({formatPersianNumber((settings['store.profile']?.seo?.title ?? '').length)} نویسه)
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
                        پیشنهاد: ۱۲۰ تا ۱۶۰ نویسه ({formatPersianNumber((settings['store.profile']?.seo?.description ?? '').length)} نویسه)
                      </small>
                    </label>
                  </div>
                  <div className="sw-serp-preview" aria-label="پیش‌نمایش در نتایج گوگل">
                    <span className="sw-serp-label">پیش‌نمایش در نتایج جستجوی گوگل</span>
                    <span className="sw-serp-title">{seoPreviewTitle}</span>
                    <span className="sw-serp-url">https://salimvand.ir</span>
                    <p className="sw-serp-desc">{seoPreviewDesc}</p>
                  </div>
                </div>

                <GoogleTagSettingsEditor
                  value={settings['store.analytics'] ?? DEFAULT_GOOGLE_TAG_SETTINGS}
                  onChange={(value) =>
                    setSettings((current) => ({ ...current, 'store.analytics': value }))
                  }
                />

                <div className="header-texts">
                  <small>
                    تأیید مالکیت سایت در گوگل سرچ کنسول و بینگ وبمستر تولز — کد داخل تگ متا را
                    از آن سرویس‌ها بگیرید و اینجا وارد کنید؛ پس از ذخیره، در صفحهٔ سایت قرار
                    می‌گیرد و می‌توانید در همان سرویس روی Verify کلیک کنید.
                  </small>
                  <div className="two-fields">
                    <div>
                      <label htmlFor="site-verification-google">
                        کد تأیید گوگل (google-site-verification)
                      </label>
                      <input
                        id="site-verification-google"
                        dir="ltr"
                        value={settings['store.verification']?.google ?? ''}
                        onChange={(e) =>
                          setSettings((current) => ({
                            ...current,
                            'store.verification': {
                              google: e.target.value,
                              bing: current['store.verification']?.bing ?? '',
                            },
                          }))
                        }
                        placeholder="مثلاً abcDEF123…"
                      />
                      <small className="field-hint">
                        سرچ کنسول ← افزودن پراپرتی ← روش HTML tag ← مقدار content تگ متا
                      </small>
                    </div>
                    <div>
                      <label htmlFor="site-verification-bing">
                        کد تأیید بینگ (msvalidate.01)
                      </label>
                      <input
                        id="site-verification-bing"
                        dir="ltr"
                        value={settings['store.verification']?.bing ?? ''}
                        onChange={(e) =>
                          setSettings((current) => ({
                            ...current,
                            'store.verification': {
                              google: current['store.verification']?.google ?? '',
                              bing: e.target.value,
                            },
                          }))
                        }
                        placeholder="مثلاً 0123456789ABCDEF…"
                      />
                      <small className="field-hint">
                        بینگ وبمستر تولز ← افزودن سایت ← روش HTML Meta Tag ← مقدار content
                      </small>
                    </div>
                  </div>
                </div>

                <MerchantPoliciesSettingsEditor
                  value={settings['store.merchant_policies'] ?? DEFAULT_MERCHANT_POLICIES}
                  onChange={(value) =>
                    setSettings((current) => ({ ...current, 'store.merchant_policies': value }))
                  }
                />
              </div>
            </article>
          </>
        )}

        {section === 'catalog' && (
          <>
            <article className="pw-panel">
              <div className="pw-panel-head">
                <div className="pw-panel-title">
                  <span className="pw-panel-icon">
                    <PwIcon name="image" size={17} />
                  </span>
                  <div>
                    <h2>واترمارک تصاویر محصولات</h2>
                    <p>نشان فروشگاه روی عکس محصولات با شفافیت و جایگاه دلخواه</p>
                  </div>
                </div>
                <PwBadge tone={(settings['media.watermark'] ?? DEFAULT_MEDIA_WATERMARK).enabled ? 'ok' : 'neutral'}>
                  {(settings['media.watermark'] ?? DEFAULT_MEDIA_WATERMARK).enabled ? 'فعال' : 'غیرفعال'}
                </PwBadge>
              </div>
              <div className="pw-panel-body">
                <WatermarkSettingsEditor
                  value={settings['media.watermark'] ?? DEFAULT_MEDIA_WATERMARK}
                  onMessage={setMessage}
                  onChange={(value) => setSettings((current) => ({ ...current, 'media.watermark': value }))}
                />
              </div>
            </article>
            <article className="pw-panel">
              <div className="pw-panel-head">
                <div className="pw-panel-title">
                  <span className="pw-panel-icon">
                    <PwIcon name="sliders" size={17} />
                  </span>
                  <div>
                    <h2>اسلایدر تصاویر فروشگاه</h2>
                    <p>مدیریت تصاویر افقی صفحهٔ اصلی فروشگاه</p>
                  </div>
                </div>
              </div>
              <div className="pw-panel-body">
                <StoreSliderEditor
                  value={settings['store.slider'] ?? { slides: [] }}
                  onBusyChange={setSliderBusy}
                  onChange={(value) => setSettings((current) => ({ ...current, 'store.slider': value }))}
                />
              </div>
            </article>

            <article className="pw-panel">
              <div className="pw-panel-head">
                <div className="pw-panel-title">
                  <span className="pw-panel-icon">
                    <PwIcon name="image" size={17} />
                  </span>
                  <div>
                    <h2>لوگوهای خودرو — استوری موبایل</h2>
                    <p>ردیف لوگوهای دایره‌ای بالای جستجوی سایت در موبایل؛ با کلیک، محصولات خودروهایش دیده می‌شود</p>
                  </div>
                </div>
              </div>
              <div className="pw-panel-body">
                <VehicleLogosEditor
                  value={settings['store.vehicle_logos'] ?? { logos: [] }}
                  onBusyChange={setLogosBusy}
                  onChange={(value) =>
                    setSettings((current) => ({ ...current, 'store.vehicle_logos': value }))
                  }
                />
              </div>
            </article>
          </>
        )}

        {section === 'map' && (
          <>
            <article className="pw-panel">
              <div className="pw-panel-head">
                <div className="pw-panel-title">
                  <span className="pw-panel-icon">
                    <PwIcon name="map-pin" size={17} />
                  </span>
                  <div>
                    <h2>منبع نقشهٔ سایت و پیش‌نمایش زنده</h2>
                    <p>پس از ذخیره، همین نقشه در بخش «تماس و آدرس» صفحهٔ اصلی و صفحات عمومی نمایش داده می‌شود</p>
                  </div>
                </div>
                <PwBadge tone={mapIsEmbeddable() ? 'ok' : 'warn'}>
                  {mapIsEmbeddable() ? 'قابل نمایش' : 'نیازمند بررسی لینک'}
                </PwBadge>
              </div>
              <div className="pw-panel-body">
                <div className="sw-choice-cards" role="radiogroup" aria-label="منبع نقشهٔ سایت">
                  <label className={`sw-choice-card ${mapSource() === 'embed' ? 'is-active' : ''}`.trim()}>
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
                  <label className={`sw-choice-card ${mapSource() === 'coords' ? 'is-active' : ''}`.trim()}>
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
                  <label className="pw-field">
                    <span>کد یا لینک iframe نقشه (گوگل‌مپ یا هر سرویس دیگر)</span>
                    <textarea
                      dir="ltr"
                      rows={3}
                      value={settings['store.profile']?.mapUrl ?? ''}
                      onChange={(e) => updateProfile('mapUrl', e.target.value)}
                      placeholder={`<iframe src="https://www.google.com/maps/embed?pb=..." ...></iframe>`}
                    />
                  </label>
                )}

                {mapSource() === 'embed' && !mapIsEmbeddable() && (
                  <div className="notice is-warn" role="alert">
                    <span className="pw-notice-body">
                      <PwIcon name="alert" size={16} />
                      <span>
                        این لینک برای جاسازی مناسب نیست — لینک‌های اشتراکی گوگل‌مپ (maps.app.goo.gl
                        یا /maps/place) داخل سایت باز نمی‌شوند. در گوگل‌مپ روی «اشتراک‌گذاری ← Embed a
                        map» کلیک کنید و کل کد iframe را همین‌جا بچسبانید.
                      </span>
                    </span>
                  </div>
                )}

                {mapSource() === 'coords' && (
                  <p className="settings-help">
                    نقشه از مختصات همین صفحه ساخته می‌شود
                    {autoMapUrl() ? '' : ' — مختصات را در پایین همین بخش وارد کنید'}.
                  </p>
                )}

                <div className="sw-map-frame">
                  <iframe
                    title="پیش‌نمایش نقشه"
                    src={activeMapUrl()}
                    loading="lazy"
                    referrerPolicy="no-referrer-when-downgrade"
                  />
                </div>
              </div>
            </article>
            <article className="pw-panel">
              <div className="pw-panel-head">
                <div className="pw-panel-title">
                  <span className="pw-panel-icon">
                    <PwIcon name="navigation" size={17} />
                  </span>
                  <div>
                    <h2>لینک گوگل‌مپ و مسیریابی موبایل</h2>
                    <p>دکمهٔ «مشاهده در گوگل‌مپ»، سئوی محلی و دکمهٔ مسیریابی نسخهٔ موبایل</p>
                  </div>
                </div>
                <PwBadge tone={hasCoords ? 'ok' : 'neutral'}>
                  {hasCoords ? 'مختصات ثبت شده' : 'بدون مختصات'}
                </PwBadge>
              </div>
              <div className="pw-panel-body">
                <div className="pw-field-grid">
                  <label className="pw-field pw-field--full">
                    <span>لینک مستقیم فروشگاه در گوگل‌مپ (دکمهٔ «مشاهده در گوگل‌مپ» و سئوی محلی)</span>
                    <input
                      dir="ltr"
                      value={settings['store.profile']?.googleMapsUrl ?? ''}
                      onChange={(e) => updateProfile('googleMapsUrl', e.target.value)}
                      placeholder="https://maps.app.goo.gl/ZEqomRn36pcoajEg7"
                    />
                  </label>
                  <label className="pw-field">
                    <span>عرض جغرافیایی فروشگاه (Latitude)</span>
                    <input
                      dir="ltr"
                      value={settings['store.profile']?.navLat ?? ''}
                      onChange={(e) => updateProfile('navLat', e.target.value)}
                      placeholder="36.9692"
                    />
                  </label>
                  <label className="pw-field">
                    <span>طول جغرافیایی فروشگاه (Longitude)</span>
                    <input
                      dir="ltr"
                      value={settings['store.profile']?.navLng ?? ''}
                      onChange={(e) => updateProfile('navLng', e.target.value)}
                      placeholder="46.0885"
                    />
                  </label>
                  <label className="pw-field pw-field--full">
                    <span>برنامهٔ مسیریابی</span>
                    <select
                      value={settings['store.profile']?.navApp ?? 'both'}
                      onChange={(e) => updateProfile('navApp', e.target.value)}
                    >
                      <option value="both">هر دو — بازدیدکننده انتخاب کند (نشان / بلد)</option>
                      <option value="neshan">فقط نشان</option>
                      <option value="balad">فقط بلد</option>
                    </select>
                  </label>
                </div>
                <p className="sw-hint">
                  مختصات را از گوگل‌مپ کپی کنید: روی موقعیت فروشگاه راست‌کلیک → عدد اول Latitude و عدد
                  دوم Longitude است. سفر به‌صورت خودکار از موقعیت فعلی بازدیدکننده شروع می‌شود؛ اگر
                  مختصات خالی باشد دکمهٔ مسیریابی نمایش داده نمی‌شود.
                </p>
              </div>
            </article>
          </>
        )}

        {section === 'messaging' && (
          <>
            <article className="pw-panel">
              <div className="pw-panel-head">
                <div className="pw-panel-title">
                  <span className="pw-panel-icon">
                    <PwIcon name="send" size={17} />
                  </span>
                  <div>
                    <h2>مینی‌اپ فروشگاه در تلگرام و بله</h2>
                    <p>کاتالوگ مشترک و دکمهٔ کانال برای پیام‌رسان‌ها</p>
                  </div>
                </div>
              </div>
              <div className="pw-panel-body">
                <MiniAppSettingsEditor
                  value={settings['store.miniapp'] ?? DEFAULT_MINI_APP_SETTINGS}
                  onChange={(value) => setSettings((current) => ({ ...current, 'store.miniapp': value }))}
                />
              </div>
            </article>
            <div className="sw-grid-2">
              <article className="pw-panel">
                <div className="pw-panel-head">
                  <div className="pw-panel-title">
                    <span className="pw-panel-icon">
                      <PwIcon name="send" size={17} />
                    </span>
                    <div>
                      <h2>پیام‌رسان‌ها و سلامت یکپارچه‌سازی‌ها</h2>
                      <p>لینک‌های عمومی تلگرام و بله در سایت و وضعیت اتصال سرویس‌ها</p>
                    </div>
                  </div>
                  <PwBadge tone={configuredChannelsCount > 0 ? 'ok' : 'warn'}>
                    {formatPersianNumber(configuredChannelsCount)} از ۳ فعال
                  </PwBadge>
                </div>
                <div className="pw-panel-body">
                  <div className="pw-field-grid">
                    <label className="pw-field">
                      <span>لینک تلگرام</span>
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
                    <label className="pw-field">
                      <span>لینک کانال بله</span>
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
                  <p className="sw-hint">
                    لینک تلگرام و بله در دکمه‌های تماس و فوتر سایت نمایش داده می‌شود؛ توکن ربات و chat
                    id فقط در Environment سرور نگهداری می‌شود.
                  </p>

                  <div className="sw-subblock">
                    <div className="sw-subblock-head">
                      <div>
                        <strong>وضعیت اتصال کانال‌ها</strong>
                        <small>بدون نمایش کلیدها و اطلاعات محرمانه گزارش می‌شود.</small>
                      </div>
                    </div>
                    <div className="sw-health-list">
                      {(['sms', 'telegram', 'bale'] as const).map((channel) => {
                        const item = integrationHealth?.channels[channel];
                        return (
                          <div className="sw-health-row" key={channel}>
                            <span className="sw-health-meta">
                              <b>
                                {channel === 'sms' ? 'پیامک' : channel === 'telegram' ? 'تلگرام' : 'بله'}
                              </b>
                              <small>{item?.provider ?? 'سرویس پیش‌فرض'}</small>
                            </span>
                            <PwBadge tone={item?.configured ? 'ok' : 'danger'}>
                              {item?.configured ? 'پیکربندی شده' : 'تنظیم نشده'}
                            </PwBadge>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </article>

              <article className="pw-panel">
                <div className="pw-panel-head">
                  <div className="pw-panel-title">
                    <span className={`pw-panel-icon ${(queue?.failed ?? 0) > 0 ? 'is-warn' : 'is-ok'}`.trim()}>
                      <PwIcon name="history" size={17} />
                    </span>
                    <div>
                      <h2>صف پیام‌رسانی</h2>
                      <p>وضعیت زندهٔ صف ارسال و تلاش مجدد پیام‌های ناموفق</p>
                    </div>
                  </div>
                </div>
                <div className="pw-panel-body">
                  <div className="sw-mini-kpis">
                    <div className="sw-mini-kpi">
                      <small>در انتظار</small>
                      <strong>{queue ? formatPersianNumber(queue.waiting) : '—'}</strong>
                    </div>
                    <div className="sw-mini-kpi">
                      <small>فعال</small>
                      <strong>{queue ? formatPersianNumber(queue.active) : '—'}</strong>
                    </div>
                    <div className="sw-mini-kpi">
                      <small>انجام‌شده</small>
                      <strong>{queue ? formatPersianNumber(queue.completed) : '—'}</strong>
                    </div>
                    <div className={`sw-mini-kpi ${(queue?.failed ?? 0) > 0 ? 'is-danger' : ''}`.trim()}>
                      <small>ناموفق</small>
                      <strong>{queue ? formatPersianNumber(queue.failed) : '—'}</strong>
                    </div>
                  </div>

                  <div className="sw-subblock">
                    <div className="sw-subblock-head">
                      <div>
                        <strong>پیام‌های ناموفق اخیر</strong>
                        <small>در صورت بروز خطای ارسال، می‌توانید دوباره در صف قرار دهید.</small>
                      </div>
                    </div>
                    {failedJobs.length ? (
                      <div className="sw-health-list">
                        {failedJobs.map((job) => (
                          <div className="sw-failed-job" key={job.id}>
                            <span>
                              <b>
                                {job.type} · {formatPersianNumber(job.mobile ?? 'بدون شماره')}
                              </b>
                              <small>
                                {job.failedReason} · تلاش {formatPersianNumber(job.attemptsMade)}
                              </small>
                            </span>
                            <PwButton
                              type="button"
                              variant="secondary"
                              size="xs"
                              icon="refresh"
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
                            </PwButton>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="pw-empty">
                        <span className="pw-empty-icon">
                          <PwIcon name="check-circle" size={20} />
                        </span>
                        <strong>پیام ناموفقی در صف وجود ندارد</strong>
                        <p>صف ارسال در وضعیت سالم قرار دارد.</p>
                      </div>
                    )}
                  </div>
                </div>
              </article>
            </div>
            <div className="sw-grid-2b">
              <article className="pw-panel">
                <div className="pw-panel-head">
                  <div className="pw-panel-title">
                    <span className="pw-panel-icon">
                      <PwIcon name="file-text" size={17} />
                    </span>
                    <div>
                      <h2>قالب پیامک فاکتور</h2>
                      <p>متن پیامک هنگام صدور فاکتور یا ارسال مجدد (یادآوری بدهی)</p>
                    </div>
                  </div>
                  <PwBadge tone={settings['sms.templates']?.autoSend ? 'ok' : 'neutral'}>
                    {settings['sms.templates']?.autoSend ? 'ارسال خودکار فعال' : 'ارسال دستی'}
                  </PwBadge>
                </div>
                <div className="pw-panel-body">
                  <label className="pw-field">
                    <span>متن قالب پیامک</span>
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
                      rows={5}
                    />
                  </label>

                  <div className="sw-var-chips" aria-label="متغیرهای قابل استفاده">
                    {SMS_VARS.map((v) => (
                      <button
                        type="button"
                        key={v.token}
                        className="sw-var-chip"
                        title={`افزودن ${v.label}`}
                        onClick={() => insertSmsVar(v.token)}
                      >
                        <span dir="ltr">{v.token}</span>
                        <span>· {v.label}</span>
                      </button>
                    ))}
                  </div>

                  <label className="sw-switch-card">
                    <input
                      type="checkbox"
                      checked={settings['sms.templates']?.autoSend ?? false}
                      onChange={(e) =>
                        setSettings((current) => ({
                          ...current,
                          'sms.templates': { ...current['sms.templates'], autoSend: e.target.checked },
                        }))
                      }
                    />
                    <span>
                      <b>ارسال خودکار لینک فاکتور</b>
                      <small>
                        هنگام صدور فاکتور برای مشتری دارای شماره موبایل، لینک فاکتور به‌طور خودکار در
                        صف پیامک قرار می‌گیرد. قالب خالی باشد، متن پیش‌فرض ارسال می‌شود.
                      </small>
                    </span>
                  </label>
                </div>
              </article>

              <article className="pw-panel">
                <div className="pw-panel-head">
                  <div className="pw-panel-title">
                    <span className="pw-panel-icon">
                      <PwIcon name="sms" size={17} />
                    </span>
                    <div>
                      <h2>ارسال پیام آزمایشی</h2>
                      <p>بررسی سریع اتصال سرویس پیامک، تلگرام یا بله</p>
                    </div>
                  </div>
                </div>
                <div className="pw-panel-body">
                  <div className="pw-field-grid">
                    <label className="pw-field">
                      <span>کانال ارسال (provider)</span>
                      <select value={testChannel} onChange={(e) => setTestChannel(e.target.value)}>
                        <option value="sms">پیامک</option>
                        <option value="telegram">تلگرام</option>
                        <option value="bale">بله</option>
                      </select>
                    </label>
                    {testChannel === 'sms' && (
                      <label className="pw-field">
                        <span>شماره موبایل مقصد</span>
                        <input
                          dir="ltr"
                          placeholder="09123456789"
                          value={testMobile}
                          onChange={(e) => setTestMobile(e.target.value)}
                        />
                      </label>
                    )}
                    <label className="pw-field pw-field--full">
                      <span>متن پیام آزمایشی</span>
                      <textarea
                        rows={3}
                        maxLength={500}
                        value={testMessage}
                        onChange={(e) => setTestMessage(e.target.value)}
                      />
                    </label>
                  </div>
                  <div className="sw-btn-row">
                    <PwButton
                      type="button"
                      variant="secondary"
                      icon="send"
                      disabled={testSending}
                      onClick={() => void sendTest()}
                    >
                      {testSending ? 'در حال ارسال…' : 'قرار دادن در صف تست'}
                    </PwButton>
                  </div>
                  <p className="sw-hint">
                    برای Telegram و Bale پیام به chat id تنظیم‌شده در Environment ارسال می‌شود.
                  </p>
                </div>
              </article>
            </div>
          </>
        )}

        {section === 'system' && (
          <>
            <article className="pw-panel">
              <div className="pw-panel-head">
                <div className="pw-panel-title">
                  <span className="pw-panel-icon">
                    <PwIcon name="database" size={17} />
                  </span>
                  <div>
                    <h2>انبار و پشتیبان‌گیری سرور</h2>
                    <p>آستانهٔ پیش‌فرض کمبود موجودی، بکاپ رمزنگاری‌شده و بازیابی فایل</p>
                  </div>
                </div>
                <PwBadge tone={settings['backup.schedule']?.enabled ? 'ok' : 'neutral'}>
                  {settings['backup.schedule']?.enabled ? 'زمان‌بند روزانه فعال' : 'زمان‌بند خاموش'}
                </PwBadge>
              </div>
              <div className="pw-panel-body">
                <div className="pw-field-grid">
                  <label className="pw-field">
                    <span>آستانهٔ پیش‌فرض کمبود موجودی</span>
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
                  <label className="sw-switch-card" style={{ alignSelf: 'end' }}>
                    <input
                      type="checkbox"
                      checked={settings['backup.schedule']?.enabled ?? false}
                      onChange={(e) =>
                        setSettings((current) => ({
                          ...current,
                          'backup.schedule': { enabled: e.target.checked },
                        }))
                      }
                    />
                    <span>
                      <b>پشتیبان‌گیری روزانهٔ خودکار</b>
                      <small>تهیهٔ نسخهٔ پشتیبان زمان‌بندی‌شده از داده‌ها و رسانه‌های فروشگاه</small>
                    </span>
                  </label>
                </div>

                <div className="sw-subblock">
                  {backupStatus ? (
                    <div
                      className={`sw-status-card ${backupStatus.status === 'success' ? 'is-ok' : 'is-danger'}`.trim()}
                    >
                      <div className="sw-status-head">
                        <b className="sw-status-title">
                          {backupStatus.status === 'success'
                            ? 'آخرین Backup موفق'
                            : 'آخرین Backup ناموفق'}
                        </b>
                        <PwBadge tone={backupStatus.status === 'success' ? 'ok' : 'danger'}>
                          {new Date(backupStatus.createdAt).toLocaleString('fa-IR')}
                        </PwBadge>
                      </div>
                      <span className="sw-status-sub">
                        {backupStatus.file || 'فایل ثبت نشده'} ·{' '}
                        {backupStatus.encrypted ? 'رمزنگاری‌شده' : 'بدون رمزنگاری'}
                      </span>
                    </div>
                  ) : (
                    <p className="settings-help">هنوز وضعیت Backup ثبت نشده است.</p>
                  )}

                  <div className="sw-btn-row">
                    <PwButton
                      type="button"
                      variant="secondary"
                      icon="database"
                      disabled={backupRunning || backupJobs.some((job) => job.status === 'running')}
                      onClick={() => void runBackup()}
                    >
                      {backupRunning ? 'در حال آغاز…' : 'اجرای پشتیبان‌گیری اکنون'}
                    </PwButton>

                    <label className="pw-btn pw-btn--secondary pw-btn--sm" style={{ cursor: 'pointer' }}>
                      <PwIcon name="upload" size={15} />
                      <span>{importInspecting ? 'در حال بررسی فایل…' : 'واردکردن فایل پشتیبان'}</span>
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
                  </div>

                  {importPreview && (
                    <div className="sw-status-card is-ok">
                      <div className="sw-status-head">
                        <b className="sw-status-title">Backup معتبر</b>
                        <PwBadge tone="ok">آمادهٔ بازیابی</PwBadge>
                      </div>
                      <span className="sw-status-sub">
                        {importPreview.filename} · {formatPersianNumber(importPreview.entries)} فایل · نسخهٔ{' '}
                        {formatPersianNumber(importPreview.version ?? 0)} ·{' '}
                        {importPreview.mediaIncluded ? 'رسانه دارد' : 'بدون رسانه'}
                      </span>
                      <p className="sw-hint">
                        Restore واقعی فقط با فعال‌سازی امن روی سرور اجرا می‌شود.
                      </p>
                      <div className="sw-btn-row">
                        <PwButton
                          type="button"
                          variant="danger"
                          size="sm"
                          icon="alert"
                          disabled={importRestoring}
                          onClick={() => setRestoreConfirmOpen(true)}
                        >
                          {importRestoring ? 'در حال Restore…' : 'تأیید و Restore اطلاعات'}
                        </PwButton>
                        <PwButton
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setImportPreview(null);
                            setImportFile(null);
                          }}
                        >
                          انصراف
                        </PwButton>
                      </div>
                    </div>
                  )}

                  {backupJobs.length > 0 && (
                    <div className="sw-subblock">
                      <div className="sw-subblock-head">
                        <div>
                          <strong>تاریخچهٔ اجرای پشتیبان‌گیری</strong>
                        </div>
                      </div>
                      <div className="sw-jobs-list">
                        {backupJobs.slice(0, 5).map((job) => (
                          <div className="sw-job-row" key={job.id}>
                            <div className="sw-job-meta">
                              <PwBadge
                                tone={
                                  job.status === 'success'
                                    ? 'ok'
                                    : job.status === 'running'
                                      ? 'warn'
                                      : 'danger'
                                }
                              >
                                {job.status === 'success'
                                  ? 'موفق'
                                  : job.status === 'running'
                                    ? 'در حال اجرا'
                                    : 'ناموفق'}
                              </PwBadge>
                              <span>{new Date(job.startedAt).toLocaleString('fa-IR')}</span>
                            </div>
                            <code>{job.file || job.error || `#${job.id}`}</code>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <p className="sw-hint">
                    فایل‌های پشتیبان پس از انتقال امن به مقصد خارجی از VPS حذف می‌شوند.
                  </p>
                </div>
              </div>
            </article>
            <article className="pw-panel">
              <div className="pw-panel-head">
                <div className="pw-panel-title">
                  <span className="pw-panel-icon">
                    <PwIcon name="server" size={17} />
                  </span>
                  <div>
                    <h2>پشتیبان‌گیری خودکار محصولات به GitHub (private)</h2>
                    <p>
                      هر {formatPersianNumber(githubCfg?.intervalMinutes ?? 30)} دقیقه یک فایل ZIP از محصولات (
                      <span dir="ltr">products.json + references.json</span>{' '}
                      {githubCfg?.includeImages ? '+ تصاویر' : 'بدون تصاویر'}) به ریپازیتوری خصوصی ارسال می‌شود.
                    </p>
                  </div>
                </div>
                {ghStatus && (
                  <PwBadge
                    tone={
                      !ghStatus.enabled
                        ? 'neutral'
                        : ghStatus.schedulerAlive
                          ? 'ok'
                          : 'danger'
                    }
                  >
                    {!ghStatus.enabled
                      ? 'خاموش'
                      : ghStatus.schedulerAlive
                        ? 'فعال · در حال بررسی'
                        : 'فعال اما متوقف'}
                  </PwBadge>
                )}
              </div>
              <div className="pw-panel-body">
                {githubCfg ? (
                  <>
                    <div className="pw-field-grid">
                      <label className="sw-switch-card pw-field--full">
                        <input
                          type="checkbox"
                          checked={githubCfg.enabled}
                          onChange={(e) => setGithubCfg({ ...githubCfg, enabled: e.target.checked })}
                        />
                        <span>
                          <b>فعال‌سازی بکاپ خودکار GitHub (هر {formatPersianNumber(githubCfg.intervalMinutes)} دقیقه)</b>
                          <small>
                            مسیر پوش:{' '}
                            <code dir="ltr">
                              {githubCfg.pathPrefix || 'backups'}/YYYY/MM/DD/products-YYYY-MM-DD_HH-mm-ss.zip
                            </code>{' '}
                            بر اساس ساعت تهران
                          </small>
                        </span>
                      </label>

                      <label className="sw-switch-card pw-field--full">
                        <input
                          type="checkbox"
                          checked={githubCfg.includeImages ?? true}
                          onChange={(e) =>
                            setGithubCfg({ ...githubCfg, includeImages: e.target.checked })
                          }
                        />
                        <span>
                          <b>شامل تصاویر محصولات در بکاپ</b>
                          <small>
                            اگر حجم تصاویر زیاد شد تیک را بردارید تا بکاپ بدون تصویر و سبک‌تر ساخته شود.
                          </small>
                        </span>
                      </label>

                      <label className="pw-field">
                        <span>ریپازیتوری (owner/repo)</span>
                        <input
                          dir="ltr"
                          value={githubCfg.repo}
                          onChange={(e) => setGithubCfg({ ...githubCfg, repo: e.target.value })}
                          placeholder="khodehydro/salimvand-backup"
                        />
                      </label>
                      <label className="pw-field">
                        <span>شاخه (Branch)</span>
                        <input
                          dir="ltr"
                          value={githubCfg.branch}
                          onChange={(e) => setGithubCfg({ ...githubCfg, branch: e.target.value })}
                          placeholder="main"
                        />
                      </label>
                      <label className="pw-field">
                        <span>مسیر پوشه در ریپو</span>
                        <input
                          dir="ltr"
                          value={githubCfg.pathPrefix}
                          onChange={(e) => setGithubCfg({ ...githubCfg, pathPrefix: e.target.value })}
                          placeholder="backups"
                        />
                      </label>
                      <label className="pw-field">
                        <span>بازه زمانی (دقیقه)</span>
                        <input
                          type="number"
                          min={5}
                          max={1440}
                          value={githubCfg.intervalMinutes}
                          onChange={(e) =>
                            setGithubCfg({
                              ...githubCfg,
                              intervalMinutes: Number(e.target.value) || 30,
                            })
                          }
                        />
                      </label>
                      <label className="pw-field pw-field--full">
                        <span>توکن GitHub (PAT با دسترسی repo) — خصوصی، نمایش داده نمی‌شود</span>
                        <input
                          dir="ltr"
                          type="password"
                          value={githubTokenInput}
                          onChange={(e) => setGithubTokenInput(e.target.value)}
                          placeholder={
                            githubCfg.hasToken
                              ? `موجود: ${githubCfg.tokenMasked} - برای تغییر توکن جدید وارد کنید`
                              : 'ghp_...'
                          }
                        />
                        {githubCfg.hasToken && (
                          <small className="sw-hint">
                            توکن فعلی: <span dir="ltr">{githubCfg.tokenMasked}</span> — خالی بگذارید تا تغییر نکند.
                          </small>
                        )}
                      </label>
                    </div>

                    <div className="sw-btn-row">
                      <PwButton
                        type="button"
                        variant="primary"
                        size="sm"
                        icon="check-circle"
                        onClick={() => void saveGithubConfig()}
                      >
                        ذخیره تنظیمات GitHub
                      </PwButton>
                      <PwButton
                        type="button"
                        variant="secondary"
                        size="sm"
                        icon="upload"
                        disabled={githubRunning}
                        onClick={() => void runGithubBackup()}
                      >
                        {githubRunning ? 'در حال ارسال…' : 'اجرای دستی بکاپ اکنون'}
                      </PwButton>
                    </div>

                    {(githubCfg.lastRunAt || githubCfg.lastFile) && (
                      <div
                        className={`sw-status-card ${githubCfg.lastStatus === 'success' ? 'is-ok' : githubCfg.lastStatus === 'failed' ? 'is-danger' : ''}`.trim()}
                      >
                        <div className="sw-status-head">
                          <b className="sw-status-title">
                            {githubCfg.lastStatus === 'success'
                              ? 'آخرین ارسال موفق'
                              : githubCfg.lastStatus === 'failed'
                                ? 'آخرین ارسال ناموفق'
                                : 'وضعیت آخرین ارسال'}
                          </b>
                          {githubCfg.lastRunAt && (
                            <PwBadge tone={githubCfg.lastStatus === 'success' ? 'ok' : 'warn'}>
                              {new Date(githubCfg.lastRunAt).toLocaleString('fa-IR')}
                            </PwBadge>
                          )}
                        </div>
                        {githubCfg.lastFile && (
                          <span className="sw-status-sub" dir="ltr" style={{ textAlign: 'right' }}>
                            {githubCfg.lastFile}
                          </span>
                        )}
                        {githubCfg.lastError && (
                          <span className="sw-status-sub" style={{ color: 'var(--sv-danger)' }}>
                            {githubCfg.lastError}
                          </span>
                        )}
                        {githubCfg.lastFile && githubCfg.lastStatus === 'success' && (
                          <div>
                            <a
                              className="pw-btn pw-btn--secondary pw-btn--xs"
                              target="_blank"
                              rel="noreferrer"
                              href={`https://github.com/${githubCfg.repo}/blob/${githubCfg.branch}/${githubCfg.lastFile}`}
                            >
                              <PwIcon name="external-link" size={13} />
                              <span>مشاهده در GitHub</span>
                            </a>
                          </div>
                        )}
                      </div>
                    )}

                    {ghStatus && (
                      <div
                        className={`sw-status-card ${ghStatus.enabled && !ghStatus.schedulerAlive ? 'is-danger' : ghStatus.enabled ? 'is-ok' : ''}`.trim()}
                        aria-live="polite"
                      >
                        <div className="sw-status-head">
                          <b className="sw-status-title">وضعیت زندهٔ زمان‌بند خودکار</b>
                          <PwBadge tone={!ghStatus.enabled ? 'neutral' : ghStatus.schedulerAlive ? 'ok' : 'danger'}>
                            {!ghStatus.enabled
                              ? 'خاموش'
                              : ghStatus.schedulerAlive
                                ? 'فعال · در حال بررسی'
                                : 'فعال اما بررسی نمی‌شود!'}
                          </PwBadge>
                        </div>
                        <div className="sw-scheduler-grid">
                          <div className="sw-mini-kpi">
                            <small>آخرین بررسی</small>
                            <strong>{relativeTime(ghStatus.lastTickAt)}</strong>
                          </div>
                          <div className="sw-mini-kpi">
                            <small>اجرای بعدی</small>
                            <strong>{ghStatus.nextRunAt ? tehranTime(ghStatus.nextRunAt) : '—'}</strong>
                          </div>
                          <div className="sw-mini-kpi">
                            <small>آخرین اجرا</small>
                            <strong>
                              {ghStatus.lastRunAt
                                ? `${relativeTime(ghStatus.lastRunAt)} (${ghStatus.lastTrigger === 'manual' ? 'دستی' : 'خودکار'})`
                                : '—'}
                            </strong>
                          </div>
                          <div className="sw-mini-kpi">
                            <small>تعداد بررسی</small>
                            <strong>{(ghStatus.tickCount ?? 0).toLocaleString('fa-IR')}</strong>
                          </div>
                        </div>
                        {ghStatus.enabled && ghStatus.lastSkipReason && !ghStatus.schedulerAlive && (
                          <span className="sw-status-sub" style={{ color: 'var(--sv-danger)' }}>
                            زمان‌بند در این لحظه پاس نمی‌دهد — سرویس API را بررسی کنید (journalctl -u
                            salimvand-api).
                          </span>
                        )}
                        {ghStatus.enabled && !ghStatus.schedulerOwnedHere && (
                          <span className="sw-status-sub">
                            این پاسخ از پردازهٔ worker است؛ زمان‌بند فقط در سرویس salimvand-api اجرا
                            می‌شود.
                          </span>
                        )}
                        <div className="sw-btn-row">
                          <PwButton
                            type="button"
                            variant="secondary"
                            size="xs"
                            icon="refresh"
                            disabled={githubChecking}
                            onClick={() => void checkGithubSchedule()}
                          >
                            {githubChecking ? 'در حال بررسی…' : 'بررسی حالا (تست زمان‌بند)'}
                          </PwButton>
                        </div>
                        <small className="sw-hint">
                          «بررسی حالا» همان تصمیمِ زمان‌بند را فوراً می‌گیرد: اگر وقتِ بکاپ رسیده باشد
                          آرشیو را می‌سازد و علت را همین‌جا می‌نویسد.
                        </small>
                      </div>
                    )}

                    {githubJobs.length > 0 && (
                      <div className="sw-subblock">
                        <div className="sw-subblock-head">
                          <div>
                            <strong>تاریخچهٔ بکاپ GitHub</strong>
                          </div>
                        </div>
                        <div className="sw-jobs-list">
                          {githubJobs.slice(0, 8).map((job) => (
                            <div className="sw-job-row" key={job.id}>
                              <div className="sw-job-meta">
                                <PwBadge
                                  tone={
                                    job.status === 'success'
                                      ? 'ok'
                                      : job.status === 'running'
                                        ? 'warn'
                                        : 'danger'
                                  }
                                >
                                  {job.status === 'success'
                                    ? 'موفق'
                                    : job.status === 'running'
                                      ? 'در حال اجرا'
                                      : 'ناموفق'}
                                </PwBadge>
                                <span>{new Date(job.startedAt).toLocaleString('fa-IR')}</span>
                              </div>
                              <code dir="ltr">{job.file || job.error || `#${job.id}`}</code>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <p className="sw-hint">
                      برای ساخت توکن: GitHub → Settings → Developer settings → Personal access tokens →
                      Tokens (classic) → Generate new token → تیک repo را بزنید. ریپازیتوری{' '}
                      <code dir="ltr">salimvand-backup</code> را private بسازید.
                    </p>
                  </>
                ) : (
                  <p className="sw-hint">در حال بارگذاری تنظیمات GitHub...</p>
                )}
              </div>
            </article>
          </>
        )}

        {/* Sticky Save Bar */}
        <div className="settings-save-bar">
          <span>تغییرات پس از فشردن دکمهٔ ذخیره روی سایت و پنل اعمال می‌شود.</span>
          <PwButton
            type="submit"
            variant="primary"
            icon="check-circle"
            disabled={sliderBusy || logosBusy}
          >
            {sliderBusy || logosBusy ? 'در حال آپلود تصویر…' : 'ذخیره تنظیمات'}
          </PwButton>
        </div>
          </form>
        </div>
      </div>

      {/* Media Picker Modal */}
      <MediaPicker
        open={pickerFor !== null}
        title={
          pickerFor === 'logo' ? 'انتخاب لوگوی سایت از رسانه‌ها' : 'انتخاب آیکون سایت از رسانه‌ها'
        }
        onClose={() => setPickerFor(null)}
        onSelect={(item: PickerItem) => {
          if (!item.path.startsWith('/uploads/')) {
            setMessage('این رسانه برای استفاده در سایت مناسب نیست.');
            return;
          }
          updateProfile(pickerFor === 'logo' ? 'logoUrl' : 'faviconUrl', item.path);
          setMessage('انتخاب شد — برای اعمال روی سایت، تنظیمات را ذخیره کنید.');
        }}
      />

      {/* In-app Restore Confirmation Modal */}
      {restoreConfirmOpen && (
        <PwModalBackdrop onClose={() => setRestoreConfirmOpen(false)} closeDisabled={importRestoring}>
          <div
            className="pw-modal pw-modal--sm"
            role="dialog"
            aria-modal="true"
            aria-label="تأیید بازیابی پشتیبان"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="pw-modal-head">
              <div className="pw-modal-head-main">
                <span className="pw-modal-head-icon">
                  <PwIcon name="alert" size={18} />
                </span>
                <div>
                  <h2>تأیید Restore اطلاعات</h2>
                  <p>این عملیات اطلاعات فعلی را با فایل پشتیبان جایگزین می‌کند. ادامه می‌دهید؟</p>
                </div>
              </div>
              <PwIconButton
                icon="x"
                label="بستن"
                disabled={importRestoring}
                onClick={() => setRestoreConfirmOpen(false)}
              />
            </div>
            <div className="pw-modal-foot">
              <PwButton
                variant="ghost"
                disabled={importRestoring}
                onClick={() => setRestoreConfirmOpen(false)}
              >
                انصراف
              </PwButton>
              <PwButton
                variant="danger"
                icon="alert"
                disabled={importRestoring}
                onClick={() => void executeRestore()}
              >
                {importRestoring ? 'در حال Restore…' : 'بله، بازیابی کن'}
              </PwButton>
            </div>
          </div>
        </PwModalBackdrop>
      )}
    </section>
  );
}
