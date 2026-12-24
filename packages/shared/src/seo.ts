/** Official store identity & local search constants for میاندوآب (قوشاچای). */
export const STORE_OFFICIAL_NAME = 'فروشگاه آذین خودرو سلیم وند';
export const STORE_DISPLAY_NAME = 'فروشگاه سلیم وند';
export const STORE_CITY = 'میاندوآب';
export const STORE_CITY_ALT = 'قوشاچای';
export const STORE_GOOGLE_MAPS_URL = 'https://maps.app.goo.gl/ZEqomRn36pcoajEg7';
export const STORE_GOOGLE_MAPS_CID_URL = 'https://www.google.com/maps?cid=16339687822725901873';
export const STORE_GEO_COORDS = { lat: 36.9692014, lng: 46.0884783 } as const;

/** Convert Persian (۰-۹) and Arabic (٠-٩) digits to ASCII digits (0-9). */
export function toAsciiDigits(value: string): string {
  return String(value ?? '')
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660));
}

/** Convert ASCII digits (0-9) inside a string to Persian digits (۰-۹). */
export function toPersianDigits(value: string): string {
  return String(value ?? '').replace(/\d/g, (digit) => '۰۱۲۳۴۵۶۷۸۹'[Number(digit)] ?? digit);
}

/** Canonical URL slug for an Iranian vehicle model (`/vehicle/[slug]`).
 * Matches the existing storefront & sitemap format exactly so existing URLs
 * never break or require redirects. */
export function vehicleSlug(makeName: string, modelName: string): string {
  return `${String(makeName ?? '').trim()}-${String(modelName ?? '').trim()}`
    .toLowerCase()
    .replace(/\s+/g, '-');
}

/** Canonical crawlable path for a vehicle model page. */
export function vehicleHref(makeName: string, modelName: string): string {
  const slug = vehicleSlug(makeName, modelName);
  return slug && slug !== '-' ? `/vehicle/${encodeURIComponent(slug)}` : '/vehicles';
}

/** Canonical crawlable path for a category page. */
export function categoryHref(slug: string): string {
  const clean = String(slug ?? '').trim();
  return clean ? `/category/${encodeURIComponent(clean)}` : '/#catalog';
}

/** Canonical crawlable path for a product detail page. */
export function productHref(slug: string): string {
  const clean = String(slug ?? '').trim();
  return clean ? `/product/${encodeURIComponent(clean)}` : '/#catalog';
}

/** Normalize any relative upload path (`/uploads/...`) or absolute HTTPS URL
 * into an absolute URL required by OpenGraph, Twitter Cards and schema.org. */
export function toAbsoluteUrl(
  baseUrl: string,
  pathOrUrl: string | null | undefined,
): string | undefined {
  const raw = String(pathOrUrl ?? '').trim();
  if (!raw) return undefined;
  if (/^https?:\/\/[^\s]+$/i.test(raw)) return raw;
  if (raw.startsWith('//')) return `https:${raw}`;
  if (raw.startsWith('/')) {
    const base = String(baseUrl ?? 'https://salimvand.ir').replace(/\/+$/, '');
    return `${base}${raw}`;
  }
  return undefined;
}

/** Alternate Persian keyword spellings used by Iranian drivers searching for
 * popular domestic cars (Iran Khodro & SAIPA models). */
