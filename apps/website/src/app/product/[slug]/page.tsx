import { AparatVideo } from '../../AparatVideo';
import { NavigationButton } from '../../NavigationButton';
import { ProductCard, type CardProduct } from '../../ProductCard';
import { ProductGallery } from '../../ProductGallery';
import { PublicSubHeader } from '../../PublicSubHeader';
import { ProductShareActions } from '../../ProductShareActions';
import { SmsInquiryLink } from '../../SmsInquiryLink';
import QRCode from 'qrcode';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  buildProductSeoMeta,
  categoryHref,
  formatPersianNumber,
  formatRial,
  toAbsoluteUrl,
  vehicleHref,
  vehicleTrimHref,
} from '@salimvand/shared';
import { getStoreInfo, primaryPhone, telHref } from '../../store-info';
import {
  extractCompatibleVehiclesFromProducts,
  getRelatedProducts,
  getStoreFilters,
} from '../../seo-helpers';
import { trackVisit } from '../../analytics';

const apiUrl = process.env.API_URL ?? 'https://api.salimvand.ir/api/v1';
type Spec = { key?: string; label?: string; value?: string };
type Product = {
  name: string;
  slug: string;
  code: string;
  description?: string;
  partNumber?: string | null;
  specs?: Spec[] | Record<string, unknown> | null;
  aparatVideoId?: string | null;
  seoTitle?: string;
  seoDescription?: string;
  availability: string;
  /** Cheapest active brand price (rial, as a string) or null while hidden. */
  price?: string | null;
  /** Shamsi date of when the displayed price took effect (badge). */
  priceUpdatedAtJalali?: string | null;
  brands: Array<{ name: string; inStock: boolean }>;
  images?: Array<{ path: string; thumbnailPath?: string; alt?: string }>;
  compatibilities?: Array<{
    model: { name: string; make: { name: string } };
    trim?: { name: string } | null;
  }>;
  category?: { name: string; slug?: string };
};

// The product payload comes from operator-controlled DB JSON, so its nested arrays
// cannot be trusted. Normalize them so the render never throws a 500.
function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

/** The specs column is a jsonb the operator fills from the panel; be liberal. */
function normalizeSpecs(specs: unknown): Array<{ label: string; value: string }> {
  if (Array.isArray(specs)) {
    return specs
      .map((entry) => {
        const row = entry as Spec;
        const label = String(row?.label ?? row?.key ?? '').trim();
        const value = String(row?.value ?? '').trim();
        return label && value ? { label, value } : null;
      })
      .filter((entry): entry is { label: string; value: string } => entry !== null);
  }
  if (specs && typeof specs === 'object') {
    return Object.entries(specs as Record<string, unknown>)
      .map(([label, value]) => ({ label, value: String(value ?? '').trim() }))
      .filter((entry) => entry.value);
  }
  return [];
}

// The public product page shows only two states — «موجود» / «ناموجود» —
// low stock renders as plain «موجود».
const availabilityLabels: Record<string, string> = {
  in_stock: 'موجود در انبار',
  low_stock: 'موجود در انبار',
  coming_soon: 'ناموجود',
  discontinued: 'ناموجود',
  out_of_stock: 'ناموجود',
};

