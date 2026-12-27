import { baladDirectionsUrl } from '@salimvand/shared';
import { UiIcon } from './UiIcon';

/**
 * App-like bottom navigation for phones/tablets (styles.css paints it only
 * under 900px; the desktop header nav stays untouched). Initial three-item
 * draft replacing the old floating quick-call / quick-navigation bars:
 * خانه (storefront), تماس (dial the store), مسیریابی (Balad directions to
 * the store coordinates from the admin settings, falling back to the
 * location landing page when no coordinates are configured).
 *
 * Brand-navy background with white icons/labels (styles.css); the active
 * item (homepage only, for now) gets a soft white pill behind its
 * icon+label while staying white.
 */
export function MobileBottomNav({
  callHref,
  lat,
  lng,
  active,
}: {
  /** `tel:` link built by the caller via `telHref(info)`. */
  callHref: string;
  lat: number | null;
  lng: number | null;
  active?: 'home';
}) {
  const hasCoords = lat != null && lng != null;
  return (
    <nav className="mobile-bottom-nav" aria-label="ناوبری موبایل">
      <a
        className={active === 'home' ? 'mobile-bottom-nav-item is-active' : 'mobile-bottom-nav-item'}
        href="/"
        aria-current={active === 'home' ? 'page' : undefined}
      >
        <UiIcon name="home" size={22} />
        <span>خانه</span>
      </a>
      <a className="mobile-bottom-nav-item" href={callHref}>
        <UiIcon name="phone" size={22} />
        <span>تماس</span>
      </a>
      {hasCoords ? (
        <a
          className="mobile-bottom-nav-item"
          href={baladDirectionsUrl(lat, lng)}
          target="_blank"
          rel="noopener noreferrer"
        >
          <UiIcon name="navigation" size={22} />
          <span>مسیریابی</span>
        </a>
      ) : (
        <a className="mobile-bottom-nav-item" href="/location/miandoab">
          <UiIcon name="navigation" size={22} />
          <span>مسیریابی</span>
        </a>
      )}
    </nav>
  );
}
