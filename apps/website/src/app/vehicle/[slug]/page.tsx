import { LoadMoreProducts } from '../../LoadMoreProducts';
import { getCatalogPage } from '../../catalog-data';
import {
  catalogCanonicalPath,
  catalogPageNumber,
  type CatalogPage,
} from '../../catalog-pagination';
import { getStoreInfo, telHref } from '../../store-info';
import { PublicSubHeader, PublicFooter } from '../../PublicSubHeader';
import {
  buildVehicleSeo,
  categoryHref,
  formatPersianNumber,
  normalizeDigits,
  toPersianDigits,
} from '@salimvand/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { buildProductItemListJsonLd, findVehicleBySlug, getStoreFilters } from '../../seo-helpers';
import { trackVisit } from '../../analytics';

async function getVehicle(
  slug: string,
  page = 1,
): Promise<{
  vehicle: { id: string; name: string; makeName: string; slug: string; href: string };
  siblingMakes: Array<{
    id: string;
    name: string;
    models: Array<{ id: string; name: string; makeName: string; slug: string; href: string }>;
  }>;
  categories: Array<{ id: string; name: string; slug: string }>;
  products: CatalogPage;
} | null> {
  try {
    const filters = await getStoreFilters();
    const found = findVehicleBySlug(filters.vehicles, slug);
    if (!found) return null;
    const products = await getCatalogPage(
      new URLSearchParams({ vehicleModelId: found.vehicle.id, page: String(page) }),
    );
    return {
      vehicle: found.vehicle,
      siblingMakes: found.allGroups,
      categories: filters.categories,
      products,
    };
  } catch {
    return null;
  }
}

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}): Promise<Metadata> {
  const page = catalogPageNumber((await searchParams).page);
  const [data, info] = await Promise.all([getVehicle((await params).slug, page), getStoreInfo()]);
  const siteUrl = (process.env.PUBLIC_SITE_URL ?? 'https://salimvand.ir').replace(/\/$/, '');
  if (!data) return { title: 'خودرو پیدا نشد', robots: { index: false, follow: true } };
  const city = info.address.split('،')[0]?.trim() || 'میاندوآب';
  const seo = buildVehicleSeo({
    makeName: data.vehicle.makeName,
    modelName: data.vehicle.name,
    productCount: data.products.total,
    storeName: info.name,
    city,
  });
  const canonicalPath = catalogCanonicalPath(
    `/vehicle/${encodeURIComponent(data.vehicle.slug)}`,
    `page=${page}`,
  );
  return {
    title: seo.title,
    description: seo.description,
    keywords: seo.keywords,
    alternates: { canonical: `${siteUrl}${canonicalPath}` },
    openGraph: {
      type: 'website',
      locale: 'fa_IR',
      siteName: info.name,
      title: `${seo.title} | ${info.name}`,
      description: seo.description,
      url: `${siteUrl}${canonicalPath}`,
    },
    twitter: {
      card: 'summary_large_image',
      title: `${seo.title} | ${info.name}`,
      description: seo.description,
    },
    robots: { index: true, follow: true },
  };
}

