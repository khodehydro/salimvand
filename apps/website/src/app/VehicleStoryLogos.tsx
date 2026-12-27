export type VehicleStoryItem = {
  src: string;
  href: string;
  label: string;
  /** True when this logo's vehicle filter is the one currently applied —
   * only then does the logo carry the navy→green gradient ring. */
  active?: boolean;
};

/**
 * Mobile vehicle story row (Instagram-style circular logos) shown above the
 * catalog search box on phones, in place of the trust-strip links. There is
 * deliberately NO visible caption under a logo — the logo itself identifies
 * the vehicle(s); the names live in the link's aria-label. Tapping a logo
 * opens the product list filtered to that logo's vehicle models
 * (`?vehicleModelIds=…#catalog`). Rendered on every viewport but hidden
 * above 620px by CSS, so the links stay crawlable.
 */
export function VehicleStoryLogos({ items }: { items: VehicleStoryItem[] }) {
  if (!items.length) return null;
  return (
    <nav className="vehicle-stories" aria-label="خودروهای پرتقاضا">
      {items.map((item) => (
        <a
          key={item.src}
          className={`vehicle-story${item.active ? ' is-active' : ''}`}
          href={item.href}
          aria-label={item.label}
          aria-current={item.active ? 'true' : undefined}
        >
          <span className="vehicle-story-ring">
            <img src={item.src} alt="" loading="lazy" decoding="async" />
          </span>
        </a>
      ))}
    </nav>
  );
}
