import {
  DEFAULT_MERCHANT_POLICIES,
  extractAparatVideoId,
  parseGoogleTagSettings,
  parseStoreMerchantPolicies,
  parseStoreSlider,
  parseVehicleStoryLogos,
  parseSiteVerification,
  type GoogleTagSettings,
  type StoreMerchantPolicies,
  type StoreSliderSettings,
  type VehicleStoryLogosSettings,
  type SiteVerificationSettings,
  extractMapEmbedUrl,
  formatPersianNumber,
  normalizeDigits,
  parseCoordinate,
  STORE_GEO_COORDS,
  STORE_GOOGLE_MAPS_URL,
} from '@salimvand/shared';

/**
 * Shared, server-side storefront meta. Every SEO/landing page reads the same
 * /public/meta payload and renders the same contact/footer so that the phone
 * numbers and social IDs set in the admin panel actually appear on the site.
 */
export type StoreInfo = {
  name: string;
  phones: string[];
  address: string;
  open: string;
  close: string;
  workingHours: string;
  shippingMethods: string[];
  mapUrl: string;
  mapCode: string;
  googleMapsUrl: string;
  logoUrl: string;
  faviconUrl: string;
  /** Store coordinates for the mobile navigation button (Neshan / Balad). */
  nav: {
    lat: number | null;
    lng: number | null;
    app: 'neshan' | 'balad' | 'both';
  };
  /** Operator-editable header texts (logo tagline, CTA label, nav labels). */
  header: {
    tagline: string;
    cta: string;
    navCatalog: string;
    navVideo: string;
    navContact: string;
    heroHeadline: string;
    heroSubheadline: string;
    experienceYears: string;
    experienceLabel: string;
    /** Shows the hero's search/call buttons and years-of-experience line. Off by default. */
    showHeroActions: boolean;
  };
  telegram: string;
  bale: string;
  instagram: string;
  trustVideo: string | null;
  slider: StoreSliderSettings;
  /** Circular vehicle logos (mobile story row above the catalog search),
   * managed from panel settings; each links to its models' product list. */
  vehicleLogos: VehicleStoryLogosSettings;
  /** Search Console / Bing Webmaster verification tokens (panel settings);
   * empty strings mean "not configured" and render no meta tag. */
  verification: SiteVerificationSettings;
  /** Operator-editable search-engine metadata: the browser-tab title and the
   * meta description Google shows. Empty panel values fall back to defaults. */
  seo: {
    title: string;
    description: string;
  };
  /** Site-wide price display switch from the panel: when true, product prices
   * render on the storefront; when false (default) prices stay inquiry-only. */
  pricing: { showPrices: boolean };
  /** Google Merchant shipping & return policy settings from the panel.
   * Disabled by default so we never publish unverified claims to Google. */
  merchantPolicies: StoreMerchantPolicies;
  /** Operator-configured Google Tag / GTM settings from the panel, or null
   * when not saved yet (in which case env / default GTM-P4CGDZGR applies). */
  analytics: GoogleTagSettings | null;
};

/** Shown when the operator has not configured a map embed yet. Centered on the
 * verified Google Maps pin of فروشگاه آذین خودرو سلیم وند in میاندوآب (قوشاچای). */
export const DEFAULT_MAP_EMBED_URL =
  'https://www.openstreetmap.org/export/embed.html?bbox=46.078%2C36.959%2C46.098%2C36.979&layer=mapnik&marker=36.9692014%2C46.0884783';