export default async function VehiclePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const page = catalogPageNumber((await searchParams).page);
  const [data, info] = await Promise.all([getVehicle((await params).slug, page), getStoreInfo()]);
  if (!data) notFound();
  trackVisit(`/vehicle/${encodeURIComponent(data.vehicle.slug)}`);
  const siteUrl = (process.env.PUBLIC_SITE_URL ?? 'https://salimvand.ir').replace(/\/$/, '');
  const canonicalUrl = `${siteUrl}/vehicle/${encodeURIComponent(data.vehicle.slug)}`;
  const city = info.address.split('،')[0]?.trim() || 'میاندوآب';
  const seo = buildVehicleSeo({
    makeName: data.vehicle.makeName,
    modelName: data.vehicle.name,
    productCount: data.products.total,
    storeName: info.name,
    city,
  });
  const modelAscii = normalizeDigits(data.vehicle.name);
  const modelPersian = toPersianDigits(data.vehicle.name);
  const headingModelLabel =
    modelAscii !== modelPersian ? `${modelAscii} (${modelPersian})` : modelAscii;
  const itemList = buildProductItemListJsonLd(data.products.items, siteUrl);
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        '@id': `${canonicalUrl}#webpage`,
        name: seo.title,
        description: seo.description,
        url: canonicalUrl,
        isPartOf: { '@type': 'WebSite', name: info.name, url: siteUrl },
        about: {
          '@type': 'Car',
          name: `${data.vehicle.makeName} ${data.vehicle.name}`,
          manufacturer: { '@type': 'Organization', name: data.vehicle.makeName },
        },
      },
      ...(itemList ? [{ ...itemList, '@context': undefined }] : []),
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
          {
            '@type': 'ListItem',
            position: 3,
            name: `لوازم یدکی ${data.vehicle.name}`,
            item: canonicalUrl,
          },
        ],
      },
    ],
  };
  const sameMakeGroup = data.siblingMakes.find((group) => group.name === data.vehicle.makeName);
  const otherMakes = data.siblingMakes.filter((group) => group.name !== data.vehicle.makeName);

  return (
    <main className="shell">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <PublicSubHeader context={`لوازم یدکی ${data.vehicle.makeName}`} />
      <section className="catalog vehicle-catalog-page" id="catalog">
        <nav className="breadcrumb" aria-label="مسیر صفحه">
          <a href="/">خانه</a>
          <span>←</span>
          <a href="/vehicles">خودروهای ایرانی</a>
          <span>←</span>
          <a href="/vehicles">{data.vehicle.makeName}</a>
          <span>←</span>
          <span>{data.vehicle.name}</span>
        </nav>

        <header className="seo-page-hero">
          <p className="eyebrow">لوازم یدکی {data.vehicle.makeName}</p>
          <h1>لوازم یدکی و قطعات {headingModelLabel}</h1>
          <p className="seo-page-lead">{seo.introText}</p>
          <div className="seo-hub-stats">
            <span className="category-stat-badge">
              <strong>{formatPersianNumber(data.products.total)}</strong> قطعه ثبت‌شده
            </span>
            <a className="button button-primary" href={telHref(info)}>
              استعلام قیمت و موجودی تلفنی
            </a>
            <a className="button button-outline" href="/vehicles">
              فهرست همهٔ خودروهای ایرانی ←
            </a>
          </div>
        </header>

        {data.products.items.length ? (
          <LoadMoreProducts
            key={`${data.vehicle.id}:${page}`}
            initial={data.products}
            query={new URLSearchParams({
              vehicleModelId: data.vehicle.id,
              page: String(page),
            }).toString()}
            pagePath={`/vehicle/${encodeURIComponent(data.vehicle.slug)}`}
            heading="h2"
            contact={{ tel: telHref(info), telegram: info.telegram, bale: info.bale }}
          />
        ) : (
          <div className="vehicle-empty-rich">
            <h2>استعلام و سفارش قطعات و لوازم داخلی {headingModelLabel}</h2>
            <p>
              برای اطلاع از موجودی انبار، قیمت روز و سفارش انواع لوازم یدکی و لوازم داخل کابین{' '}
              {data.vehicle.name} ({data.vehicle.makeName})، همین حالا با فروشگاه آذین خودرو سلیم
              وند تماس بگیرید یا از طریق پیام‌رسان‌ها پیام دهید. ارسال به سراسر ایران با باربری و
              پست پیشتاز انجام می‌شود.
            </p>
            <div className="seo-inline-links">
              <a href={telHref(info)} className="button button-primary">
                ☎ تماس برای استعلام {data.vehicle.name}
              </a>
              {/^https?:\/\//.test(info.telegram) && (
                <a href={info.telegram} className="button button-telegram" rel="noreferrer">
                  استعلام در تلگرام
                </a>
              )}
              {/^https?:\/\//.test(info.bale) && (
                <a href={info.bale} className="button button-bale" rel="noreferrer">
                  استعلام در بله
                </a>
              )}
              <a href="/#catalog" className="button button-outline">
                مشاهدهٔ کاتالوگ کل قطعات ←
              </a>
            </div>
          </div>
        )}

        {sameMakeGroup && sameMakeGroup.models.length > 1 && (
          <div className="make-group-card" style={{ marginTop: 28 }}>
            <h3 className="make-group-title">سایر مدل‌های {sameMakeGroup.name}</h3>
            <div className="vehicle-pill-list">
              {sameMakeGroup.models.map((model) => (
                <a
                  key={model.id}
                  href={model.href}
                  className={`vehicle-pill ${model.slug === data.vehicle.slug ? 'is-active' : ''}`}
                >
                  قطعات {model.name}
                </a>
              ))}
            </div>
          </div>
        )}

        {otherMakes.length > 0 && (
          <div className="vehicle-makes-grid" style={{ marginTop: 18 }}>
            {otherMakes.map((group) => (
              <div key={group.id} className="make-group-card">
                <h3 className="make-group-title">لوازم یدکی {group.name}</h3>
                <div className="vehicle-pill-list">
                  {group.models.map((model) => (
                    <a key={model.id} href={model.href} className="vehicle-pill">
                      قطعات {model.name}
                    </a>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {data.categories.length > 0 && (
          <div className="category-directory-block">
            <h3 className="category-directory-title">
              دسته‌بندی‌های قطعات مناسب {data.vehicle.name}
            </h3>
            <nav className="category-pill-grid" aria-label="دسته‌بندی قطعات">
              {data.categories.map((category) => (
                <a key={category.id} href={categoryHref(category.slug)} className="category-pill">
                  {category.name}
                </a>
              ))}
            </nav>
          </div>
        )}
      </section>
      <PublicFooter />
    </main>
  );
}
