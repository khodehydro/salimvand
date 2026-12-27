import { describe, expect, it, vi } from 'vitest';
import { SettingsService } from './settings.service';

describe('SettingsService', () => {
  it('rejects empty updates and unknown keys', async () => {
    const service = new SettingsService({} as never);
    await expect(service.update({}, 'manager-1')).rejects.toThrow('حداقل یک تنظیم لازم است');
    await expect(service.update({ 'secrets.jwt': 'never' }, 'manager-1')).rejects.toThrow(
      'کلید تنظیمات مجاز نیست',
    );
  });

  it('updates only allowed settings in a transaction', async () => {
    const upsert = vi.fn(async ({ where }: { where: { key: string } }) => ({
      key: where.key,
      value: { enabled: true },
    }));
    const tx = {
      setting: {
        upsert,
        findMany: vi.fn(async () => [{ key: 'backup.schedule', value: { enabled: true } }]),
      },
    };
    const prisma = {
      setting: { findMany: vi.fn(async () => []) },
      $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) =>
        callback(tx),
      ),
    };
    const result = await new SettingsService(prisma as never).update(
      { 'backup.schedule': { enabled: true } },
      'manager-1',
    );
    expect(result).toEqual({ ok: true, data: { 'backup.schedule': { enabled: true } } });
    expect(upsert).toHaveBeenCalledTimes(1);
  });

  it('starts one real backup process record and rejects concurrent runs', async () => {
    const findFirst = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 1n });
    const create = vi.fn(async () => ({ id: 7n }));
    const prisma = {
      backupJob: { findFirst, create, updateMany: vi.fn(async () => ({ count: 0 })) },
      auditLog: { create: vi.fn(async () => ({})) },
    };
    const service = new SettingsService(prisma as never);
    const execute = vi.fn(async () => undefined);
    (service as unknown as { executeBackup: typeof execute }).executeBackup = execute;

    await expect(service.runBackup('manager-1')).resolves.toEqual({
      ok: true,
      data: { jobId: '7', status: 'running' },
    });
    expect(execute).toHaveBeenCalledWith(7n);
    expect(prisma.auditLog.create).toHaveBeenCalled();
    await expect(service.runBackup('manager-1')).rejects.toThrow('در حال اجرا');
  });

  it('returns null backup status when the status file is absent', async () => {
    const previous = process.env.BACKUP_STATUS_FILE;
    process.env.BACKUP_STATUS_FILE = '/tmp/salimvand-status-file-that-does-not-exist.json';
    await expect(new SettingsService({} as never).backupStatus()).resolves.toEqual({
      ok: true,
      data: null,
    });
    if (previous === undefined) delete process.env.BACKUP_STATUS_FILE;
    else process.env.BACKUP_STATUS_FILE = previous;
  });

  it('masks messaging secrets when listing settings', async () => {
    const prisma = {
      setting: {
        findMany: vi.fn(async () => [
          {
            key: 'integrations.messaging',
            value: { sms: { apiKey: 'super-secret-key-1234', lineNumber: '300051' } },
          },
          { key: 'store.trust_video', value: 'video.mp4' },
        ]),
      },
    };
    const result = await new SettingsService(prisma as never).list();
    expect(result.data['integrations.messaging']).toEqual({
      sms: { apiKey: '••••1234', lineNumber: '300051' },
      telegram: {
        botToken: '',
        chatId: undefined,
        apiBase: undefined,
        proxySecret: '',
        passwordRecoveryChatId: undefined,
      },
      bale: { botToken: '', chatId: undefined, apiAccessKey: '', botId: undefined },
    });
    expect(result.data['store.trust_video']).toBe('video.mp4');
  });

  it('preserves stored messaging secrets on a masked round-trip and audits masked values', async () => {
    const upsert = vi.fn(
      async ({ where, update }: { where: { key: string }; update: unknown }) => ({
        key: where.key,
        ...(update as object),
      }),
    );
    const auditCreate = vi.fn(async (_input: { data?: unknown }) => ({}));
    const tx = {
      setting: { upsert, findMany: vi.fn(async () => []) },
      auditLog: { create: auditCreate },
    };
    const prisma = {
      setting: {
        findMany: vi.fn(async () => [
          {
            key: 'integrations.messaging',
            value: { sms: { apiKey: 'stored-secret-9999', lineNumber: '300051' } },
          },
        ]),
      },
      $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) =>
        callback(tx),
      ),
    };
    await new SettingsService(prisma as never).update(
      { 'integrations.messaging': { sms: { apiKey: '••••9999', lineNumber: '300052' } } },
      'manager-1',
    );
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          value: expect.objectContaining({
            sms: { apiKey: 'stored-secret-9999', lineNumber: '300052' },
          }),
        }),
      }),
    );
    const auditData = auditCreate.mock.calls[0][0].data as { after: Record<string, unknown> };
    expect(JSON.stringify(auditData.after)).not.toContain('stored-secret-9999');
  });
});

