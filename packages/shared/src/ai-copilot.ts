import {
  buildProductKeywords,
  buildProductSeo,
  createSlug,
  normalizeDigits,
} from './index';

/** Normalize Persian text for fuzzy/conversational search:
 * ي→ی, ك→ک, ة→ه, remove diacritics & half-space variations, unify digits. */
export function normalizePersianText(input: string): string {
  return normalizeDigits(String(input ?? ''))
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/ة/g, 'ه')
    .replace(/[أإ]/g, 'ا')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/‌/g, ' ')
    .replace(/\u200c/g, ' ')
    .replace(/[،,؛;|/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** Colloquial & domain synonyms for Iranian auto parts & vehicles. Exported
 * so the order-independent product search (product-search.ts) expands query
 * tokens with the same vocabulary instead of maintaining a second list. */
export const SYNONYM_GROUPS: string[][] = [
  ['آینه', 'ایینه', 'اینیه', 'اینە', 'آيينه'],
  ['چراغ', 'چراغها', 'نور', 'لامپ', 'هدلایت', 'مهشکن'],
  ['لنت', 'ترمز', 'لنت ترمز'],
  ['دیسک', 'دیسک چرخ', 'صفحه ترمز'],
  ['فیلتر', 'صافی', 'فیلتر روغن', 'فیلتر هوا', 'فیلتر کابین', 'فیلتر بنزین'],
  ['کمک', 'کمک فنر', 'ضربه گیر', 'کمک جلو', 'کمک عقب'],
  ['سپر', 'گلگیر', 'سپر جلو', 'سپر عقب'],
  ['دستگیره', 'گیره', 'دستگیره درب', 'دستگیره سقف'],
  ['رادیاتور', 'رادیتور', 'آبگیر'],
  ['داشبورد', 'تابلو', 'کنسول', 'بخاری', 'کولر', 'کنیستر'],
  ['بوق', 'کلاکسون'],
  ['برف پاک کن', 'تیغه برف پاک کن', 'برفپاک کن'],
  ['پمپ', 'واتر پمپ', 'پمپ بنزین', 'پمپ آب', 'پمپ کلاچ', 'پمپ روغن'],
  ['تسمه', 'تسمه تایم', 'تسمه دینام'],
  ['شمع', 'وایر شمع'],
  ['لاستیک', 'تایر'],
  ['شاگرد', 'راست', 'سمت شاگرد'],
  ['راننده', 'چپ', 'سمت راننده'],
  ['جلو', 'جلویی', 'پیش'],
  ['عقب', 'عقبی', 'پشت'],
  ['درب', 'در'],
  ['کاپوت', 'در موتور'],
  ['صندوق', 'صندوق عقب'],
  ['پژو', 'پیکان', 'ایران خودرو', 'ایرانخودرو'],
  ['پراید', 'سایپا'],
  ['اس ال ایکس', 'slx'],
  ['ای اف سون', 'ef7'],
  ['تیپ پنج', 'تیپ 5'],
  ['تیپ دو', 'تیپ 2'],
  ['تیپ شش', 'تیپ 6'],
  ['دنا پلاس', 'دناپلاس'],
  ['ساینا اس', 'ساینا s'],
];

const STOP_WORDS = new Set([
  'میخوام', 'می خواهم', 'میخواهم', 'میخواستم', 'لازم', 'دارم', 'برای', 'واسه', 'در', 'رو',
  'که', 'با', 'از', 'به', 'یک', 'یه', 'لطفا', 'سلام', 'موجود', 'باشه', 'هست', 'است', 'می',
  'خودرو', 'ماشین', 'قطعه', 'لوازم', 'یدکی', 'سمت', 'طرف', 'رنگ', 'مدل', 'سال', 'شماره',
  'قیمت', 'چنده', 'چند', 'تومن', 'تومان', 'ریال', 'ارزان', 'بهترین', 'اصلی', 'فروشگاه',
  'میاندواب', 'قوشاچای', 'می', 'خواستم', 'بده', 'بدهید', 'نشان', 'بده', 'پیدا', 'کن',
]);

const KNOWN_MAKES = ['ایران خودرو', 'ایرانخودرو', 'سایپا', 'پارس خودرو', 'مدیران خودرو'];
const KNOWN_MODELS: Array<{ make: string; model: string; aliases: string[] }> = [
  { make: 'ایران خودرو', model: 'پژو ۲۰۶', aliases: ['206', '۲۰۶', 'پژو 206', 'پژو ۲۰۶'] },
  { make: 'ایران خودرو', model: 'پژو ۲۰۷', aliases: ['207', '۲۰۷', 'پژو 207', 'پژو ۲۰۷'] },
  { make: 'ایران خودرو', model: 'پژو ۴۰۵', aliases: ['405', '۴۰۵', 'پژو 405', 'پژو ۴۰۵'] },
  { make: 'ایران خودرو', model: 'پژو پارس', aliases: ['پارس', 'پژو پارس', 'پرشیا', 'پژو پرشیا', 'parس'] },
  { make: 'ایران خودرو', model: 'سمند', aliases: ['سمند'] },
  { make: 'ایران خودرو', model: 'دنا', aliases: ['دنا'] },
  { make: 'ایران خودرو', model: 'تارا', aliases: ['تارا'] },
  { make: 'ایران خودرو', model: 'رانا', aliases: ['رانا'] },
  { make: 'ایران خودرو', model: 'پیکان', aliases: ['پیکان'] },
  { make: 'سایپا', model: 'پراید', aliases: ['پراید', 'pride'] },
  { make: 'سایپا', model: 'تیبا', aliases: ['تیبا'] },
  { make: 'سایپا', model: 'ساینا', aliases: ['ساینا'] },
  { make: 'سایپا', model: 'کوییک', aliases: ['کوییک', 'کوئیک'] },
  { make: 'سایپا', model: 'نیسان', aliases: ['نیسان', 'نیسان وانت', 'زامیاد'] },
  { make: 'ایران خودرو', model: 'سورن', aliases: ['سورن'] },
  { make: 'ایران خودرو', model: 'پژو ۲۰۰۰', aliases: ['2000', '۲۰۰۰', 'پژو 2000', 'پژو ۲۰۰۰'] },
  { make: 'ایران خودرو', model: 'پژو روآ', aliases: ['روآ', 'روا', 'roa'] },
];

const KNOWN_TRIMS = [
  { modelHint: 'پژو ۴۰۵', trim: 'SLX', aliases: ['slx', 'اس ال ایکس', 'اس‌ال‌ایکس'] },
  { modelHint: 'پژو ۴۰۵', trim: 'GLX', aliases: ['glx', 'جی ال ایکس'] },
  { modelHint: 'پژو ۴۰۵', trim: 'TU5', aliases: ['tu5', 'تی یو 5', 'tu5'] },
  { modelHint: 'پژو پارس', trim: 'XU7', aliases: ['xu7', 'ایکس یو 7', 'پارس سال'] },
  { modelHint: 'پژو پارس', trim: 'TU5', aliases: ['tu5', 'پارس tu5'] },
  { modelHint: 'پژو ۲۰۶', trim: 'تیپ ۵', aliases: ['تیپ 5', 'تیپ5', 'تیپ پنج'] },
  { modelHint: 'پژو ۲۰۶', trim: 'تیپ ۲', aliases: ['تیپ 2', 'تیپ2', 'تیپ دو'] },
  { modelHint: 'پژو ۲۰۶', trim: 'تیپ ۶', aliases: ['تیپ 6', 'تیپ6', 'تیپ شش'] },
  { modelHint: 'پژو ۲۰۶', trim: 'صندوق‌دار (SD)', aliases: ['صندوقدار', 'صندوق دار', 'sd'] },
  { modelHint: 'پژو ۲۰۷', trim: 'پانوراما', aliases: ['پانوراما', 'panorama'] },
  { modelHint: 'پژو ۲۰۷', trim: 'دنده‌ای', aliases: ['دنده ای', 'دنده‌ای'] },
  { modelHint: 'پژو ۲۰۷', trim: 'اتوماتیک', aliases: ['اتومات', 'اتوماتیک'] },
  { modelHint: 'سمند', trim: 'EF7', aliases: ['ef7', 'ای اف 7', 'ای اف سون'] },
  { modelHint: 'دنا', trim: 'دنا پلاس', aliases: ['دنا پلاس', 'دناپلاس'] },
  { modelHint: 'پراید', trim: '۱۱۱ هاچ‌بک', aliases: ['111', '۱۱۱', 'هاچ بک', 'هاچبک'] },
  { modelHint: 'پراید', trim: '۱۳۱', aliases: ['131', '۱۳۱'] },
  { modelHint: 'پراید', trim: '۱۳۲', aliases: ['132', '۱۳۲'] },
  { modelHint: 'پراید', trim: '۱۴۱', aliases: ['141', '۱۴۱'] },
  { modelHint: 'پراید', trim: 'صبا', aliases: ['صبا'] },
  { modelHint: 'تیبا', trim: 'تیبا ۲', aliases: ['تیبا 2', 'تیبا2'] },
  { modelHint: 'تیبا', trim: 'تیبا ۱', aliases: ['تیبا 1', 'تیبا1'] },
  { modelHint: 'ساینا', trim: 'ساینا S', aliases: ['ساینا s', 'ساینا اس'] },
];

const KNOWN_COLORS = [
  'سفید', 'مشکی', 'کروم', 'نقره ای', 'نقره‌ای', 'دودی', 'بی رنگ', 'بیرنگ',
  'قرمز', 'آبی', 'طوسی', 'خاکستری', 'تیتانیوم', 'مشکی مات',
];

const KNOWN_PART_CATEGORIES: Array<{ category: string; tokens: string[] }> = [
  { category: 'لوازم داخل کابین', tokens: ['آینه', 'دستگیره', 'داشبورد', 'کنسول', 'بخاری', 'کولر', 'توری بلندگو', 'پوشش', 'موکت', 'آفتابگیر', 'قفل کمربند', 'کلید', 'دکمه'] },
  { category: 'روشنایی و برق', tokens: ['چراغ', 'لامپ', 'مه شکن', 'مهشکن', 'هدلایت', 'فیوز', 'سنسور', 'دینام', 'استارت', 'باتری', 'بوق', 'کلاکسون', 'آینه بغل', 'آینه'] },
  { category: 'ترمز و جلوبندی', tokens: ['لنت', 'ترمز', 'دیسک', 'کالیپر', 'کمک', 'ضربه گیر', 'سیبک', 'طبق', 'بوش', 'پلوس', 'فرمان', 'توپی'] },
  { category: 'موتور و سرویس', tokens: ['فیلتر', 'روغن', 'شمع', 'وایر', 'تسمه', 'پمپ', 'رادیاتور', 'واتر پمپ', 'ترموستات', 'شلنگ', 'سوپاپ', 'سرسیلندر'] },
  { category: 'بدنه و سپر', tokens: ['سپر', 'گلگیر', 'کاپوت', 'صندوق', 'درب', 'دستگیره درب', 'جلوپنجره', 'برف پاک کن', 'تیغه', 'جاپلاک'] },
];

export interface ParsedColloquialQuery {
  raw: string;
  normalized: string;
  makeHints: string[];
  modelHints: string[];
  trimHints: string[];
  side?: 'شاگرد' | 'راننده';
  position?: 'جلو' | 'عقب';
  colorHints: string[];
  categoryHints: string[];
  partTokens: string[];
  inStockOnly: boolean;
  maxPriceRial?: number;
  summaryChips: string[];
}

/** Parse natural Persian/Colloquial part search like:
 * «آینه بغل شاگرد پژو ۴۰۵ اس‌ال‌ایکس سفید می‌خوام» */
export function parseColloquialPartQuery(raw: string): ParsedColloquialQuery {
  const normalized = normalizePersianText(raw);
  const padded = ` ${normalized} `;

  const makeHints: string[] = [];
  for (const make of KNOWN_MAKES) {
    if (normalized.includes(normalizePersianText(make))) {
      makeHints.push(make === 'ایرانخودرو' ? 'ایران خودرو' : make);
    }
  }

  const modelHints: string[] = [];
  for (const entry of KNOWN_MODELS) {
    if (entry.aliases.some((alias) => padded.includes(` ${normalizePersianText(alias)} `) || normalized.includes(normalizePersianText(alias)))) {
      if (!modelHints.includes(entry.model)) modelHints.push(entry.model);
      if (!makeHints.includes(entry.make)) makeHints.push(entry.make);
    }
  }

  const trimHints: string[] = [];
  for (const entry of KNOWN_TRIMS) {
    if (entry.aliases.some((alias) => normalized.includes(normalizePersianText(alias)))) {
      if (!trimHints.includes(entry.trim)) trimHints.push(entry.trim);
      if (!modelHints.includes(entry.modelHint)) {
        // Attach model if trim uniquely implies it (e.g. SLX -> پژو ۴۰۵)
        if (['SLX', 'GLX'].includes(entry.trim) && !modelHints.length) modelHints.push('پژو ۴۰۵');
        if (['تیپ ۵', 'تیپ ۲', 'تیپ ۶', 'صندوق‌دار (SD)'].includes(entry.trim) && !modelHints.length) modelHints.push('پژو ۲۰۶');
        if (['EF7'].includes(entry.trim) && !modelHints.length) modelHints.push('سمند');
      }
    }
  }

  let side: 'شاگرد' | 'راننده' | undefined;
  if (/(شاگرد|سمت راست|طرف شاگرد|راست\b)/.test(normalized)) side = 'شاگرد';
  else if (/(راننده|سمت چپ|طرف راننده|چپ\b)/.test(normalized)) side = 'راننده';

  let position: 'جلو' | 'عقب' | undefined;
  if (/(جلو|جلویی)/.test(normalized)) position = 'جلو';
  else if (/(عقب|عقبی)/.test(normalized)) position = 'عقب';

  const colorHints: string[] = [];
  for (const color of KNOWN_COLORS) {
    if (normalized.includes(normalizePersianText(color))) {
      colorHints.push(color);
    }
  }

  const categoryHints: string[] = [];
  for (const entry of KNOWN_PART_CATEGORIES) {
    if (entry.tokens.some((t) => normalized.includes(normalizePersianText(t)))) {
      categoryHints.push(entry.category);
    }
  }

  // Detect max price like «زیر ۵۰۰ تومن» or «تا ۲ میلیون»
  let maxPriceRial: number | undefined;
  const priceMatch = normalized.match(/(?:زیر|تا|حداکثر|کمتر از)\s*([0-9]+(?:[.,][0-9]+)?)\s*(میلیون|تومن|تومان|هزار|ریال)?/);
  if (priceMatch) {
    const num = Number(priceMatch[1].replace(',', '.'));
    const unit = priceMatch[2] ?? 'تومن';
    if (Number.isFinite(num) && num > 0) {
      if (unit === 'میلیون') maxPriceRial = Math.round(num * 1_000_000 * 10);
      else if (unit === 'هزار') maxPriceRial = Math.round(num * 1_000 * 10);
      else if (unit === 'ریال') maxPriceRial = Math.round(num);
      else maxPriceRial = Math.round(num * 10);
    }
  }

  const inStockOnly = /(موجود|فوری|آماده تحویل|موجود در انبار)/.test(normalized);

  const words = normalized
    .split(' ')
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w) && !/^\d+$/.test(w));

  // Expand tokens with synonyms for better recall
  const partTokens = new Set<string>();
  for (const w of words) {
    if (KNOWN_MAKES.some((m) => normalizePersianText(m) === w)) continue;
    if (KNOWN_MODELS.some((m) => m.aliases.some((a) => normalizePersianText(a) === w || normalizePersianText(a) === words.slice(0, 2).join(' ')))) continue;
    partTokens.add(w);
    for (const group of SYNONYM_GROUPS) {
      const normGroup = group.map(normalizePersianText);
      if (normGroup.includes(w)) {
        for (const syn of normGroup) partTokens.add(syn);
      }
    }
  }

  const summaryChips: string[] = [];
  if (modelHints.length || trimHints.length) {
    summaryChips.push(`خودرو: ${[modelHints.join(' / '), trimHints.join(' / ')].filter(Boolean).join(' ')}`);
  } else if (makeHints.length) {
    summaryChips.push(`سازنده: ${makeHints.join(' / ')}`);
  }
  if (side) summaryChips.push(`سمت: ${side}`);
  if (position) summaryChips.push(`محل نصب: ${position}`);
  if (colorHints.length) summaryChips.push(`رنگ: ${colorHints.join('، ')}`);
  if (inStockOnly) summaryChips.push('فقط موجود در انبار');
  if (maxPriceRial) summaryChips.push(`تا سقف ${Math.round(maxPriceRial / 10).toLocaleString('fa-IR')} تومان`);

  return {
    raw,
    normalized,
    makeHints: [...new Set(makeHints)],
    modelHints: [...new Set(modelHints)],
    trimHints: [...new Set(trimHints)],
    side,
    position,
    colorHints: [...new Set(colorHints)],
    categoryHints: [...new Set(categoryHints)],
    partTokens: [...partTokens],
    inStockOnly,
    maxPriceRial,
    summaryChips,
  };
}