const IRANIAN_CAR_ALIASES: Array<{ pattern: RegExp; aliases: string[] }> = [
  { pattern: /206|۲۰۶/, aliases: ['پژو 206', 'پژو ۲۰۶', '206', '۲۰۶'] },
  { pattern: /405|۴۰۵/, aliases: ['پژو 405', 'پژو ۴۰۵', '405', '۴۰۵', 'پژو GLX', 'GLX'] },
  { pattern: /پارس|parslx/i, aliases: ['پژو پارس', 'پارس', 'پارس سال', 'پارس TU5'] },
  { pattern: /slx/i, aliases: ['پژو SLX', 'پارس SLX', 'پژو پارس SLX', 'SLX'] },
  { pattern: /207|۲۰۷/, aliases: ['پژو 207', 'پژو 207i', '207', '۲۰۷'] },
  { pattern: /سمند/, aliases: ['سمند', 'سمند LX', 'سمند EF7'] },
  { pattern: /سورن/, aliases: ['سمند سورن', 'سورن', 'سورن پلاس'] },
  { pattern: /دنا/, aliases: ['دنا', 'دنا پلاس'] },
  { pattern: /تارا/, aliases: ['تارا', 'تارا V4', 'تارا اتوماتیک', 'تارا دستی'] },
  { pattern: /رانا/, aliases: ['رانا', 'رانا پلاس'] },
  { pattern: /پیکان/, aliases: ['پیکان', 'وانت پیکان', 'آریسان'] },
  { pattern: /پراید.*111|پراید.*۱۱۱/, aliases: ['پراید 111', 'پراید ۱۱۱', '111', '۱۱۱'] },
  { pattern: /پراید.*131|پراید.*۱۳۱/, aliases: ['پراید 131', 'پراید ۱۳۱', '131', '۱۳۱'] },
  { pattern: /پراید.*132|پراید.*۱۳۲/, aliases: ['پراید 132', 'پراید ۱۳۲', '132', '۱۳۲'] },
  { pattern: /پراید.*141|پراید.*۱۴۱/, aliases: ['پراید 141', 'پراید ۱۴۱', '141', '۱۴۱'] },
  { pattern: /پراید.*صبا/, aliases: ['پراید صبا', 'پراید'] },
  { pattern: /پراید/, aliases: ['پراید', 'پراید صبا'] },
  { pattern: /تیبا/, aliases: ['تیبا', 'تیبا 2', 'تیبا ۲', 'تیبا 2 پلاس'] },
  { pattern: /ساینا/, aliases: ['ساینا', 'ساینا S', 'ساینا GX'] },
  { pattern: /کوییک/, aliases: ['کوییک', 'کوییک R'] },
  { pattern: /شاهین/, aliases: ['شاهین', 'شاهین G'] },
  { pattern: /نیسان/, aliases: ['نیسان وانت', 'نیسان زامیاد', 'زامیاد'] },
];

/** Ordered priority for Iranian domestic car manufacturers on directory pages. */
export function sortVehicleMakes<T extends { name: string }>(makes: T[]): T[] {
  const rank = (name: string): number => {
    const clean = name.trim();
    if (/ایران[\s\u200c]*خودرو/.test(clean)) return 0;
    if (/سایپا/.test(clean)) return 1;
    if (/پارس[\s\u200c]*خودرو/.test(clean)) return 2;
    return 10;
  };
  return [...makes].sort(
    (a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name, 'fa'),
  );
}

/** Group raw vehicle makes + models into clean crawlable structures ordered
 * with ایران خودرو and سایپا first. */
export function groupVehiclesByMake<
  M extends { id: string; name: string },
  Model extends { id: string; name: string },
>(
  vehicles: Array<{ id: string; name: string; models: Model[] }>,
): Array<{
  id: string;
  name: string;
  models: Array<Model & { makeName: string; slug: string; href: string }>;
}> {
  const validMakes = (Array.isArray(vehicles) ? vehicles : []).filter(
    (make) => make && typeof make.name === 'string' && make.name.trim(),
  );
  return sortVehicleMakes(validMakes).map((make) => ({
    id: make.id,
    name: make.name.trim(),
    models: (Array.isArray(make.models) ? make.models : [])
      .filter((model) => model && typeof model.name === 'string' && model.name.trim())
      .map((model) => ({
        ...model,
        name: model.name.trim(),
        makeName: make.name.trim(),
        slug: vehicleSlug(make.name, model.name),
        href: vehicleHref(make.name, model.name),
      })),
  }));
}

/** Build deduplicated Persian search keywords for a vehicle model, covering
 * both Persian digits (`۲۰۶`) and ASCII digits (`206`) plus common aliases. */
export function vehicleSearchAliases(makeName: string, modelName: string): string[] {
  const make = String(makeName ?? '').trim();
  const model = String(modelName ?? '').trim();
  if (!model) return [];

  const modelAscii = toAsciiDigits(model);
  const modelPersian = toPersianDigits(model);
  const coreVariants = new Set<string>([model, modelAscii, modelPersian].filter(Boolean));

  const combinedText = `${make} ${model}`;
  const extraCore = new Set<string>();
  for (const entry of IRANIAN_CAR_ALIASES) {
    if (entry.pattern.test(combinedText)) {
      for (const alias of entry.aliases) {
        extraCore.add(alias);
        extraCore.add(toAsciiDigits(alias));
        extraCore.add(toPersianDigits(alias));
      }
    }
  }

  const allCore = Array.from(new Set([...coreVariants, ...extraCore]));
  const keywords = new Set<string>();

  for (const name of allCore) {
    keywords.add(name);
    keywords.add(`لوازم یدکی ${name}`);
    keywords.add(`قطعات ${name}`);
    keywords.add(`لوازم داخلی ${name}`);
    keywords.add(`لوازم داخل کابین ${name}`);
  }
  if (make) {
    keywords.add(`لوازم یدکی ${make}`);
    keywords.add(`قطعات ${make}`);
    keywords.add(`${make} ${model}`);
    keywords.add(`${make} ${modelAscii}`);
  }
  keywords.add('قطعات خودرو میاندوآب');
  keywords.add('قطعات خودرو قوشاچای');
  keywords.add('لوازم یدکی خودرو میاندوآب');
  keywords.add('لوازم یدکی خودرو قوشاچای');
  keywords.add('لوازم یدکی خودروهای ایرانی');

  return Array.from(keywords).filter(Boolean);
}

