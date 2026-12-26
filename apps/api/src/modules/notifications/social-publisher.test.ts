import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SocialPublisherService,
  adminPmUrl,
  productVideoUrl,
  buildProductCaption,
  buildProductKeyboard,
  publishFailure,
  type ProductPostInput,
} from './social-publisher.service';
import { integrationUrl, telegramApiHeaders } from './notifications.service';
import { createChannelPhoto, storeChannelPhoto } from './channel-photo';

vi.mock('./channel-photo', () => ({
  createChannelPhoto: vi.fn(async () => Buffer.from('watermarked-jpeg')),
  storeChannelPhoto: vi.fn(
    async () => 'https://salimvand.ir/uploads/channel-posts/watermarked.jpg',
  ),
}));

const post: ProductPostInput = {
  name: 'لنت ترمز جلو',
  code: 'BRK-100',
  vehicles: ['پژو ۲۰۶', 'پژو ۲۰۷'],
  phones: '۰۴۱-۳۲۳۴۵۶۷۸',
  address: 'میاندوآب، خیابان امام',
  navUrl:
    'https://balad.ir/directions/driving?destination=' +
    encodeURIComponent('46.0856154,36.9680048') +
    '#15/36.9680048/46.0856154',
  aparatVideoId: 'abc123',
  slug: 'lent-tarmz-jelo',
  imageUrl: 'https://salimvand.ir/uploads/products/x.jpg',
  siteUrl: 'https://salimvand.ir',
  adminUsername: 'salimvandiradmin2',
};

const envKeys = [
  'TELEGRAM_BOT_TOKEN',
  'TELEGRAM_CHAT_ID',
  'BALE_BOT_TOKEN',
  'BALE_CHAT_ID',
  'TELEGRAM_API_BASE',
  'TELEGRAM_PROXY_SECRET',
  'PUBLIC_SITE_URL',
  'SOCIAL_ADMIN_USERNAME',
];
const savedEnv: Record<string, string | undefined> = {};
for (const key of envKeys) savedEnv[key] = process.env[key];
afterEach(() => {
  vi.clearAllMocks();
  for (const key of envKeys) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
});