export interface SearchableProduct {
  id: string;
  slug: string;
  name: string;
  code: string;
  partNumber?: string | null;
  description?: string | null;
  categoryName?: string | null;
  brands?: Array<{ name: string; inStock?: boolean }>;
  compatibilities?: Array<{
    makeName: string;
    modelName: string;
    trimName?: string | null;
  }>;
  minPriceRial?: number;
  inStock?: boolean;
}

export interface RankedProductMatch<T extends SearchableProduct = SearchableProduct> {
  product: T;
  score: number;
  reasons: string[];
}

/** Score and rank catalog products against a parsed colloquial query. */
export function rankProductsForColloquialQuery<T extends SearchableProduct>(
  query: ParsedColloquialQuery,
  products: T[],
): RankedProductMatch<T>[] {
  const results: RankedProductMatch<T>[] = [];

  for (const product of products) {
    let score = 0;
    const reasons: string[] = [];

    const hayName = normalizePersianText(product.name);
    const hayDesc = normalizePersianText(product.description ?? '');
    const hayCat = normalizePersianText(product.categoryName ?? '');
    const hayCode = normalizePersianText(`${product.code} ${product.partNumber ?? ''}`);
    const hayBrands = normalizePersianText((product.brands ?? []).map((b) => b.name).join(' '));
    const hayAll = `${hayName} ${hayDesc} ${hayCat} ${hayCode} ${hayBrands}`;

    // Exact code/partNumber match is very strong
    if (query.normalized && hayCode.includes(query.normalized)) {
      score += 50;
      reasons.push('تطابق دقیق کد / شماره فنی');
    }

    // Vehicle compatibility match
    const compats = product.compatibilities ?? [];
    if (query.modelHints.length > 0) {
      let matchedModel = false;
      let matchedTrim = false;
      for (const hint of query.modelHints) {
        const nh = normalizePersianText(hint);
        if (hayName.includes(nh) || hayDesc.includes(nh)) matchedModel = true;
        for (const c of compats) {
          const cm = normalizePersianText(`${c.modelName} ${c.makeName}`);
          if (cm.includes(nh) || nh.includes(normalizePersianText(c.modelName))) {
            matchedModel = true;
            break;
          }
        }
      }
      if (matchedModel) {
        score += 26;
        reasons.push(`سازگار با ${query.modelHints.join('، ')}`);
      } else if (compats.length > 0) {
        // Product explicitly lists other vehicles only -> exclude from this car's matches
        continue;
      } else if (!/(عمومی|همه خودرو|داخلی)/.test(hayAll)) {
        score -= 18;
      }

      if (query.trimHints.length > 0) {
        for (const th of query.trimHints) {
          const nt = normalizePersianText(th);
          if (
            hayName.includes(nt) ||
            compats.some((c) => c.trimName && normalizePersianText(c.trimName).includes(nt))
          ) {
            matchedTrim = true;
            break;
          }
        }
        if (matchedTrim) {
          score += 20;
          reasons.push(`تیپ ${query.trimHints.join('، ')}`);
        }
      }
    } else if (query.makeHints.length > 0 && compats.some((c) => query.makeHints.some((m) => normalizePersianText(c.makeName).includes(normalizePersianText(m))))) {
      score += 15;
      reasons.push(`سازنده ${query.makeHints.join('، ')}`);
    }

    // Side (شاگرد / راننده)
    if (query.side) {
      const sideTerm = query.side === 'شاگرد' ? /(شاگرد|راست)/ : /(راننده|چپ)/;
      if (sideTerm.test(hayAll)) {
        score += 18;
        reasons.push(`سمت ${query.side}`);
      } else if (query.side === 'شاگرد' && /(راننده|سمت چپ)/.test(hayAll) && !sideTerm.test(hayAll)) {
        score -= 14;
      } else if (query.side === 'راننده' && /(شاگرد|سمت راست)/.test(hayAll) && !sideTerm.test(hayAll)) {
        score -= 14;
      }
    }

    // Position (جلو / عقب)
    if (query.position) {
      const posTerm = query.position === 'جلو' ? /جلو/ : /عقب/;
      if (posTerm.test(hayAll)) {
        score += 12;
        reasons.push(query.position);
      }
    }

    // Color
    for (const color of query.colorHints) {
      const nc = normalizePersianText(color);
      if (hayAll.includes(nc)) {
        score += 12;
        reasons.push(`رنگ ${color}`);
      }
    }

    // Part tokens
    let matchedTokens = 0;
    for (const token of query.partTokens) {
      if (hayName.includes(token)) {
        score += 14;
        matchedTokens += 1;
      } else if (hayCat.includes(token) || hayDesc.includes(token) || hayBrands.includes(token)) {
        score += 8;
        matchedTokens += 1;
      } else if (hayCode.includes(token)) {
        score += 10;
        matchedTokens += 1;
      }
    }
    if (matchedTokens > 0 && reasons.length === 0) {
      reasons.push('تطابق نام قطعه');
    }

    // Stock & price filters / boosts
    if (product.inStock) {
      score += 8;
    }
    if (query.inStockOnly && !product.inStock) continue;
    if (query.maxPriceRial && product.minPriceRial && product.minPriceRial > query.maxPriceRial) {
      score -= 18;
    }

    if (score >= 12) {
      results.push({ product, score, reasons });
    }
  }

  return results.sort((a, b) => b.score - a.score);
}