describe('store slider setting validation', () => {
  it('rejects unsafe or malformed slides before any database writes', async () => {
    const service = new SettingsService({} as never);
    await expect(
      service.update(
        { 'store.slider': { slides: [{ path: 'https://example.com/a.svg', alt: '' }] } },
        'manager',
      ),
    ).rejects.toThrow('تنظیمات اسلایدر نامعتبر');
    await expect(
      service.update(
        {
          'store.slider': {
            slides: Array(11).fill({ path: '/uploads/site/slide-ab12cd34.webp', alt: '' }),
          },
        },
        'manager',
      ),
    ).rejects.toThrow('تنظیمات اسلایدر نامعتبر');
  });
  it('persists ordered slides under the new allowed setting key', async () => {
    const value = { slides: [{ path: '/uploads/site/slide-ab12cd34.webp', alt: 'نمای فروشگاه' }] };
    const tx = {
      setting: { upsert: vi.fn(), findMany: vi.fn(async () => [{ key: 'store.slider', value }]) },
      auditLog: { create: vi.fn() },
    };
    const prisma = {
      setting: { findMany: vi.fn(async () => []) },
      $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    };
    const result = await new SettingsService(prisma as never).update(
      { 'store.slider': value },
      'manager',
    );
    expect(tx.setting.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { key: 'store.slider' },
        update: { value, updatedById: 'manager' },
      }),
    );
    expect(result.data['store.slider']).toEqual(value);
  });
});

it('rejects an unsafe mini-app destination or activation without a bot', async () => {
  const service = new SettingsService({} as never);
  const value = {
    channelButtonsEnabled: true,
    buttonText: 'فروشگاه',
    telegramBotUsername: 'evil?x=1',
    baleBotUsername: '',
  };
  await expect(service.update({ 'store.miniapp': value }, 'manager')).rejects.toThrow(
    'تنظیمات مینی‌اپ نامعتبر',
  );
  await expect(
    service.update({ 'store.miniapp': { ...value, telegramBotUsername: '' } }, 'manager'),
  ).rejects.toThrow('تنظیمات مینی‌اپ نامعتبر');
});

it('normalizes mini-app usernames and persists only known config fields in the transaction', async () => {
  const clean = {
    channelButtonsEnabled: true,
    buttonText: 'فروشگاه',
    telegramBotUsername: 'shop_bot',
    baleBotUsername: '',
  };
  const upsert = vi.fn(async () => ({}));
  const tx = {
    setting: { upsert, findMany: vi.fn(async () => [{ key: 'store.miniapp', value: clean }]) },
  };
  const prisma = {
    setting: { findMany: vi.fn(async () => []) },
    $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
  };
  const result = await new SettingsService(prisma as never).update(
    {
      'store.miniapp': {
        ...clean,
        telegramBotUsername: ' @shop_bot ',
        buttonText: ' فروشگاه ',
        botToken: 'must-not-be-stored',
      },
    },
    'manager',
  );
  expect(upsert).toHaveBeenCalledWith({
    where: { key: 'store.miniapp' },
    update: { value: clean, updatedById: 'manager' },
    create: { key: 'store.miniapp', value: clean, updatedById: 'manager' },
  });
  expect(result.data['store.miniapp']).toEqual(clean);
  expect(JSON.stringify(upsert.mock.calls)).not.toContain('must-not-be-stored');
});