export async function getStoreInfo(): Promise<StoreInfo> {
  const apiUrl = process.env.API_URL ?? 'https://api.salimvand.ir/api/v1';
  const fallback: StoreInfo = {
    name: 'فروشگاه آذین خودرو سلیم وند',
    phones: [],
    address: 'آذربایجان غربی، میاندوآب (قوشاچای)',
    open: '08:00',
    close: '22:00',
    workingHours: 'شنبه تا پنجشنبه · ۸ تا ۲۲',
    mapUrl: process.env.MAP_EMBED_URL ?? DEFAULT_MAP_EMBED_URL,
    mapCode: '',
    googleMapsUrl: STORE_GOOGLE_MAPS_URL,
    logoUrl: '',
    faviconUrl: '',
    nav: { lat: STORE_GEO_COORDS.lat, lng: STORE_GEO_COORDS.lng, app: 'both' },
    shippingMethods: ['باربری و پست پیشتاز'],
    header: {
      tagline: 'لوازم یدکی و قطعات خودرو',
      cta: 'تماس سریع',
      navCatalog: 'کاتالوگ',
      navVideo: 'تصاویر فروشگاه',
      navContact: 'تماس',
      heroHeadline: 'قطعهٔ ماشینت رو پیدا کن، بقیه‌اش با ماست.',
      heroSubheadline:
        'کاتالوگ زندهٔ قطعات یدکی خودروهای ایران خودرو و سایپا در میاندوآب (قوشاچای) با اعلام وضعیت موجودی و برندهای موجود در انبار.',
      experienceYears: '۱۸ سال',
      experienceLabel: 'سابقهٔ تأمین قطعات یدکی',
      showHeroActions: false,
    },
    telegram: 'https://t.me/',
    bale: 'https://ble.ir/',
    instagram: '',
    trustVideo: null,
    slider: { slides: [] },
    vehicleLogos: { logos: [] },
    verification: { google: '', bing: '' },
    seo: {
      title: 'لوازم یدکی و قطعات خودرو در میاندوآب (قوشاچای)',
      description:
        'فروشگاه آذین خودرو سلیم وند در میاندوآب (قوشاچای)، آذربایجان غربی؛ مرکز فروش و استعلام قیمت لوازم داخلی و قطعات خودروهای ایران خودرو و سایپا با ارسال به سراسر ایران.',
    },
    pricing: { showPrices: false },
    merchantPolicies: {
      shipping: { ...DEFAULT_MERCHANT_POLICIES.shipping },
      returns: { ...DEFAULT_MERCHANT_POLICIES.returns },
    },
    analytics: null,
  };
  try {
    const response = await fetch(`${apiUrl}/public/meta`, { next: { revalidate: 60 } });
    if (!response.ok) return fallback;
    const body = (await response.json()) as {
      data?: {
        profile?: Record<string, unknown>;
        trustVideo?: string | null;
        slider?: unknown;
        vehicleLogos?: unknown;
        verification?: unknown;
        pricing?: { showPrices?: boolean };
        merchantPolicies?: unknown;
        analytics?: unknown;
        telegram?: Record<string, unknown>;
        bale?: Record<string, unknown>;
      };
    };
    const data = body.data ?? {};
    const profile = data.profile ?? {};
    const rawPhones = asString(profile.phones ?? '');
    const phones = rawPhones
      .split(/[،,;]/)
      .map((item) => item.trim())
      .filter(Boolean);
    const open = asString(profile.open ?? '');
    const close = asString(profile.close ?? '');
    const telegramLink = asString((data.telegram ?? {}).link ?? '');
    const baleLink = asString((data.bale ?? {}).link ?? '');
    const instagram = normalizeInstagramUrl(asString(profile.instagram ?? ''));
    const mapUrl = asString(profile.mapUrl ?? '');
    const mapCode = asString(profile.mapCode ?? '');
    // Coordinates are parsed first: when the operator picks the automatic
    // map (or pastes nothing embeddable) the site still shows a real map
    // centered on the store instead of the hardcoded default.
    const navLat = parseCoordinate(asString(profile.navLat ?? ''));
    const navLng = parseCoordinate(asString(profile.navLng ?? ''));
    const { lat: resolvedLat, lng: resolvedLng } = normalizeIranCoordinates(navLat, navLng);
    const coordMapUrl = osmEmbedUrl(resolvedLat, resolvedLng);
    const pastedMapUrl = extractMapEmbedUrl(mapUrl, mapCode);
    const mapMode = asString(profile.mapSource ?? '') === 'coords' ? 'coords' : 'embed';
    const resolvedMapUrl =
      (mapMode === 'coords' && coordMapUrl) || pastedMapUrl || coordMapUrl || fallback.mapUrl;
    const rawGoogleMapsUrl = asString(profile.googleMapsUrl ?? '').trim();
    const googleMapsUrl = /^https?:\/\/\S+$/i.test(rawGoogleMapsUrl)
      ? rawGoogleMapsUrl
      : STORE_GOOGLE_MAPS_URL;
    const rawShipping = asString(profile.shippingMethods ?? '');
    const shippingMethods = rawShipping
      .split(/[،,;\n]/)
      .map((item) => item.trim())
      .filter(Boolean);
    const rawHeader = (profile.header ?? {}) as Record<string, unknown>;
    const headerText = (key: keyof StoreInfo['header'], fallbackValue: string) =>
      asString(rawHeader[key] ?? '').trim() || fallbackValue;
    const rawSeo = (profile.seo ?? {}) as Record<string, unknown>;
    const seoText = (key: keyof StoreInfo['seo'], fallbackValue: string) =>
      asString(rawSeo[key] ?? '').trim() || fallbackValue;
    return {
      name: asString(profile.name ?? '') || fallback.name,
      phones,
      address: asString(profile.address ?? '') || fallback.address,
      open,
      close,
      workingHours:
        open && close
          ? `${formatPersianNumber(open)} تا ${formatPersianNumber(close)} · شنبه تا پنجشنبه`
          : fallback.workingHours,
      shippingMethods: shippingMethods.length ? shippingMethods : fallback.shippingMethods,
      mapUrl: resolvedMapUrl,
      mapCode: mapCode && !pastedMapUrl ? mapCode : '',
      googleMapsUrl,
      logoUrl: asString(profile.logoUrl ?? ''),
      faviconUrl: asString(profile.faviconUrl ?? ''),
      nav: {
        lat: resolvedLat,
        lng: resolvedLng,
        app:
          asString(profile.navApp ?? '') === 'neshan' || asString(profile.navApp ?? '') === 'balad'
            ? (asString(profile.navApp) as 'neshan' | 'balad')
            : 'both',
      },
      header: {
        tagline: headerText('tagline', fallback.header.tagline),
        cta: headerText('cta', fallback.header.cta),
        navCatalog: headerText('navCatalog', fallback.header.navCatalog),
        navVideo: headerText('navVideo', fallback.header.navVideo),
        navContact: headerText('navContact', fallback.header.navContact),
        heroHeadline: headerText('heroHeadline', fallback.header.heroHeadline),
        heroSubheadline: headerText('heroSubheadline', fallback.header.heroSubheadline),
        experienceYears: headerText('experienceYears', fallback.header.experienceYears),
        experienceLabel: headerText('experienceLabel', fallback.header.experienceLabel),
        showHeroActions: rawHeader.showHeroActions === true,
      },
      telegram: telegramLink || fallback.telegram,
      bale: baleLink || fallback.bale,
      instagram: instagram || fallback.instagram,
      seo: {
        title: seoText('title', fallback.seo.title),
        description: seoText('description', fallback.seo.description),
      },
      // Operators paste either the bare hash or a full Aparat link — accept both.
      trustVideo: extractAparatVideoId(asString(data.trustVideo ?? '')) || null,
      slider: parseStoreSlider(data.slider) ?? { slides: [] },
      vehicleLogos: parseVehicleStoryLogos(data.vehicleLogos) ?? { logos: [] },
      verification: parseSiteVerification(data.verification) ?? { google: '', bing: '' },
      pricing: {
        showPrices: ((data.pricing ?? {}) as { showPrices?: unknown }).showPrices === true,
      },
      merchantPolicies: parseStoreMerchantPolicies(data.merchantPolicies) ?? {
        shipping: { ...DEFAULT_MERCHANT_POLICIES.shipping },
        returns: { ...DEFAULT_MERCHANT_POLICIES.returns },
      },
      analytics: parseGoogleTagSettings(data.analytics),
    };
  } catch {
    return fallback;
  }
}