/** Parse spoken or single-line Persian quick product entry in Admin.
 * Example:
 * «لنت ترمز جلو پژو ۲۰۶ تیپ ۵ ایساکو خرید 450 فروش 590 قفسه A1 موجودی 12»
 * or «آینه بغل شاگرد پژو ۴۰۵ اس ال ایکس کروم برند کبیر 320000 410000»
 */
export interface QuickProductCatalogRefs {
  categories: Array<{ id: string; name: string }>;
  brands: Array<{ id: string; name: string }>;
  vehicles: Array<{
    id: string;
    makeName: string;
    modelName: string;
    trims: Array<{ id: string; name: string }>;
  }>;
}

export interface QuickProductDraft {
  raw: string;
  name: string;
  categoryId?: string;
  categoryName?: string;
  brandId?: string;
  brandName?: string;
  compatibilities: Array<{ modelId: string; modelName: string; trimId?: string; trimName?: string }>;
  purchasePriceRial?: number;
  salePriceRial?: number;
  quantity?: number;
  locationCode?: string;
  partNumber?: string;
  suggestedCode: string;
  description: string;
  seoTitle: string;
  seoDescription: string;
  seoKeywords: string[];
  detectedFields: string[];
}

function parseMoneyToken(rawNum: string, unit?: string): number {
  const n = Number(rawNum.replace(/,/g, ''));
  if (!Number.isFinite(n) || n <= 0) return 0;
  if (unit === 'میلیون') return Math.round(n * 1_000_000 * 10);
  if (unit === 'هزار') return Math.round(n * 1_000 * 10);
  if (unit === 'ریال') return Math.round(n);
  // Heuristic in Iran auto-parts shops:
  // numbers < 50000 are almost always in thousand toman («خرید ۴۵۰» = ۴۵۰٬۰۰۰ تومان = ۴٬۵۰۰٬۰۰۰ ریال)
  // numbers between 50,000 and 5,000,000 are in toman
  // numbers >= 5,000,000 are already in rial
  if (n < 50_000) return Math.round(n * 1_000 * 10);
  if (n < 5_000_000) return Math.round(n * 10);
  return Math.round(n);
}

