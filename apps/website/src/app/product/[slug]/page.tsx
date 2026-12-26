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
  buildProductPageJsonLd,
  buildProductSeoMeta,
  categoryHref,
  formatGroupedPersian,
  formatPersianNumber,
  formatRial,
  normalizeDigits,
  serializeJsonLd,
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
import { UiIcon } from '../../UiIcon';
import { FlashSaleCountdown } from '../../FlashSaleCountdown';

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
  /** Active timed Flash Sale discount metadata. */
  flashSale?: {
    campaignTitle: string;
    endsAt: string;
    discountPercent: number;
    originalPrice?: string | null;
    salePrice?: string | null;
  } | null;
  /** Validated GS1 GTIN when a product carries a genuine manufacturer barcode. */
  gtin?: string | null;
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
  const statusLabel = availabilityLabels[product.availability] ?? 'استعلام موجودی';
  const isInStock = product.availability === 'in_stock' || product.availability === 'low_stock';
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
  const jsonLd = buildProductPageJsonLd({
    siteUrl,
    canonicalUrl,
    product: {
      name: product.name,
      code: product.code,
      description: product.description,
      partNumber: product.partNumber,
      price: product.price,
      availability: product.availability,
      category: product.category,
      brands: product.brands,
      images: product.images,
      specs,
      compatibilities: compatibilities.map((entry) => ({
        label: `${entry.model.make?.name ? `${entry.model.make.name} ` : ''}${entry.model.name}${
          entry.trim?.name?.trim() ? ` ${entry.trim.name.trim()}` : ''
        }`.trim(),
      })),
      gtin: product.gtin,
    },
    seoDescription: seo.description,
    storeName: info.name,
    availabilityLabel: statusLabel,
    breadcrumbItems,
    merchantPolicies: info.merchantPolicies,
  });
  // low_stock shares the in_stock styling so the page shows a clean binary state.
  const displayAvailability =
    product.availability === 'low_stock' ? 'in_stock' : product.availability;
  const hasPrice = product.price != null && String(product.price).trim() !== '';
  const phoneDisplay = primaryPhone(info) || 'شماره تماس ثبت نشده است';
  const waDigits = normalizeDigits(phoneDisplay).replace(/[^0-9]/g, '');
  const waNumber = waDigits.startsWith('0')
    ? `98${waDigits.slice(1)}`
    : waDigits.startsWith('98')
      ? waDigits
      : waDigits.startsWith('9')
        ? `98${waDigits}`
        : waDigits;
  const whatsappHref = waNumber
    ? `https://wa.me/${waNumber}?text=${encodeURIComponent(
        `سلام، درباره «${product.name}» (${product.code}) استعلام قیمت و موجودی می‌خواهم.`,
      )}`
    : '';
  const tomanLabel = hasPrice
    ? (() => {
        try {
          const rial = BigInt(String(product.price).replace(/[^0-9]/g, '') || '0');
          return `${formatGroupedPersian(rial / 10n)} تومان`;
        } catch {
          return '';
        }
      })()
    : '';
  const fullDescription = (product.description ?? '').trim();
  const showFullDescription = fullDescription && fullDescription !== seo.description;
  const inStockBrands = product.brands.filter((brand) => brand.inStock);
  return (
    <main className="shell">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />
      <PublicSubHeader context="آذین خودرو · میاندوآب" showContact={false} />
      <article className="product-page product-page--shop">
        <nav className="breadcrumb product-breadcrumb" aria-label="مسیر صفحه">
          <a href="/">خانه</a>
          <span className="breadcrumb-sep" aria-hidden="true"><UiIcon name="chevron-left" size={13} /></span>
          <a href="/vehicles">خودروهای ایرانی</a>
          {product.category?.slug && (
            <>
              <span className="breadcrumb-sep" aria-hidden="true"><UiIcon name="chevron-left" size={13} /></span>
              <a href={categoryHref(product.category.slug)}>{product.category.name}</a>
            </>
          )}
          <span className="breadcrumb-sep" aria-hidden="true"><UiIcon name="chevron-left" size={13} /></span>
          <span aria-current="page">{product.name}</span>
        </nav>

        <div className="product-shop-layout">
          <div className="product-shop-gallery">
            {product.images && product.images.length > 0 ? (
              <ProductGallery images={product.images} productName={product.name} />
            ) : (
              <div className="image-placeholder product-gallery-placeholder">تصویر محصول</div>
            )}
            <div className="product-gallery-badges" aria-label="ویژگی‌های محصول">
              <span className={`product-gallery-badge ${isInStock ? 'is-in' : 'is-out'}`}>
                <UiIcon name={isInStock ? 'check' : 'x'} size={13} /> {statusLabel}
              </span>
              {product.category?.name && (
                <span className="product-gallery-badge is-neutral">{product.category.name}</span>
              )}
              {inStockBrands.length > 0 && (
                <span className="product-gallery-badge is-neutral">
                  {formatPersianNumber(inStockBrands.length)} برند موجود
                </span>
              )}
            </div>
            {/* Design call: the product video lives in the media column,
                right under the gallery — install/review footage beside the
                product images, away from the purchase CTA flow. */}
            {product.aparatVideoId && (
              <AparatVideo videoId={product.aparatVideoId} title={`ویدئو: ${product.name}`} />
            )}
          </div>

          <aside className="product-buybox" aria-label="خرید و استعلام محصول">
            <p className="eyebrow product-buybox-eyebrow">
              {product.category?.slug ? (
                <a href={categoryHref(product.category.slug)}>{product.category.name}</a>
              ) : (
                (product.category?.name ?? 'کاتالوگ قطعات خودرو')
              )}
            </p>
            <h1>{product.name}</h1>
            <div className="product-meta-chips">
              <span className="product-meta-chip">
                کد محصول: <code dir="ltr">{product.code}</code>
              </span>
              {product.partNumber && (
                <span className="product-meta-chip">
                  شماره فنی: <code dir="ltr">{product.partNumber}</code>
                </span>
              )}
              {product.gtin && (
                <span className="product-meta-chip">
                  بارکد: <code dir="ltr">{product.gtin}</code>
                </span>
              )}
            </div>
            <p className="product-description">{seo.description}</p>
            <div className={`status product-status ${displayAvailability}`}>
              <span className="status-dot" />
              {statusLabel}
              {isInStock && inStockBrands.length > 0 && (
                <small>· {inStockBrands.map((brand) => brand.name).join('، ')}</small>
              )}
            </div>

            {product.flashSale && (
              <div className="product-flash-deal">
                <div className="product-flash-deal-head">
                  <span className="flash-discount-badge">
                    ٪{formatPersianNumber(product.flashSale.discountPercent)} تخفیف
                  </span>
                  <strong>{product.flashSale.campaignTitle}</strong>
                </div>
                <FlashSaleCountdown endsAt={product.flashSale.endsAt} />
              </div>
            )}

            {hasPrice ? (
              <div className="product-price product-price--shop">
                <small>قیمت روز انبار</small>
                <b>{formatRial(Number(product.price))}</b>
                {tomanLabel && <span className="product-price-toman">معادل {tomanLabel}</span>}
                {product.priceUpdatedAtJalali && (
                  <span className="price-update-badge">
                    قیمت به‌روز: {product.priceUpdatedAtJalali}
                  </span>
                )}
                {(product.brands?.length ?? 0) > 1 && <span>ارزان‌ترین برند موجود</span>}
              </div>
            ) : (
              <div className="product-price product-price--inquiry">
                <small>استعلام قیمت روز</small>
                <b>تماس بگیرید</b>
                <span>قیمت‌ها روزانه تغییر می‌کنند؛ مبلغ نهایی هنگام صدور فاکتور قطعی می‌شود.</span>
              </div>
            )}

            <div className="product-contact">
              <a className="product-phone product-phone--cta" href={telHref(info)}>
                <small>
                  {hasPrice ? 'تماس و ثبت سفارش' : 'تماس برای استعلام قیمت'}
                </small>
                <b dir="ltr">{phoneDisplay}</b>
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
                {whatsappHref && (
                  <a className="button button-whatsapp" href={whatsappHref} target="_blank" rel="noreferrer">
                    واتساپ
                  </a>
                )}
              </div>
            </div>

            <ul className="product-trust-row" aria-label="مزایای خرید از فروشگاه">
              <li>
                <span className="trust-icon-wrap" aria-hidden="true"><UiIcon name="truck" size={19} /></span>
                <span>ارسال به سراسر ایران</span>
              </li>
              <li>
                <span className="trust-icon-wrap" aria-hidden="true"><UiIcon name="shield-check" size={19} /></span>
                <span>ضمانت اصالت کالا</span>
              </li>
              <li>
                <span className="trust-icon-wrap" aria-hidden="true"><UiIcon name="rotate-ccw" size={19} /></span>
                <a href="/policies">مرجوعی آسان</a>
              </li>
            </ul>

            <div className="product-seller-card">
              <div className="product-seller-head">
                <span className="product-seller-avatar" aria-hidden="true">
                  س
                </span>
                <div>
                  <b>{info.name}</b>
                  <small>فروشندهٔ تخصصی قطعات خودرو</small>
                </div>
              </div>
              <dl className="product-seller-meta">
                {info.address && (
                  <div>
                    <dt>آدرس</dt>
                    <dd>{info.address}</dd>
                  </div>
                )}
                {info.workingHours && (
                  <div>
                    <dt>ساعات کاری</dt>
                    <dd>{info.workingHours}</dd>
                  </div>
                )}
                {info.shippingMethods.length > 0 && (
                  <div>
                    <dt>ارسال شهرستان</dt>
                    <dd>{info.shippingMethods.join('، ')}</dd>
                  </div>
                )}
              </dl>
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
              {hasPrice
                ? 'قیمت روز انبار است؛ مبلغ نهایی هنگام صدور فاکتور قطعی می‌شود.'
                : 'قیمت‌ها روزانه تغییر می‌کنند؛ مبلغ نهایی هنگام صدور فاکتور قطعی می‌شود.'}
            </p>
          </aside>
        </div>

        <div className="product-details">
          {showFullDescription && (
            <section className="product-detail-card" aria-label="توضیحات محصول">
              <h2>توضیحات محصول</h2>
              <p>{fullDescription}</p>
            </section>
          )}

          {specs.length > 0 && (
            <section className="specs-block product-detail-card" aria-label="مشخصات فنی">
              <h2>مشخصات فنی</h2>
              <dl className="product-specs-table">
                {specs.map((spec) => (
                  <div key={spec.label}>
                    <dt>{spec.label}</dt>
                    <dd>{spec.value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}

          {compatibilities.length > 0 && (
            <section className="compat-block product-detail-card" aria-label="خودروهای سازگار">
              <h2>خودروهای سازگار</h2>
              <p className="product-detail-lead">
                این قطعه برای خودروهای زیر تأیید شده است؛ برای مشاهدهٔ همهٔ قطعات هر خودرو روی
                آن کلیک کنید.
              </p>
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
            </section>
          )}

          {product.brands.length > 0 && (
            <section className="brands-block product-detail-card" aria-label="برندهای این قطعه">
              <h2>برندهای این قطعه ({formatPersianNumber(product.brands.length)} برند)</h2>
              <div className="brands-list product-brands-list">
                {product.brands.map((brand) => (
                  <a
                    key={brand.name}
                    href={`/brand/${encodeURIComponent(brand.name.replace(/[\s‌]+/g, '-'))}`}
                    className={brand.inStock ? 'brand-in' : 'brand-out'}
                  >
                    <UiIcon name={brand.inStock ? 'check' : 'x'} size={13} /> {brand.name}
                    <small>{brand.inStock ? 'موجود' : 'ناموجود'}</small>
                  </a>
                ))}
              </div>
            </section>
          )}

          <section className="product-detail-card product-shipping-card" aria-label="ارسال و مرجوعی">
            <h2>ارسال و مرجوعی</h2>
            <ul className="product-shipping-list">
              <li>
                <b>روش‌های ارسال:</b> {info.shippingMethods.join('، ')} — ارسال به سراسر ایران
                پس از ثبت سفارش و صدور فاکتور.
              </li>
              <li>
                <b>مرجوعی:</b> برای اطلاع از شرایط مرجوعی و ضمانت کالا، <a href="/policies">شرایط ارسال و مرجوعی</a> را
                مطالعه کنید.
              </li>
              <li>
                <b>ضمانت اصالت:</b> قطعات با برندهای شرکتی و معتبر تأمین می‌شوند؛ پیش از خرید
                برای اطمینان از سازگاری با خودروی خود تماس بگیرید.
              </li>
            </ul>
          </section>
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
                      <UiIcon name="arrow-left" size={14} /> همهٔ قطعات {product.category.name}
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
                  <UiIcon name="arrow-left" size={14} /> همهٔ لوازم یدکی {vehicle.name}
                </a>
              ))}
              <a href="/vehicles" className="button button-outline">
                <UiIcon name="arrow-left" size={14} /> فهرست همهٔ خودروهای ایرانی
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
        <span className="mobile-bar-icon" aria-hidden="true">
          <UiIcon name="phone" size={18} />
        </span>
        <span className="mobile-bar-text">
          تماس سریع<small>برای استعلام قطعه</small>
        </span>
      </a>
      <NavigationButton lat={info.nav.lat} lng={info.nav.lng} />
    </main>
  );
}
