import { LoadMoreProducts } from './LoadMoreProducts';
import { getCatalogPage } from './catalog-data';
import {
  catalogCanonicalPath,
  isFilteredCatalogSearch,
  type CatalogPage,
} from './catalog-pagination';
import { CatalogFilters } from './CatalogFilters';
import { ThemeToggle } from './ThemeToggle';
import { NavigationButton } from './NavigationButton';
import { APP_NAME, STORE_BRAND, formatPersianNumber, serializeJsonLd } from '@salimvand/shared';
import { buildProductItemListJsonLd } from './seo-helpers';
import { StoreSlider } from './StoreSlider';
import { enrichLocalSeoText, getStoreInfo, telHref, type StoreInfo } from './store-info';
import { StoreContact } from './PublicSubHeader';
import { VehicleDirectory } from './VehicleDirectory';
import { VehicleStoryLogos, type VehicleStoryItem } from './VehicleStoryLogos';
import { ActiveFlashSaleBanner, type ActiveFlashSaleCampaign } from './ActiveFlashSaleBanner';
import { trackVisit } from './analytics';
import { UiIcon } from './UiIcon';
import { PARTNER_PORTAL_VISIBLE } from './partner-portal';

const apiUrl = process.env.API_URL ?? 'https://api.salimvand.ir/api/v1';
type Filter = { id: string; name: string; slug?: string };
type Vehicle = {
  id: string;
  name: string;
  models: Array<{ id: string; name: string; trims?: Array<{ id: string; name: string }> }>;
};
const emptyFilters = {
  categories: [] as Filter[],
  brands: [] as Filter[],
  vehicles: [] as Vehicle[],
};

// Defensive normalizers: the public API returns operator-controlled JSON from the
// database, so its shape cannot be trusted. These guards keep the render from
// throwing (which would surface as a 500 "Internal Server Error") when a field is
// missing or comes back as the wrong type (e.g. phones stored as an array).
function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