export function parseQuickProductInput(
  rawInput: string,
  refs: QuickProductCatalogRefs,
): QuickProductDraft {
  const cleaned = normalizeDigits(String(rawInput ?? '')).trim();
  const normalized = normalizePersianText(cleaned);
  const detectedFields: string[] = [];

  let remaining = cleaned;
  let purchasePriceRial: number | undefined;
  let salePriceRial: number | undefined;
  let quantity: number | undefined;
  let locationCode: string | undefined;
  let partNumber: string | undefined;

  // 1. Purchase price: «خرید ۴۵۰» / «خرید ۴۵۰ هزار» / «خرید ۴۵۰۰۰۰ تومان»
  const purchaseMatch = remaining.match(/(?:قیمت\s*)?خرید\s*[:=]?\s*([0-9]+(?:[.,][0-9]+)?)\s*(میلیون|هزار|تومان|تومن|ریال)?/i);
  if (purchaseMatch) {
    purchasePriceRial = parseMoneyToken(purchaseMatch[1], purchaseMatch[2]);
    detectedFields.push('قیمت خرید');
    remaining = remaining.replace(purchaseMatch[0], ' ');
  }

  // 2. Sale price: «فروش ۵۹۰» / «فروش ۵۹۰ تومن»
  const saleMatch = remaining.match(/(?:قیمت\s*)?فروش\s*[:=]?\s*([0-9]+(?:[.,][0-9]+)?)\s*(میلیون|هزار|تومان|تومن|ریال)?/i);
  if (saleMatch) {
    salePriceRial = parseMoneyToken(saleMatch[1], saleMatch[2]);
    detectedFields.push('قیمت فروش');
    remaining = remaining.replace(saleMatch[0], ' ');
  }

  // Fallback: two standalone numbers after brand/name when purchase/sale words weren't spoken
  if (!purchasePriceRial && !salePriceRial) {
    const standaloneMoney = remaining.match(/\s([0-9]{2,10})\s*(?:و|-|\/)\s*([0-9]{2,10})(?:\s|$)/);
    if (standaloneMoney) {
      const a = parseMoneyToken(standaloneMoney[1]);
      const b = parseMoneyToken(standaloneMoney[2]);
      purchasePriceRial = Math.min(a, b);
      salePriceRial = Math.max(a, b);
      detectedFields.push('قیمت خرید و فروش');
      remaining = remaining.replace(standaloneMoney[0], ' ');
    }
  }

  // 3. Quantity: «موجودی ۱۲» / «تعداد ۵»
  const qtyMatch = remaining.match(/(?:موجودی|تعداد|موجود)\s*[:=]?\s*([0-9]{1,6})/);
  if (qtyMatch) {
    quantity = Number(qtyMatch[1]);
    detectedFields.push('تعداد موجودی');
    remaining = remaining.replace(qtyMatch[0], ' ');
  }

  // 4. Shelf / basket location: «قفسه A1» / «سبد B2»
  const locMatch = remaining.match(/(?:قفسه|سبد|جایگاه)\s*[:=]?\s*([A-Za-z0-9\u0600-\u06ff-]{1,12})/i);
  if (locMatch) {
    locationCode = locMatch[1].trim();
    detectedFields.push('قفسه / جایگاه');
    remaining = remaining.replace(locMatch[0], ' ');
  }

  // 5. Part number / فنی: «کد 12345» / «فنی 12345» / «پارت نامبر ...»
  const partNumMatch = remaining.match(/(?:پارت\s*نامبر|شماره\s*فنی|کد\s*فنی|کد)\s*[:=]?\s*([A-Za-z0-9-]{3,30})/i);
  if (partNumMatch) {
    partNumber = partNumMatch[1].trim();
    detectedFields.push('شماره فنی');
    remaining = remaining.replace(partNumMatch[0], ' ');
  }

  // 6. Brand detection from existing brands list OR «برند ...»
  let brandId: string | undefined;
  let brandName: string | undefined;
  const explicitBrandMatch = remaining.match(/برند\s+([^\s،,]+(?:\s+[^\s،,]+)?)/);
  if (explicitBrandMatch) {
    brandName = explicitBrandMatch[1].trim();
    remaining = remaining.replace(explicitBrandMatch[0], ' ');
  }
  for (const b of refs.brands) {
    const nb = normalizePersianText(b.name);
    if (nb && normalizePersianText(remaining).includes(nb)) {
      brandId = b.id;
      brandName = b.name;
      remaining = remaining.replace(new RegExp(b.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), ' ');
      detectedFields.push(`برند (${b.name})`);
      break;
    }
  }
  if (!brandId && brandName) {
    const found = refs.brands.find((b) => normalizePersianText(b.name) === normalizePersianText(brandName!));
    if (found) {
      brandId = found.id;
      brandName = found.name;
    }
    detectedFields.push(`برند (${brandName})`);
  }

  // 7. Vehicle & trim matching against DB catalog vehicles
  const compatibilities: QuickProductDraft['compatibilities'] = [];
  const remNorm = normalizePersianText(remaining);
  for (const v of refs.vehicles) {
    const nm = normalizePersianText(v.modelName);
    if (nm && remNorm.includes(nm)) {
      let matchedTrim: { id: string; name: string } | undefined;
      for (const tr of v.trims) {
        const nt = normalizePersianText(tr.name);
        if (nt && remNorm.includes(nt)) {
          matchedTrim = tr;
          break;
        }
      }
      // Also check known aliases for trim
      if (!matchedTrim) {
        for (const kt of KNOWN_TRIMS) {
          if (normalizePersianText(kt.modelHint) === nm) {
            if (kt.aliases.some((a) => remNorm.includes(normalizePersianText(a)))) {
              const foundTrim = v.trims.find((t) => normalizePersianText(t.name) === normalizePersianText(kt.trim));
              if (foundTrim) matchedTrim = foundTrim;
            }
          }
        }
      }
      compatibilities.push({
        modelId: v.id,
        modelName: v.modelName,
        trimId: matchedTrim?.id,
        trimName: matchedTrim?.name,
      });
      detectedFields.push(`خودرو (${v.modelName}${matchedTrim ? ` ${matchedTrim.name}` : ''})`);
    }
  }

  // 8. Category detection
  let categoryId: string | undefined;
  let categoryName: string | undefined;
  let bestCatScore = 0;
  const nameNorm = normalizePersianText(remaining);
  for (const cat of refs.categories) {
    const cn = normalizePersianText(cat.name);
    if (!cn) continue;
    if (nameNorm.includes(cn)) {
      const sc = cn.length + 10;
      if (sc > bestCatScore) {
        bestCatScore = sc;
        categoryId = cat.id;
        categoryName = cat.name;
      }
      continue;
    }
    const catWords = cn.split(' ').filter((w) => w.length >= 3);
    const hits = catWords.filter((w) => nameNorm.includes(w)).length;
    if (hits > 0 && hits * 4 > bestCatScore) {
      bestCatScore = hits * 4;
      categoryId = cat.id;
      categoryName = cat.name;
    }
  }
  if (!categoryId) {
    for (const hint of KNOWN_PART_CATEGORIES) {
      if (hint.tokens.some((t) => nameNorm.includes(normalizePersianText(t)))) {
        const matchCat = refs.categories.find((c) =>
          normalizePersianText(c.name).includes(normalizePersianText(hint.category.split(' ')[0])),
        );
        if (matchCat) {
          categoryId = matchCat.id;
          categoryName = matchCat.name;
          break;
        }
      }
    }
  }
  if (categoryName) detectedFields.push(`دسته‌بندی (${categoryName})`);

  // 9. Clean product name
  const name = remaining
    .replace(/\s+/g, ' ')
    .replace(/^[-،,:؛\s]+|[-،,:؛\s]+$/g, '')
    .trim() || cleaned;

  // Suggested Latin code prefix
  let prefix = 'PRT';
  if (categoryName) {
    const map: Array<[RegExp, string]> = [
      [/لنت|ترمز/i, 'BRK'],
      [/فیلتر/i, 'FLT'],
      [/چراغ|نور/i, 'LGT'],
      [/آینه/i, 'MIR'],
      [/سپر|گلگیر/i, 'BPR'],
      [/کابین|داخلی/i, 'CAB'],
      [/موتور/i, 'ENG'],
      [/جلوبندی|کمک|تعلیق/i, 'SUS'],
    ];
    for (const [rx, code] of map) {
      if (rx.test(categoryName) || rx.test(name)) {
        prefix = code;
        break;
      }
    }
  }
  const suggestedCode = `${prefix}-${String(Date.now()).slice(-5)}`;

  const vehicleNames = compatibilities.map((c) =>
    c.trimName ? `${c.modelName} ${c.trimName}` : c.modelName,
  );
  const brandNames = brandName ? [brandName] : [];
  const seo = buildSmartProductSeo({
    name,
    categoryName,
    vehicleNames,
    brandNames,
    partNumber,
  });

  return {
    raw: cleaned,
    name,
    categoryId,
    categoryName,
    brandId,
    brandName,
    compatibilities,
    purchasePriceRial,
    salePriceRial,
    quantity,
    locationCode,
    partNumber,
    suggestedCode,
    description: seo.description,
    seoTitle: seo.seoTitle,
    seoDescription: seo.seoDescription,
    seoKeywords: seo.seoKeywords,
    detectedFields,
  };
}

