import { Injectable, OnModuleDestroy, Optional } from '@nestjs/common';
import { PrismaService } from '../../prisma.service';
import { Job, Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { resolveMessagingEnv, type MessagingSettingsReader } from './messaging-config';

export type NotificationJob = {
  type: 'invoice.issued' | 'invoice.paid' | 'low-stock';
  invoiceId?: string;
  mobile?: string;
  message: string;
  testChannel?: Channel;
  /** Channels that already succeeded; BullMQ retries skip them (no duplicate SMS). */
  channelsDone?: Channel[];
  invoicePreview?: {
    number: string;
    shortCode: string;
    total: string;
    items: Array<{ name: string; quantity: number }>;
  };
};
type Channel = 'sms' | 'telegram' | 'bale';

export const SMS_PROVIDER_NAME = 'sms.ir';
export const SMS_IR_BASE_URL = 'https://api.sms.ir';

export function integrationConfigured(
  channel: Channel,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  // sms.ir bulk send: the panel API key (X-API-KEY) plus the store's
  // subscription line number. Without both, SMS stays disabled.
  if (channel === 'sms') return Boolean(env.SMS_API_KEY && env.SMS_LINE_NUMBER);
  if (channel === 'telegram') return Boolean(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID);
  return Boolean(env.BALE_BOT_TOKEN && env.BALE_CHAT_ID) || baleSafirConfigured(env);
}

/** POST target for one invoice SMS: the sms.ir «ارسال گروهی» endpoint. */
export function smsIrSendUrl(env: NodeJS.ProcessEnv = process.env): string {
  return `${env.SMS_IR_BASE_URL ?? SMS_IR_BASE_URL}/v1/send/bulk`;
}

/** Body of a single-recipient sms.ir bulk send (docs §ارسال گروهی). */
export function smsIrPayload(
  mobile: string,
  message: string,
  env: NodeJS.ProcessEnv = process.env,
): { lineNumber: number; messageText: string; mobiles: string[]; sendDateTime: null } {
  return {
    lineNumber: Number(env.SMS_LINE_NUMBER),
    messageText: message,
    mobiles: [mobile],
    // Explicitly request immediate delivery. sms.ir documents null as the
    // non-scheduled/immediate mode; omitting it leaves behavior to defaults.
    sendDateTime: null,
  };
}

/** Uniform sms.ir response: `{ status, message, data }` — status 1 is success. */
export type SmsIrResponse = { status?: number; message?: string };

/** Human-readable failure text for the queue's failed list and sms_logs. */
export function smsIrFailure(response: Response, body: SmsIrResponse | null): string {
  if (response.status === 401) return 'sms.ir: کلید API نامعتبر است (401)';
  if (response.status === 429) return 'sms.ir: تعداد درخواست زیاد است (429)';
  const detail = body?.message?.trim();
  if (detail) return `sms.ir: ${detail}`;
  return `sms.ir: HTTP ${response.status}`;
}

export function integrationUrl(
  channel: Exclude<Channel, 'sms'>,
  env: NodeJS.ProcessEnv = process.env,
): string {
  if (channel === 'telegram') {
    const base = (env.TELEGRAM_API_BASE ?? 'https://api.telegram.org').replace(/\/+$/, '');
    return `${base}/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`;
  }
  return `https://tapi.bale.ai/bot${env.BALE_BOT_TOKEN}/sendMessage`;
}

export function normalizeBalePhone(value: string): string {
  const digits = value.replace(/\D/g, '');
  if (digits.startsWith('98') && digits.length === 12) return digits;
  if (digits.startsWith('09') && digits.length === 11) return `98${digits.slice(1)}`;
  return digits;
}

export function baleSafirConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.BALE_BOT_ID && env.BALE_API_ACCESS_KEY);
}