/** Natural, SEO-strong Persian title, description, keywords and visible intro
 * text for a vehicle model landing page (`/vehicle/[slug]`). */
export function buildVehicleSeo(options: {
  makeName: string;
  modelName: string;
  productCount?: number;
  storeName?: string;
  city?: string;
}) {
  const make = String(options.makeName ?? '').trim() || 'خودروهای ایرانی';
  const model = String(options.modelName ?? '').trim();
  const modelAscii = toAsciiDigits(model);
  const modelPersian = toPersianDigits(model);
  const store = String(options.storeName ?? '').trim() || 'فروشگاه سلیم وند';
  const city = String(options.city ?? '').trim() || 'میاندوآب';
  const count = options.productCount ?? 0;

  const hasDualDigits = modelAscii !== modelPersian;
  const title =
    make && !model.includes(make)
      ? `لوازم یدکی و قطعات ${modelAscii} (${make})`
      : `لوازم یدکی و قطعات ${modelAscii}`;

  const digitPair = hasDualDigits ? `${modelAscii} (${modelPersian})` : modelAscii;
  const description =
    count > 0
      ? `خرید و استعلام قیمت لوازم یدکی، قطعات و لوازم داخلی ${digitPair} از گروه ${make} در ${store} ${city} (قوشاچای)؛ مشاهدهٔ ${toPersianDigits(String(count))} قطعه موجود با امکان ارسال به سراسر ایران.`
      : `استعلام موجودی و قیمت انواع لوازم یدکی، قطعات و لوازم داخل کابین ${digitPair} (${make}) در ${store} ${city} (قوشاچای) با امکان ارسال به سراسر ایران.`;

  const keywords = vehicleSearchAliases(make, model);
  const introText =
    count > 0
      ? `در این صفحه می‌توانید کاتالوگ لوازم یدکی، قطعات و لوازم داخل کابین مناسب ${digitPair} از خودروهای ${make} را در ${store} مشاهده کنید. تمامی قطعات با برندهای معتبر داخلی و شرکتی عرضه شده و برای استعلام قیمت روز یا سفارش ارسال به سراسر ایران می‌توانید مستقیم با فروشگاه تماس بگیرید.`
      : `فروشگاه آذین خودرو سلیم وند تأمین‌کنندهٔ انواع لوازم یدکی، قطعات و لوازم داخلی و داخل کابین برای ${digitPair} از گروه خودروهای ${make} است. اگر قطعهٔ مدنظر شما هنوز در کاتالوگ آنلاین این خودرو ثبت نشده است، برای استعلام سریع موجودی انبار و قیمت روز با شماره‌های فروشگاه تماس بگیرید؛ ارسال به سراسر ایران انجام می‌شود.`;

  return { title, description, keywords, introText };
}