/** Generate rich, natural Persian SEO metadata & product description (offline smart engine). */
export function buildSmartProductSeo(input: {
  name: string;
  categoryName?: string | null;
  vehicleNames?: string[];
  brandNames?: string[];
  partNumber?: string | null;
  storeName?: string;
  city?: string;
}) {
  const name = input.name.trim();
  const storeName = input.storeName?.trim() || 'فروشگاه آذین خودرو سلیم وند';
  const city = input.city?.trim() || 'میاندوآب (قوشاچای)';
  const vehicles = (input.vehicleNames ?? []).map((v) => v.trim()).filter(Boolean);
  const brands = (input.brandNames ?? []).map((b) => b.trim()).filter(Boolean);
  const category = input.categoryName?.trim() || 'لوازم یدکی خودرو';
  const partNumber = input.partNumber?.trim() || '';

  const vehicleStr = vehicles.slice(0, 4).join('، ');
  const brandStr = brands.slice(0, 4).join('، ');
  const pnStr = partNumber ? ` با شماره فنی ${partNumber}` : '';

  const seoTitle = [
    name,
    vehicles.length ? `مناسب ${vehicles.slice(0, 2).join(' و ')}` : '',
    brandStr ? `برند ${brands.slice(0, 2).join('، ')}` : '',
    `| ${storeName}`,
  ]
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .slice(0, 95);

  const seoDescription = `خرید و استعلام قیمت روز ${name}${vehicleStr ? ` سازگار با ${vehicleStr}` : ''}${brandStr ? ` با برند ${brandStr}` : ''}${pnStr} از ${storeName} در ${city}؛ ضمانت اصالت، موجودی به‌روز انبار و ارسال سریع به سراسر ایران.`
    .replace(/\s+/g, ' ')
    .slice(0, 280);

  const description = `${name} یکی از قطعات پرمصرف دستهٔ «${category}»${vehicleStr ? ` مناسب خودروهای ${vehicleStr}` : ' برای خودروهای داخلی'}${brandStr ? ` است که در انبار ${storeName} با برندهای ${brandStr} عرضه می‌شود` : ` است که در ${storeName} عرضه می‌شود`}${pnStr ? ` (${pnStr.trim()})` : ''}. پیش از سفارش می‌توانید از موجودی لحظه‌ای انبار، قیمت روز، اصالت کالا و ارسال به سراسر ایران (باربری و پست پیشتاز) از طریق تماس تلفنی یا پیام‌رسان‌ها استعلام بگیرید.`;

  const extraKeywords = [
    ...vehicles.flatMap((v) => [`${name} ${v}`, `خرید ${name} برای ${v}`, `قیمت ${name} ${v}`]),
    ...brands.map((b) => `${name} برند ${b}`),
    `خرید ${name} در میاندوآب`,
    `لوازم یدکی ${category}`,
    ...(partNumber ? [`شماره فنی ${partNumber}`, `کد قطعه ${partNumber}`] : []),
  ];
  const seoKeywords = buildProductKeywords(name, extraKeywords).slice(0, 18);
  const slug = createSlug(`${name} ${vehicles[0] ?? ''}`.trim());

  return { slug, seoTitle, seoDescription, seoKeywords, description };
}