async function getProduct(slug: string): Promise<Product | null> {
  try {
    // Next may pass the param already percent-encoded for non-ASCII slugs.
    const decodedSlug = decodeURIComponent(slug);
    const response = await fetch(`${apiUrl}/public/products/${encodeURIComponent(decodedSlug)}`, {
      next: { revalidate: 300 },
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { data?: Product | null };
    const product = body.data;
    if (!product) return null;
    return {
      ...product,
      brands: asArray(product.brands),
      images: asArray(product.images),
      compatibilities: asArray(product.compatibilities),
    };
  } catch {
    return null;
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const [product, info] = await Promise.all([getProduct((await params).slug), getStoreInfo()]);
  if (!product) return { title: 'محصول پیدا نشد' };
  const siteUrl = (process.env.PUBLIC_SITE_URL ?? 'https://salimvand.ir').replace(/\/$/, '');
  const canonicalUrl = `${siteUrl}/product/${encodeURIComponent(product.slug)}`;
  const city = info.address.split('،')[0]?.trim() || 'میاندوآب';
  const vehicleNames = (product.compatibilities ?? [])
    .map((entry) =>
      entry?.model?.name
        ? `${entry.model.make?.name ? `${entry.model.make.name} ` : ''}${entry.model.name}`
        : '',
    )
    .filter(Boolean);
  const seo = buildProductSeoMeta({
    name: product.name,
    categoryName: product.category?.name,
    vehicleNames,
    brands: product.brands.map((brand) => brand.name),
    partNumber: product.partNumber,
    description: product.description,
    seoTitle: product.seoTitle,
    seoDescription: product.seoDescription,
    storeName: info.name,
    city,
    availability: product.availability,
  });
  const ogImage = toAbsoluteUrl(siteUrl, product.images?.[0]?.path);
  return {
    // The root layout template appends «| فروشگاه سلیم وند» once — don't
    // repeat it here or every SERP title shows the brand twice.
    title: seo.title,
    description: seo.description,
    alternates: { canonical: canonicalUrl },
    openGraph: {
      type: 'website',
      locale: 'fa_IR',
      title: seo.title,
      description: seo.description,
      url: canonicalUrl,
      siteName: info.name,
      images: ogImage ? [{ url: ogImage, alt: product.name }] : undefined,
    },
    twitter: {
      card: 'summary_large_image',
      title: seo.title,
      description: seo.description,
      images: ogImage ? [ogImage] : undefined,
    },
    robots: { index: true, follow: true },
    keywords: seo.keywords,
  };
}

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const slug = (await params).slug;
  const [product, info, filters] = await Promise.all([
    getProduct(slug),
    getStoreInfo(),
    getStoreFilters(),
  ]);
  if (!product) notFound();
  trackVisit(`/product/${encodeURIComponent(product.slug)}`);
  const specs = normalizeSpecs(product.specs);
  const compatibilities = product.compatibilities ?? [];
  const siteUrl = (process.env.PUBLIC_SITE_URL ?? 'https://salimvand.ir').replace(/\/$/, '');
  const city = info.address.split('،')[0]?.trim() || 'میاندوآب';
  const compatibleVehicleLinks = extractCompatibleVehiclesFromProducts([
    { compatibilities: product.compatibilities },
  ]);
  const firstCompat = compatibilities[0];
  const matchedVehicleModelId = firstCompat?.model?.name
    ? filters.vehicles
        .flatMap((make) =>
          (make.models ?? []).map((model) => ({ id: model.id, name: model.name, make: make.name })),
        )
        .find(
          (m) => m.name === firstCompat.model.name && m.make === firstCompat.model.make?.name,
        )?.id
    : undefined;
  const relatedProducts = await getRelatedProducts({
    currentSlug: product.slug,
    categorySlug: product.category?.slug,
    vehicleModelId: matchedVehicleModelId,
    limit: 4,
  });
  const seo = buildProductSeoMeta({
    name: product.name,
    categoryName: product.category?.name,
    vehicleNames: compatibilities
      .map((entry) =>
        entry?.model?.name
          ? `${entry.model.make?.name ? `${entry.model.make.name} ` : ''}${entry.model.name}`
          : '',
      )
      .filter(Boolean),
    brands: product.brands.map((brand) => brand.name),
    partNumber: product.partNumber,
    description: product.description,
    seoTitle: product.seoTitle,
    seoDescription: product.seoDescription,
    storeName: info.name,
    city,
    availability: product.availability,
  });
  const canonicalUrl = `${siteUrl}/product/${encodeURIComponent(product.slug)}`;
  const shareUrl = `${siteUrl}/p/${encodeURIComponent(product.slug)}`;
  const qrDataUrl = await QRCode.toDataURL(shareUrl, {
    width: 180,
    margin: 1,
    errorCorrectionLevel: 'M',
  });
  const absoluteImages = (product.images ?? [])
    .map((image) => toAbsoluteUrl(siteUrl, image.path))
    .filter((url): url is string => Boolean(url));
  const inStock = product.availability === 'in_stock' || product.availability === 'low_stock';
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    '@id': `${canonicalUrl}#product`,
    name: product.name,
    sku: product.code,
    description: seo.description,
    image: absoluteImages.length ? absoluteImages : undefined,
    brand: product.brands?.length ? { '@type': 'Brand', name: product.brands[0].name } : undefined,
    category: product.category?.name,
    mpn: product.partNumber ?? undefined,
    additionalProperty: specs.length
      ? specs.map((spec) => ({
          '@type': 'PropertyValue',
          name: spec.label,
          value: spec.value,
        }))
      : undefined,
    offers: {
      '@type': 'Offer',
      url: canonicalUrl,
      itemCondition: 'https://schema.org/NewCondition',
      seller: {
        '@type': 'AutoPartsStore',
        name: info.name,
        url: siteUrl,
      },
      availability: inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      ...(product.price != null
        ? {
            priceCurrency: 'IRR',
            price: product.price,
          }
        : {}),
    },
  };
  const breadcrumbItems: Array<{
    '@type': 'ListItem';
    position: number;
    name: string;
    item: string;
  }> = [
    { '@type': 'ListItem', position: 1, name: 'خانه', item: siteUrl },
    { '@type': 'ListItem', position: 2, name: 'خودروهای ایرانی', item: `${siteUrl}/vehicles` },
  ];
  if (product.category?.slug && product.category?.name) {
    breadcrumbItems.push({
      '@type': 'ListItem',
      position: breadcrumbItems.length + 1,
      name: product.category.name,
      item: `${siteUrl}${categoryHref(product.category.slug)}`,
    });
  }
  breadcrumbItems.push({
    '@type': 'ListItem',
    position: breadcrumbItems.length + 1,
    name: product.name,
    item: canonicalUrl,
  });
  const breadcrumb = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: breadcrumbItems,
  };
  const statusLabel = availabilityLabels[product.availability] ?? 'استعلام موجودی';
  // low_stock shares the in_stock styling so the page shows a clean binary state.
  const displayAvailability =
    product.availability === 'low_stock' ? 'in_stock' : product.availability;
  return (
    <main className="shell">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumb) }}
      />
      <PublicSubHeader context="آذین خودرو · میاندوآب" showContact={false} />
      <article className="product-page">
        <nav className="breadcrumb" aria-label="مسیر صفحه">
          <a href="/">خانه</a>
          <span>←</span>
          <a href="/vehicles">خودروهای ایرانی</a>
          {product.category?.slug && (
            <>
              <span>←</span>
              <a href={categoryHref(product.category.slug)}>{product.category.name}</a>
            </>
          )}
          <span>←</span>
          <span>{product.name}</span>
        </nav>
        <div className="product-layout">
          <div>
            {product.images && product.images.length > 0 ? (
              <ProductGallery images={product.images} productName={product.name} />
            ) : (
              <div className="image-placeholder">تصویر محصول</div>
            )}
            {/* Design call: the product video lives in the media column,
                right under the gallery — install/review footage beside the
                product images, away from the purchase CTA flow. */}
            {product.aparatVideoId && (
              <AparatVideo videoId={product.aparatVideoId} title={`ویدئو: ${product.name}`} />
            )}
          </div>
          <div className="product-main">
            <p className="eyebrow">
              {product.category?.slug ? (
                <a href={categoryHref(product.category.slug)}>{product.category.name}</a>
              ) : (
                (product.category?.name ?? 'کاتالوگ قطعات خودرو')
              )}
            </p>
            <h1>{product.name}</h1>
            <p className="code">
              کد محصول: {product.code}
              {product.partNumber ? ` · شماره فنی: ${product.partNumber}` : ''}
            </p>
            <p className="product-description">{seo.description}</p>
            <div className={`status ${displayAvailability}`}>
              <span className="status-dot" />
              {statusLabel}
            </div>
            {compatibilities.length > 0 && (
              <div className="compat-block">
                <small>خودروهای سازگار (مشاهدهٔ همهٔ قطعات خودرو)</small>
                <div className="compat-chips">
                  {compatibilities.map((entry, index) => {
                    const makeName = entry.model.make.name;
                    const modelName = entry.model.name;
                    const trimName = entry.trim?.name?.trim() || '';
                    const trimSuffix = trimName ? ` · ${trimName}` : '';
                    const href = trimName
                      ? vehicleTrimHref(makeName, modelName, trimName)
                      : vehicleHref(makeName, modelName);
                    return (
                      <a
                        key={`${makeName}-${modelName}-${trimName}-${index}`}
                        href={href}
                        className="compat-chip-link"
                      >
                        {makeName} {modelName}
                        {trimSuffix}
                      </a>
                    );
                  })}
                </div>
              </div>
            )}
            {product.brands.length > 0 && (
              <div className="brands-block">
                <small>برندهای این قطعه ({formatPersianNumber(product.brands.length)} برند)</small>
                <div className="brands-list">
                  {product.brands.map((brand) => (
                    <span key={brand.name} className={brand.inStock ? 'brand-in' : 'brand-out'}>
                      {brand.inStock ? '✓' : '×'} {brand.name}
                    </span>
                  ))}
                </div>
              </div>
            )}
            {specs.length > 0 && (
              <div className="specs-block">
                <small>مشخصات فنی</small>
                <dl>
                  {specs.map((spec) => (
                    <div key={spec.label}>
                      <dt>{spec.label}</dt>
                      <dd>{spec.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
            {product.price != null && (
              <div className="product-price">
                <small>قیمت</small>
                <b>{formatRial(Number(product.price))}</b>
                {product.priceUpdatedAtJalali && (
                  <span className="price-update-badge">
                    قیمت به‌روز: {product.priceUpdatedAtJalali}
                  </span>
                )}
                {(product.brands?.length ?? 0) > 1 && <span>ارزان‌ترین برند موجود</span>}
              </div>
            )}
            <div className="product-contact">
              <a className="product-phone" href={telHref(info)}>
                <small>
                  {product.price != null ? 'تماس و ثبت سفارش' : 'تماس برای استعلام قیمت'}
                </small>
                <b dir="ltr">{primaryPhone(info) || 'شماره تماس ثبت نشده است'}</b>
              </a>
              <div className="product-messengers">
                <SmsInquiryLink
                  phone={telHref(info)}
                  productName={product.name}
                  className="button button-sms"
                />
                {/^https?:\/\/.+/.test(info.telegram) && (
                  <a className="button button-telegram" href={info.telegram} rel="noreferrer">
                    تلگرام
                  </a>
                )}
                {/^https?:\/\/.+/.test(info.bale) && (
                  <a className="button button-bale" href={info.bale} rel="noreferrer">
                    بله
                  </a>
                )}
              </div>
            </div>
            <div className="product-share-box">
              <ProductShareActions url={shareUrl} title={product.name} />
              <details>
                <summary>نمایش QR Code</summary>
                <img
                  src={qrDataUrl}
                  width={180}
                  height={180}
                  alt={`QR Code لینک ${product.name}`}
                />
              </details>
            </div>
            <p className="price-note-inline">
              {product.price != null
                ? 'قیمت روز انبار است؛ مبلغ نهایی هنگام صدور فاکتور قطعی می‌شود.'
                : 'قیمت‌ها روزانه تغییر می‌کنند؛ مبلغ نهایی هنگام صدور فاکتور قطعی می‌شود.'}
            </p>
          </div>
        </div>

        {(relatedProducts.length > 0 || compatibleVehicleLinks.length > 0) && (
          <section className="related-products-section" aria-label="قطعات مرتبط و خودروهای سازگار">
            {relatedProducts.length > 0 && (
              <>
                <div className="section-heading">
                  <div>
                    <span className="eyebrow">پیشنهاد کاتالوگ</span>
                    <h2>سایر قطعات مرتبط</h2>
                  </div>
                  {product.category?.slug && (
                    <a className="button button-outline" href={categoryHref(product.category.slug)}>
                      همهٔ قطعات {product.category.name} ←
                    </a>
                  )}
                </div>
                <div className="related-products-grid">
                  {relatedProducts.map((item: CardProduct) => (
                    <ProductCard
                      key={item.slug}
                      product={item}
                      heading="h3"
                      contact={{ tel: telHref(info), telegram: info.telegram, bale: info.bale }}
                    />
                  ))}
                </div>
              </>
            )}
            <div className="seo-inline-links">
              {compatibleVehicleLinks.map((vehicle) => (
                <a key={vehicle.slug} href={vehicle.href} className="vehicle-pill">
                  همهٔ لوازم یدکی {vehicle.name} ←
                </a>
              ))}
              <a href="/vehicles" className="button button-outline">
                فهرست همهٔ خودروهای ایرانی ←
              </a>
            </div>
          </section>
        )}
      </article>
      {/* has-nav stacks the bar above the quick-navigation buttons when the
          store coordinates are configured in the admin settings. */}
      <a
        className={
          info.nav.lat != null && info.nav.lng != null
            ? 'mobile-contact-bar has-nav'
            : 'mobile-contact-bar'
        }
        href={telHref(info)}
      >
        تماس سریع <span>برای استعلام قطعه</span> ←
      </a>
      <NavigationButton lat={info.nav.lat} lng={info.nav.lng} />
    </main>
  );
}