/** Build SEO metadata and intro copy for a category page (`/category/[slug]`). */
export function buildCategorySeo(options: {
  categoryName: string;
  productCount?: number;
  vehicleNames?: string[];
  storeName?: string;
  city?: string;
}) {
  const name = String(options.categoryName ?? '').trim();
  const store = String(options.storeName ?? '').trim() || 'فروشگاه سلیم وند';
  const city = String(options.city ?? '').trim() || 'میاندوآب';
  const count = options.productCount ?? 0;
  const rawVehicles = (options.vehicleNames ?? [])
    .map((item) => String(item ?? '').trim())
    .filter(Boolean);
  const uniqueVehicles = Array.from(new Set(rawVehicles));
  const vehicleListText = uniqueVehicles.slice(0, 4).join('، ');

  const title = /خودرو/.test(name) ? `خرید و قیمت ${name}` : `خرید و قیمت ${name} خودرو`;
  const description = vehicleListText
    ? `خرید و استعلام قیمت ${name} مناسب ${vehicleListText} و سایر خودروهای ایرانی در ${store} ${city}؛ ${count > 0 ? `${toPersianDigits(String(count))} قطعه با ارسال به سراسر ایران.` : 'ارسال به سراسر ایران.'}`
    : `خرید و استعلام قیمت انواع ${name} و قطعات خودروهای ایران خودرو و سایپا در ${store} ${city} با امکان ارسال به سراسر ایران.`;

  const keywords = Array.from(
    new Set([
      name,
      `خرید ${name}`,
      `قیمت ${name}`,
      `لوازم یدکی ${name}`,
      `لوازم داخلی ${name}`,
      ...uniqueVehicles.slice(0, 6).flatMap((vehicle) => {
        const ascii = toAsciiDigits(vehicle);
        const persian = toPersianDigits(vehicle);
        return [`${name} ${ascii}`, `${name} ${persian}`];
      }),
      'قطعات خودرو میاندوآب',
      'قطعات خودرو قوشاچای',
      'لوازم یدکی خودرو میاندوآب',
      'لوازم یدکی خودرو قوشاچای',
      'لوازم یدکی خودروهای ایرانی',
    ]),
  );

  const introText = vehicleListText
    ? `مجموعهٔ ${name} در ${store} شامل قطعات سازگار با خودروهای ایرانی از جمله ${vehicleListText} می‌شود. برای مشاهدهٔ موجودی، برندهای شرکتی و استعلام قیمت روز هر قطعه می‌توانید روی محصول کلیک کنید یا با فروشگاه تماس بگیرید.`
    : `در بخش ${name} فروشگاه آذین خودرو سلیم وند می‌توانید انواع قطعات خودروهای ایران خودرو و سایپا را بررسی کرده و برای استعلام قیمت روز و ارسال به سراسر ایران با ما در تماس باشید.`;

  return { title, description, keywords, introText };
}

/** Enrich product SEO metadata automatically from the product's real attributes
 * (name, category, compatible Iranian vehicles, brands, part number) while
 * always preserving explicit operator overrides (`seoTitle`, `seoDescription`). */
export function buildProductSeoMeta(options: {
  name: string;
  categoryName?: string;
  vehicleNames?: string[];
  brands?: string[];
  partNumber?: string | null;
  description?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  storeName?: string;
  city?: string;
  availability?: string;
}) {
  const name = String(options.name ?? '').trim();
  const store = String(options.storeName ?? '').trim() || 'فروشگاه سلیم وند';
  const city = String(options.city ?? '').trim() || 'میاندوآب';
  const customTitle = String(options.seoTitle ?? '').trim();
  const customDescription = String(options.seoDescription ?? '').trim();
  const rawVehicles = (options.vehicleNames ?? [])
    .map((item) => String(item ?? '').trim())
    .filter(Boolean);
  const uniqueVehicles = Array.from(new Set(rawVehicles));
  const rawBrands = (options.brands ?? []).map((b) => String(b ?? '').trim()).filter(Boolean);
  const uniqueBrands = Array.from(new Set(rawBrands));
  const partNumber = String(options.partNumber ?? '').trim();
  const categoryName = String(options.categoryName ?? '').trim();

  const nameAscii = toAsciiDigits(name);
  const namePersian = toPersianDigits(name);
  const conciseVehicles = uniqueVehicles
    .map((v) => {
      // Strip make prefix for concise title matching ("ایران خودرو پژو ۲۰۶" -> "پژو ۲۰۶")
      const short = v
        .replace(/^(?:ایران[\s\u200c]*خودرو|سایپا|پارس[\s\u200c]*خودرو)\s+/, '')
        .trim();
      return short || v;
    })
    .filter((short) => {
      const shortAscii = toAsciiDigits(short);
      const shortPersian = toPersianDigits(short);
      return !nameAscii.includes(shortAscii) && !namePersian.includes(shortPersian);
    });

  const vehicleContext = conciseVehicles.slice(0, 2).join(' و ');
  const stockPhrase =
    options.availability === 'in_stock' || options.availability === 'low_stock'
      ? 'موجود در انبار'
      : 'استعلام موجودی و قیمت روز';

  const title = customTitle || (vehicleContext ? `${name} مناسب ${vehicleContext}` : name);

  const description =
    customDescription ||
    String(options.description ?? '').trim() ||
    [
      `${stockPhrase} ${name}`,
      uniqueVehicles.length ? `مناسب ${uniqueVehicles.slice(0, 3).join('، ')}` : '',
      uniqueBrands.length ? `برند ${uniqueBrands.slice(0, 2).join('، ')}` : '',
      partNumber ? `کد فنی ${partNumber}` : '',
      `در ${store} ${city} با امکان ارسال به سراسر ایران.`,
    ]
      .filter(Boolean)
      .join(' — ')
      .replace(' — در ', ' در ');

  const keywords = Array.from(
    new Set(
      [
        name,
        nameAscii,
        namePersian,
        partNumber,
        categoryName,
        ...uniqueBrands,
        ...uniqueVehicles.flatMap((v) => {
          const ascii = toAsciiDigits(v);
          const persian = toPersianDigits(v);
          return [v, ascii, persian, `${nameAscii} ${ascii}`, `${namePersian} ${persian}`];
        }),
        `خرید ${name}`,
        `قیمت ${name}`,
        `لوازم یدکی ${name}`,
        store,
        'میاندوآب',
      ].filter(Boolean),
    ),
  );

  return { title, description, keywords };
}