export interface ProductSeoAuditInput {
  name: string;
  code: string;
  partNumber?: string | null;
  description?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  seoKeywords?: string[] | null;
  images?: Array<{ alt?: string | null }> | null;
  compatibilities?: Array<unknown> | null;
  inventoryItems?: Array<{ quantity: number }> | null;
}

export interface ProductSeoScoreResult {
  score: number; // 0..100
  grade: 'excellent' | 'good' | 'weak';
  missing: string[];
  passed: string[];
}

/** Compute a transparent 0–100 SEO score for a product based on real catalog completeness. */
export function calculateProductSeoScore(product: ProductSeoAuditInput): ProductSeoScoreResult {
  let score = 0;
  const passed: string[] = [];
  const missing: string[] = [];

  const seoTitle = (product.seoTitle ?? '').trim();
  if (seoTitle.length >= 25 && seoTitle.length <= 120) {
    score += 22;
    passed.push('عنوان سئو استاندارد');
  } else {
    missing.push('عنوان سئو (SEO Title) ناقص یا خالی');
  }

  const seoDesc = (product.seoDescription ?? '').trim();
  if (seoDesc.length >= 80 && seoDesc.length <= 310) {
    score += 24;
    passed.push('توضیحات متا استاندارد');
  } else {
    missing.push('توضیحات متا (Meta Description) ناقص یا کوتاه');
  }

  const desc = (product.description ?? '').trim();
  if (desc.length >= 60) {
    score += 18;
    passed.push('توضیحات کامل محصول');
  } else {
    missing.push('توضیحات کامل محصول');
  }

  const keywords = product.seoKeywords ?? [];
  if (keywords.length >= 3) {
    score += 12;
    passed.push('کلمات کلیدی سئو');
  } else {
    missing.push('کلمات کلیدی سئو');
  }

  const imgs = product.images ?? [];
  if (imgs.length > 0) {
    score += 10;
    if (imgs.some((i) => (i.alt ?? '').trim().length > 3)) score += 4;
    passed.push('تصویر محصول');
  } else {
    missing.push('تصویر محصول');
  }

  const compats = product.compatibilities ?? [];
  if (compats.length > 0) {
    score += 10;
    passed.push('خودروهای سازگار');
  } else {
    missing.push('انتخاب خودروهای سازگار');
  }

  if ((product.partNumber ?? '').trim().length > 0 || product.code.trim().length >= 4) {
    score += 4;
    passed.push('کد / شماره فنی');
  }

  const finalScore = Math.min(100, score);
  const grade: ProductSeoScoreResult['grade'] =
    finalScore >= 80 ? 'excellent' : finalScore >= 50 ? 'good' : 'weak';

  return { score: finalScore, grade, missing, passed };
}

