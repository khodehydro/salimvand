import { PublicSubHeader, PublicFooter } from '../../PublicSubHeader';
import { VehicleDirectory } from '../../VehicleDirectory';
import { fullMapUrl, getStoreInfo, primaryPhone, telHref } from '../../store-info';
import { buildVehicleGroups, getStoreFilters } from '../../seo-helpers';
import type { Metadata } from 'next';
import {
  buildLocalStoreFaqs,
  buildMerchantReturnPolicyJsonLd,
  buildOrganizationShippingServiceJsonLd,
  formatPersianNumber,
  serializeJsonLd,
  STORE_GOOGLE_MAPS_CID_URL,
  STORE_GOOGLE_MAPS_URL,
  toAbsoluteUrl,
  toPersianDigits,
} from '@salimvand/shared';
import { trackVisit } from '../../analytics';
import { UiIcon } from '../../UiIcon';

export async function generateMetadata(): Promise<Metadata> {
  const info = await getStoreInfo();
  const title = `فروشگاه لوازم یدکی و لوازم داخلی خودرو در میاندوآب (قوشاچای)`;
  const description = `فروشگاه آذین خودرو سلیم وند، فروشگاه تخصصی و شناخته‌شدهٔ لوازم یدکی و لوازم داخل کابین خودروهای ایران خودرو و سایپا در میاندوآب (قوشاچای)، آذربایجان غربی؛ آدرس دقیق، تلفن، گوگل‌مپ و ارسال به سراسر ایران.`;
  return {
    title,
    description,
    keywords: [
      'لوازم یدکی خودرو میاندوآب',
      'لوازم یدکی خودرو قوشاچای',
      'بهترین لوازم یدکی خودرو در میاندوآب',
      'بهترین لوازم یدکی خودرو در قوشاچای',
      'فروشگاه لوازم خودرو در میاندوآب',
      'فروشگاه لوازم خودرو در قوشاچای',
      'لوازم داخلی خودرو میاندوآب',
      'لوازم داخلی خودرو قوشاچای',
      'قطعات خودرو میاندوآب',
      'قطعات خودرو قوشاچای',
      'لوازم یدکی خودرو آذربایجان غربی',
      'لوازم یدکی خودرو ارومیه',
      'آذین خودرو سلیم وند',
      'فروشگاه سلیم وند میاندوآب',
      info.name,
    ],
    alternates: { canonical: '/location/miandoab' },
    openGraph: {
      type: 'website',
      locale: 'fa_IR',
      siteName: info.name,
      title: `${title} | ${info.name}`,
      description,
      url: '/location/miandoab',
    },
  };
}