/** Guards against operators swapping Latitude and Longitude in Iran
 * (Iran lies within ~25°–40° N and 44°–63° E; Miandoab is 36.97° N, 46.09° E).
 * When lat falls inside Iran's longitude range and lng inside its latitude range,
 * automatically swaps them back so JSON-LD and maps stay geographically valid. */
const INSTAGRAM_NON_PROFILE_PATHS = new Set(['p', 'reel', 'reels', 'explore', 'stories', 'tv', 'accounts']);

/**
 * Turns whatever the operator typed into the store's public Instagram profile
 * URL: a bare handle («salimvand» or «@salimvand»), a profile link, or a
 * www/mobile link. Anything else (post links, other sites, the old placeholder
 * «instagram.com/») returns an empty string so no broken or wrong `sameAs` is
 * published to Google.
 */
export function normalizeInstagramUrl(raw: string): string {
  const value = raw.trim();
  if (!value) return '';
  const handle = value.replace(/^@/, '');
  if (/^[A-Za-z0-9._]{1,30}$/.test(handle)) return `https://www.instagram.com/${handle}/`;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
  } catch {
    return '';
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m)\./, '');
  if (host !== 'instagram.com') return '';
  const first = url.pathname.split('/').filter(Boolean)[0] ?? '';
  if (!/^[A-Za-z0-9._]{1,30}$/.test(first) || INSTAGRAM_NON_PROFILE_PATHS.has(first.toLowerCase()))
    return '';
  return `https://www.instagram.com/${first}/`;
}