/** Weighted Average Cost (WAC) helper for purchase invoice entry:
 * New Unit Cost = (oldQty * oldCost + addedQty * newCost) / (oldQty + addedQty). */
export function calculateWeightedAverageCost(
  oldQty: number,
  oldPurchasePrice: number | bigint,
  addedQty: number,
  newUnitPrice: number | bigint,
): { weightedAverageCost: bigint; oldQty: number; addedQty: number; newQty: number } {
  const safeOldQty = Math.max(0, Math.floor(oldQty));
  const safeAddedQty = Math.max(0, Math.floor(addedQty));
  const oldCost = typeof oldPurchasePrice === 'bigint' ? oldPurchasePrice : BigInt(Math.max(0, Math.round(oldPurchasePrice)));
  const newCost = typeof newUnitPrice === 'bigint' ? newUnitPrice : BigInt(Math.max(0, Math.round(newUnitPrice)));
  const newQty = safeOldQty + safeAddedQty;
  if (safeAddedQty === 0) {
    return { weightedAverageCost: oldCost, oldQty: safeOldQty, addedQty: safeAddedQty, newQty: safeOldQty };
  }
  if (safeOldQty === 0) {
    return { weightedAverageCost: newCost, oldQty: 0, addedQty: safeAddedQty, newQty: safeAddedQty };
  }
  const totalValue = BigInt(safeOldQty) * oldCost + BigInt(safeAddedQty) * newCost;
  const weightedAverageCost = (totalValue + BigInt(Math.floor(newQty / 2))) / BigInt(newQty);
  return { weightedAverageCost, oldQty: safeOldQty, addedQty: safeAddedQty, newQty };
}

