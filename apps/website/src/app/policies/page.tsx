import type { Metadata } from 'next';
import {
  buildMerchantReturnPolicyJsonLd,
  formatGroupedPersian,
  formatPersianNumber,
  serializeJsonLd,
} from '@salimvand/shared';
import { PublicSubHeader, PublicFooter } from '../PublicSubHeader';
import { getStoreInfo, primaryPhone, telHref } from '../store-info';
import { trackVisit } from '../analytics';
import { UiIcon } from '../UiIcon';

export async function generateMetadata(): Promise<Metadata> {
  const info = await getStoreInfo();
  const title = 'شرایط ارسال، فاکتور و ضمانت و مرجوعی قطعات';
  const description = `راهنمای رسمی ارسال به سراسر ایران، صدور فاکتور قطعی و شرایط بررسی و مرجوعی قطعات خودرو در ${info.name} میاندوآب (قوشاچای).`;
  return {
    title,
    description,
    alternates: { canonical: '/policies' },
    openGraph: {
      type: 'website',
      locale: 'fa_IR',
      siteName: info.name,
      title: `${title} | ${info.name}`,
      description,
      url: '/policies',
    },
  };
}

export default async function StorePoliciesPage() {
  trackVisit('/policies');
  const info = await getStoreInfo();
  const siteUrl = (process.env.PUBLIC_SITE_URL ?? 'https://salimvand.ir').replace(/\/+$/, '');
  const canonicalUrl = `${siteUrl}/policies`;
  const shipping = info.merchantPolicies.shipping;
  const returns = info.merchantPolicies.returns;
  const returnPolicyJsonLd = buildMerchantReturnPolicyJsonLd(returns, canonicalUrl);

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': `${canonicalUrl}#webpage`,
        url: canonicalUrl,
        name: `شرایط ارسال، فاکتور و مرجوعی قطعات | ${info.name}`,
        description: `راهنمای ارسال به سراسر ایران، صدور فاکتور و شرایط پیگیری و مرجوعی قطعات در ${info.name}`,
        inLanguage: 'fa-IR',
        isPartOf: { '@id': `${siteUrl}/#website` },
        ...(returnPolicyJsonLd ? { mainEntity: returnPolicyJsonLd } : {}),
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'خانه', item: siteUrl },
          {
            '@type': 'ListItem',
            position: 2,
            name: 'شرایط ارسال و مرجوعی',
            item: canonicalUrl,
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
          <span>شرایط ارسال، فاکتور و مرجوعی قطعات</span>
        </nav>

        <header className="seo-page-hero">
          <p className="eyebrow">{info.name} · میاندوآب (قوشاچای)</p>
          <h1>شرایط ارسال، صدور فاکتور و پیگیری و مرجوعی قطعات</h1>
          <p className="seo-page-lead">
            در این صفحه می‌توانید روند ارسال قطعات یدکی به سراسر ایران، نحوه استعلام قیمت روز و
            صدور فاکتور قطعی و همچنین شرایط بررسی اصالت و سلامت قطعه را پیش از خرید مطالعه کنید.
          </p>
          <div className="seo-inline-links">
            <a className="button button-primary" href={telHref(info)}>
              <UiIcon name="phone" size={15} /> تماس برای هماهنگی و استعلام
              {primaryPhone(info) ? ` (${formatPersianNumber(primaryPhone(info))})` : ''}
            </a>
            <a href="/location/miandoab" className="button button-outline">
              <UiIcon name="map-pin" size={15} /> آدرس و لوکیشن فروشگاه میاندوآب
            </a>
            <a href="/vehicles" className="button button-outline">
              <UiIcon name="arrow-left" size={15} /> مشاهدهٔ لوازم یدکی هر خودرو
            </a>
          </div>
        </header>

        <div className="location-info-grid">
          <section className="make-group-card" aria-labelledby="shipping-policy-heading">
            <h2 id="shipping-policy-heading" className="make-group-title">
              شرایط و روش‌های ارسال قطعات
            </h2>
            <ul className="seo-feature-list">
              <li>
                <strong>روش‌های ارسال فعال:</strong> {info.shippingMethods.join('، ')}
              </li>
              <li>
                <strong>پوشش جغرافیایی:</strong> ارسال به میاندوآب (قوشاچای)، شهرهای استان آذربایجان
                غربی و سراسر ایران
              </li>
              <li>
                <strong>هزینه ارسال:</strong>{' '}
                {shipping.enabled
                  ? shipping.rateRial === 0
                    ? 'ارسال رایگان برای سفارش‌های ثبت‌شده'
                    : `تعرفه مصوب ارسال ${formatGroupedPersian(shipping.rateRial)} ریال (ملاک نهایی، توافق هنگام صدور فاکتور است)`
                  : 'بر اساس وزن، ابعاد قطعه و شهر مقصد (باربری یا پست پیشتاز) پیش از ارسال هماهنگ و اعلام می‌شود.'}
              </li>
              <li>
                <strong>زمان آماده‌سازی و تحویل:</strong>{' '}
                {shipping.enabled
                  ? `آماده‌سازی ${formatPersianNumber(shipping.handlingMinDays)} تا ${formatPersianNumber(shipping.handlingMaxDays)} روز کاری و ارسال ${formatPersianNumber(shipping.transitMinDays)} تا ${formatPersianNumber(shipping.transitMaxDays)} روز کاری`
                  : 'سفارش‌ها پس از تأیید فاکتور و هماهنگی موجودی در اولین نوبت کاری بسته‌بندی و تحویل باربری یا پست پیشتاز می‌شوند.'}
              </li>
              <li>
                <strong>تحویل حضوری:</strong> امکان مراجعه حضوری و خرید مستقیم از فروشگاه در
                میاندوآب (قوشاچای)، {info.address}
              </li>
            </ul>
          </section>

          <section className="make-group-card" aria-labelledby="return-policy-heading">
            <h2 id="return-policy-heading" className="make-group-title">
              شرایط فاکتور، بررسی و مرجوعی قطعات
            </h2>
            <ul className="seo-feature-list">
              <li>
                <strong>قیمت روز و فاکتور:</strong>{' '}
                {info.pricing.showPrices
                  ? 'قیمت‌های درج‌شده در کاتالوگ قیمت روز انبار است و مبلغ نهایی هنگام صدور فاکتور قطعی می‌شود.'
                  : 'قیمت قطعات به دلیل نوسان بازار به صورت تلفنی یا پیامی استعلام می‌شود و مبلغ نهایی هنگام صدور فاکتور قطعی می‌گردد.'}
              </li>
              <li>
                <strong>بررسی سلامت قطعه:</strong> توصیه می‌شود پیش از نصب قطعه روی خودرو، ظاهر،
                شماره فنی، برند و تطابق آن با خودرو توسط تعمیرکار بررسی شود.
              </li>
              <li>
                <strong>وضعیت مرجوعی ثبت‌شده:</strong>{' '}
                {returns.enabled ? (
                  returns.policyType === 'not_permitted' ? (
                    'مرجوعی کالا پس از تحویل و تأیید فاکتور امکان‌پذیر نیست؛ پیش از خرید از تطابق کد فنی با خودروی خود اطمینان حاصل فرمایید.'
                  ) : returns.policyType === 'unlimited' ? (
                    `مرجوعی قطعات با هماهنگی فروشگاه ${
                      returns.returnMethod === 'mail'
                        ? 'از طریق پست/باربری'
                        : returns.returnMethod === 'in_store'
                          ? 'به صورت حضوری در فروشگاه'
                          : 'به صورت حضوری یا از طریق پست/باربری'
                    } امکان‌پذیر است (${
                      returns.returnFees === 'free'
                        ? 'بدون هزینه مرجوعی'
                        : 'هزینه ارسال مرجوعی بر عهده خریدار'
                    }).`
                  ) : returns.policyType === 'finite_window' ? (
                    `در صورت معیوب بودن، مغایرت برند یا عدم تطابق قطعه با خودرو، تا ${formatPersianNumber(returns.returnDays)} روز از زمان تحویل با حفظ بسته‌بندی اولیه ${
                      returns.returnMethod === 'mail'
                        ? 'از طریق پست/باربری'
                        : returns.returnMethod === 'in_store'
                          ? 'به صورت حضوری در فروشگاه'
                          : 'به صورت حضوری یا از طریق پست/باربری'
                    } امکان بررسی و مرجوعی وجود دارد (${
                      returns.returnFees === 'free'
                        ? 'بدون هزینه مرجوعی'
                        : 'هزینه ارسال مرجوعی بر عهده خریدار'
                    }).`
                  ) : (
                    'برای اطلاع از شرایط دقیق مرجوعی قطعات با فروشگاه تماس بگیرید.'
                  )
                ) : (
                  'در صورت مشاهدهٔ هرگونه مغایرت، آسیب حمل‌ونقل یا ایراد فنی در قطعه، پیش از نصب با شمارهٔ فاکتور با فروشگاه تماس بگیرید تا موضوع به‌سرعت بررسی و پیگیری شود.'
                )}
              </li>
              <li>
                <strong>پشتیبانی و هماهنگی:</strong> {info.workingHours}
                {primaryPhone(info) ? ` · تلفن: ${formatPersianNumber(primaryPhone(info))}` : ''}
              </li>
            </ul>
          </section>
        </div>
      </article>
      <PublicFooter />
    </main>
  );
}