describe('product post content', () => {
  it('builds the caption with name, code, vehicles, phone and address', () => {
    const caption = buildProductCaption(post, 'telegram');
    expect(caption).toContain('لنت ترمز جلو');
    expect(caption).toContain('🔖 کد محصول: BRK-100');
    expect(caption).toContain('🚗 مناسب برای خودروهای: پژو ۲۰۶، پژو ۲۰۷');
    expect(caption).toContain('──────────────');
    expect(caption).toContain('📞 تماس (کلیک جهت کپی): <code>۰۴۱-۳۲۳۴۵۶۷۸</code>');
    expect(caption).toContain('میاندوآب، خیابان امام');

    const baleCaption = buildProductCaption(post, 'bale');
    expect(baleCaption).toContain('📞 تماس (کلیک جهت کپی): `۰۴۱-۳۲۳۴۵۶۷۸`');
  });

  it('omits the vehicles line when the product has no compatibility', () => {
    const caption = buildProductCaption({ ...post, vehicles: [] });
    expect(caption).not.toContain('مناسب برای خودروهای');
  });

  it('formats multiple phone numbers as copyable tags and separates store info box', () => {
    const multiPhonePost = {
      ...post,
      phones: '۰۴۱-۳۲۳۴۵۶۷۸ / ۰۹۱۴۱۲۳۴۵۶۷',
      name: 'فیلتر روغن <مخصوص>',
    };
    const tgCaption = buildProductCaption(multiPhonePost, 'telegram');
    expect(tgCaption).toContain('فیلتر روغن &lt;مخصوص&gt;');
    expect(tgCaption).toContain(
      'تماس (کلیک جهت کپی): <code>۰۴۱-۳۲۳۴۵۶۷۸</code>  |  <code>۰۹۱۴۱۲۳۴۵۶۷</code>',
    );
    expect(tgCaption).toContain('──────────────');

    const baleCaption = buildProductCaption(multiPhonePost, 'bale');
    expect(baleCaption).toContain('تماس (کلیک جهت کپی): `۰۴۱-۳۲۳۴۵۶۷۸`  |  `۰۹۱۴۱۲۳۴۵۶۷`');
  });

  it('omits store info section when neither phone nor address exists', () => {
    const noStorePost = { ...post, phones: '', address: '' };
    const caption = buildProductCaption(noStorePost);
    expect(caption).not.toContain('──────────────');
    expect(caption).not.toContain('تماس (کلیک جهت کپی)');
    expect(caption).not.toContain('آدرس');
  });

  it('builds the inline keyboard per platform', () => {
    const telegram = buildProductKeyboard(post, 'telegram');
    expect(telegram[0]).toEqual([
      { text: '🛒 استعلام و خرید', url: 'https://t.me/salimvandiradmin2', style: 'success' },
    ]);
    expect(telegram[1]).toEqual([
      {
        text: '🎬 پخش ویدیو',
        url: 'https://salimvand.ir/product/lent-tarmz-jelo#video',
        style: 'primary',
      },
    ]);
    expect(telegram[2]).toEqual([
      { text: '📦 کاتالوگ محصولات', url: 'https://salimvand.ir', style: 'primary' },
      { text: '🧭 مسیریابی سریع', url: post.navUrl, style: 'primary' },
    ]);

    const bale = buildProductKeyboard(post, 'bale');
    expect(bale[0][0].url).toBe('https://ble.ir/salimvandiradmin2');
    expect(adminPmUrl('telegram', 'u')).toBe('https://t.me/u');
    expect(adminPmUrl('bale', 'u')).toBe('https://ble.ir/u');
    expect(productVideoUrl('https://salimvand.ir/', 'a b')).toBe(
      'https://salimvand.ir/product/a%20b#video',
    );
  });

  it('uses custom admin usernames per platform and strips leading @', () => {
    const customAdminPost = {
      ...post,
      telegramAdminUsername: '@custom_tg_admin',
      baleAdminUsername: 'custom_bale_admin',
    };
    const tgButtons = buildProductKeyboard(customAdminPost, 'telegram');
    expect(tgButtons[0][0].url).toBe('https://t.me/custom_tg_admin');

    const baleButtons = buildProductKeyboard(customAdminPost, 'bale');
    expect(baleButtons[0][0].url).toBe('https://ble.ir/custom_bale_admin');
  });

  it('drops the video button when the product has no Aparat video', () => {
    const rows = buildProductKeyboard({ ...post, aparatVideoId: null }, 'telegram');
    expect(rows).toHaveLength(2);
    expect(rows.flat().map((button) => button.text)).not.toContain('🎬 پخش ویدیو');
  });

  it('never points the video button at aparat.com', () => {
    for (const platform of ['telegram', 'bale'] as const) {
      const urls = buildProductKeyboard(post, platform).flat().map((button) => button.url);
      expect(urls.some((url) => url.includes('aparat.com'))).toBe(false);
    }
  });

  it('hides the navigation button when the store has no coordinates', () => {
    // Same rule as the mobile site: no navLat/navLng → no «مسیریابی سریع».
    const rows = buildProductKeyboard({ ...post, navUrl: null }, 'telegram');
    expect(rows[rows.length - 1]).toEqual([
      { text: '📦 کاتالوگ محصولات', url: 'https://salimvand.ir', style: 'primary' },
    ]);
  });

  it('maps provider error codes to readable Persian reasons', () => {
    expect(publishFailure(401)).toContain('توکن');
    expect(publishFailure(403)).toContain('مدیر کانال');
    expect(publishFailure(429)).toContain('درخواست زیاد');
    expect(publishFailure(400, 'Bad Request: chat not found')).toBe('chat not found');
    expect(publishFailure(502)).toBe('HTTP 502');
  });
});

describe('telegram proxy routing', () => {
  it('routes telegram through TELEGRAM_API_BASE and keeps the default otherwise', () => {
    process.env.TELEGRAM_BOT_TOKEN = 'token-1';
    delete process.env.TELEGRAM_API_BASE;
    expect(integrationUrl('telegram')).toBe('https://api.telegram.org/bottoken-1/sendMessage');
    process.env.TELEGRAM_API_BASE = 'https://proxy.workers.dev/';
    expect(integrationUrl('telegram')).toBe('https://proxy.workers.dev/bottoken-1/sendMessage');
    delete process.env.TELEGRAM_API_BASE;
  });

  it('adds the proxy secret header only when configured', () => {
    delete process.env.TELEGRAM_PROXY_SECRET;
    expect(telegramApiHeaders()).toEqual({ 'content-type': 'application/json' });
    process.env.TELEGRAM_PROXY_SECRET = 's3cret';
    expect(telegramApiHeaders()).toEqual({
      'content-type': 'application/json',
      'x-proxy-secret': 's3cret',
    });
    delete process.env.TELEGRAM_PROXY_SECRET;
  });
});

