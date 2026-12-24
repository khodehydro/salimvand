import type { Metadata } from 'next';
import { categoryHref, formatPersianNumber } from '@salimvand/shared';
import { PublicSubHeader, PublicFooter } from '../PublicSubHeader';
import { VehicleDirectory } from '../VehicleDirectory';
import { getStoreInfo, telHref } from '../store-info';
import { getStoreFilters, buildVehicleGroups } from '../seo-helpers';
import { trackVisit } from '../analytics';

export async function generateMetadata(): Promise<Metadata> {
  const info = await getStoreInfo();
  const title = 'لوازم یدکی و قطعات خودروهای ایرانی (ایران خودرو و سایپا)';
  const description = `کامل‌ترین راهنمای آنلاین لوازم یدکی، قطعات و لوازم داخل کابین انواع خودروهای ایرانی شامل پژو ۲۰۶، پژو ۴۰۵، پژو پارس، سمند، دنا، تارا، رانا، پراید، تیبا و ساینا در ${info.name} میاندوآب (قوشاچای) با ارسال به سراسر ایران.`;
  return {
    title,
    description,
    keywords: [
      'لوازم یدکی خودروهای ایرانی',
      'قطعات ایران خودرو',
      'قطعات سایپا',
      'لوازم داخلی خودرو',
      'لوازم داخل کابین خودرو',
      'قطعات پژو 206',
      'قطعات پژو 405',
      'قطعات پراید',
      'قطعات سمند',
      'قطعات دنا',
      'قطعات تیبا',
      'قطعات ساینا',
      'لوازم یدکی خودرو میاندوآب',
      'لوازم یدکی خودرو قوشاچای',
      info.name,
    ],
    alternates: { canonical: '/vehicles' },
    openGraph: {
      type: 'website',
      title: `${title} | ${info.name}`,
      description,
      url: '/vehicles',
    },
    twitter: {
      card: 'summary_large_image',
      title: `${title} | ${info.name}`,
      description,
    },
  };
}

export default async function VehiclesIndexPage() {
  trackVisit('/vehicles');
  const [info, filters] = await Promise.all([getStoreInfo(), getStoreFilters()]);
  const siteUrl = (process.env.PUBLIC_SITE_URL ?? 'https://salimvand.ir').replace(/\/+$/, '');
  const groups = buildVehicleGroups(filters.vehicles);
  const allModels = groups.flatMap((g) => g.models);

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        '@id': `${siteUrl}/vehicles#webpage`,
        name: 'لوازم یدکی و قطعات خودروهای ایرانی',
        description: `فهرست کامل قطعات و لوازم داخلی خودروهای ایران خودرو و سایپا در ${info.name}`,
        url: `${siteUrl}/vehicles`,
        isPartOf: { '@type': 'WebSite', name: info.name, url: siteUrl },
        about: [
          { '@type': 'Thing', name: 'لوازم یدکی خودروهای ایرانی' },
          { '@type': 'Organization', name: 'ایران خودرو' },
          { '@type': 'Organization', name: 'سایپا' },
        ],
      },
      {
        '@type': 'ItemList',
        name: 'خودروهای تحت پوشش فروشگاه سلیم وند',
        numberOfItems: allModels.length,
        itemListElement: allModels.map((model, index) => ({
          '@type': 'ListItem',
          position: index + 1,
          name: `لوازم یدکی ${model.name} (${model.makeName})`,
          url: `${siteUrl}${model.href}`,
        })),
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'خانه', item: siteUrl },
          {
            '@type': 'ListItem',
            position: 2,
            name: 'خودروهای ایرانی',
            item: `${siteUrl}/vehicles`,
          },
        ],
      },
    ],
  };

  return (
    <main className="shell">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <PublicSubHeader context="خودروهای ایرانی و قطعات" />
      <article className="product-page vehicles-hub-page">
        <nav className="breadcrumb" aria-label="مسیر صفحه">
          <a href="/">خانه</a>
          <span>←</span>
          <span>خودروهای ایرانی</span>
        </nav>

        <header className="seo-page-hero">
          <p className="eyebrow">کاتالوگ تخصصی خودروهای داخلی · میاندوآب (قوشاچای)</p>
          <h1>لوازم یدکی و قطعات خودروهای ایرانی (ایران خودرو و سایپا)</h1>
          <p className="seo-page-lead">
            فروشگاه آذین خودرو سلیم وند در میاندوآب (قوشاچای) تأمین‌کنندهٔ تخصصی لوازم داخلی کابین، قطعات بدنه و لوازم
            یدکی انواع خودروهای ایرانی از جمله محصولات <strong>ایران خودرو</strong> (پژو ۲۰۶، پژو
            ۴۰۵، پژو پارس، پژو ۲۰۷، سمند، دنا، تارا، رانا، پیکان) و <strong>سایپا</strong> (پراید
            ۱۱۱، ۱۳۱، ۱۳۲، ۱۴۱، صبا، تیبا، ساینا و نیسان وانت) است. خودروی خود را از فهرست زیر
            انتخاب کنید تا قطعات سازگار، برندهای موجود و راهنمای استعلام قیمت را ببینید.
          </p>
          <div className="seo-hub-stats">
            <span className="category-stat-badge">
              <strong>{formatPersianNumber(allModels.length)}</strong> مدل خودروی ایرانی
            </span>
            <span className="category-stat-badge">
              <strong>{formatPersianNumber(filters.categories.length)}</strong> دسته‌بندی قطعات
            </span>
            <a className="button button-primary" href={telHref(info)}>
              استعلام سریع تلفنی
            </a>
          </div>
        </header>

        <VehicleDirectory
          vehicles={filters.vehicles}
          categories={filters.categories}
          heading="انتخاب خودرو و دسته‌بندی قطعات"
          headingLevel="h2"
          showHubLink={false}
        />

        <section className="seo-about-section">
          <h2>چرا قطعات خودروهای ایرانی را از فروشگاه سلیم وند استعلام بگیرید؟</h2>
          <p>
            تمرکز اصلی فروشگاه سلیم وند بر تأمین قطعات داخل کابین و لوازم یدکی پرمصرف خودروهای داخلی
            با برندهای معتبر و شرکتی است. شما می‌توانید پیش از خرید، تصویر واقعی قطعه، خودروهای
            سازگار و وضعیت موجودی انبار را بررسی کنید و برای اطلاع از قیمت روز و ارسال به سراسر
            ایران (باربری و پست پیشتاز) از طریق تلفن، پیامک، بله یا تلگرام با فروشگاه در ارتباط
            باشید.
          </p>
          <div className="seo-inline-links">
            <a href="/#catalog" className="button button-outline">
              مشاهدهٔ همهٔ قطعات موجود ←
            </a>
            <a href="/location/miandoab" className="button button-outline">
              آدرس و اطلاعات فروشگاه میاندوآب ←
            </a>
            {filters.categories.slice(0, 4).map((category) => (
              <a key={category.id} href={categoryHref(category.slug)} className="category-pill">
                {category.name}
              </a>
            ))}
          </div>
        </section>
      </article>
      <PublicFooter />
    </main>
  );
}