export type LocalStoreFaq = { question: string; answer: string };

/** Factual, self-contained Persian Q&As for Local SEO & AI Answer Engines (AEO/GEO)
 * about فروشگاه آذین خودرو سلیم وند in میاندوآب (قوشاچای). Shared across the
 * visible FAQ block, FAQPage JSON-LD, and /llms.txt so every answer matches 1:1. */
export function buildLocalStoreFaqs(options: {
  storeName?: string;
  address?: string;
  phones?: string[];
  workingHours?: string;
  googleMapsUrl?: string;
}): LocalStoreFaq[] {
  const store = String(options.storeName ?? '').trim() || STORE_OFFICIAL_NAME;
  const address =
    String(options.address ?? '').trim() ||
    'آذربایجان غربی، میاندوآب (قوشاچای)، کمربندی جنوبی، خیابان بسیج، روبه‌روی مخابرات معلم، بن‌بست شهید برجسته';
  const phones = (options.phones ?? []).map((p) => String(p ?? '').trim()).filter(Boolean);
  const formatPhone = (p: string) => `${toPersianDigits(p)} (${toAsciiDigits(p)})`;
  const phoneText = phones.length ? phones.map(formatPhone).join(' یا ') : '۰۹۳۵۵۲۱۷۷۵۷ (09355217757)';
  const hours = String(options.workingHours ?? '').trim() || 'شنبه تا پنجشنبه ۸ تا ۲۲';
  const mapsUrl = String(options.googleMapsUrl ?? '').trim() || STORE_GOOGLE_MAPS_URL;

  return [
    {
      question: 'فروشگاه لوازم یدکی آذین خودرو سلیم وند در کجای میاندوآب (قوشاچای) قرار دارد؟',
      answer: `${store} در شهرستان میاندوآب (قوشاچای)، استان آذربایجان غربی، در آدرس ${address} واقع شده است. موقعیت دقیق فروشگاه روی گوگل‌مپ از طریق لینک ${mapsUrl} قابل مشاهده و مسیریابی است.`,
    },
    {
      question: 'فروشگاه سلیم وند در میاندوآب (قوشاچای) چه قطعات و لوازم خودرویی عرضه می‌کند؟',
      answer: `${store} از فروشگاه‌های تخصصی و شناخته‌شدهٔ لوازم یدکی و لوازم داخلی خودرو در میاندوآب (قوشاچای) است و انواع لوازم داخل کابین، دستگیره سقف، هواکش داشبورد، توری بلندگو، براکت سپر و قطعات خودروهای ایران خودرو (پژو ۲۰۶، ۴۰۵، پارس، ۲۰۷، سمند، دنا، تارا، رانا) و سایپا (پراید، تیبا، ساینا، نیسان وانت) را با برندهای شرکتی و معتبر عرضه می‌کند.`,
    },
    {
      question: 'ساعات کاری و شماره تماس فروشگاه لوازم یدکی سلیم وند در میاندوآب (قوشاچای) چیست؟',
      answer: `برای استعلام موجودی و قیمت روز قطعات در میاندوآب (قوشاچای) می‌توانید در ساعات کاری (${hours}، جمعه‌ها تعطیل) با شمارهٔ ${phoneText} تماس بگیرید یا از طریق تلگرام و بله پیام ارسال کنید.`,
    },
    {
      question: 'آیا فروشگاه لوازم یدکی سلیم وند از میاندوآب (قوشاچای) به شهرهای دیگر ارسال دارد؟',
      answer: `بله، علاوه بر فروش حضوری در میاندوآب (قوشاچای)، سفارش تلفنی و آنلاین قطعات لوازم یدکی و لوازم داخلی خودرو به سراسر ایران (از جمله ارومیه، مهاباد، بوکان، شاهین‌دژ و سایر شهرها) از طریق باربری و پست پیشتاز ارسال می‌شود.`,
    },
  ];
}
