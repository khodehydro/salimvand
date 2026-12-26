import { baladDirectionsUrl } from '@salimvand/shared';
import { UiIcon } from './UiIcon';

/**
 * Mobile «مسیریابی سریع» link pinned below the quick-call bar: one tap opens
 * Balad driving directions to the store — destination comes from the
 * coordinates configured in the admin settings (navLat/navLng) and Balad
 * picks up the visitor's current position as the origin. Renders nothing
 * when no coordinates are configured.
 *
 * Shares the quick-call bar's structure (`.mobile-bar-icon` badge +
 * `.mobile-bar-text` two-line label, same height/padding in styles.css) so
 * the two floating buttons form one uniform stack with the icons aligned
 * on the same side.
 */
export function NavigationButton({ lat, lng }: { lat: number | null; lng: number | null }) {
  if (lat == null || lng == null) return null;
  return (
    <a
      className="mobile-quick-nav"
      href={baladDirectionsUrl(lat, lng)}
      target="_blank"
      rel="noopener noreferrer"
    >
      <span className="mobile-bar-icon" aria-hidden="true">
        <UiIcon name="navigation" size={18} />
      </span>
      <span className="mobile-bar-text">
        مسیریابی سریع<small>مسیر تا فروشگاه با بلد</small>
      </span>
    </a>
  );
}
