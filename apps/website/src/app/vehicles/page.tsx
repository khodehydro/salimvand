import { UiIcon } from '../UiIcon';
import type { Metadata } from 'next';
import {
  buildVehicleExplorerFaqs,
  categoryHref,
  formatPersianNumber,
  vehicleTrimHref,
} from '@salimvand/shared';
import { PublicSubHeader, PublicFooter } from '../PublicSubHeader';
import { VehicleDirectory } from '../VehicleDirectory';
import { VehicleSmartExplorer } from '../VehicleSmartExplorer';
import { getStoreInfo, telHref } from '../store-info';
import { getStoreFilters, buildVehicleGroups } from '../seo-helpers';
import { getVehicleExplorerData } from '../vehicle-explorer-data';
import { trackVisit } from '../analytics';

export async function generateMetadata(): Promise<Metadata> {
  const info = await getStoreInfo();
  const title = 'لوازم یدکی هر خودروهای ایرانی (انتخاب هوشمند ایران خودرو و سایپا)';
  const description = `صفحهٔ اختصاصی لوازم یدکی هر خودروهای ایرانی شامل ایران خودرو و سایپا (مثل همهٔ قطعات پژو ۲۰۶ تیپ ۵، پژو ۴۰۵، پژو پارس، سمند، دنا، پراید، تیبا و ساینا) همراه با انتخابگر هوشمند سازنده، مدل، تیپ و سال ساخت در ${info.name} میاندوآب (قوشاچای) با ارسال به سراسر ایران.`;
  return {
    title,
    description,
    keywords: [
      'لوازم یدکی هر خودرو',
      'لوازم یدکی خودروهای ایرانی',
      'همه قطعات پژو 206 تیپ 5',
      'لوازم یدکی پراید',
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

export default async function VehiclesIndexPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  trackVisit('/vehicles');
  const sp = (await searchParams) ?? {};
  const [info, filters] = await Promise.all([getStoreInfo(), getStoreFilters()]);
  const explorerData = await getVehicleExplorerData(
    {
      make: sp.make,
      model: sp.model,
      trim: sp.trim,
      year: sp.year,
      q: sp.q,
      categorySlug: sp.categorySlug,
      brandId: sp.brandId,
      inStock: sp.inStock === 'true',
      page: sp.page ? Number(sp.page) : 1,
      pageSize: 24,
      popularLimit: 8,
    },
    { filters },
  );

  const siteUrl = (process.env.PUBLIC_SITE_URL ?? 'https://salimvand.ir').replace(/\/+$/, '');
  const city = info.address.split('،')[0]?.trim() || 'میاندوآب';
  const groups = buildVehicleGroups(filters.vehicles);
  const allModels = groups.flatMap((g) => g.models);
  const faqs = buildVehicleExplorerFaqs({
    vehicleLabel: 'خودروهای ایرانی (ایران خودرو و سایپا)',
    storeName: info.name,
    city,
  });

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        '@id': `${siteUrl}/vehicles#webpage`,
        name: 'لوازم یدکی هر خودرو و قطعات خودروهای ایرانی',
        description: `فهرست کامل و انتخابگر هوشمند لوازم یدکی، قطعات پرمصرف و لوازم داخلی خودروهای ایران خودرو و سایپا در ${info.name}`,
        url: `${siteUrl}/vehicles`,
        isPartOf: { '@type': 'WebSite', name: info.name, url: siteUrl },
        about: [
          { '@type': 'Thing', name: 'لوازم یدکی هر خودرو' },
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
        '@type': 'FAQPage',
        mainEntity: faqs.map((faq) => ({
          '@type': 'Question',
          name: faq.question,
          acceptedAnswer: {
            '@type': 'Answer',
            text: faq.answer,
          },
        })),
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'خانه', item: siteUrl },
          {
            '@type': 'ListItem',
            position: 2,
            name: 'لوازم یدکی هر خودرو',
            item: `${siteUrl}/vehicles`,
          },
        ],
      },
    ],
  };

  const contact = { tel: telHref(info), telegram: info.telegram, bale: info.bale };

  return (
    <main className="shell">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <PublicSubHeader context="لوازم یدکی هر خودرو" />
      <article className="product-page vehicles-hub-page">
        <nav className="breadcrumb" aria-label="مسیر صفحه">
          <a href="/">خانه</a>
          <span className="breadcrumb-sep" aria-hidden="true"><UiIcon name="chevron-left" size={13} /></span>
          <span>لوازم یدکی هر خودرو</span>
        </nav>

        <header className="seo-page-hero">
          <p className="eyebrow">صفحهٔ اختصاصی لوازم یدکی هر خودرو · میاندوآب (قوشاچای)</p>
          <h1>لوازم یدکی هر خودرو و قطعات خودروهای ایرانی (ایران خودرو و سایپا)</h1>
          <p className="seo-page-lead">
            خودروی خود را با <strong>انتخابگر هوشمند زیر</strong> بر اساس سازنده، مدل، تیپ و سال
            ساخت انتخاب کنید (مانند همهٔ قطعات <strong>پژو ۲۰۶ تیپ ۵</strong>،{' '}
            <strong>پراید</strong>، <strong>پژو ۴۰۵</strong>، <strong>پژو پارس</strong>،{' '}
            <strong>سمند</strong>، <strong>دنا</strong>، <strong>تیبا</strong> و{' '}
            <strong>ساینا</strong>) تا هم قطعات موجود و هم بخش{' '}
            <strong>قطعات پرمصرف و پرفروش همان خودرو</strong> را یکجا ببینید. فروشگاه آذین خودرو سلیم
            وند در میاندوآب (قوشاچای) تأمین‌کنندهٔ تخصصی لوازم داخلی کابین و قطعات یدکی با ارسال
            به سراسر ایران است.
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

        <VehicleSmartExplorer
          initialData={explorerData}
          contact={contact}
          mode="hub"
          storeName={info.name}
        />

        <VehicleDirectory
          vehicles={filters.vehicles}
          categories={filters.categories}
          heading="فهرست کامل صفحات لوازم یدکی خودروهای ایرانی"
          headingLevel="h2"
          showHubLink={false}
        />

        <section className="make-group-card" style={{ marginTop: 20 }}>
          <h2 className="make-group-title">دسترسی مستقیم به تیپ‌های پرتقاضا</h2>
          <div className="vehicle-pill-list">
            {[
              { make: 'ایران خودرو', model: 'پژو ۲۰۶', trim: 'تیپ ۵', label: 'همهٔ قطعات پژو ۲۰۶ تیپ ۵' },
              { make: 'ایران خودرو', model: 'پژو ۲۰۶', trim: 'تیپ ۲', label: 'لوازم یدکی پژو ۲۰۶ تیپ ۲' },
              { make: 'ایران خودرو', model: 'پژو ۲۰۶', trim: 'تیپ ۶', label: 'لوازم یدکی پژو ۲۰۶ تیپ ۶' },
              { make: 'ایران خودرو', model: 'پژو ۲۰۶', trim: 'صندوق‌دار (SD)', label: 'قطعات پژو ۲۰۶ صندوق‌دار' },
              { make: 'ایران خودرو', model: 'پژو ۴۰۵', trim: 'SLX', label: 'لوازم یدکی پژو ۴۰۵ SLX' },
              { make: 'ایران خودرو', model: 'پژو پارس', trim: 'سال (XU7)', label: 'قطعات پژو پارس سال' },
              { make: 'ایران خودرو', model: 'سمند', trim: 'EF7', label: 'لوازم یدکی سمند EF7' },
              { make: 'ایران خودرو', model: 'دنا', trim: 'دنا پلاس', label: 'قطعات دنا پلاس' },
              { make: 'سایپا', model: 'پراید', trim: '۱۱۱ هاچ‌بک', label: 'لوازم یدکی پراید ۱۱۱' },
              { make: 'سایپا', model: 'تیبا', trim: 'تیبا ۲', label: 'لوازم یدکی تیبا ۲' },
              { make: 'سایپا', model: 'ساینا', trim: 'ساینا S', label: 'قطعات ساینا S' },
            ].map((item) => (
              <a
                key={`${item.model}-${item.trim}`}
                href={vehicleTrimHref(item.make, item.model, item.trim)}
                className="vehicle-pill"
              >
                {item.label}
              </a>
            ))}
            <a href={`/vehicle/${encodeURIComponent('پراید')}`} className="vehicle-pill">
              <UiIcon name="arrow-left" size={14} /> همهٔ قطعات پراید
            </a>
          </div>
        </section>

        <section className="local-faq-section">
          <h2>سؤالات متداول انتخاب لوازم یدکی هر خودرو</h2>
          <div className="local-faq-grid">
            {faqs.map((faq) => (
              <div key={faq.question} className="local-faq-card">
                <h3>{faq.question}</h3>
                <p>{faq.answer}</p>
              </div>
            ))}
          </div>
        </section>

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
              <UiIcon name="arrow-left" size={15} /> مشاهدهٔ همهٔ قطعات موجود
            </a>
            <a href="/location/miandoab" className="button button-outline">
              <UiIcon name="map-pin" size={15} /> آدرس و اطلاعات فروشگاه میاندوآب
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