export default async function MiandoabPage() {
  trackVisit('/location/miandoab');
  const [info, filters] = await Promise.all([getStoreInfo(), getStoreFilters()]);
  const siteUrl = (process.env.PUBLIC_SITE_URL ?? 'https://salimvand.ir').replace(/\/+$/, '');
  const phoneDigits = info.phones.map((phone) => phone.replace(/[^0-9+]/g, '')).filter(Boolean);
  const logoUrl = toAbsoluteUrl(siteUrl, info.logoUrl);
  const googleMapsUrl = info.googleMapsUrl || STORE_GOOGLE_MAPS_URL;
  const rawAddr = (info.address ?? '').trim();
  const hasDetailedStreet = /خیابان|کمربندی|بن‌بست|کوچه|میدان|بلوار|روبه‌روی/.test(rawAddr);
  const addressText = hasDetailedStreet
    ? rawAddr
    : 'آذربایجان غربی، میاندوآب (قوشاچای)، کمربندی جنوبی، خیابان بسیج، روبه‌روی مخابرات معلم، بن‌بست شهید برجسته';

  const socialSameAs = [info.telegram, info.bale, info.instagram].filter((link) => {
    if (!link) return false;
    try {
      const url = new URL(link);
      return Boolean(url.pathname.replace(/\/+$/, ''));
    } catch {
      return false;
    }
  });

  const sameAs = Array.from(
    new Set([
      STORE_GOOGLE_MAPS_CID_URL,
      ...(googleMapsUrl !== STORE_GOOGLE_MAPS_CID_URL ? [googleMapsUrl] : []),
      ...socialSameAs,
    ]),
  );

  const alternateNames = Array.from(
    new Set([
      'فروشگاه آذین خودرو سلیم وند',
      'فروشگاه سلیم وند',
      'آذین خودرو سلیم وند',
      'لوازم یدکی سلیم وند میاندوآب (قوشاچای)',
    ]),
  );

  const faqs = buildLocalStoreFaqs({
    storeName: info.name,
    address: addressText,
    phones: info.phones,
    workingHours: info.workingHours,
    googleMapsUrl,
  });

  const vehicleGroups = buildVehicleGroups(filters.vehicles);
  const hasShippingService = buildOrganizationShippingServiceJsonLd(
    info.merchantPolicies.shipping,
    info.shippingMethods,
  );
  const hasMerchantReturnPolicy = buildMerchantReturnPolicyJsonLd(
    info.merchantPolicies.returns,
    `${siteUrl}/policies`,
  );
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'AutoPartsStore',
        '@id': `${siteUrl}/#store`,
        name: info.name,
        alternateName: alternateNames,
        description: `فروشگاه تخصصی لوازم یدکی و لوازم داخلی خودروهای ایران خودرو و سایپا در میاندوآب (قوشاچای)، آذربایجان غربی با امکان خرید حضوری و ارسال به سراسر ایران.`,
        url: `${siteUrl}/location/miandoab`,
        hasMap: STORE_GOOGLE_MAPS_CID_URL,
        image: logoUrl || undefined,
        logo: logoUrl ? { '@type': 'ImageObject', url: logoUrl } : undefined,
        telephone: phoneDigits[0] || undefined,
        currenciesAccepted: 'IRR',
        address: {
          '@type': 'PostalAddress',
          streetAddress: addressText,
          addressLocality: 'میاندوآب',
          addressRegion: 'آذربایجان غربی',
          addressCountry: 'IR',
        },
        geo:
          info.nav.lat != null && info.nav.lng != null
            ? { '@type': 'GeoCoordinates', latitude: info.nav.lat, longitude: info.nav.lng }
            : undefined,
        openingHoursSpecification:
          info.open && info.close
            ? {
                '@type': 'OpeningHoursSpecification',
                dayOfWeek: ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'],
                opens: info.open,
                closes: info.close,
              }
            : undefined,
        sameAs,
        areaServed: [
          { '@type': 'City', name: 'میاندوآب', alternateName: 'قوشاچای' },
          { '@type': 'AdministrativeArea', name: 'آذربایجان غربی' },
          { '@type': 'City', name: 'ارومیه' },
          { '@type': 'City', name: 'مهاباد' },
          { '@type': 'City', name: 'بوکان' },
          { '@type': 'City', name: 'شاهین‌دژ' },
          { '@type': 'Country', name: 'ایران' },
        ],
        priceRange: '$$',
        ...(hasShippingService ? { hasShippingService } : {}),
        ...(hasMerchantReturnPolicy ? { hasMerchantReturnPolicy } : {}),
      },
      {
        '@type': 'FAQPage',
        '@id': `${siteUrl}/location/miandoab/#faq`,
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
            name: 'لوازم یدکی خودرو در میاندوآب (قوشاچای)',
            item: `${siteUrl}/location/miandoab`,
          },
        ],
      },
    ],
  };

  return (
    <main className="shell">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />
      <PublicSubHeader context="آذین خودرو · میاندوآب (قوشاچای)" />
      <article className="product-page">
        <nav className="breadcrumb" aria-label="مسیر صفحه">
          <a href="/">خانه</a>
          <span className="breadcrumb-sep" aria-hidden="true"><UiIcon name="chevron-left" size={13} /></span>
          <span>فروشگاه لوازم یدکی میاندوآب (قوشاچای)</span>
        </nav>
        <header className="seo-page-hero">
          <p className="eyebrow">آذین خودرو سلیم وند · میاندوآب (قوشاچای) · آذربایجان غربی</p>
          <h1>فروشگاه لوازم یدکی و لوازم داخلی خودرو در میاندوآب (قوشاچای)</h1>
          <p className="seo-page-lead">
            <strong>فروشگاه آذین خودرو سلیم وند</strong> در شهرستان{' '}
            <strong>میاندوآب (قوشاچای)</strong>، استان آذربایجان غربی، از فروشگاه‌های تخصصی و
            شناخته‌شدهٔ لوازم داخل کابین و قطعات یدکی خودروهای داخلی از جمله محصولات ایران خودرو و
            سایپا است. اهالی میاندوآب و قوشاچای می‌توانند برای خرید حضوری به آدرس فروشگاه مراجعه
            کنند و همچنین امکان استعلام قیمت روز و ارسال سریع قطعات به ارومیه، مهاباد، بوکان،
            شاهین‌دژ و سراسر ایران از طریق باربری و پست پیشتاز فراهم است.
          </p>
          <div className="seo-inline-links">
            <a className="button button-primary" href={telHref(info)}>
              <UiIcon name="phone" size={15} /> تماس مستقیم{' '}
              {primaryPhone(info) ? `(${formatPersianNumber(primaryPhone(info))})` : ''}
            </a>
            <a
              className="button button-maps"
              href={googleMapsUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <UiIcon name="map-pin" size={15} /> مشاهده در گوگل‌مپ و مسیریابی
            </a>
            <a className="button button-outline" href="/vehicles">
              <UiIcon name="arrow-left" size={15} /> فهرست خودروهای ایرانی
            </a>
          </div>
        </header>

        <div className="location-info-grid">
          <div className="make-group-card">
            <h2 className="make-group-title">
              خدمات فروشگاه لوازم یدکی سلیم وند (میاندوآب و قوشاچای)
            </h2>
            <ul className="seo-feature-list">
              <li>
                فروش تخصصی انواع لوازم داخلی و داخل کابین خودرو (دستگیره سقف، هواکش داشبورد، توری
                بلندگو، براکت سپر و...)
              </li>
              <li>
                تأمین قطعات خودروهای ایران خودرو (پژو ۲۰۶، ۴۰۵، پارس، ۲۰۷، سمند، دنا، تارا، رانا،
                پیکان)
              </li>
              <li>
                تأمین قطعات خودروهای سایپا (پراید ۱۱۱، ۱۳۱، ۱۳۲، ۱۴۱، صبا، تیبا، ساینا، نیسان وانت)
              </li>
              <li>برندهای معتبر و شرکتی با امکان استعلام موجودی لحظه‌ای انبار</li>
              <li>ارسال به میاندوآب (قوشاچای)، شهرهای آذربایجان غربی و سراسر ایران</li>
            </ul>
          </div>
          <div className="make-group-card">
            <h2 className="make-group-title">آدرس، گوگل‌مپ، ساعت کاری و تماس</h2>
            <ul className="seo-feature-list">
              <li>
                <strong>نام فروشگاه:</strong> {info.name}
              </li>
              <li>
                <strong>شهر:</strong> میاندوآب (قوشاچای)، استان آذربایجان غربی
              </li>
              <li>
                <strong>آدرس دقیق:</strong> {addressText}
              </li>
              <li>
                <strong>ساعات کاری:</strong> {info.workingHours}
              </li>
              {info.phones.length > 0 && (
                <li>
                  <strong>تلفن تماس:</strong>{' '}
                  <span dir="ltr">{info.phones.map((p) => toPersianDigits(p)).join('، ')}</span>
                </li>
              )}
              <li>
                <strong>روش‌های ارسال:</strong> {info.shippingMethods.join('، ')}
              </li>
            </ul>
            <div className="seo-inline-links">
              <a
                className="button button-maps"
                href={googleMapsUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <UiIcon name="map-pin" size={15} /> باز کردن لوکیشن فروشگاه در گوگل‌مپ
              </a>
            </div>
            <div className="location-map-box">
              <iframe
                title="نقشهٔ فروشگاه آذین خودرو سلیم وند در میاندوآب (قوشاچای)"
                src={fullMapUrl(info.mapUrl, info.mapCode)}
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
              />
            </div>
          </div>
        </div>

        <section className="local-faq-section" aria-labelledby="local-faq-heading">
          <h2 id="local-faq-heading">
            پرسش‌های متداول دربارهٔ فروشگاه لوازم یدکی سلیم وند در میاندوآب (قوشاچای)
          </h2>
          <div className="local-faq-grid">
            {faqs.map((faq) => (
              <article key={faq.question} className="local-faq-card">
                <h3>{faq.question}</h3>
                <p>{faq.answer}</p>
              </article>
            ))}
          </div>
        </section>

        <VehicleDirectory
          vehicles={filters.vehicles}
          categories={filters.categories}
          heading="قطعات خودروهای تحت پوشش فروشگاه سلیم وند در میاندوآب (قوشاچای)"
          headingLevel="h2"
        />

        {vehicleGroups.length === 0 && (
          <p className="muted">
            برای استعلام هر نوع قطعهٔ خودروهای ایرانی می‌توانید از بخش{' '}
            <a href="/#catalog">کاتالوگ آنلاین</a> دیدن کنید یا تماس بگیرید.
          </p>
        )}
      </article>
      <PublicFooter />
    </main>
  );
}