describe('SocialPublisherService', () => {
  function serviceWith(prisma: unknown) {
    const service = Object.create(SocialPublisherService.prototype) as SocialPublisherService;
    Object.assign(service as unknown as Record<string, unknown>, { prisma });
    return service;
  }

  const product = {
    id: 'p1',
    name: 'لنت ترمز جلو',
    code: 'BRK-100',
    deletedAt: null,
    aparatVideoId: 'abc123',
    images: [{ path: '/uploads/products/x.jpg' }],
    compatibilities: [
      { model: { name: '۲۰۶', make: { name: 'پژو' } }, trim: { name: 'تیپ ۵' } },
      { model: { name: '۲۰۶', make: { name: 'پژو' } }, trim: { name: 'تیپ ۵' } },
    ],
  };

  it('publishes to the configured channels and skips the rest', async () => {
    process.env.TELEGRAM_BOT_TOKEN = 'tg-token';
    process.env.TELEGRAM_CHAT_ID = '-1003798951709';
    process.env.TELEGRAM_API_BASE = 'https://proxy.workers.dev';
    process.env.TELEGRAM_PROXY_SECRET = 's3cret';
    delete process.env.BALE_BOT_TOKEN;
    delete process.env.BALE_CHAT_ID;
    delete process.env.PUBLIC_SITE_URL;

    const logs: Array<{ data: { channel: string; status: string } }> = [];
    const prisma = {
      product: { findUnique: vi.fn(async () => product) },
      setting: {
        findUnique: vi.fn(async () => ({
          value: {
            phones: '۰۴۱-۱',
            address: 'میاندوآب',
            navLat: '36.9680048',
            navLng: '46.0856154',
          },
        })),
      },
      telegramLog: {
        create: async (args: { data: { channel: string; status: string } }) => {
          logs.push(args);
          return {};
        },
      },
    };
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const originalFetch = global.fetch;
    global.fetch = (async (url: string | URL, init: RequestInit = {}) => {
      calls.push({ url: String(url), init });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    try {
      const result = await serviceWith(prisma).publishProduct('p1');
      expect(result.telegram).toEqual({ ok: true });
      expect(result.bale).toEqual({ ok: false, skipped: true, reason: 'پیکربندی نشده' });
      expect(calls).toHaveLength(1);
      expect(calls[0].url).toBe('https://proxy.workers.dev/bottg-token/sendPhoto');
      expect((calls[0].init.headers as Record<string, string>)['x-proxy-secret']).toBe('s3cret');
      expect(calls[0].init.headers).toHaveProperty('content-type', 'application/json');
      expect(typeof calls[0].init.body).toBe('string');
      const body = JSON.parse(String(calls[0].init.body)) as Record<string, unknown>;
      expect(body.photo).toBe('https://salimvand.ir/uploads/channel-posts/watermarked.jpg');
      expect(body.photo).not.toContain('/uploads/products/');
      expect(storeChannelPhoto).toHaveBeenCalledWith(
        Buffer.from('watermarked-jpeg'),
        'https://salimvand.ir',
      );
      expect(createChannelPhoto).toHaveBeenCalledWith(product.images[0].path, expect.any(Object));
      expect(body.chat_id).toBe('-1003798951709');
      expect(body.parse_mode).toBe('HTML');
      expect(String(body.caption)).toContain('🔖 کد محصول: BRK-100');
      expect(String(body.caption)).toContain('پژو ۲۰۶ تیپ ۵');
      expect(String(body.caption)).not.toContain('پژو ۲۰۶ تیپ ۵، پژو ۲۰۶ تیپ ۵');
      expect(body.reply_markup).toBeTruthy();
      // Coordinates configured → the «مسیریابی سریع» button carries the Balad link.
      const keyboard = (
        body.reply_markup as { inline_keyboard: Array<Array<{ text: string; url: string }>> }
      ).inline_keyboard.flat();
      const nav = keyboard.find((button) => button.text === '🧭 مسیریابی سریع');
      expect(nav?.url).toContain('https://balad.ir/directions/driving?destination=');
      expect(nav?.url).toContain('46.0856154%2C36.9680048');
      expect(keyboard.some((button) => button.text === 'آدرس فروشگاه')).toBe(false);
      expect(logs).toHaveLength(1);
      expect(logs[0].data).toMatchObject({ channel: 'telegram', status: 'sent' });
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('shares one branded photo with both channels and leaves product data unchanged', async () => {
    process.env.TELEGRAM_BOT_TOKEN = 'tg-token';
    process.env.TELEGRAM_CHAT_ID = '-100';
    process.env.BALE_BOT_TOKEN = 'bale-token';
    process.env.BALE_CHAT_ID = '-200';
    const brand = { name: 'فروشگاه تست', faviconUrl: '/uploads/site/icon.png' };
    const prisma = {
      product: { findUnique: vi.fn(async () => product) },
      setting: { findUnique: vi.fn(async ({ where }: { where: { key: string } }) => ({ value: where.key === 'store.miniapp' ? { channelButtonsEnabled: true, buttonText: 'فروشگاه من', telegramBotUsername: 'shop_bot', baleBotUsername: '' } : brand })) },
      telegramLog: { create: vi.fn(async () => ({})) },
    };
    const fetchMock = vi
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    // A separate response is needed for each JSON body read.
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ ok: true })));
    vi.mocked(createChannelPhoto).mockClear();
    try {
      const result = await serviceWith(prisma).publishProduct('p1');
      expect(result.telegram.ok).toBe(true);
      expect(result.bale.ok).toBe(true);
      expect(createChannelPhoto).toHaveBeenCalledTimes(1);
      expect(createChannelPhoto).toHaveBeenCalledWith('/uploads/products/x.jpg', brand);
      expect(storeChannelPhoto).toHaveBeenCalledTimes(1);
      for (const [url, init] of fetchMock.mock.calls) {
        if (String(url).includes('bottg-token/')) {
          const payload = JSON.parse(String(init?.body));
          expect(payload.photo).toBe('https://salimvand.ir/uploads/channel-posts/watermarked.jpg');
          expect(init?.headers).toHaveProperty('content-type', 'application/json');
          expect(payload.reply_markup.inline_keyboard.flat()).toContainEqual({ text: 'فروشگاه من', url: 'https://t.me/shop_bot?startapp', style: 'primary' });
        } else {
          const photo = (init?.body as FormData).get('photo') as Blob;
          expect(photo.type).toBe('image/jpeg');
          expect(await photo.text()).toBe('watermarked-jpeg');
          expect(init?.headers).not.toHaveProperty('content-type');
          expect(JSON.parse(String((init?.body as FormData).get('reply_markup'))).inline_keyboard.flat()).toContainEqual({ text: '📦 کاتالوگ محصولات', url: 'https://salimvand.ir' });
        }
      }
      expect(product.images).toEqual([{ path: '/uploads/products/x.jpg' }]);
    } finally {
      fetchMock.mockRestore();
    }
  });

  it('keeps Bale working if storing the Telegram derivative fails', async () => {
    process.env.TELEGRAM_BOT_TOKEN = 'tg-token';
    process.env.TELEGRAM_CHAT_ID = '-100';
    process.env.BALE_BOT_TOKEN = 'bale-token';
    process.env.BALE_CHAT_ID = '-200';
    const prisma = {
      product: { findUnique: vi.fn(async () => product) },
      setting: { findUnique: vi.fn(async () => null) },
      telegramLog: { create: vi.fn(async () => ({})) },
    };
    vi.mocked(storeChannelPhoto).mockRejectedValueOnce(
      Object.assign(new Error('secret local path'), { code: 'EACCES' }),
    );
    const fetchMock = vi
      .spyOn(global, 'fetch')
      .mockImplementation(async () => new Response(JSON.stringify({ ok: true })));
    try {
      const result = await serviceWith(prisma).publishProduct('p1');
      expect(result.telegram.ok).toBe(false);
      expect(result.telegram.reason).toContain('ذخیره');
      expect(result.telegram.reason).toContain('EACCES');
      expect(result.telegram.reason).not.toContain('secret local path');
      expect(result.bale.ok).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(String(fetchMock.mock.calls[0][0])).toContain('tapi.bale.ai');
      expect(prisma.telegramLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          channel: 'telegram',
          status: 'failed',
        }),
      });
    } finally {
      fetchMock.mockRestore();
    }
  });

  it('does not store a derivative when only Bale is configured', async () => {
    delete process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.TELEGRAM_CHAT_ID;
    process.env.BALE_BOT_TOKEN = 'bale-token';
    process.env.BALE_CHAT_ID = '-200';
    const prisma = {
      product: { findUnique: vi.fn(async () => product) },
      setting: { findUnique: vi.fn(async () => null) },
    };
    const fetchMock = vi
      .spyOn(global, 'fetch')
      .mockImplementation(async () => new Response(JSON.stringify({ ok: true })));
    try {
      const result = await serviceWith(prisma).publishProduct('p1');
      expect(result.telegram.skipped).toBe(true);
      expect(result.bale.ok).toBe(true);
      expect(storeChannelPhoto).not.toHaveBeenCalled();
    } finally {
      fetchMock.mockRestore();
    }
  });

  it('publishes only the selected platform in a bulk campaign', async () => {
    process.env.TELEGRAM_BOT_TOKEN = 'tg-token';
    process.env.TELEGRAM_CHAT_ID = '-100';
    process.env.BALE_BOT_TOKEN = 'bale-token';
    process.env.BALE_CHAT_ID = '-200';
    const prisma = {
      product: { findUnique: vi.fn(async () => product) },
      setting: { findUnique: vi.fn(async () => null) },
    };
    const fetchMock = vi
      .spyOn(global, 'fetch')
      .mockImplementation(async () => new Response(JSON.stringify({ ok: true })));
    try {
      const result = await serviceWith(prisma).publishProduct('p1', ['telegram']);
      expect(result.telegram.ok).toBe(true);
      expect(result.bale).toEqual({ ok: false, skipped: true, reason: 'انتخاب نشده' });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(String(fetchMock.mock.calls[0][0])).toContain('/bottg-token/');
    } finally {
      fetchMock.mockRestore();
    }
  });

  it('does not publish the original if watermark generation fails', async () => {
    process.env.TELEGRAM_BOT_TOKEN = 'tg-token';
    process.env.TELEGRAM_CHAT_ID = '-100';
    const prisma = {
      product: { findUnique: vi.fn(async () => product) },
      setting: { findUnique: vi.fn(async () => null) },
    };
    vi.mocked(createChannelPhoto).mockRejectedValueOnce(new Error('broken image'));
    const fetchMock = vi.spyOn(global, 'fetch');
    try {
      await expect(serviceWith(prisma).publishProduct('p1')).rejects.toThrow('واترمارک');
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      fetchMock.mockRestore();
    }
  });

  it('reports provider rejections per channel instead of throwing', async () => {
    process.env.TELEGRAM_BOT_TOKEN = 'tg-token';
    process.env.TELEGRAM_CHAT_ID = '-100';
    delete process.env.BALE_BOT_TOKEN;
    delete process.env.BALE_CHAT_ID;
    delete process.env.TELEGRAM_API_BASE;
    delete process.env.TELEGRAM_PROXY_SECRET;

    const prisma = {
      product: { findUnique: vi.fn(async () => ({ ...product, images: [] })) },
      setting: { findUnique: vi.fn(async () => null) },
      telegramLog: { create: async () => ({}) },
    };
    const originalFetch = global.fetch;
    global.fetch = (async () =>
      new Response(JSON.stringify({ ok: false, description: 'Forbidden: bot is not a member' }), {
        status: 403,
      })) as typeof fetch;
    try {
      const result = await serviceWith(prisma).publishProduct('p1');
      expect(result.telegram.ok).toBe(false);
      expect(result.telegram.reason).toContain('مدیر کانال');
      expect(storeChannelPhoto).not.toHaveBeenCalled();
      expect(result.bale.skipped).toBe(true);
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('resolves product by inventory item ID when itemId is passed from warehouse list', async () => {
    process.env.TELEGRAM_BOT_TOKEN = 'tg-token';
    process.env.TELEGRAM_CHAT_ID = '-100';
    delete process.env.BALE_BOT_TOKEN;
    delete process.env.BALE_CHAT_ID;

    const prisma = {
      product: {
        findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
          where.id === 'p1' ? { ...product, images: [] } : null,
        ),
      },
      inventoryItem: {
        findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
          where.id === 'item-10' ? { productId: 'p1' } : null,
        ),
      },
      setting: { findUnique: vi.fn(async () => null) },
      telegramLog: { create: async () => ({}) },
    };
    const originalFetch = global.fetch;
    global.fetch = (async () =>
      new Response(JSON.stringify({ ok: true }), { status: 200 })) as typeof fetch;
    try {
      const result = await serviceWith(prisma).publishProduct('item-10');
      expect(result.telegram.ok).toBe(true);
      expect(prisma.inventoryItem.findUnique).toHaveBeenCalledWith({
        where: { id: 'item-10' },
        select: { productId: true },
      });
      expect(prisma.product.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'p1' } }),
      );
    } finally {
      global.fetch = originalFetch;
    }
  });
});

it('uses ordinary launch URL buttons in channel posts and keeps website fallback per provider', () => {
  const links = { telegram: 'https://t.me/shop_bot?startapp' };
  const telegram = buildProductKeyboard(
    { ...post, miniAppLinks: links, miniAppButtonText: 'فروشگاه' },
    'telegram',
  ).flat();
  expect(telegram).toContainEqual({ text: 'فروشگاه', url: links.telegram, style: 'primary' });
  expect(JSON.stringify(telegram)).not.toContain('web_app');
  const bale = buildProductKeyboard({ ...post, miniAppLinks: links }, 'bale').flat();
  expect(bale).toContainEqual({ text: '📦 کاتالوگ محصولات', url: post.siteUrl });
});
