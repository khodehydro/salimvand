import { LoadMoreProducts } from '../../LoadMoreProducts';
import { getCatalogPage } from '../../catalog-data';
import {
  catalogCanonicalPath,
  catalogPageNumber,
  type CatalogPage,
} from '../../catalog-pagination';
import { getStoreInfo, telHref } from '../../store-info';
import { PublicSubHeader, PublicFooter } from '../../PublicSubHeader';
import { CategorySidebar, type CategoryItem } from '../../CategorySidebar';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { buildCategorySeo, categoryHref, formatPersianNumber } from '@salimvand/shared';
import {
  buildProductItemListJsonLd,
  extractCompatibleVehiclesFromProducts,
} from '../../seo-helpers';
import { trackVisit } from '../../analytics';
import { UiIcon } from '../../UiIcon';

const api = process.env.API_URL ?? 'https://api.salimvand.ir/api/v1';

type Category = CategoryItem;

async function getCategory(
  slug: string,
  page = 1,
): Promise<{ category: Category; categories: Category[]; products: CatalogPage } | null> {
  try {
    // Next may pass the param already percent-encoded for non-ASCII slugs.
    const decodedSlug = decodeURIComponent(slug);
    const filters = await fetch(`${api}/public/filters`, { next: { revalidate: 300 } });
    const data = ((await filters.json()) as { data: { categories: Category[] } }).data;
    const category = data.categories.find(
      (item) => item.slug === decodedSlug || item.slug === slug || item.id === decodedSlug,
    );
    if (!category) return null;
    const products = await getCatalogPage(
      new URLSearchParams({ categoryId: category.id, page: String(page) }),
    );
    return { category, categories: data.categories, products };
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
  const [data, info] = await Promise.all([
    getCategory((await params).slug, page),
    getStoreInfo(),
  ]);
  const siteUrl = (process.env.PUBLIC_SITE_URL ?? 'https://salimvand.ir').replace(/\/$/, '');
  if (!data) return { title: 'دسته‌بندی پیدا نشد', robots: { index: false, follow: true } };
  const city = info.address.split('،')[0]?.trim() || 'میاندوآب';
  const compatibleVehicles = extractCompatibleVehiclesFromProducts(data.products.items);
  const seo = buildCategorySeo({
    categoryName: data.category.name,
    productCount: data.products.total,
    vehicleNames: compatibleVehicles.map((v) => v.name),
    storeName: info.name,
    city,
  });
  const canonicalPath = catalogCanonicalPath(categoryHref(data.category.slug), `page=${page}`);
  return {
    title: seo.title,
    description: seo.description,
    keywords: seo.keywords,
    alternates: {
      canonical: `${siteUrl}${canonicalPath}`,
    },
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

export default async function CategoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const page = catalogPageNumber((await searchParams).page);
  const [data, info] = await Promise.all([
    getCategory((await params).slug, page),
    getStoreInfo(),
  ]);
  if (!data) notFound();
  trackVisit(`/category/${encodeURIComponent(data.category.slug)}`);

  const siteUrl = (process.env.PUBLIC_SITE_URL ?? 'https://salimvand.ir').replace(/\/$/, '');
  const canonicalUrl = `${siteUrl}${categoryHref(data.category.slug)}`;
  const city = info.address.split('،')[0]?.trim() || 'میاندوآب';
  const compatibleVehicles = extractCompatibleVehiclesFromProducts(data.products.items);
  const seo = buildCategorySeo({
    categoryName: data.category.name,
    productCount: data.products.total,
    vehicleNames: compatibleVehicles.map((v) => v.name),
    storeName: info.name,
    city,
  });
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
      },
      ...(itemList ? [{ ...itemList, '@context': undefined }] : []),
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'خانه', item: siteUrl },
          { '@type': 'ListItem', position: 2, name: 'خودروهای ایرانی', item: `${siteUrl}/vehicles` },
          {
            '@type': 'ListItem',
            position: 3,
            name: data.category.name,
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
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <PublicSubHeader context="کاتالوگ قطعات خودرو" />

      <section className="catalog category-catalog-page" id="catalog">
        <nav className="breadcrumb">
          <a href="/">خانه</a>
          <span className="breadcrumb-sep" aria-hidden="true"><UiIcon name="chevron-left" size={13} /></span>
          <a href="/vehicles">خودروهای ایرانی</a>
          <span className="breadcrumb-sep" aria-hidden="true"><UiIcon name="chevron-left" size={13} /></span>
          <span>{data.category.name}</span>
        </nav>

        <div className="category-page-header">
          <div className="category-page-header-info">
            <p className="eyebrow">دسته‌بندی قطعات خودرو</p>
            <h1>{data.category.name}</h1>
            <p className="category-meta-desc">{seo.introText}</p>
          </div>
          <div className="category-page-stats">
            <span className="category-stat-badge">
              <strong>{formatPersianNumber(data.products.total)}</strong> قطعه موجود
            </span>
          </div>
        </div>

        {compatibleVehicles.length > 0 && (
          <div className="compat-vehicles-bar">
            <span className="compat-vehicles-label">خودروهای سازگار در این دسته:</span>
            <div className="vehicle-pill-list">
              {compatibleVehicles.map((vehicle) => (
                <a
                  key={vehicle.slug}
                  href={`/category/${encodeURIComponent(data.category.slug)}/${encodeURIComponent(vehicle.slug)}`}
                  className="vehicle-pill"
                >
                  {data.category.name} {vehicle.name}
                </a>
              ))}
              <a href="/vehicles" className="vehicle-pill">
                <UiIcon name="arrow-left" size={14} /> همهٔ خودروها
              </a>
            </div>
          </div>
        )}

        <div className="category-layout">
          <CategorySidebar
            categories={data.categories}
            currentCategoryId={data.category.id}
            currentCategoryName={data.category.name}
            productCount={data.products.total}
          />

          <div className="category-main">
            {data.products.items.length ? (
              <LoadMoreProducts
                key={`${data.category.id}:${page}`}
                initial={data.products}
                query={new URLSearchParams({
                  categoryId: data.category.id,
                  page: String(page),
                }).toString()}
                pagePath={`/category/${encodeURIComponent(data.category.slug)}`}
                heading="h2"
                gridClassName="category-product-grid"
                contact={{ tel: telHref(info), telegram: info.telegram, bale: info.bale }}
              />
            ) : (
              <div className="category-empty-state">
                <div className="category-empty-icon"><UiIcon name="package" size={36} /></div>
                <h3>محصولی در دسته‌بندی «{data.category.name}» ثبت نشده است</h3>
                <p>
                  برای استعلام موجودی انبار یا سفارش قطعه، می‌توانید با فروشگاه تماس بگیرید یا سایر
                  دسته‌بندی‌ها را بررسی کنید.
                </p>
                <div className="category-empty-actions">
                  <a href="/#catalog" className="button button-primary">
                    مشاهدهٔ سایر قطعات
                  </a>
                  <a href={telHref(info)} className="button button-outline">
                    تماس با فروشگاه
                  </a>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      <PublicFooter />
    </main>
  );
}
