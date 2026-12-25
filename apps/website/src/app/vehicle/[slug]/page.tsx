import { getCatalogPage } from '../../catalog-data';
import { catalogCanonicalPath, catalogPageNumber } from '../../catalog-pagination';
import { getStoreInfo, telHref } from '../../store-info';
import { PublicSubHeader, PublicFooter } from '../../PublicSubHeader';
import { VehicleSmartExplorer } from '../../VehicleSmartExplorer';
import {
  buildVehicleExplorerFaqs,
  buildVehicleSeo,
  buildVehicleTrimSeo,
  categoryHref,
  formatPersianNumber,
  normalizeDigits,
  normalizeVehicleKey,
  toAsciiDigits,
  toPersianDigits,
  vehicleMakeHref,
} from '@salimvand/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  buildProductItemListJsonLd,
  buildVehicleGroups,
  findVehicleBySlug,
  getStoreFilters,
} from '../../seo-helpers';
import { getVehicleExplorerData, type VehicleExplorerData } from '../../vehicle-explorer-data';
import { trackVisit } from '../../analytics';
import { UiIcon } from '../../UiIcon';

function decodeSlugSafe(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

async function loadVehiclePageData(
  rawSlug: string,
  sp: Record<string, string | undefined>,
): Promise<{
  slug: string;
  filters: Awaited<ReturnType<typeof getStoreFilters>>;
  explorer: VehicleExplorerData;
} | null> {
  const slug = decodeSlugSafe(rawSlug).trim();
  if (!slug) return null;
  const page = catalogPageNumber(sp.page);
  const filters = await getStoreFilters();
  const existingModelMatch = findVehicleBySlug(filters.vehicles, slug);

  // Determine how the slug maps to the explorer query:
  // 1) Exact existing model slug -> query by modelId + model slug
  // 2) Otherwise -> let smart explorer resolve trim slug (`ایران-خودرو-پژو-۲۰۶-تیپ-۵`),
  //    bare trim slug (`پژو-۲۰۶-تیپ-۵`), bare/family model slug (`پراید`, `پژو-۲۰۶`),
  //    or make slug (`ایران-خودرو`).
  const query = existingModelMatch
    ? {
        makeId: existingModelMatch.allGroups.find((g) => g.name === existingModelMatch.vehicle.makeName)?.id,
        modelId: existingModelMatch.vehicle.id,
        model: slug,
        year: sp.year,
        q: sp.q,
        categorySlug: sp.categorySlug,
        brandId: sp.brandId,
        inStock: sp.inStock === 'true',
        page,
        pageSize: 24,
        popularLimit: 8,
      }
    : {
        trim: slug,
        year: sp.year,
        q: sp.q,
        categorySlug: sp.categorySlug,
        brandId: sp.brandId,
        inStock: sp.inStock === 'true',
        page,
        pageSize: 24,
        popularLimit: 8,
      };

  // Pre-fetch fallback catalog page only if needed (when explorer endpoint is unavailable)
  const fallbackProducts =
    !existingModelMatch
      ? await getCatalogPage(new URLSearchParams({ page: String(page) })).catch(() => ({
          items: [],
          total: 0,
          totalPages: 1,
          page,
        }))
      : undefined;

  const explorer = await getVehicleExplorerData(query, {
    filters,
    products: fallbackProducts,
  });

  // If querying by `trim: slug` didn't match a trim (e.g. `/vehicle/پراید` or `/vehicle/ایران-خودرو`),
  // resolve as a bare/family model or make!
  if (!existingModelMatch && !explorer.selection.trim) {
    const byModelOrMake = await getVehicleExplorerData(
      {
        model: slug,
        year: sp.year,
        q: sp.q,
        categorySlug: sp.categorySlug,
        brandId: sp.brandId,
        inStock: sp.inStock === 'true',
        page,
        pageSize: 24,
        popularLimit: 8,
      },
      { filters, products: fallbackProducts },
    );
    if (byModelOrMake.selection.hasVehicleScope) {
      return { slug, filters, explorer: byModelOrMake };
    }
    const byMakeOnly = await getVehicleExplorerData(
      {
        make: slug,
        year: sp.year,
        q: sp.q,
        categorySlug: sp.categorySlug,
        brandId: sp.brandId,
        inStock: sp.inStock === 'true',
        page,
        pageSize: 24,
        popularLimit: 8,
      },
      { filters, products: fallbackProducts },
    );
    if (byMakeOnly.selection.hasVehicleScope) {
      return { slug, filters, explorer: byMakeOnly };
    }
    return null;
  }

  if (!existingModelMatch && !explorer.selection.hasVehicleScope) return null;
  return { slug, filters, explorer };
}

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}): Promise<Metadata> {
  const sp = await searchParams;
  const [data, info] = await Promise.all([
    loadVehiclePageData((await params).slug, sp),
    getStoreInfo(),
  ]);
  const siteUrl = (process.env.PUBLIC_SITE_URL ?? 'https://salimvand.ir').replace(/\/$/, '');
  if (!data) return { title: 'خودرو پیدا نشد', robots: { index: false, follow: true } };

  const city = info.address.split('،')[0]?.trim() || 'میاندوآب';
  const { selection } = data.explorer;
  const total = data.explorer.meta.total;
  const page = catalogPageNumber(sp.page);
  const canonicalPath = catalogCanonicalPath(
    `/vehicle/${encodeURIComponent(selection.trim?.slug ?? selection.model?.slug ?? selection.make?.slug ?? data.slug)}`,
    `page=${page}`,
  );

  // Case 1: Dedicated trim SEO page (e.g. `/vehicle/ایران-خودرو-پژو-۲۰۶-تیپ-۵`)
  if (selection.model && selection.trim) {
    const seo = buildVehicleTrimSeo({
      makeName: selection.make?.name ?? '',
      modelName: selection.model.name,
      trimName: selection.trim.name,
      productCount: total,
      storeName: info.name,
      city,
    });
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

  // Case 2: Model / family page (e.g. `/vehicle/ایران-خودرو-پژو-۲۰۶` or `/vehicle/پراید`)
  if (selection.model) {
    const seo = buildVehicleSeo({
      makeName: selection.make?.name ?? 'خودروهای ایرانی',
      modelName: selection.isFamilyMatch ? selection.label : selection.model.name,
      productCount: total,
      storeName: info.name,
      city,
    });
    return {
      title: selection.isFamilyMatch ? `لوازم یدکی و همهٔ قطعات ${selection.label}` : seo.title,
      description: seo.description,
      keywords: [
        ...seo.keywords,
        `همه قطعات ${selection.label}`,
        `قطعات پرمصرف ${selection.label}`,
      ],
      alternates: { canonical: `${siteUrl}${canonicalPath}` },
      openGraph: {
        type: 'website',
        locale: 'fa_IR',
        siteName: info.name,
        title: `${selection.isFamilyMatch ? `لوازم یدکی و همهٔ قطعات ${selection.label}` : seo.title} | ${info.name}`,
        description: seo.description,
        url: `${siteUrl}${canonicalPath}`,
      },
      twitter: {
        card: 'summary_large_image',
        title: `${selection.isFamilyMatch ? `لوازم یدکی و همهٔ قطعات ${selection.label}` : seo.title} | ${info.name}`,
        description: seo.description,
      },
      robots: { index: true, follow: true },
    };
  }

  // Case 3: Make page (e.g. `/vehicle/ایران-خودرو` or `/vehicle/سایپا`)
  const makeName = selection.make?.name ?? data.slug;
  const title = `لوازم یدکی و قطعات ${makeName}`;
  const description = `فهرست کامل لوازم یدکی، قطعات پرمصرف و لوازم داخل کابین خودروهای ${makeName} در ${info.name} ${city} (قوشاچای) با ارسال به سراسر ایران.`;
  return {
    title,
    description,
    keywords: [`لوازم یدکی ${makeName}`, `قطعات ${makeName}`, `لوازم یدکی خودرو ${city}`, info.name],
    alternates: { canonical: `${siteUrl}${canonicalPath}` },
    openGraph: {
      type: 'website',
      locale: 'fa_IR',
      siteName: info.name,
      title: `${title} | ${info.name}`,
      description,
      url: `${siteUrl}${canonicalPath}`,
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
  const sp = await searchParams;
  const [data, info] = await Promise.all([
    loadVehiclePageData((await params).slug, sp),
    getStoreInfo(),
  ]);
  if (!data) notFound();

  const { slug, filters, explorer } = data;
  const { selection } = explorer;
  const activeSlug = selection.trim?.slug ?? selection.model?.slug ?? selection.make?.slug ?? slug;
  trackVisit(`/vehicle/${encodeURIComponent(activeSlug)}`);

  const siteUrl = (process.env.PUBLIC_SITE_URL ?? 'https://salimvand.ir').replace(/\/$/, '');
  const canonicalUrl = `${siteUrl}/vehicle/${encodeURIComponent(activeSlug)}`;
  const city = info.address.split('،')[0]?.trim() || 'میاندوآب';
  const groups = buildVehicleGroups(filters.vehicles);
  const sameMakeGroup = selection.make
    ? groups.find((group) => group.name === selection.make?.name) ?? null
    : null;
  const otherMakes = selection.make
    ? groups.filter((group) => group.name !== selection.make?.name)
    : groups;

  const vehicleLabelForFaq = selection.label || selection.model?.name || selection.make?.name || 'خودروهای ایرانی';
  const faqs = buildVehicleExplorerFaqs({
    vehicleLabel: vehicleLabelForFaq,
    makeName: selection.make?.name,
    storeName: info.name,
    city,
  });

  // Compute SEO title, H1, intro text, and structured data cleanly for all 3 vehicle levels
  let seoTitle = '';
  let seoDescription = '';
  let introText = '';
  let h1Text = '';
  let eyebrowText = '';
  let subHeaderContext = 'لوازم یدکی خودروهای ایرانی';

  if (selection.model && selection.trim) {
    const trimSeo = buildVehicleTrimSeo({
      makeName: selection.make?.name ?? '',
      modelName: selection.model.name,
      trimName: selection.trim.name,
      year: selection.year,
      productCount: explorer.meta.total,
      storeName: info.name,
      city,
    });
    seoTitle = trimSeo.title;
    seoDescription = trimSeo.description;
    introText = trimSeo.introText;
    h1Text = trimSeo.heading;
    eyebrowText = `لوازم یدکی ${selection.make?.name ?? 'خودروهای ایرانی'} · ${selection.trim.name}`;
    subHeaderContext = `لوازم یدکی ${selection.model.name} ${selection.trim.name}`;
  } else if (selection.model) {
    const modelLabel = selection.isFamilyMatch ? selection.label : selection.model.name;
    const modelSeo = buildVehicleSeo({
      makeName: selection.make?.name ?? 'خودروهای ایرانی',
      modelName: modelLabel,
      productCount: explorer.meta.total,
      storeName: info.name,
      city,
    });
    const modelAscii = normalizeDigits(modelLabel);
    const modelPersian = toPersianDigits(modelLabel);
    const headingModelLabel =
      modelAscii !== modelPersian ? `${modelAscii} (${modelPersian})` : modelAscii;
    seoTitle = selection.isFamilyMatch ? `لوازم یدکی و همهٔ قطعات ${selection.label}` : modelSeo.title;
    seoDescription = modelSeo.description;
    introText = modelSeo.introText;
    h1Text = selection.isFamilyMatch
      ? `همهٔ قطعات ${headingModelLabel}`
      : `لوازم یدکی و قطعات ${headingModelLabel}`;
    eyebrowText = selection.make?.name ? `لوازم یدکی ${selection.make.name}` : 'لوازم یدکی خودروهای ایرانی';
    subHeaderContext = selection.make?.name ? `لوازم یدکی ${selection.make.name}` : 'لوازم یدکی هر خودرو';
  } else {
    const makeName = selection.make?.name ?? slug;
    seoTitle = `لوازم یدکی و قطعات ${makeName}`;
    seoDescription = `فهرست کامل لوازم یدکی، قطعات پرمصرف و لوازم داخل کابین خودروهای ${makeName} در ${info.name} ${city} (قوشاچای) با ارسال به سراسر ایران.`;
    introText = `در این صفحه می‌توانید همهٔ مدل‌ها، تیپ‌ها و قطعات یدکی و پرمصرف خودروهای ${makeName} را مشاهده کنید و بر اساس مدل و سال ساخت، قطعهٔ مناسب را انتخاب کنید.`;
    h1Text = `لوازم یدکی و قطعات ${makeName}`;
    eyebrowText = `کاتالوگ تخصصی ${makeName}`;
    subHeaderContext = `لوازم یدکی ${makeName}`;
  }

  const itemList = buildProductItemListJsonLd(explorer.products, siteUrl);
  const breadcrumbItems: Array<{ '@type': 'ListItem'; position: number; name: string; item: string }> = [
    { '@type': 'ListItem', position: 1, name: 'خانه', item: siteUrl },
    { '@type': 'ListItem', position: 2, name: 'لوازم یدکی هر خودرو', item: `${siteUrl}/vehicles` },
  ];
  if (selection.make) {
    breadcrumbItems.push({
      '@type': 'ListItem',
      position: breadcrumbItems.length + 1,
      name: selection.make.name,
      item: `${siteUrl}${vehicleMakeHref(selection.make.name)}`,
    });
  }
  if (selection.model) {
    breadcrumbItems.push({
      '@type': 'ListItem',
      position: breadcrumbItems.length + 1,
      name: selection.model.name,
      item: `${siteUrl}/vehicle/${encodeURIComponent(selection.model.slug)}`,
    });
  }
  if (selection.trim) {
    breadcrumbItems.push({
      '@type': 'ListItem',
      position: breadcrumbItems.length + 1,
      name: selection.trim.name,
      item: canonicalUrl,
    });
  } else if (!selection.model && selection.make) {
    breadcrumbItems.push({
      '@type': 'ListItem',
      position: breadcrumbItems.length + 1,
      name: `لوازم یدکی ${selection.make.name}`,
      item: canonicalUrl,
    });
  }

  const carJsonLd = {
    '@type': 'Car',
    name: selection.label,
    ...(selection.make
      ? { manufacturer: { '@type': 'Organization', name: selection.make.name } }
      : {}),
    ...(selection.trim ? { vehicleConfiguration: selection.trim.name } : {}),
    ...(selection.productionFrom ? { productionDate: String(selection.productionFrom) } : {}),
  };

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        '@id': `${canonicalUrl}#webpage`,
        name: seoTitle,
        description: seoDescription,
        url: canonicalUrl,
        isPartOf: { '@type': 'WebSite', name: info.name, url: siteUrl },
        about: carJsonLd,
      },
      ...(itemList ? [{ ...itemList, '@context': undefined }] : []),
      {
        '@type': 'FAQPage',
        mainEntity: faqs.map((faq) => ({
          '@type': 'Question',
          name: faq.question,
          acceptedAnswer: { '@type': 'Answer', text: faq.answer },
        })),
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: breadcrumbItems,
      },
    ],
  };

  const contact = { tel: telHref(info), telegram: info.telegram, bale: info.bale };
  const selectedTreeMake = selection.make
    ? explorer.tree.find((mk) => mk.id === selection.make?.id) ?? null
    : null;

  return (
    <main className="shell">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <PublicSubHeader context={subHeaderContext} />
      <section className="catalog vehicle-catalog-page" id="catalog">
        <nav className="breadcrumb" aria-label="مسیر صفحه">
          <a href="/">خانه</a>
          <span className="breadcrumb-sep" aria-hidden="true"><UiIcon name="chevron-left" size={13} /></span>
          <a href="/vehicles">لوازم یدکی هر خودرو</a>
          {selection.make && (
            <>
              <span className="breadcrumb-sep" aria-hidden="true"><UiIcon name="chevron-left" size={13} /></span>
              <a href={vehicleMakeHref(selection.make.name)}>{selection.make.name}</a>
            </>
          )}
          {selection.model && (
            <>
              <span className="breadcrumb-sep" aria-hidden="true"><UiIcon name="chevron-left" size={13} /></span>
              {selection.trim ? (
                <a href={`/vehicle/${encodeURIComponent(selection.model.slug)}`}>
                  {selection.model.name}
                </a>
              ) : (
                <span>{selection.model.name}</span>
              )}
            </>
          )}
          {selection.trim && (
            <>
              <span className="breadcrumb-sep" aria-hidden="true"><UiIcon name="chevron-left" size={13} /></span>
              <span>{selection.trim.name}</span>
            </>
          )}
        </nav>

        <header className="seo-page-hero">
          <p className="eyebrow">{eyebrowText}</p>
          <h1>{h1Text}</h1>
          <p className="seo-page-lead">{introText}</p>
          <div className="seo-hub-stats">
            <span className="category-stat-badge">
              <strong>{formatPersianNumber(explorer.meta.total)}</strong> قطعه ثبت‌شده
            </span>
            {selection.productionFrom && selection.productionTo && (
              <span className="category-stat-badge">
                سال ساخت: {toPersianDigits(String(selection.productionFrom))} تا{' '}
                {toPersianDigits(String(selection.productionTo))}
              </span>
            )}
            <a className="button button-primary" href={telHref(info)}>
              استعلام قیمت و موجودی تلفنی
            </a>
            <a className="button button-outline" href="/vehicles">
              <UiIcon name="arrow-left" size={15} /> انتخاب هوشمند لوازم یدکی هر خودرو
            </a>
          </div>
        </header>

        {/* Dedicated Smart Vehicle Explorer + SSR «قطعات پرمصرف و پرفروش این خودرو» */}
        <VehicleSmartExplorer
          initialData={explorer}
          contact={contact}
          mode="vehicle"
          initialQuery={{
            model: selection.model?.slug,
            trim: selection.trim?.slug ?? (!selection.model ? selection.make?.slug : undefined),
            year: sp.year,
            q: sp.q,
            categorySlug: sp.categorySlug,
            brandId: sp.brandId,
            inStock: sp.inStock === 'true',
          }}
          headingLevel="h2"
          storeName={info.name}
          hideEmptyCatalogBox={explorer.products.length === 0}
        />

        {/* Explicit rich inquiry fallback box when 0 products are listed */}
        {explorer.products.length === 0 && (
          <div className="vehicle-empty-rich">
            <h2>استعلام و سفارش قطعات و لوازم داخلی {selection.label}</h2>
            <p>
              برای اطلاع از موجودی انبار، قیمت روز و سفارش انواع لوازم یدکی و لوازم داخل کابین{' '}
              {selection.label}
              {selection.make ? ` (${selection.make.name})` : ''}، همین حالا با فروشگاه آذین خودرو سلیم
              وند تماس بگیرید یا از طریق پیام‌رسان‌ها پیام دهید. ارسال به سراسر ایران با باربری و
              پست پیشتاز انجام می‌شود.
            </p>
            <div className="seo-inline-links">
              <a href={telHref(info)} className="button button-primary">
                <UiIcon name="phone" size={15} /> تماس برای استعلام {selection.label}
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
                <UiIcon name="arrow-left" size={15} /> مشاهدهٔ کاتالوگ کل قطعات
              </a>
            </div>
          </div>
        )}

        {/* Make-only model grid when browsing /vehicle/ایران-خودرو or /vehicle/سایپا */}
        {selection.make && !selection.model && selectedTreeMake && selectedTreeMake.models.length > 0 && (
          <div className="make-group-card" style={{ marginTop: 24 }}>
            <h2 className="make-group-title">مدل‌های {selectedTreeMake.name}</h2>
            <div className="vehicle-pill-list">
              {selectedTreeMake.models.map((model) => (
                <a key={model.id} href={model.href} className="vehicle-pill">
                  قطعات {model.name}
                  {model.productCount > 0 ? ` (${formatPersianNumber(model.productCount)})` : ''}
                </a>
              ))}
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
                  className={`vehicle-pill ${model.slug === selection.model?.slug ? 'is-active' : ''}`}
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

        {filters.categories.length > 0 && (
          <div className="category-directory-block">
            <h3 className="category-directory-title">
              دسته‌بندی‌های قطعات مناسب {selection.label}
            </h3>
            <nav className="category-pill-grid" aria-label="دسته‌بندی قطعات">
              {filters.categories.map((category) => (
                <a key={category.id} href={categoryHref(category.slug)} className="category-pill">
                  {category.name}
                </a>
              ))}
            </nav>
          </div>
        )}

        <section className="local-faq-section">
          <h2>سؤالات متداول لوازم یدکی {selection.label}</h2>
          <div className="local-faq-grid">
            {faqs.map((faq) => (
              <div key={faq.question} className="local-faq-card">
                <h3>{faq.question}</h3>
                <p>{faq.answer}</p>
              </div>
            ))}
          </div>
        </section>
      </section>
      <PublicFooter />
    </main>
  );
}