export function buildBaleInvoiceMessage(preview: NonNullable<NotificationJob['invoicePreview']>): string {
  const lines = preview.items.slice(0, 5).map((item) => `• ${item.name} × ${item.quantity}`).join('\\n');
  const more = preview.items.length > 5 ? `\\n• و ${preview.items.length - 5} قلم دیگر` : '';
  return `فروشگاه سلیم وند\\n\\nفاکتور شماره ${preview.number} صادر شد.\\nمبلغ نهایی: ${preview.total} ریال\\n\\nاقلام خرید:\\n${lines}${more}`;
}

/**
 * Headers for Telegram API calls: when TELEGRAM_PROXY_SECRET is set the
 * Cloudflare Worker proxy only forwards requests carrying this secret.
 */
export function telegramApiHeaders(env: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (env.TELEGRAM_PROXY_SECRET) headers['x-proxy-secret'] = env.TELEGRAM_PROXY_SECRET;
  return headers;
}
type NotificationName = NotificationJob['type'];

export const NOTIFICATION_QUEUE_NAME = 'salimvand-notifications';
export const notificationJobOptions = {
  attempts: 5,
  backoff: { type: 'exponential' as const, delay: 1000 },
  removeOnComplete: 100,
  removeOnFail: 500,
};

export function maskNotificationMobile(mobile: string | undefined): string | null {
  if (!mobile) return null;
  if (mobile.length <= 5) return `${mobile.slice(0, 1)}***`;
  return `${mobile.slice(0, 3)}***${mobile.slice(-2)}`;
}

export function normalizeFailedLimit(value: number): number {
  return Math.min(100, Math.max(1, Number.isFinite(value) ? Math.trunc(value) : 50));
}

export function notificationChannels(
  job: NotificationJob,
  env: NodeJS.ProcessEnv = process.env,
): Channel[] {
  const channels: Channel[] = [];
  const isInvoiceNotification = job.type === 'invoice.issued' || job.type === 'invoice.paid';

  if (
    job.mobile &&
    (!job.testChannel || job.testChannel === 'sms') &&
    integrationConfigured('sms', env)
  )
    channels.push('sms');
  if (
    isInvoiceNotification &&
    job.mobile &&
    job.invoicePreview &&
    (!job.testChannel || job.testChannel === 'bale') &&
    baleSafirConfigured(env)
  )
    channels.push('bale');
  if (isInvoiceNotification) return channels;

  for (const channel of ['telegram', 'bale'] as const) {
    if ((!job.testChannel || job.testChannel === channel) && integrationConfigured(channel, env))
      channels.push(channel);
  }
  return channels;
}

/**
 * Replaces {placeholders} in an operator-defined SMS template; unknown keys stay untouched.
 * Also normalizes line breaks so the SMS keeps its layout: literal two-character "\n"
 * sequences typed by the operator become real newlines, CR(LF) is unified, whitespace
 * around newlines is dropped and 2+ blank lines collapse into one.
 */
export function renderSmsTemplate(
  template: string | null | undefined,
  vars: Record<string, string | number>,
): string {
  if (!template || !template.trim()) return '';
  return template
    .replace(/\\n/g, '\n')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\{(\w+)\}/g, (match, key: string) => (key in vars ? String(vars[key]) : match))
    .trim();
}

export function buildInvoiceMessage(
  number: string,
  shortCode: string,
  total: string,
  paid = false,
  template?: string | null,
  customerName?: string | null,
): string {
  const siteUrl = (process.env.PUBLIC_SITE_URL ?? 'https://salimvand.ir').replace(/\/$/, '');
  const link = `${siteUrl}/i/${shortCode}`;
  const name = customerName?.trim();
  const greeting = name ? `${name} عزیز` : 'مشتری گرامی';
  const rendered = renderSmsTemplate(template, {
    customer_name: greeting,
    invoice_number: number,
    amount: total,
    link,
    store: 'سلیم‌وند',
  });
  // Operators often write «{customer_name} عزیز» in the template while
  // customer_name already carries the polite suffix. Collapse that accidental
  // duplication without changing the rest of the custom SMS text.
  if (rendered) return rendered.replace(/عزیز(?:\s+عزیز)+/g, 'عزیز');
  if (paid) return `پرداخت فاکتور ${number} ثبت شد. مبلغ پرداختی: ${total} ریال\n${link}`;
  return `${greeting}\n\nفاکتور شماره ${number} شما صادر شد\n\nمشاهده:\n${link}\n\nبا تشکر از خرید شما\nفروشگاه سلیم وند`;
}

