import type { Metadata, Viewport } from 'next';
import {
  buildGoogleTagSnippet,
  buildStoreGraphJsonLd,
  resolveGoogleTagId,
  serializeJsonLd,
  STORE_GOOGLE_MAPS_CID_URL,
  STORE_GOOGLE_MAPS_URL,
  toAbsoluteUrl,
} from '@salimvand/shared';
import { enrichLocalSeoText, getStoreInfo } from './store-info';
import 'vazirmatn/Vazirmatn-font-face.css';
import './styles.css';

const SITE_THEME_COLOR = '#071c30';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: SITE_THEME_COLOR,
};

// The favicon is operator-configurable from the admin settings; read the same
// store meta as the pages so the browser tab icon follows the panel.
// The title/description come from the panel too (store.profile.seo) so the
// browser tab is never a hard-coded string.
export async function generateMetadata(): Promise<Metadata> {
  const info = await getStoreInfo();
  const base = (process.env.PUBLIC_SITE_URL ?? 'https://salimvand.ir').replace(/\/+$/, '');
  const localSeoTitle = enrichLocalSeoText(info.seo.title, 'title');
  const localSeoDescription = enrichLocalSeoText(info.seo.description, 'description');
  const title = localSeoTitle.includes(info.name)
    ? localSeoTitle
    : `${localSeoTitle} | ${info.name}`;
  const description = localSeoDescription;
  const ogImage = toAbsoluteUrl(base, info.logoUrl);
  const rawCity = info.address.split(/[،\-]/)[0]?.trim() || '';
  const city = rawCity && rawCity.length <= 25 ? rawCity : 'میاندوآب';
  return {
    metadataBase: new URL(base),
    title: { default: title, template: `%s | ${info.name}` },
    description,
    keywords: [
      'لوازم یدکی خودروهای ایرانی',
      'قطعات ایران خودرو',
      'قطعات سایپا',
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
      'بهترین لوازم یدکی خودرو در قوشاچای',
      'فروشگاه آذین خودرو سلیم وند',
      'فروشگاه سلیم وند میاندوآب',
      info.name,
    ],
    openGraph: {
      type: 'website',
      locale: 'fa_IR',
      url: base,
      siteName: info.name,
      title,
      description,
      images: ogImage ? [{ url: ogImage, alt: info.name }] : undefined,
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: ogImage ? [ogImage] : undefined,
    },
    robots: {
      index: true,
      follow: true,
      googleBot: { index: true, follow: true, 'max-image-preview': 'large', 'max-snippet': -1 },
    },
    appleWebApp: {
      capable: true,
      statusBarStyle: 'black-translucent',
      title: info.name,
    },
    icons: info.faviconUrl ? { icon: { url: info.faviconUrl } } : undefined,
    // Search Console / Bing Webmaster ownership verification (panel settings);
    // empty tokens render no tag at all.
    verification: {
      ...(info.verification.google ? { google: info.verification.google } : {}),
      ...(info.verification.bing
        ? { other: { 'msvalidate.01': info.verification.bing } }
        : {}),
    },
  };
}
/**
 * Applies the saved skin before first paint. Static string, no user input —
 * the only `dangerouslySetInnerHTML` usage besides the JSON-LD block below.
 */
const themeBootstrap =
  "(function(){try{var t=localStorage.getItem('salimvand.theme');if(t==='dark'||t==='light'){document.documentElement.dataset.theme=t;}}catch(e){}})();";

/** Flags the page as scrolled. The fixed mobile call/routing bars stay
 * translated off-screen until the first scroll — on the initial viewport
 * the sticky catalog search naturally sits where those bars would be, and
 * they used to end up hidden underneath it. Static string, no user input. */
const scrollFlagBootstrap =
  "(function(){try{var e=document.documentElement;var u=function(){e.classList.toggle('is-scrolled',window.scrollY>80)};u();window.addEventListener('scroll',u,{passive:true});}catch(e){}})();";

/**
 * Protects public website media and content from downloading and copying:
 * - Prevents contextmenu (right-click / long-press menus) outside form inputs
 * - Prevents text copying / cutting outside form inputs
 * - Prevents drag-and-drop of images to save them
 * - Intercepts shortcuts: Ctrl/Cmd+S (save page), Ctrl/Cmd+U (view source),
 *   Ctrl/Cmd+C (copy text outside form inputs).
 */
