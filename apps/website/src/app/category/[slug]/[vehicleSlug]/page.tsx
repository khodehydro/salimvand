import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { formatPersianNumber, serializeJsonLd, toAbsoluteUrl } from '@salimvand/shared';
import { PublicSubHeader, PublicFooter } from '../../../PublicSubHeader';
import { ProductCard, type CardProduct } from '../../../ProductCard';
import { getStoreInfo, telHref } from '../../../store-info';
import { UiIcon } from '../../../UiIcon';
import { trackVisit } from '../../../analytics';

const apiUrl = process.env.API_URL ?? 'https://api.salimvand.ir/api/v1';

type CategoryVehicleResponse = {
  ok: boolean;
  data: {
    category: { id: string; name: string; slug: string };
    vehicle: {
      makeName: string;
      modelId: string;
      modelName: string;
      vehicleSlug: string;
      vehicleHref: string;
    };
    items: CardProduct[];
    total: number;
    page: number;
    totalPages: number;
    siblingVehicles: Array<{
      name: string;
      makeName: string;
      slug: string;
      href: string;
      count: number;
    }>;
  };
};

async function fetchCategoryVehicle(
  categorySlug: string,
  vehicleSlug: string,
  page = 1,
): Promise<CategoryVehicleResponse['data'] | null> {
  try {
    const url = new URL(`${apiUrl}/public/category-vehicle`);
    url.searchParams.set('categorySlug', decodeURIComponent(categorySlug));
    url.searchParams.set('vehicleSlug', decodeURIComponent(vehicleSlug));
    url.searchParams.set('page', String(page));
    url.searchParams.set('pageSize', '28');
    const res = await fetch(url.toString(), { next: { revalidate: 300 } });
    if (!res.ok) return null;
    const body = (await res.json()) as CategoryVehicleResponse;
    return body.data ?? null;
  } catch {
    return null;
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string; vehicleSlug: string }>;
}): Promise<Metadata> {
  const { slug, vehicleSlug } = await params;
  const [data, info] = await Promise.all([fetchCategoryVehicle(slug, vehicleSlug), getStoreInfo()]);
  if (!data) return { title: 'صفحه یافت نشد', robots: { index: false, follow: true } };

  const siteUrl = (process.env.PUBLIC_SITE_URL ?? 'https://salimvand.ir').replace(/\/+$/, '');
  const canonical = `${siteUrl}/category/${encodeURIComponent(data.category.slug)}/${encodeURIComponent(data.vehicle.vehicleSlug)}`;
  const title = `خرید و استعلام ${data.category.name} ${data.vehicle.makeName} ${data.vehicle.modelName}`;
  const description = `فهرست ${formatPersianNumber(data.total)} قطعه ${data.category.name} سازگار با ${data.vehicle.makeName} ${data.vehicle.modelName} در ${info.name} (${info.address?.split('،')[0] || 'میاندوآب'}) با موجودی به‌روز انبار و ارسال به سراسر ایران.`;

  return {
    title,
    description,
    keywords: [
      `${data.category.name} ${data.vehicle.modelName}`,
      `لوازم یدکی ${data.vehicle.makeName} ${data.vehicle.modelName}`,
      `قیمت ${data.category.name} ${data.vehicle.modelName}`,
      'میاندوآب',
      'قوشاچای',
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

export default async function CategoryVehiclePage({
  params,
}: {
  params: Promise<{ slug: string; vehicleSlug: string }>;
}) {
  const { slug, vehicleSlug } = await params;
  const [data, info] = await Promise.all([fetchCategoryVehicle(slug, vehicleSlug), getStoreInfo()]);
  if (!data) notFound();

  trackVisit(
    `/category/${encodeURIComponent(data.category.slug)}/${encodeURIComponent(data.vehicle.vehicleSlug)}`,
  );

  const siteUrl = (process.env.PUBLIC_SITE_URL ?? 'https://salimvand.ir').replace(/\/+$/, '');
  const canonicalUrl = `${siteUrl}/category/${encodeURIComponent(data.category.slug)}/${encodeURIComponent(data.vehicle.vehicleSlug)}`;
  const h1 = `${data.category.name} برای ${data.vehicle.makeName} ${data.vehicle.modelName}`;
  const compatibleVehicles = Array.from(
    new Map(
      data.items
        .flatMap((p) => p.compatibilities ?? [])
        .filter((c) => c?.model?.make?.name && c?.model?.name)
        .map((c) => [
          `${c.model.make.name}-${c.model.name}`,
          {
            name: `${c.model.make.name} ${c.model.name}`,
            href: `/vehicle/${encodeURIComponent(`${c.model.make.name}-${c.model.name}`.replace(/[\s\u200c]+/g, '-'))}`,
          },
        ]),
    ).values(),
  );

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        '@id': `${canonicalUrl}#webpage`,
        name: h1,
        description: `مجموعهٔ ${formatPersianNumber(data.total)} قطعه ${data.category.name} سازگار با ${data.vehicle.makeName} ${data.vehicle.modelName} در ${info.name}`,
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
          {
            '@type': 'ListItem',
            position: 2,
            name: data.category.name,
            item: `${siteUrl}/category/${encodeURIComponent(data.category.slug)}`,
          },
          {
            '@type': 'ListItem',
            position: 3,
            name: `${data.category.name} ${data.vehicle.modelName}`,
            item: canonicalUrl,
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
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />
      <PublicSubHeader context={`${data.category.name} · ${data.vehicle.modelName}`} />

      <section className="catalog category-catalog-page" id="catalog">
        <nav className="breadcrumb" aria-label="مسیر صفحه">
          <a href="/">خانه</a>
          <span className="breadcrumb-sep" aria-hidden="true">
            <UiIcon name="chevron-left" size={13} />
          </span>
          <a href={`/category/${encodeURIComponent(data.category.slug)}`}>{data.category.name}</a>
          <span className="breadcrumb-sep" aria-hidden="true">
            <UiIcon name="chevron-left" size={13} />
          </span>
          <a href={data.vehicle.vehicleHref}>
            {data.vehicle.makeName} {data.vehicle.modelName}
          </a>
          <span className="breadcrumb-sep" aria-hidden="true">
            <UiIcon name="chevron-left" size={13} />
          </span>
          <span>{data.category.name}</span>
        </nav>

        <header className="category-page-header">
          <div className="category-page-header-info">
            <p className="eyebrow">دسته‌بندی تخصصی · {data.vehicle.makeName} {data.vehicle.modelName}</p>
            <h1>{h1}</h1>
            <p className="category-meta-desc">
              مشاهده و استعلام موجودی {formatPersianNumber(data.total)} قطعهٔ دستهٔ «{data.category.name}» سازگار با{' '}
              {data.vehicle.makeName} {data.vehicle.modelName} در {info.name} ({info.address?.split('،')[0] || 'میاندوآب'}) با امکان ارسال سریع به سراسر ایران.
            </p>
          </div>
          <div className="category-page-stats">
            <span className="category-stat-badge">
              <strong>{formatPersianNumber(data.total)}</strong> قطعه ثبت‌شده
            </span>
            <a className="button button-primary" href={telHref(info)}>
              <UiIcon name="phone" size={15} /> استعلام تلفنی
            </a>
          </div>
        </header>

        {data.siblingVehicles.length > 1 && (
          <div className="compat-vehicles-bar">
            <span className="compat-vehicles-label">سایر خودروها در دستهٔ {data.category.name}:</span>
            <div className="vehicle-pill-list">
              {data.siblingVehicles.map((v) => (
                <a
                  key={v.slug}
                  href={v.href}
                  className={`vehicle-pill ${v.slug === data.vehicle.vehicleSlug ? 'is-active' : ''}`}
                >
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
            <h3>در حال حاضر قطعه‌ای در این ترکیب ثبت نشده است</h3>
            <p>برای استعلام موجودی انبار یا سفارش {data.category.name} برای {data.vehicle.modelName} با فروشگاه تماس بگیرید.</p>
            <div className="category-empty-actions">
              <a href={telHref(info)} className="button button-primary">
                <UiIcon name="phone" size={15} /> تماس با فروشگاه
              </a>
              <a href={`/category/${encodeURIComponent(data.category.slug)}`} className="button button-outline">
                همهٔ قطعات {data.category.name}
              </a>
            </div>
          </div>
        )}

        <div className="seo-inline-links" style={{ marginTop: 24 }}>
          <a href={`/category/${encodeURIComponent(data.category.slug)}`} className="button button-outline">
            <UiIcon name="arrow-left" size={14} /> همهٔ {data.category.name}
          </a>
          <a href={data.vehicle.vehicleHref} className="button button-outline">
            <UiIcon name="arrow-left" size={14} /> همهٔ لوازم یدکی {data.vehicle.modelName}
          </a>
          {compatibleVehicles.slice(0, 3).map((v) => (
            <a key={v.href} href={v.href} className="vehicle-pill">
              لوازم یدکی {v.name}
            </a>
          ))}
        </div>
      </section>

      <PublicFooter />
    </main>
  );
}