async function getProducts(query: string): Promise<CatalogPage> {
  try {
    return await getCatalogPage(new URLSearchParams(query));
  } catch {
    return { items: [], total: 0, totalPages: 0, page: 1 };
  }
}
async function getActiveFlashSales(): Promise<ActiveFlashSaleCampaign[]> {
  try {
    const response = await fetch(`${apiUrl}/public/flash-sales/active`, { next: { revalidate: 60 } });
    if (!response.ok) return [];
    const body = (await response.json()) as { data?: { campaigns?: ActiveFlashSaleCampaign[] } };
    return asArray<ActiveFlashSaleCampaign>(body.data?.campaigns).filter((c) => Array.isArray(c.items) && c.items.length > 0);
  } catch {
    return [];
  }
}
async function getFilters(): Promise<typeof emptyFilters> {
  try {
    const response = await fetch(`${apiUrl}/public/filters`, { next: { revalidate: 300 } });
    if (!response.ok) return emptyFilters;
    const body = (await response.json()) as { data?: Partial<typeof emptyFilters> };
    const data = body.data ?? {};
    return {
      categories: asArray(data.categories),
      brands: asArray(data.brands),
      vehicles: asArray(data.vehicles),
    };
  } catch {
    return emptyFilters;
  }
}
type StoreMeta = {
  profile?: {
    name?: string;
    phones?: string;
    address?: string;
    open?: string;
    close?: string;
    mapUrl?: string;
    instagram?: string;
  };
  trustVideo?: string | null;
  telegram?: { link?: string; username?: string };
  bale?: { link?: string; username?: string };
};
// Retained as a light wrapper on the shared server-side store info so the
// homepage and every SEO landing page read the exact same operator-configured
// contact/social/map data (phones, telegram, bale, instagram, map, hours).
const getMeta = async (): Promise<StoreMeta> => {
  const info = await getStoreInfo();
  return {
    profile: {
      name: info.name,
      phones: info.phones.join('، '),
      address: info.address,
      open: info.open,
      close: info.close,
      mapUrl: info.mapUrl,
      instagram: info.instagram,
    },
    trustVideo: info.trustVideo,
    telegram: { link: info.telegram },
    bale: { link: info.bale },
  } as StoreMeta;
};

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  // The home title/description are operator-editable from the panel
  // (Settings → Store information → SEO); store-info applies the fallbacks.
  const info = await getStoreInfo();
  const params = await searchParams;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params))
    if (typeof value === 'string') query.set(key, value);
  const localSeoTitle = enrichLocalSeoText(info.seo.title, 'title');
  const localSeoDescription = enrichLocalSeoText(info.seo.description, 'description');
  const rawCity = info.address.split(/[،\-]/)[0]?.trim() || '';
  const city = rawCity && rawCity.length <= 25 ? rawCity : 'میاندوآب';
  // Thin filtered views (free-text search, story-logo landings) canonicalize
  // to the home catalog and stay out of the index (follow still passes equity).
  const filteredSearch = isFilteredCatalogSearch(query);
  return {
    alternates: {
      canonical: filteredSearch ? '/' : catalogCanonicalPath('/', query.toString()),
    },
    ...(filteredSearch ? { robots: { index: false, follow: true } } : {}),
    title: localSeoTitle,
    description: localSeoDescription,
    keywords: [
      'لوازم یدکی خودروهای ایرانی',
      'قطعات خودرو ایران خودرو',
      'قطعات خودرو سایپا',
      'لوازم داخلی خودرو',
      'لوازم داخل کابین خودرو',
      'قطعات پژو 206',
      'قطعات پژو 405',
      'قطعات پراید',
      'قطعات سمند',
      'قطعات دنا',
      'قطعات تیبا',
      'قطعات ساینا',
      `لوازم یدکی خودرو ${city}`,
      'لوازم یدکی خودرو میاندوآب',
      'لوازم یدکی خودرو قوشاچای',
      'لوازم داخلی خودرو میاندوآب',
      'لوازم داخلی خودرو قوشاچای',
      'بهترین لوازم یدکی خودرو در میاندوآب',
      'فروشگاه آذین خودرو سلیم وند',
      info.name,
    ],
    openGraph: {
      title: localSeoTitle.includes(info.name) ? localSeoTitle : `${localSeoTitle} | ${info.name}`,
      description: localSeoDescription,
    },
  };
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  trackVisit('/');
  const params = await searchParams;
  const query = new URLSearchParams();
  for (const key of [
    'q',
    'categoryId',
    'vehicleMakeId',
    'vehicleModelId',
    'vehicleModelIds',
    'vehicleTrimId',
    'brandId',
    'page',
  ])
    if (params[key]) query.set(key, params[key]!);
  if (params.inStock === 'true') query.set('inStock', 'true');
  const [products, filters, meta, info, flashSales] = await Promise.all([
    getProducts(query.toString()),
    getFilters(),
    getMeta(),
    getStoreInfo(),
    getActiveFlashSales(),
  ]);
  // vehicleMakeId only scopes the cascading vehicle dropdowns; the API filters
  // by model/trim, so it is not part of the products query.
  // Mobile vehicle story logos (panel settings): keep only models that still
  // exist so a logo never links to an empty catalog.
  const vehicleNameById = new Map(
    filters.vehicles.flatMap((make) =>
      make.models.map((model) => [model.id, `${make.name} · ${model.name}`] as const),
    ),
  );
  const activeStoryIds = new Set(
    (params.vehicleModelIds ?? '').split(',').map((id) => id.trim()).filter(Boolean),
  );
  const vehicleStoryItems: VehicleStoryItem[] = info.vehicleLogos.logos.flatMap((logo) => {
    const ids = logo.vehicleModelIds.filter((id) => vehicleNameById.has(id));
    if (!ids.length) return [];
    return [
      {
        src: logo.path,
        href: `/?vehicleModelIds=${ids.join(',')}#catalog`,
        label: ids.map((id) => vehicleNameById.get(id)).join('، '),
        // The gradient ring shows only on the currently selected logo.
        active:
          activeStoryIds.size === ids.length && ids.every((id) => activeStoryIds.has(id)),
      },
    ];
  });
  const telegram = info.telegram;
  const bale = info.bale;
  const instagram = info.instagram;
  const siteUrl = (process.env.PUBLIC_SITE_URL ?? 'https://salimvand.ir').replace(/\/+$/, '');
  const itemListJsonLd = buildProductItemListJsonLd(products.items, siteUrl);
  return (
    <main className="site-shell">
      {itemListJsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(itemListJsonLd) }}
        />
      )}
      <header className="site-header">
        <a className="brand-lockup" href="/">
          {info.logoUrl ? (
            <img className="brand-logo" src={info.logoUrl} alt={info.name} />
          ) : (
            <span className="brand-mark">س</span>
          )}
          <span>
            <strong>{APP_NAME}</strong>
            <small>{info.header.tagline}</small>
          </span>
        </a>
        <nav className="desktop-nav">
          <a href="#catalog">{info.header.navCatalog}</a>
          <a href="/vehicles">لوازم یدکی هر خودرو</a>
          {PARTNER_PORTAL_VISIBLE && <a href="/wholesale">پنل همکاران و تعمیرکاران</a>}
          <a href="#video">{info.header.navVideo}</a>
          <a href="/location/miandoab">فروشگاه</a>
          <a href="#contact">{info.header.navContact}</a>
        </nav>
        <div className="header-tools">
          <ThemeToggle />
          <a className="button button-primary header-cta" href={telHref(info)}>
            {info.header.cta}
          </a>
        </div>
      </header>
      <section className={`hero-section${info.header.showHeroActions ? '' : ' hero-section--no-actions'}`}>
        <div className="hero-copy">
          <span className="eyebrow">{STORE_BRAND} · میاندوآب (قوشاچای)</span>
          <h1>{info.header.heroHeadline}</h1>
          <p>{info.header.heroSubheadline}</p>
          {info.header.showHeroActions && (
            <>
              <div className="hero-actions">
                <a className="button button-light" href="#catalog">
                  جست‌وجوی قطعه <UiIcon name="arrow-left" size={16} />
                </a>
                <a className="button button-outline-light" href={telHref(info)}>
                  تماس سریع
                </a>
              </div>
              <div className="hero-trust">
                <b>{info.header.experienceYears}</b>
                <span>{info.header.experienceLabel}</span>
              </div>
            </>
          )}
        </div>
        <div className="hero-visual">
          <StoreSlider slides={info.slider.slides} storeName={info.name} />
        </div>
      </section>
      <VehicleStoryLogos items={vehicleStoryItems} />
      <section className="trust-strip">
        <span>لوازم یدکی خودرو در میاندوآب (قوشاچای)</span>
        <a href="/vehicles">لوازم یدکی هر خودرو (انتخاب هوشمند)</a>
        <a href={`/vehicle/${encodeURIComponent('ایران-خودرو-پژو-۲۰۶-تیپ-۵')}`}>قطعات پژو ۲۰۶ تیپ ۵</a>
        <a href={`/vehicle/${encodeURIComponent('پراید')}`}>همهٔ قطعات پراید</a>
        <a href="/location/miandoab"><UiIcon name="map-pin" size={14} /> آدرس و گوگل‌مپ فروشگاه</a>
      </section>
      <ActiveFlashSaleBanner initialCampaigns={flashSales} />
      <section className="catalog-section" id="catalog">
        {' '}
        {/* No per-query key here: CatalogFilters is fully controlled from
            `params`, so it updates in place across soft navigations instead
            of remounting (the remount duplicated the sticky search bar). */}
        <CatalogFilters filters={filters} params={params} />
        {products.items.length ? (
          <LoadMoreProducts
            key={query.toString()}
            initial={products}
            query={query.toString()}
            contact={{ tel: telHref(info), telegram: info.telegram, bale: info.bale }}
          />
        ) : (
          <div className="empty-state">
            <b>قطعه‌ای با این مشخصات پیدا نشد.</b>
            <span>فیلترها را پاک کنید یا عبارت دیگری جست‌وجو کنید.</span>
            <a href="/#catalog">پاک کردن فیلترها</a>
          </div>
        )}
      </section>
      <VehicleDirectory vehicles={filters.vehicles} categories={filters.categories} />
      <section className="seo-about-section">
        <h2>فروشگاه لوازم یدکی و قطعات خودروهای ایرانی سلیم وند در میاندوآب (قوشاچای)</h2>
        <p>
          فروشگاه آذین خودرو سلیم وند در میاندوآب (قوشاچای)، آذربایجان غربی، از فروشگاه‌های تخصصی و
          شناخته‌شدهٔ تأمین انواع لوازم داخلی خودرو، لوازم داخل کابین و قطعات یدکی خودروهای ایران
          خودرو و سایپا از جمله پژو ۲۰۶، پژو ۴۰۵، پژو پارس، ۲۰۷، سمند، دنا، تارا، رانا، پراید، تیبا،
          ساینا و نیسان است. قطعات موجود در انبار به همراه برندهای شرکتی و معتبر معرفی شده‌اند و
          برای خرید حضوری در میاندوآب (قوشاچای) یا استعلام قیمت روز و ارسال به سراسر ایران (باربری و
          پست پیشتاز) می‌توانید مستقیم با فروشگاه در تماس باشید.
        </p>
        <div className="seo-inline-links">
          <a href="/vehicles" className="button button-outline">
            <UiIcon name="arrow-left" size={15} /> فهرست کامل خودروهای ایرانی
          </a>
          <a href="/location/miandoab" className="button button-outline">
            <UiIcon name="arrow-left" size={15} /> آدرس، تلفن و راهنمای فروشگاه میاندوآب (قوشاچای)
          </a>
          <a
            href={info.googleMapsUrl}
            className="button button-maps"
            target="_blank"
            rel="noopener noreferrer"
          >
            <UiIcon name="map-pin" size={15} /> مشاهده در گوگل‌مپ
          </a>
        </div>
      </section>
      <StoreContact info={info} variant="home" />
      <footer className="site-footer">
        <span>
          © {formatPersianNumber(new Date().getFullYear())} {STORE_BRAND}
        </span>
        <nav aria-label="پیوندهای فوتر">
          <a href="#catalog">کاتالوگ قطعات</a>
          <a href="/vehicles">خودروهای ایرانی</a>
          {PARTNER_PORTAL_VISIBLE && <a href="/wholesale">پنل تعمیرکاران و همکاران</a>}
          <a href="/location/miandoab">فروشگاه میاندوآب (قوشاچای)</a>
          <a href="#video">ویدئوی فروشگاه</a>
          <a href="#contact">تماس و آدرس</a>
          {/^https?:\/\/.+/.test(telegram) && (
            <a href={telegram} rel="noreferrer">
              تلگرام
            </a>
          )}
          {/^https?:\/\/.+/.test(bale) && (
            <a href={bale} rel="noreferrer">
              بله
            </a>
          )}
          {/^https?:\/\/.+/.test(instagram) && (
            <a href={instagram} rel="me noopener noreferrer" target="_blank">
              اینستاگرام
            </a>
          )}
        </nav>
        <span>قیمت‌ها روزانه تغییر می‌کنند · مبلغ نهایی هنگام صدور فاکتور قطعی است.</span>
      </footer>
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