export function normalizeIranCoordinates(
  lat: number | null,
  lng: number | null,
): { lat: number; lng: number } {
  if (lat == null || lng == null) {
    return { lat: lat ?? STORE_GEO_COORDS.lat, lng: lng ?? STORE_GEO_COORDS.lng };
  }
  if (lat >= 44 && lat <= 64 && lng >= 24 && lng <= 40) {
    return { lat: lng, lng: lat };
  }
  return { lat, lng };
}

/** Ensures store title/description always include the local alias قوشاچای
 * (میاندوآب = قوشاچای) even when the admin panel still holds a short legacy string. */
export function enrichLocalSeoText(text: string, kind: 'title' | 'description'): string {
  const trimmed = text.trim();
  if (!trimmed) return trimmed;
  if (trimmed.includes('قوشاچای')) return trimmed;
  if (trimmed.includes('میاندوآب')) {
    return trimmed.replace(/میاندوآب(?!\s*\(قوشاچای\))/, 'میاندوآب (قوشاچای)');
  }
  return kind === 'title'
    ? `${trimmed} — میاندوآب (قوشاچای)`
    : `${trimmed} | فروشگاه آذین خودرو سلیم وند در میاندوآب (قوشاچای)`;
}

export function primaryPhone(info: StoreInfo): string {
  return info.phones[0] ?? '';
}

export function telHref(info: StoreInfo): string {
  // Operators type phone numbers with a Persian keyboard, so normalize the
  // digits before building the dial link — otherwise every character would be
  // stripped and the "quick call" buttons would go nowhere.
  const phone = normalizeDigits(primaryPhone(info)).replace(/[^0-9+]/g, '');
  return phone ? `tel:${phone}` : '#contact';
}

/** OpenStreetMap embed centered on the store coordinates. Unlike Google
 * embeds it renders for every visitor, so it backs the automatic map mode. */
function osmEmbedUrl(lat: number | null, lng: number | null): string {
  if (lat == null || lng == null) return '';
  return `https://www.openstreetmap.org/export/embed.html?bbox=${lng - 0.012}%2C${lat - 0.008}%2C${lng + 0.012}%2C${lat + 0.008}&layer=mapnik&marker=${lat}%2C${lng}`;
}

export function fullMapUrl(mapUrl: string, mapCode?: string): string {
  // Accepts whatever the operator pasted (full iframe tag, embed URL or a
  // bare pb code) and falls back to the default map when nothing embeds.
  return extractMapEmbedUrl(mapUrl, mapCode) || DEFAULT_MAP_EMBED_URL;
}

function asString(value: unknown): string {
  if (value == null) return '';
  if (Array.isArray(value)) return value.map(asString).join('، ');
  return String(value);
}