describe('store analytics (Google Tag) setting validation', () => {
  it('rejects invalid Google Tag IDs or malformed settings', async () => {
    const service = new SettingsService({} as never);
    await expect(
      service.update({ 'store.analytics': { enabled: true, googleTagId: 'bad-id' } }, 'manager'),
    ).rejects.toThrow('تنظیمات گوگل آنالیتیکس نامعتبر');
    await expect(
      service.update({ 'store.analytics': { enabled: true, googleTagId: '' } }, 'manager'),
    ).rejects.toThrow('تنظیمات گوگل آنالیتیکس نامعتبر');
    await expect(
      service.update(
        { 'store.analytics': { enabled: 'yes', googleTagId: 'GTM-P4CGDZGR' } },
        'manager',
      ),
    ).rejects.toThrow('تنظیمات گوگل آنالیتیکس نامعتبر');
  });

  it('normalizes pasted Google snippets and persists validated analytics settings', async () => {
    const clean = { enabled: true, googleTagId: 'GTM-P4CGDZGR' };
    const upsert = vi.fn(async () => ({}));
    const tx = {
      setting: {
        upsert,
        findMany: vi.fn(async () => [{ key: 'store.analytics', value: clean }]),
      },
    };
    const prisma = {
      setting: { findMany: vi.fn(async () => []) },
      $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    };
    const result = await new SettingsService(prisma as never).update(
      {
        'store.analytics': {
          enabled: true,
          googleTagId:
            '<script async src="https://www.googletagmanager.com/gtm.js?id=gtm-p4cgdzgr"></script>',
          extraIgnored: 'strip-me',
        },
      },
      'manager',
    );
    expect(upsert).toHaveBeenCalledWith({
      where: { key: 'store.analytics' },
      update: { value: clean, updatedById: 'manager' },
      create: { key: 'store.analytics', value: clean, updatedById: 'manager' },
    });
    expect(result.data['store.analytics']).toEqual(clean);
    expect(JSON.stringify(upsert.mock.calls)).not.toContain('strip-me');
  });

  it('persists disabled analytics cleanly', async () => {
    const disabled = { enabled: false, googleTagId: '' };
    const upsert = vi.fn(async () => ({}));
    const tx = {
      setting: {
        upsert,
        findMany: vi.fn(async () => [{ key: 'store.analytics', value: disabled }]),
      },
    };
    const prisma = {
      setting: { findMany: vi.fn(async () => []) },
      $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    };
    const result = await new SettingsService(prisma as never).update(
      { 'store.analytics': disabled },
      'manager',
    );
    expect(result.data['store.analytics']).toEqual(disabled);
  });
});