/** Compute flash-sale effective price & discount percentage for an inventory/product price. */
export function applyFlashSaleDiscount(
  originalPriceRial: bigint | number,
  discountPercent: number,
  specialPriceRial?: bigint | number | null,
): { originalPriceRial: bigint; finalPriceRial: bigint; discountPercent: number } {
  const orig = typeof originalPriceRial === 'bigint' ? originalPriceRial : BigInt(Math.max(0, Math.round(originalPriceRial)));
  if (orig <= 0n) return { originalPriceRial: 0n, finalPriceRial: 0n, discountPercent: 0 };
  if (specialPriceRial != null && Number(specialPriceRial) > 0) {
    const spec = typeof specialPriceRial === 'bigint' ? specialPriceRial : BigInt(Math.max(0, Math.round(specialPriceRial)));
    if (spec < orig) {
      const pct = Math.round(Number(((orig - spec) * 100n) / orig));
      return { originalPriceRial: orig, finalPriceRial: spec, discountPercent: Math.max(1, Math.min(99, pct)) };
    }
  }
  const clampedPct = Math.max(0, Math.min(95, Math.round(discountPercent)));
  if (clampedPct === 0) return { originalPriceRial: orig, finalPriceRial: orig, discountPercent: 0 };
  const discounted = orig - (orig * BigInt(clampedPct)) / 100n;
  return { originalPriceRial: orig, finalPriceRial: discounted, discountPercent: clampedPct };
}