const contentProtectionBootstrap =
  "(function(){try{if(location.pathname==='/mini'||location.pathname.startsWith('/mini/'))return;var isEditable=function(e){var tag=(e.target&&e.target.tagName)?e.target.tagName.toUpperCase():'';return tag==='INPUT'||tag==='TEXTAREA'};document.addEventListener('contextmenu',function(e){if(!isEditable(e)){e.preventDefault();return false;}},{capture:true});document.addEventListener('copy',function(e){if(!isEditable(e)){e.preventDefault();return false;}},{capture:true});document.addEventListener('cut',function(e){if(!isEditable(e)){e.preventDefault();return false;}},{capture:true});document.addEventListener('dragstart',function(e){e.preventDefault();return false;},{capture:true});document.addEventListener('keydown',function(e){var mod=e.ctrlKey||e.metaKey;if(!mod)return;var k=(e.key||'').toLowerCase();if(k==='s'||k==='u'||(k==='c'&&!isEditable(e))){e.preventDefault();return false;}},{capture:true});}catch(e){}})();";

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const info = await getStoreInfo();
  const localSeoDescription = enrichLocalSeoText(info.seo.description, 'description');
  const base = (process.env.PUBLIC_SITE_URL ?? 'https://salimvand.ir').replace(/\/+$/, '');
  // Link the verified Google Maps business profile (CID) + panel-configured social channels.
  // Placeholders (bare t.me/ble.ir roots) are excluded so Google/AI engines only index real profiles.
  const socialSameAs = [info.telegram, info.bale, info.instagram].filter((link) => {
    if (!link) return false;
    try {
      const url = new URL(link);
      return Boolean(url.pathname.replace(/\/+$/, ''));
    } catch {
      return false;
    }
  });
  const googleMapsListing = info.googleMapsUrl || STORE_GOOGLE_MAPS_URL;
  const sameAs = Array.from(
    new Set([
      STORE_GOOGLE_MAPS_CID_URL,
      ...(googleMapsListing && googleMapsListing !== STORE_GOOGLE_MAPS_CID_URL
        ? [googleMapsListing]
        : []),
      ...socialSameAs,
    ]),
  );
  const jsonLd = buildStoreGraphJsonLd({
    siteUrl: base,
    storeName: info.name,
    localSeoDescription,
    seoDescription: info.seo.description,
    phones: info.phones,
    address: info.address,
    logoUrl: info.logoUrl,
    lat: info.nav.lat,
    lng: info.nav.lng,
    open: info.open,
    close: info.close,
    sameAs,
    googleMapsCidUrl: STORE_GOOGLE_MAPS_CID_URL,
    shippingMethods: info.shippingMethods,
    merchantPolicies: info.merchantPolicies,
  });
  // Google tag / GTM snippet placed immediately inside <head> on every page as
  // instructed by Google Analytics. Defaults to GTM-P4CGDZGR and can be changed
  // or disabled in Admin Settings (or overridden with GOOGLE_TAG_ID in .env).
  const envTagId = process.env.GOOGLE_TAG_ID ?? process.env.NEXT_PUBLIC_GOOGLE_TAG_ID;
  const googleTagId = resolveGoogleTagId({
    panelSettings: info.analytics,
    envTagId,
  });
  const googleTag = buildGoogleTagSnippet(googleTagId);
  return (
    <html lang="fa" dir="rtl" suppressHydrationWarning>
      <head>
        {googleTag && (
          <>
            <script async src={googleTag.src} />
            <script dangerouslySetInnerHTML={{ __html: googleTag.initScript }} />
          </>
        )}
      </head>
      <body>
        {googleTag?.noscriptSrc && (
          <noscript>
            <iframe
              src={googleTag.noscriptSrc}
              height={0}
              width={0}
              style={{ display: 'none', visibility: 'hidden' }}
            />
          </noscript>
        )}
        <script dangerouslySetInnerHTML={{ __html: themeBootstrap }} />
        <script dangerouslySetInnerHTML={{ __html: scrollFlagBootstrap }} />
        <script dangerouslySetInnerHTML={{ __html: contentProtectionBootstrap }} />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
        />
        {children}
      </body>
    </html>
  );
}