describe('store merchant policies (Google structured data) setting validation', () => {
  it('rejects invalid merchant policies and persists normalized shipping & return settings', async () => {
    const service = new SettingsService({} as never);
    await expect(
      service.update({ 'store.merchant_policies': { shipping: { handlingMinDays: 5, handlingMaxDays: 1 } } }, 'manager'),
    ).rejects.toThrow('حداکثر زمان آماده‌سازی');

    const clean = {
      shipping: {
        enabled: true,
        country: 'IR',
        rateRial: 600000,
        handlingMinDays: 0,
        handlingMaxDays: 1,
        transitMinDays: 1,
        transitMaxDays: 3,
      },
      returns: {
        enabled: true,
        country: 'IR',
        policyType: 'finite_window',
        returnDays: 7,
        returnMethod: 'both',
        returnFees: 'customer_responsibility',
        policyUrl: 'https://salimvand.ir/policies',
      },
    };
    const upsert = vi.fn(async () => ({}));
    const tx = {
      setting: {
        upsert,
        findMany: vi.fn(async () => [{ key: 'store.merchant_policies', value: clean }]),
      },
    };
    const prisma = {
      setting: { findMany: vi.fn(async () => []) },
      $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    };
    const result = await new SettingsService(prisma as never).update(
      {
        'store.merchant_policies': {
          shipping: { ...clean.shipping, country: 'ir', extra: 'drop-me' },
          returns: clean.returns,
          unknownRoot: true,
        },
      },
      'manager',
    );
    expect(upsert).toHaveBeenCalledWith({
      where: { key: 'store.merchant_policies' },
      update: { value: clean, updatedById: 'manager' },
      create: { key: 'store.merchant_policies', value: clean, updatedById: 'manager' },
    });
    expect(result.data['store.merchant_policies']).toEqual(clean);
    expect(JSON.stringify(upsert.mock.calls)).not.toContain('drop-me');
  });
});

describe('vehicle story logos setting validation', () => {
  const LOGO = '/uploads/site/vehicle-logo-ab12cd34.webp';

  it('rejects unsafe paths and logos without vehicles before any writes', async () => {
    const service = new SettingsService({} as never);
    await expect(
      service.update(
        { 'store.vehicle_logos': { logos: [{ path: 'https://example.com/a.webp', vehicleModelIds: ['m1'] }] } },
        'manager',
      ),
    ).rejects.toThrow('تنظیمات لوگوهای خودرو نامعتبر است');
    await expect(
      service.update(
        { 'store.vehicle_logos': { logos: [{ path: LOGO, vehicleModelIds: [] }] } },
        'manager',
      ),
    ).rejects.toThrow('تنظیمات لوگوهای خودرو نامعتبر است');
  });

  it('persists logos under the new allowed setting key', async () => {
    const value = { logos: [{ path: LOGO, vehicleModelIds: ['m1', 'm2'] }] };
    const upsert = vi.fn(async () => ({}));
    const tx = {
      setting: { upsert, findMany: vi.fn(async () => []) },
      auditLog: { create: vi.fn() },
    };
    const prisma = {
      setting: { findMany: vi.fn(async () => []) },
      $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    };
    await new SettingsService(prisma as never).update(
      { 'store.vehicle_logos': value },
      'manager',
    );
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { key: 'store.vehicle_logos' },
        create: { key: 'store.vehicle_logos', value, updatedById: 'manager' },
      }),
    );
  });
});

describe('site verification setting validation', () => {
  it('rejects malformed verification tokens before any writes', async () => {
    const service = new SettingsService({} as never);
    await expect(
      service.update(
        { 'store.verification': { google: 'tok en with spaces', bing: '' } },
        'manager',
      ),
    ).rejects.toThrow('کد تأیید سایت نامعتبر است');
  });

  it('persists tokens (and extracts them from pasted meta tags)', async () => {
    const upsert = vi.fn(async () => ({}));
    const tx = {
      setting: { upsert, findMany: vi.fn(async () => []) },
      auditLog: { create: vi.fn() },
    };
    const prisma = {
      setting: { findMany: vi.fn(async () => []) },
      $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    };
    await new SettingsService(prisma as never).update(
      {
        'store.verification': {
          google: '<meta name="google-site-verification" content="googletoken123" />',
          bing: 'BINGTOKEN9',
        },
      },
      'manager',
    );
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { key: 'store.verification' },
        create: {
          key: 'store.verification',
          value: { google: 'googletoken123', bing: 'BINGTOKEN9' },
          updatedById: 'manager',
        },
      }),
    );
  });
});