/** Parses a Telegram/Bale bot message into a command and its argument. */
export function parseTelegramCommand(text: string | undefined): {
  command: string;
  argument: string;
} {
  const clean = (text ?? '').trim();
  const match = /^\/([a-zA-Z]+)(?:@\w+)?(?:\s+(.*))?$/s.exec(clean);
  if (!match) return { command: '', argument: clean };
  return { command: match[1].toLowerCase(), argument: (match[2] ?? '').trim() };
}

@Injectable()
export class NotificationsService implements OnModuleDestroy {
  private readonly connection: IORedis;
  private readonly queue: Queue<NotificationJob>;
  private readonly worker?: Worker<NotificationJob>;

  constructor(@Optional() private readonly prisma?: PrismaService) {
    this.connection = new IORedis(process.env.REDIS_URL ?? 'redis://localhost:6379', {
      maxRetriesPerRequest: null,
      lazyConnect: true,
    });
    // An unreachable Redis must not take down the whole API via an unhandled
    // 'error' event on the shared connection. Log it and keep serving; the
    // queue simply stays degraded until Redis is available again.
    this.connection.on('error', (err) =>
      console.error('[notifications] redis connection error:', (err as Error)?.message ?? err),
    );
    this.queue = new Queue<NotificationJob>(NOTIFICATION_QUEUE_NAME, {
      connection: this.connection,
    });
    if (
      process.env.ENABLE_QUEUE_WORKER === 'true' &&
      !process.env.VITEST &&
      process.env.NODE_ENV !== 'test'
    ) {
      this.worker = new Worker<NotificationJob>(
        'salimvand-notifications',
        async (job) => this.process(job),
        // Keep invoice SMS responsive even when a channel provider is slow.
        // Bale/Telegram calls can take several seconds, so avoid letting a
        // small worker pool serialize customer notifications behind them.
        { connection: this.connection, concurrency: 10 },
      );
    }
  }

  /**
   * Effective credentials for the messaging adapters: values saved from the
   * admin panel (settings table) take precedence, `.env` fills the gaps. The
   * worker process resolves this per job, so panel changes apply without a
   * restart and without touching the server.
   */
  private messagingEnv(): Promise<NodeJS.ProcessEnv> {
    return resolveMessagingEnv(
      this.prisma?.setting as unknown as MessagingSettingsReader | undefined,
    );
  }

  async enqueue(payload: NotificationJob) {
    // Notifications are strictly best-effort: a down or degraded Redis must
    // never bubble up and fail the business operation (invoice issue, payment
    // registration, ...) that queued the message. Log and move on.
    try {
      return await this.queue.add(
        payload.type as NotificationName,
        payload,
        {
          ...notificationJobOptions,
          // Invoice messages jump ahead of low-stock/broadcast jobs. BullMQ
          // uses a lower number as a higher priority.
          priority: payload.type === 'invoice.issued' || payload.type === 'invoice.paid' ? 1 : 10,
        },
      );
    } catch (error) {
      console.error(
        '[notifications] enqueue skipped (queue unavailable):',
        (error as Error)?.message ?? error,
      );
      return null;
    }
  }

  async enqueueTest(channel: Channel, message: string, mobile?: string) {
    const env = await this.messagingEnv();
    if (!integrationConfigured(channel, env)) throw new Error('این provider پیکربندی نشده است');
    if (channel === 'sms' && !mobile) throw new Error('شماره موبایل برای تست SMS الزامی است');
    return this.enqueue({ type: 'low-stock', testChannel: channel, mobile, message });
  }

