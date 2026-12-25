import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { formatPersianNumber, serializeJsonLd, toAbsoluteUrl } from '@salimvand/shared';
import { PublicSubHeader, PublicFooter } from '../../PublicSubHeader';
import { ProductCard, type CardProduct } from '../../ProductCard';
import { getStoreInfo, telHref } from '../../store-info';
import { UiIcon } from '../../UiIcon';
import { trackVisit } from '../../analytics';

const apiUrl = process.env.API_URL ?? 'https://api.salimvand.ir/api/v1';

type BrandPageResponse = {
  ok: boolean;
  data: {
    brand: { id: string; name: string; slug: string };
    items: CardProduct[];
    total: number;
    page: number;
    totalPages: number;
    vehicles: Array<{ name: string; makeName: string; href: string; count: number }>;
    categories: Array<{ name: string; slug: string; count: number }>;
  };
};

async function fetchBrandPage(
  slug: string,
  page = 1,
): Promise<BrandPageResponse['data'] | null> {
  try {
    const url = new URL(`${apiUrl}/public/brands/${encodeURIComponent(decodeURIComponent(slug))}`);
    url.searchParams.set('page', String(page));
    url.searchParams.set('pageSize', '28');
    const res = await fetch(url.toString(), { next: { revalidate: 300 } });
    if (!res.ok) return null;
    const body = (await res.json()) as BrandPageResponse;
    return body.data ?? null;
  } catch {
    return null;
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const [data, info] = await Promise.all([fetchBrandPage(slug), getStoreInfo()]);
  if (!data) return { title: 'برند یافت نشد', robots: { index: false, follow: true } };

  const siteUrl = (process.env.PUBLIC_SITE_URL ?? 'https://salimvand.ir').replace(/\/+$/, '');
  const canonical = `${siteUrl}/brand/${encodeURIComponent(data.brand.slug)}`;
  const title = `محصولات و قطعات برند ${data.brand.name}`;
  const description = `خرید و استعلام قیمت ${formatPersianNumber(data.total)} قطعه از برند معتبر ${data.brand.name} در ${info.name} (${info.address?.split('،')[0] || 'میاندوآب'}) با موجودی واقعی انبار و ارسال به سراسر ایران.`;

  return {
    title,
    description,
    keywords: [
      `قطعات برند ${data.brand.name}`,
      `خرید لوازم یدکی ${data.brand.name}`,
      `قیمت محصولات ${data.brand.name}`,
      'میاندوآب',
      info.name,
    ],
    alternates: { canonical },
    openGraph: {
      type: 'website',
      locale: 'fa_IR',
      siteName: info.name,
      title: `${title} | ${info.name}`,
      description,
      url: canonical,
    },
    twitter: {
      card: 'summary_large_image',
      title: `${title} | ${info.name}`,
      description,
    },
    robots: { index: true, follow: true },
  };
}

export default async function BrandLandingPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const [data, info] = await Promise.all([fetchBrandPage(slug), getStoreInfo()]);
  if (!data) notFound();

  trackVisit(`/brand/${encodeURIComponent(data.brand.slug)}`);

  const siteUrl = (process.env.PUBLIC_SITE_URL ?? 'https://salimvand.ir').replace(/\/+$/, '');
  const canonicalUrl = `${siteUrl}/brand/${encodeURIComponent(data.brand.slug)}`;

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        '@id': `${canonicalUrl}#webpage`,
        name: `قطعات و لوازم یدکی برند ${data.brand.name}`,
        description: `مجموعه محصولات برند ${data.brand.name} موجود در ${info.name}`,
        url: canonicalUrl,
        inLanguage: 'fa-IR',
        isPartOf: { '@type': 'WebSite', name: info.name, url: siteUrl },
      },
      {
        '@type': 'ItemList',
        numberOfItems: data.items.length,
        itemListElement: data.items.map((product, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          name: product.name,
          url: toAbsoluteUrl(siteUrl, `/product/${encodeURIComponent(product.slug)}`),
        })),
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'خانه', item: siteUrl },
          { '@type': 'ListItem', position: 2, name: `برند ${data.brand.name}`, item: canonicalUrl },
        ],
      },
    ],
  };

  const contact = { tel: telHref(info), telegram: info.telegram, bale: info.bale };

  return (
    <main className="shell">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />
      <PublicSubHeader context={`برند ${data.brand.name}`} />

      <section className="catalog category-catalog-page" id="catalog">
        <nav className="breadcrumb" aria-label="مسیر صفحه">
          <a href="/">خانه</a>
          <span className="breadcrumb-sep" aria-hidden="true">
            <UiIcon name="chevron-left" size={13} />
          </span>
          <span>برند {data.brand.name}</span>
        </nav>

        <header className="category-page-header">
          <div className="category-page-header-info">
            <p className="eyebrow">برندهای معتبر لوازم یدکی خودرو</p>
            <h1>محصولات و قطعات برند {data.brand.name}</h1>
            <p className="category-meta-desc">
              مشاهدهٔ {formatPersianNumber(data.total)} قطعه از برند {data.brand.name} در {info.name} ({info.address?.split('،')[0] || 'میاندوآب'})؛ ضمانت اصالت، استعلام موجودی لحظه‌ای انبار و ارسال به سراسر ایران.
            </p>
          </div>
          <div className="category-page-stats">
            <span className="category-stat-badge">
              <strong>{formatPersianNumber(data.total)}</strong> قطعه موجود
            </span>
            <a className="button button-primary" href={telHref(info)}>
              <UiIcon name="phone" size={15} /> استعلام تلفنی
            </a>
          </div>
        </header>

        {data.categories.length > 0 && (
          <div className="compat-vehicles-bar">
            <span className="compat-vehicles-label">دسته‌بندی‌های برند {data.brand.name}:</span>
            <div className="vehicle-pill-list">
              {data.categories.map((c) => (
                <a key={c.slug} href={`/category/${encodeURIComponent(c.slug)}`} className="vehicle-pill">
                  {c.name} ({formatPersianNumber(c.count)})
                </a>
              ))}
            </div>
          </div>
        )}

        {data.vehicles.length > 0 && (
          <div className="compat-vehicles-bar">
            <span className="compat-vehicles-label">سازگار با خودروهای:</span>
            <div className="vehicle-pill-list">
              {data.vehicles.map((v) => (
                <a key={v.href} href={v.href} className="vehicle-pill">
                  {v.name} ({formatPersianNumber(v.count)})
                </a>
              ))}
            </div>
          </div>
        )}

        {data.items.length > 0 ? (
          <div className="product-grid category-product-grid">
            {data.items.map((product) => (
              <ProductCard key={product.slug} product={product} heading="h2" contact={contact} />
            ))}
          </div>
        ) : (
          <div className="category-empty-state">
            <div className="category-empty-icon">
              <UiIcon name="package" size={36} />
            </div>
            <h3>محصولی برای برند {data.brand.name} یافت نشد</h3>
            <p>برای استعلام موجودی و سفارش قطعات این برند با فروشگاه تماس بگیرید.</p>
            <div className="category-empty-actions">
              <a href={telHref(info)} className="button button-primary">
                <UiIcon name="phone" size={15} /> تماس با فروشگاه
              </a>
              <a href="/#catalog" className="button button-outline">
                مشاهدهٔ همهٔ قطعات
              </a>
            </div>
          </div>
        )}
      </section>

      <PublicFooter />
    </main>
  );
}
