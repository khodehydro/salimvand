import {
  STORE_CITY,
  STORE_OFFICIAL_NAME,
  toAsciiDigits,
  toPersianDigits,
  vehicleSlug,
} from './seo';

/** Normalize Persian/Arabic text, digits, ZWNJ, and punctuation for resilient
 * vehicle make/model/trim slug & query matching (e.g. `پژو-206-تیپ-5` === `پژو ۲۰۶ تیپ ۵`). */
export function normalizeVehicleKey(raw: string | null | undefined): string {
  return toAsciiDigits(String(raw ?? ''))
    .trim()
    .toLowerCase()
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[آأإ]/g, 'ا')
    .replace(/[\u200c\u200d\-_/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Canonical slug for a vehicle make (e.g. `ایران خودرو` → `ایران-خودرو`). */
export function vehicleMakeSlug(makeName: string): string {
  return vehicleSlug(makeName, '')
    .replace(/^-|-$/g, '')
    .replace(/-+/g, '-');
}

/** Crawlable path for a vehicle make page (e.g. `/vehicle/ایران-خودرو`). */
export function vehicleMakeHref(makeName: string): string {
  const slug = vehicleMakeSlug(makeName);
  return slug && slug !== '-' ? `/vehicle/${encodeURIComponent(slug)}` : '/vehicles';
}

/** Canonical slug for a vehicle trim page (e.g. `ایران-خودرو-پژو-۲۰۶-تیپ-۵`). */
export function vehicleTrimSlug(makeName: string, modelName: string, trimName: string): string {
  const base = vehicleSlug(makeName, modelName);
  const cleanTrim = String(trimName ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\u200c\s]+/g, '-')
    .replace(/[^؀-ۿa-z0-9-]+/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return cleanTrim ? `${base}-${cleanTrim}` : base;
}

/** Crawlable path for a dedicated vehicle trim SEO page (e.g. `/vehicle/ایران-خودرو-پژو-۲۰۶-تیپ-۵`). */
export function vehicleTrimHref(makeName: string, modelName: string, trimName: string): string {
  const slug = vehicleTrimSlug(makeName, modelName, trimName);
  return slug && slug !== '-' ? `/vehicle/${encodeURIComponent(slug)}` : '/vehicles';
}

/** Bare model slug without make prefix (e.g. `پژو ۲۰۶` → `پژو-۲۰۶`). */
export function vehicleModelBareSlug(modelName: string): string {
  return vehicleSlug('', modelName).replace(/^-/, '');
}

export type IranianVehicleDefaultSpec = {
  productionFrom: number;
  productionTo: number;
  trims: string[];
};

/** Curated fallback specifications for Iran's high-volume domestic cars
 * (Iran Khodro & SAIPA). Used ONLY when the database has not yet populated
 * `productionFrom`/`productionTo` or `trims` for that model; real DB entries
 * always take precedence. */
const IRANIAN_VEHICLE_SPECS: Array<{
  match: RegExp;
  spec: IranianVehicleDefaultSpec;
}> = [
  {
    match: /206/,
    spec: {
      productionFrom: 1379,
      productionTo: 1404,
      trims: ['تیپ ۲', 'تیپ ۳', 'تیپ ۵', 'تیپ ۶', 'صندوق‌دار (SD)', 'پانوراما'],
    },
  },
  {
    match: /405/,
    spec: {
      productionFrom: 1369,
      productionTo: 1400,
      trims: ['GLX', 'SLX', 'TU5'],
    },
  },
  {
    match: /پارس/,
    spec: {
      productionFrom: 1379,
      productionTo: 1404,
      trims: ['سال (XU7)', 'TU5', 'LX', 'ELX / XU7P'],
    },
  },
  {
    match: /207/,
    spec: {
      productionFrom: 1389,
      productionTo: 1404,
      trims: ['تیپ ۱', 'تیپ ۲', 'پانوراما', 'اتوماتیک'],
    },
  },
  {
    match: /سورن/,
    spec: {
      productionFrom: 1389,
      productionTo: 1403,
      trims: ['سورن معمولی', 'سورن پلاس', 'سورن پلاس موتور XU7P'],
    },
  },
  {
    match: /سمند/,
    spec: {
      productionFrom: 1380,
      productionTo: 1401,
      trims: ['LX', 'EF7', 'سورن', 'سورن پلاس'],
    },
  },
  {
    match: /دنا/,
    spec: {
      productionFrom: 1393,
      productionTo: 1404,
      trims: ['دنا معمولی', 'دنا پلاس', 'دنا پلاس توربو', 'دنا پلاس اتوماتیک'],
    },
  },
  {
    match: /تارا/,
    spec: {
      productionFrom: 1400,
      productionTo: 1404,
      trims: ['دستی', 'اتوماتیک', 'V4'],
    },
  },
  {
    match: /رانا/,
    spec: {
      productionFrom: 1391,
      productionTo: 1403,
      trims: ['معمولی', 'پلاس', 'پلاس پانوراما'],
    },
  },
  {
    match: /اریسان|آریسان|پیکان/,
    spec: {
      productionFrom: 1367,
      productionTo: 1402,
      trims: ['وانت پیکان', 'آریسان تک‌سوز', 'آریسان دوگانه‌سوز'],
    },
  },
  {
    match: /پراید.*111/,
    spec: {
      productionFrom: 1390,
      productionTo: 1400,
      trims: ['SE', 'SX', 'EX', 'اتوماتیک'],
    },
  },
  {
    match: /پراید.*131|پراید.*132/,
    spec: {
      productionFrom: 1389,
      productionTo: 1400,
      trims: ['SE', 'SX', 'EX'],
    },
  },
  {
    match: /پراید.*141/,
    spec: {
      productionFrom: 1389,
      productionTo: 1400,
      trims: ['SE', 'SX'],
    },
  },
  {
    match: /پراید/,
    spec: {
      productionFrom: 1372,
      productionTo: 1400,
      trims: ['۱۱۱ هاچ‌بک', '۱۳۱ / ۱۳۲ صندوق‌دار', '۱۴۱', 'صبا', 'وانت ۱۵۱'],
    },
  },
  {
    match: /تیبا/,
    spec: {
      productionFrom: 1395,
      productionTo: 1402,
      trims: ['تیبا ۱', 'تیبا ۲', 'تیبا ۲ پلاس'],
    },
  },
  {
    match: /ساینا/,
    spec: {
      productionFrom: 1395,
      productionTo: 1404,
      trims: ['معمولی', 'ساینا S', 'ساینا GX'],
    },
  },
  {
    match: /کوییک/,
    spec: {
      productionFrom: 1396,
      productionTo: 1404,
      trims: ['معمولی', 'کوییک R', 'کوییک S', 'کوییک GX'],
    },
  },
  {
    match: /شاهین/,
    spec: {
      productionFrom: 1400,
      productionTo: 1404,
      trims: ['G', 'اتوماتیک'],
    },
  },
  {
    match: /نیسان|زامیاد/,
    spec: {
      productionFrom: 1370,
      productionTo: 1404,
      trims: ['نیسان آبی', 'زامیاد GX'],
    },
  },
];

/** Look up smart fallback production years and trims for a known Iranian car model. */
export function getDefaultIranianVehicleSpec(
  makeName: string,
  modelName: string,
): IranianVehicleDefaultSpec | null {
  const key = normalizeVehicleKey(`${makeName} ${modelName}`);
  if (!key) return null;
  for (const entry of IRANIAN_VEHICLE_SPECS) {
    if (entry.match.test(key)) return entry.spec;
  }
  return null;
}

/** Expand Jalali production years (newest first) for the smart year selector.
 * Respects explicit DB `productionFrom` / `productionTo` first, then falls
 * back to known Iranian domestic car ranges, and finally a sensible 16-year
 * window (`۱۳۹۰`..`۱۴۰۴`) for custom models. */
export function expandVehicleYears(options: {
  productionFrom?: number | null;
  productionTo?: number | null;
  makeName?: string;
  modelName?: string;
  maxItems?: number;
}): number[] {
  const fallback = getDefaultIranianVehicleSpec(options.makeName ?? '', options.modelName ?? '');
  const currentJalaliYear = 1404;
  const rawFrom = options.productionFrom ?? fallback?.productionFrom ?? 1390;
  const rawTo = options.productionTo ?? fallback?.productionTo ?? currentJalaliYear;
  const from = Math.max(1350, Math.min(currentJalaliYear + 1, Math.round(rawFrom)));
  const to = Math.max(from, Math.min(currentJalaliYear + 1, Math.round(rawTo)));
  const maxItems = Math.max(5, Math.min(45, options.maxItems ?? 28));

  const years: number[] = [];
  for (let year = to; year >= from && years.length < maxItems; year -= 1) {
    years.push(year);
  }
  return years;
}

/** Quick one-click shortcuts shown in the smart vehicle explorer for fast
 * access to Iran's most searched domestic cars (including tip-level links). */
export type PopularVehicleShortcut = {
  id: string;
  label: string;
  makeHint: string;
  modelHint: string;
  trimHint?: string;
  /** Optional direct crawlable SEO href when the exact make/model exists. */
  directHref?: string;
};

export const POPULAR_IRANIAN_VEHICLE_SHORTCUTS: ReadonlyArray<PopularVehicleShortcut> = [
  {
    id: 'peugeot-206-t5',
    label: 'پژو ۲۰۶ تیپ ۵',
    makeHint: 'ایران خودرو',
    modelHint: 'پژو ۲۰۶',
    trimHint: 'تیپ ۵',
    directHref: vehicleTrimHref('ایران خودرو', 'پژو ۲۰۶', 'تیپ ۵'),
  },
  {
    id: 'saipa-pride',
    label: 'پراید',
    makeHint: 'سایپا',
    modelHint: 'پراید',
    directHref: `/vehicle/${encodeURIComponent('پراید')}`,
  },
  {
    id: 'peugeot-405',
    label: 'پژو ۴۰۵',
    makeHint: 'ایران خودرو',
    modelHint: 'پژو ۴۰۵',
  },
  {
    id: 'peugeot-pars',
    label: 'پژو پارس',
    makeHint: 'ایران خودرو',
    modelHint: 'پژو پارس',
  },
  {
    id: 'samand',
    label: 'سمند',
    makeHint: 'ایران خودرو',
    modelHint: 'سمند',
  },
  {
    id: 'dena',
    label: 'دنا',
    makeHint: 'ایران خودرو',
    modelHint: 'دنا',
  },
  {
    id: 'peugeot-207',
    label: 'پژو ۲۰۷',
    makeHint: 'ایران خودرو',
    modelHint: 'پژو ۲۰۷',
  },
  {
    id: 'tiba',
    label: 'تیبا',
    makeHint: 'سایپا',
    modelHint: 'تیبا',
  },
  {
    id: 'saina',
    label: 'ساینا',
    makeHint: 'سایپا',
    modelHint: 'ساینا',
  },
  {
    id: 'tara',
    label: 'تارا',
    makeHint: 'ایران خودرو',
    modelHint: 'تارا',
  },
];

/** Keywords for high-turnover / high-consumption spare parts in Iranian auto
 * parts retail (brakes, filters, ignition, belts, cabin & interior parts). */
const HIGH_CONSUMPTION_RULES: ReadonlyArray<{ pattern: RegExp; weight: number }> = [
  { pattern: /لنت|ترمز|دیسک\s*ترمز|کفشک/, weight: 36 },
  { pattern: /فیلتر\s*روغن|فیلتر\s*هوا|فیلتر\s*کابین|فیلتر\s*بنزین|فیلتر/, weight: 32 },
  { pattern: /شمع|وایر|کویل|کوئل/, weight: 30 },
  { pattern: /تسمه|تایم|واتر\s*پمپ|پمپ\s*آب|ترموستات|شلنگ/, weight: 28 },
  { pattern: /دستگیره\s*سقف|دستگیره\s*درب|هواکش|توری\s*بلندگو|براکت|تریم|داشبورد|داخل\s*کابین|کابین/, weight: 28 },
  { pattern: /چراغ|مه\s*شکن|آیینه|برف\s*پاک\s*کن|تیغه/, weight: 22 },
  { pattern: /سیبک|طبق|بوش|کمک\s*فنر|بلبرینگ|توپی|دیسک\s*و\s*صفحه|کلاچ/, weight: 24 },
  { pattern: /آفتابگیر|قاب\s*ضبط|کلید\s*(?:شیشه|برف|چراغ|صندوق|درب)|شیشه\s*بالا|دسته\s*دنده|لاستیک\s*درب|سپر/, weight: 20 },
];

/** Compute an Iranian spare-parts "essential / high-consumption" score (0..60)
 * used to surface genuinely fast-moving, essential parts in «قطعات پرمصرف و
 * پرفروش این خودرو» even before sales history accumulates. */
export function scoreEssentialSparePart(
  productName: string,
  categoryName?: string | null,
): { score: number; matchedGroup: string | null } {
  const text = `${String(productName ?? '')} ${String(categoryName ?? '')}`;
  let score = 0;
  let matchedGroup: string | null = null;
  for (const rule of HIGH_CONSUMPTION_RULES) {
    if (rule.pattern.test(text) && rule.weight > score) {
      score = rule.weight;
      const match = text.match(rule.pattern);
      matchedGroup = match?.[0] ?? null;
    }
  }
  return { score, matchedGroup };
}

/** Human-friendly Persian label for a selected vehicle combination. */
export function formatVehicleSelectionLabel(options: {
  makeName?: string | null;
  modelName?: string | null;
  trimName?: string | null;
  year?: number | string | null;
}): string {
  const parts: string[] = [];
  const make = String(options.makeName ?? '').trim();
  const model = String(options.modelName ?? '').trim();
  const trim = String(options.trimName ?? '').trim();
  const yearRaw = toAsciiDigits(String(options.year ?? '')).trim();
  const yearNum = /^\d{4}$/.test(yearRaw) ? Number(yearRaw) : null;

  if (model) {
    // Avoid duplicating make prefix when the model name already starts with it.
    if (make && !normalizeVehicleKey(model).includes(normalizeVehicleKey(make))) {
      if (normalizeVehicleKey(model).includes('پژو') || normalizeVehicleKey(model).includes('پراید')) {
        parts.push(model);
      } else {
        parts.push(`${make} ${model}`);
      }
    } else {
      parts.push(model);
    }
  } else if (make) {
    parts.push(make);
  } else {
    parts.push('خودروهای ایرانی');
  }

  if (trim) parts.push(trim);
  const base = parts.join(' ').trim();
  if (yearNum && yearNum >= 1350 && yearNum <= 1420) {
    return `${base} (مدل ${toPersianDigits(String(yearNum))})`;
  }
  return base;
}

/** Natural Persian heading: «همهٔ قطعات پژو ۲۰۶ تیپ ۵» or «همهٔ قطعات پراید». */
export function formatVehiclePartsHeading(options: {
  makeName?: string | null;
  modelName?: string | null;
  trimName?: string | null;
  year?: number | string | null;
}): string {
  const label = formatVehicleSelectionLabel(options);
  return `همهٔ قطعات ${label}`;
}

/** Natural Persian SEO title, description, keywords and intro text for a
 * vehicle trim page such as `/vehicle/ایران-خودرو-پژو-۲۰۶-تیپ-۵`. */
export function buildVehicleTrimSeo(options: {
  makeName: string;
  modelName: string;
  trimName: string;
  year?: number | null;
  productCount?: number;
  storeName?: string;
  city?: string;
}) {
  const make = String(options.makeName ?? '').trim() || 'ایران خودرو';
  const model = String(options.modelName ?? '').trim();
  const trim = String(options.trimName ?? '').trim();
  const store = String(options.storeName ?? '').trim() || STORE_OFFICIAL_NAME;
  const city = String(options.city ?? '').trim() || STORE_CITY;
  const count = options.productCount ?? 0;
  const yearPart =
    options.year && options.year >= 1350 && options.year <= 1420
      ? ` مدل ${toPersianDigits(String(options.year))}`
      : '';

  const modelAscii = toAsciiDigits(model);
  const trimAscii = toAsciiDigits(trim);
  const modelPersian = toPersianDigits(modelAscii);
  const trimPersian = toPersianDigits(trim);
  const vehicleFull = `${modelAscii} ${trimAscii}`.trim();
  const vehicleStandard = `${modelAscii} ${trimPersian}`.trim();
  const vehicleDisplay = `${modelPersian} ${trimPersian}`.trim();
  const heading = `همهٔ قطعات ${vehicleDisplay}${yearPart}`;
  const title = `لوازم یدکی و قطعات ${vehicleStandard}${yearPart} (${make})`;
  const description =
    count > 0
      ? `مشاهدهٔ همهٔ قطعات و لوازم یدکی ${vehicleDisplay}${yearPart} از گروه ${make} در ${store} ${city} (قوشاچای)؛ ${toPersianDigits(String(count))} قطعه موجود با امکان ارسال به سراسر ایران.`
      : `استعلام قیمت و موجودی همهٔ قطعات و لوازم یدکی ${vehicleDisplay}${yearPart} (${make}) در ${store} ${city} (قوشاچای) با ارسال به سراسر ایران.`;

  const keywords = Array.from(
    new Set(
      [
        `لوازم یدکی ${vehicleStandard}`,
        `لوازم یدکی ${vehicleFull}`,
        `لوازم یدکی ${vehicleDisplay}`,
        `قطعات ${vehicleStandard}`,
        `قطعات ${vehicleDisplay}`,
        `همه قطعات ${vehicleStandard}`,
        `${modelAscii} ${trimPersian}`,
        `${model} ${trim}`,
        `لوازم یدکی ${make} ${vehicleStandard}`,
        `قطعات پرمصرف ${vehicleStandard}`,
        `لوازم داخلی ${modelAscii} ${trimAscii}`,
        `لوازم یدکی خودرو ${city}`,
        `لوازم یدکی خودرو قوشاچای`,
        store,
      ].filter(Boolean),
    ),
  );

  const introText =
    count > 0
      ? `در این صفحه می‌توانید همهٔ قطعات یدکی، لوازم داخل کابین و قطعات پرمصرف و پرفروش مناسب ${vehicleDisplay}${yearPart} از گروه ${make} را در ${store} مشاهده و مقایسه کنید. قطعات اختصاصی این تیپ به‌همراه قطعات سازگار عمومی ${modelPersian} نمایش داده شده‌اند و برای استعلام قیمت روز و ارسال به سراسر ایران می‌توانید مستقیم با فروشگاه تماس بگیرید.`
      : `${store} در ${city} (قوشاچای) تأمین‌کنندهٔ تخصصی لوازم یدکی و لوازم داخلی ${vehicleDisplay}${yearPart} از گروه ${make} است. اگر قطعهٔ مدنظر شما در فهرست آنلاین این تیپ موجود نیست، برای استعلام سریع موجودی انبار و سفارش با شماره‌های فروشگاه تماس بگیرید.`;

  return { heading, title, description, keywords, introText };
}

/** Helpful, factual Persian Q&As for every vehicle spare-parts page (visible UI + FAQPage JSON-LD). */
export function buildVehicleExplorerFaqs(options: {
  vehicleLabel: string;
  makeName?: string;
  storeName?: string;
  city?: string;
}): Array<{ question: string; answer: string }> {
  const label = String(options.vehicleLabel ?? '').trim() || 'خودروهای ایرانی';
  const make = String(options.makeName ?? '').trim();
  const store = String(options.storeName ?? '').trim() || STORE_OFFICIAL_NAME;
  const city = String(options.city ?? '').trim() || STORE_CITY;

  return [
    {
      question: `چطور قطعات سازگار با ${label} را در سایت ${store} پیدا کنم؟`,
      answer: `در بخش «لوازم یدکی هر خودرو» کافیست سازنده${make ? ` (${make})` : ''}، مدل خودرو، تیپ و در صورت نیاز سال ساخت خودرو را انتخاب کنید تا لیست قطعات موجود، برندهای شرکتی و بخش قطعات پرمصرف و پرفروش همان خودرو نمایش داده شود.`,
    },
    {
      question: `آیا امکان استعلام قیمت روز و ارسال قطعات ${label} به شهرهای دیگر وجود دارد؟`,
      answer: `بله، ${store} در ${city} (قوشاچای) علاوه بر فروش حضوری، سفارش قطعات ${label} را از طریق باربری و پست پیشتاز به سراسر ایران ارسال می‌کند. برای اطمینان از تطابق شماره فنی و قیمت روز می‌توانید تماس بگیرید یا از طریق تلگرام و بله تصویر قطعه را بفرستید.`,
    },
    {
      question: `تفاوت قطعات «اختصاصی تیپ» و «سازگار با تمام تیپ‌ها» چیست؟`,
      answer: `قطعاتی که با برچسب «اختصاصی تیپ» مشخص شده‌اند دقیقاً برای همان تیپ و مدل ثبت شده‌اند؛ قطعات «سازگار با تمام تیپ‌ها» قطعات مشترک و پرمصرفی هستند که روی تمام تیپ‌های آن مدل خودرو نصب می‌شوند.`,
    },
  ];
}