  /** Direct synchronous send to sms.ir / Telegram / Bale using panel-configured credentials (works even without BullMQ/Redis). */
  async sendDirectMessage(input: {
    channels: Channel[];
    message: string;
    mobile?: string;
    template?: string;
  }): Promise<{
    ok: boolean;
    results: Array<{ channel: Channel; configured: boolean; sent: boolean; error?: string }>;
  }> {
    const env = await this.messagingEnv();
    const results: Array<{ channel: Channel; configured: boolean; sent: boolean; error?: string }> = [];
    const logJob: NotificationJob = {
      type: 'low-stock',
      mobile: input.mobile,
      message: input.message,
    };
    for (const channel of input.channels) {
      if (!integrationConfigured(channel, env)) {
        results.push({ channel, configured: false, sent: false, error: 'در تنظیمات پیام‌رسانی پیکربندی نشده است' });
        continue;
      }
      if (channel === 'sms') {
        if (!input.mobile?.trim()) {
          results.push({ channel, configured: true, sent: false, error: 'شماره موبایل مقصد ثبت نشده است' });
          continue;
        }
        try {
          const response = await fetch(smsIrSendUrl(env), {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              accept: 'application/json',
              'x-api-key': env.SMS_API_KEY!,
            },
            body: JSON.stringify(smsIrPayload(input.mobile.trim(), input.message, env)),
            signal: AbortSignal.timeout(NotificationsService.providerTimeoutMs),
          });
          const body = (await response.json().catch(() => null)) as SmsIrResponse | null;
          if (!response.ok || body?.status !== 1) {
            const reason = smsIrFailure(response, body);
            await this.logSms(logJob, 'failed', reason);
            results.push({ channel, configured: true, sent: false, error: reason });
          } else {
            await this.logSms({ ...logJob, type: (input.template as NotificationJob['type']) || 'low-stock' }, 'sent');
            results.push({ channel, configured: true, sent: true });
          }
        } catch (error) {
          const reason = `sms.ir: ${(error as Error)?.message ?? 'خطای اتصال'}`;
          results.push({ channel, configured: true, sent: false, error: reason });
        }
      } else {
        const chatId = channel === 'telegram' ? env.TELEGRAM_CHAT_ID! : env.BALE_CHAT_ID!;
        try {
          const response = await fetch(integrationUrl(channel, env), {
            method: 'POST',
            headers: channel === 'telegram' ? telegramApiHeaders(env) : { 'content-type': 'application/json' },
            body: JSON.stringify({ chat_id: chatId, text: input.message, disable_web_page_preview: true }),
            signal: AbortSignal.timeout(NotificationsService.providerTimeoutMs),
          });
          if (!response.ok) {
            const errText = `HTTP ${response.status}`;
            await this.logChannel(channel, input.message, 'failed', errText, chatId);
            results.push({ channel, configured: true, sent: false, error: errText });
          } else {
            await this.logChannel(channel, input.message, 'sent', undefined, chatId);
            results.push({ channel, configured: true, sent: true });
          }
        } catch (error) {
          const reason = (error as Error)?.message ?? 'خطای اتصال';
          results.push({ channel, configured: true, sent: false, error: reason });
        }
      }
    }
    return { ok: true, results };
  }

  async counts() {
    return this.queue.getJobCounts('waiting', 'active', 'completed', 'failed', 'delayed');
  }

  async checkQueueConnection() {
    await this.connection.ping();
    return true;
  }

  async health() {
    const env = await this.messagingEnv();
    const counts = await this.counts();
    return {
      channels: {
        sms: {
          configured: integrationConfigured('sms', env),
          provider: integrationConfigured('sms', env) ? SMS_PROVIDER_NAME : null,
        },
        telegram: { configured: integrationConfigured('telegram', env), provider: 'telegram' },
        bale: { configured: integrationConfigured('bale', env), provider: 'bale' },
      },
      queue: counts,
    };
  }

  async dueChecksToday() {
    if (!this.prisma) return [];
    const startOfToday = new Date(); startOfToday.setHours(0, 0, 0, 0);
    const startOfTomorrow = new Date(startOfToday); startOfTomorrow.setDate(startOfToday.getDate() + 1);
    const startOfDayAfterTomorrow = new Date(startOfToday); startOfDayAfterTomorrow.setDate(startOfToday.getDate() + 2);
    const startOfDayAfter2 = new Date(startOfToday); startOfDayAfter2.setDate(startOfToday.getDate() + 3);
    // Return checks due today, tomorrow (1 day left), and overdue for bell notification
    return this.prisma.paymentCheck.findMany({
      where: { status: 'pending', dueDate: { lt: startOfDayAfter2 } },
      orderBy: { dueDate: 'asc' },
      include: { payment: { include: { invoice: { select: { number: true, customerName: true, customerMobile: true } } } } },
    });
  }

  async failed(limit = 50) {
    const jobs = await this.queue.getFailed(0, normalizeFailedLimit(limit) - 1);
    return jobs.map((job) => ({
      id: job.id,
      name: job.name,
      type: job.data.type,
      mobile: maskNotificationMobile(job.data.mobile),
      failedReason: job.failedReason ?? 'خطای نامشخص',
      attemptsMade: job.attemptsMade,
      timestamp: job.timestamp,
    }));
  }

  async retry(id: string) {
    const job = await this.queue.getJob(id);
    if (!job) return false;
    await job.retry('failed');
    return true;
  }

  /** Delivery log for the panel; silently skipped when Prisma is not wired (unit tests). */
  private async logSms(job: NotificationJob, status: 'sent' | 'failed', error?: string) {
    if (!this.prisma?.smsLog?.create || !job.mobile) return;
    await this.prisma.smsLog
      .create({
        data: {
          mobile: job.mobile,
          template: job.type,
          message: job.message.slice(0, 1000),
          status,
          provider: SMS_PROVIDER_NAME,
          error: error?.slice(0, 500) ?? null,
          refType: job.invoiceId ? 'invoice' : null,
          refId: job.invoiceId ?? null,
          sentAt: status === 'sent' ? new Date() : null,
        },
      })
      .catch(() => undefined);
  }

  private async logChannel(
    channel: 'telegram' | 'bale',
    message: string,
    status: 'sent' | 'failed',
    error?: string,
    chatId?: string,
  ) {
    if (!this.prisma?.telegramLog?.create) return;
    const resolvedChatId =
      chatId ??
      (channel === 'telegram' ? process.env.TELEGRAM_CHAT_ID : process.env.BALE_CHAT_ID) ??
      'unknown';
    await this.prisma.telegramLog
      .create({
        data: {
          channel,
          chatId: resolvedChatId.slice(0, 60),
          message: message.slice(0, 2000),
          status,
          error: error?.slice(0, 500) ?? null,
        },
      })
      .catch(() => undefined);
  }

  async smsLogs(limit = 50) {
    if (!this.prisma?.smsLog?.findMany) return [];
    const rows = await this.prisma.smsLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: normalizeFailedLimit(limit),
    });
    return rows.map(
      (row: {
        id: bigint;
        mobile: string;
        template: string;
        status: string;
        provider: string | null;
        error: string | null;
        createdAt: Date;
      }) => ({
        id: String(row.id),
        mobile: maskNotificationMobile(row.mobile),
        template: row.template,
        status: row.status,
        provider: row.provider,
        error: row.error,
        createdAt: row.createdAt,
      }),
    );
  }

  async telegramLogs(limit = 50) {
    if (!this.prisma?.telegramLog?.findMany) return [];
    const rows = await this.prisma.telegramLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: normalizeFailedLimit(limit),
    });
    return rows.map(
      (row: {
        id: bigint;
        channel: string;
        status: string;
        message: string;
        error: string | null;
        createdAt: Date;
      }) => ({
        id: String(row.id),
        channel: row.channel,
        status: row.status,
        preview: row.message.slice(0, 80),
        error: row.error,
        createdAt: row.createdAt,
      }),
    );
  }

  /** Answers the bot commands listed in the architecture doc §6.2. */
  async answerCommand(text: string): Promise<string> {
    const { command, argument } = parseTelegramCommand(text);
    const read = this.prisma as unknown as
      | {
          inventoryItem?: {
            count: (args: unknown) => Promise<number>;
            aggregate?: (args: unknown) => Promise<{ _sum: { quantity: number | null } }>;
          };
          invoice?: {
            count: (args: unknown) => Promise<number>;
            aggregate: (args: unknown) => Promise<{ _sum: { total: bigint | null } }>;
          };
        }
      | undefined;
    if (!read) return 'پنل داده در دسترس نیست.';
    if (command === 'stock' || command === 'موجودی') {
      const count = await (read.inventoryItem?.count({ where: { isActive: true } }) ??
        Promise.resolve(0));
      return `اقلام فعال انبار: ${count}`;
    }
    if (command === 'low') {
      const count = await (read.inventoryItem?.count({
        where: { isActive: true, quantity: { lte: 0 } },
      }) ?? Promise.resolve(0));
      return `اقلام بدون موجودی: ${count}`;
    }
    if (command === 'sales') {
      const from = new Date();
      from.setHours(0, 0, 0, 0);
      const result = await (read.invoice?.aggregate({
        where: { status: 'issued', issuedAt: { gte: from } },
        _sum: { total: true },
      }) ?? Promise.resolve({ _sum: { total: null } }));
      const count = await (read.invoice?.count({
        where: { status: 'issued', issuedAt: { gte: from } },
      }) ?? Promise.resolve(0));
      return `فروش امروز: ${count} فاکتور به مبلغ ${result._sum.total ?? 0} ریال`;
    }
    if (command === 'invoice') {
      const siteUrl = (process.env.PUBLIC_SITE_URL ?? 'https://salimvand.ir').replace(/\/$/, '');
      return argument
        ? `لینک فاکتور: ${siteUrl}/i/${argument}`
        : 'کد کوتاه فاکتور را بعد از /invoice بنویسید.';
    }
    return 'دستورهای موجود: /stock /low /sales /invoice <کد> /help';
  }

  /** Hard cap for provider HTTP calls; anything slower is treated as a failure. */
  private static readonly providerTimeoutMs = 15_000;

  private async process(job: Job<NotificationJob>) {
    // Credentials are resolved per job: panel-configured values (settings
    // table) take precedence and .env fills the gaps, so the worker picks up
    // changes made in the admin panel without a restart.
    const env = await this.messagingEnv();
    // Channels that already succeeded on an earlier attempt are stored on the
    // job data, so BullMQ retries re-run only the failed channels instead of
    // re-sending the same SMS twice. Provider calls carry a hard timeout: a
    // hanging endpoint (e.g. a filtered bot API) must never occupy a worker
    // slot indefinitely and stall the whole queue.
    const done = new Set<Channel>(job.data.channelsDone ?? []);
    let delivered = false;
    for (const channel of notificationChannels(job.data, env)) {
      if (done.has(channel)) {
        delivered = true;
        continue;
      }
      if (channel === 'sms') {
        // sms.ir «ارسال گروهی» with a single recipient: the invoice SMS
        // carries a dynamic link, so the line-number bulk endpoint is used
        // (the Verify endpoint only accepts ≤25-char template parameters).
        // Failing the job lets BullMQ retry with backoff; sms.ir 401/429 get
        // a Persian reason so the failed list in the panel is readable.
        let response: Response;
        try {
          response = await fetch(smsIrSendUrl(env), {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              accept: 'application/json',
              'x-api-key': env.SMS_API_KEY!,
            },
            body: JSON.stringify(smsIrPayload(job.data.mobile!, job.data.message, env)),
            signal: AbortSignal.timeout(NotificationsService.providerTimeoutMs),
          });
        } catch (error) {
          const reason =
            (error as Error)?.name === 'TimeoutError'
              ? 'sms.ir: پاسخی به‌موقع نرسید (تایم‌اوت)'
              : `sms.ir: خطای اتصال (${(error as Error)?.message ?? 'نامشخص'})`;
          await this.logSms(job.data, 'failed', reason);
          throw new Error(reason);
        }
        const body = (await response.json().catch(() => null)) as SmsIrResponse | null;
        if (!response.ok || body?.status !== 1) {
          const reason = smsIrFailure(response, body);
          await this.logSms(job.data, 'failed', reason);
          throw new Error(reason);
        }
        await this.logSms(job.data, 'sent');
      } else {
        const isSafirInvoice = channel === 'bale' && Boolean(job.data.invoicePreview && baleSafirConfigured(env));
        const chatId = channel === 'telegram' ? env.TELEGRAM_CHAT_ID! : env.BALE_CHAT_ID!;
        const url = isSafirInvoice
          ? 'https://safir.bale.ai/api/v3/send_message'
          : integrationUrl(channel, env);
        const headers = isSafirInvoice
          ? { 'content-type': 'application/json', 'api-access-key': env.BALE_API_ACCESS_KEY! }
          : channel === 'telegram'
            ? telegramApiHeaders(env)
            : { 'content-type': 'application/json' };
        const body = isSafirInvoice
          ? {
              request_id: `${job.data.invoiceId ?? 'invoice'}-${job.id}`,
              bot_id: Number(env.BALE_BOT_ID),
              phone_number: normalizeBalePhone(job.data.mobile!),
              message_data: {
                message: {
                  text: buildBaleInvoiceMessage(job.data.invoicePreview!),
                  reply_markup: {
                    inline_keyboard: [[{
                      text: 'مشاهده فاکتور کامل',
                      url: `${env.PUBLIC_SITE_URL ?? 'https://salimvand.ir'}/i/${job.data.invoicePreview!.shortCode}`,
                    }]],
                  },
                },
              },
            }
          : {
              chat_id: chatId,
              text: job.data.message,
              disable_web_page_preview: true,
              ...(channel === 'telegram' && job.data.invoicePreview
                ? {
                    reply_markup: {
                      inline_keyboard: [
                        [
                          {
                            text: '📄 مشاهده فاکتور کامل',
                            url: `${(env.PUBLIC_SITE_URL ?? 'https://salimvand.ir').replace(/\/+$/, '')}/i/${job.data.invoicePreview.shortCode}`,
                            style: 'primary',
                          },
                        ],
                      ],
                    },
                  }
                : {}),
            };
        let response: Response;
        try {
          response = await fetch(url, {
            method: 'POST',
            headers,
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(NotificationsService.providerTimeoutMs),
          });
        } catch (error) {
          const reason =
            (error as Error)?.name === 'TimeoutError'
              ? `${channel}: پاسخی به‌موقع نرسید (تایم‌اوت)`
              : `${channel}: خطای اتصال (${(error as Error)?.message ?? 'نامشخص'})`;
          await this.logChannel(channel, job.data.message, 'failed', reason, chatId);
          // The SMS already reached the customer: bot notifications are
          // best-effort and must not trigger a retry (which would re-run the
          // whole job against a filtered/slow bot API).
          if (done.has('sms')) continue;
          throw new Error(reason);
        }
        const providerBody = (await response.json().catch(() => null)) as
          | { error_data?: Array<{ code?: number; description?: string }> }
          | null;
        const safirError = providerBody?.error_data?.[0];
        if (!response.ok || safirError) {
          const reason = safirError?.description
            ? `بله: ${safirError.description} (${safirError.code ?? 'خطا'})`
            : `${channel} provider returned ${response.status}`;
          await this.logChannel(channel, job.data.message, 'failed', reason, chatId);
          if (done.has('sms')) continue;
          throw new Error(reason);
        }
        await this.logChannel(channel, job.data.message, 'sent', undefined, chatId);
      }
      done.add(channel);
      delivered = true;
      await job.updateData?.({ ...job.data, channelsDone: [...done] });
    }
    if (!delivered) console.info(`[notification:${job.data.type}] dry-run`);
  }

  async onModuleDestroy() {
    await this.worker?.close();
    await this.queue.close();
    await this.connection.quit();
  }
}
