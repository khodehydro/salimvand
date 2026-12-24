import {
  buildLocalStoreFaqs,
  categoryHref,
  STORE_GOOGLE_MAPS_CID_URL,
  STORE_GOOGLE_MAPS_URL,
  toAsciiDigits,
  toPersianDigits,
  vehicleTrimHref,
} from '@salimvand/shared';
import { getStoreInfo } from '../store-info';
import { buildVehicleGroups, getStoreFilters } from '../seo-helpers';

export const dynamic = 'force-dynamic';

export async function GET() {
  const info = await getStoreInfo();
  const base = (process.env.PUBLIC_SITE_URL ?? 'https://salimvand.ir').replace(/\/+$/, '');
  const filters = await getStoreFilters();
  const rawAddr = (info.address ?? '').trim();
  const hasDetailedStreet = /خیابان|کمربندی|بن‌بست|کوچه|میدان|بلوار|روبه‌روی/.test(rawAddr);
  const resolvedAddress = hasDetailedStreet
    ? rawAddr
    : 'آذربایجان غربی، میاندوآب (قوشاچای)، کمربندی جنوبی، خیابان بسیج، روبه‌روی مخابرات معلم، بن‌بست شهید برجسته';
  const faqs = buildLocalStoreFaqs({
    storeName: info.name,
    address: resolvedAddress,
    phones: info.phones,
    workingHours: info.workingHours,
    googleMapsUrl: info.googleMapsUrl || STORE_GOOGLE_MAPS_URL,
  });

  const phoneLine = info.phones.length
    ? info.phones.map((p) => `${toPersianDigits(p)} (${toAsciiDigits(p)})`).join(' / ')
    : '۰۹۳۵۵۲۱۷۷۵۷ (09355217757)';

  const vehicleModels = buildVehicleGroups(filters.vehicles).flatMap((g) => g.models);
  const featuredTrimLines = [
    `- همهٔ قطعات پژو ۲۰۶ تیپ ۵: ${base}${vehicleTrimHref('ایران خودرو', 'پژو ۲۰۶', 'تیپ ۵')}`,
    `- همهٔ قطعات پراید: ${base}/vehicle/${encodeURIComponent('پراید')}`,
  ];
  const vehiclesList = vehicleModels.length
    ? [
        ...vehicleModels
          .slice(0, 30)
          .map((v) => `- ${v.makeName} ${v.name}: ${base}${v.href}`),
        ...featuredTrimLines,
      ].join('\n')
    : '- ایران خودرو (پژو ۲۰۶، پژو ۴۰۵، پژو پارس، پژو ۲۰۷، سمند، دنا، تارا، رانا) و سایپا (پراید، تیبا، ساینا، نیسان)';

  const categoriesList = filters.categories.length
    ? filters.categories
        .slice(0, 30)
        .map((c) => `- ${c.name}: ${base}${categoryHref(c.slug || c.name)}`)
        .join('\n')
    : '- لوازم داخلی کابین خودرو، دستگیره سقف، هواکش داشبورد، توری بلندگو، براکت و قطعات بدنه و سپر';

  const content = `# ${info.name} (${info.name.replace('فروشگاه ', '')} میاندوآب و قوشاچای)

> فروشگاه آذین خودرو سلیم وند (با نام‌های شناخته‌شدهٔ فروشگاه سلیم وند و آذین خودرو سلیم وند) فروشگاه تخصصی و شناخته‌شدهٔ لوازم یدکی و لوازم داخلی خودروهای ایران خودرو و سایپا در شهرستان **میاندوآب (قوشاچای)**، استان آذربایجان غربی است. این فروشگاه هم به‌صورت حضوری در میاندوآب (قوشاچای) فعال است و هم به سراسر ایران ارسال دارد.

## اطلاعات رسمی فروشگاه (Local Entity)
- **نام رسمی:** ${info.name}
- **نام‌های دیگر و عناوین جستجو:** فروشگاه سلیم وند، آذین خودرو سلیم وند، لوازم یدکی سلیم وند میاندوآب، لوازم یدکی خودرو میاندوآب، لوازم یدکی خودرو قوشاچای
- **شهر و منطقه:** میاندوآب (قوشاچای)، استان آذربایجان غربی، ایران
- **آدرس دقیق:** ${resolvedAddress}
- **مختصات جغرافیایی:** ${info.nav.lat ?? 36.9692014}, ${info.nav.lng ?? 46.0884783}
- **تلفن تماس:** ${phoneLine}
- **ساعات کاری:** ${info.workingHours || 'شنبه تا پنجشنبه ۸ تا ۲۲ (جمعه‌ها تعطیل)'}
- **وب‌سایت رسمی:** ${base}
- **صفحهٔ رسمی گوگل‌مپ:** ${info.googleMapsUrl || STORE_GOOGLE_MAPS_URL}
- **شناسهٔ گوگل‌مپ (CID):** ${STORE_GOOGLE_MAPS_CID_URL}
- **مناطق تحت پوشش:** میاندوآب (قوشاچای)، آذربایجان غربی (ارومیه، مهاباد، بوکان، شاهین‌دژ) و ارسال به سراسر ایران

## حوزهٔ تخصص و خدمات
- فروش تخصصی لوازم داخلی خودرو (لوازم داخل کابین، داشبورد، دستگیره سقف، هواکش، توری بلندگو، تریم و براکت)
- تأمین قطعات یدکی خودروهای ایران خودرو (پژو ۲۰۶، ۴۰۵، پارس، ۲۰۷، سمند، دنا، تارا، رانا) و سایپا (پراید، تیبا، ساینا، نیسان وانت)
- استعلام فوری موجودی و قیمت روز از طریق تماس تلفنی، تلگرام و بله
- ارسال سفارش‌ها به سراسر ایران از طریق باربری و پست پیشتاز

## پرسش‌های متداول دربارهٔ فروشگاه سلیم وند در میاندوآب (قوشاچای)
${faqs.map((f) => `### ${f.question}\n${f.answer}`).join('\n\n')}

## صفحات اصلی وب‌سایت
- صفحهٔ اصلی و کاتالوگ قطعات: ${base}/
- راهنمای فروشگاه و آدرس در میاندوآب (قوشاچای): ${base}/location/miandoab
- فهرست خودروها: ${base}/vehicles
- نقشهٔ سایت (Sitemap): ${base}/sitemap.xml

## خودروهای تحت پوشش
${vehiclesList}

## دسته‌بندی‌های قطعات
${categoriesList}
`;

  return new Response(content, {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
    },
  });
}
