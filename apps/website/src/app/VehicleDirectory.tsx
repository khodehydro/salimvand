import {
  categoryHref,
  getDefaultIranianVehicleSpec,
  normalizeVehicleKey,
  vehicleMakeHref,
  vehicleModelBareSlug,
  vehicleTrimHref,
} from '@salimvand/shared';
import type { PublicVehicleMake } from './seo-helpers';
import { buildVehicleGroups } from './seo-helpers';
import { UiIcon } from './UiIcon';

/**
 * Crawlable Iranian-car and auto-parts-category internal linking block.
 * Rendered on the homepage and local landing pages so Googlebot and users can
 * reach every `/vehicle/...` and `/category/...` page directly from HTML links.
 */
export function VehicleDirectory({
  vehicles,
  categories,
  heading = 'قطعات خودروهای ایرانی (ایران خودرو و سایپا)',
  headingLevel = 'h2',
  currentVehicleSlug,
  currentCategorySlug,
  showHubLink = true,
}: {
  vehicles: PublicVehicleMake[];
  categories: Array<{ id: string; name: string; slug?: string; parentId?: string | null }>;
  heading?: string;
  headingLevel?: 'h1' | 'h2';
  currentVehicleSlug?: string;
  currentCategorySlug?: string;
  showHubLink?: boolean;
}) {
  const groups = buildVehicleGroups(vehicles).filter((group) => group.models.length > 0);
  const validCategories = (categories ?? []).filter(
    (c): c is { id: string; name: string; slug: string } => Boolean(c && c.name && c.slug),
  );
  if (!groups.length && !validCategories.length) return null;
  const HeadingTag = headingLevel;

  return (
    <section className="vehicle-directory" aria-label="فهرست خودروهای ایرانی و دسته‌بندی قطعات">
      <div className="section-heading">
        <div>
          <span className="eyebrow">دسترسی سریع به کاتالوگ</span>
          <HeadingTag>{heading}</HeadingTag>
          <p>برای مشاهدهٔ لوازم یدکی، قطعات و لوازم داخل کابین، خودروی خود را انتخاب کنید.</p>
        </div>
        {showHubLink && (
          <a className="button button-outline" href="/vehicles">
            <UiIcon name="arrow-left" size={15} /> صفحهٔ اختصاصی لوازم یدکی هر خودرو
          </a>
        )}
      </div>

      {groups.length > 0 && (
        <div className="vehicle-makes-grid">
          {groups.map((group) => (
            <div key={group.id} className="make-group-card">
              <h3 className="make-group-title">
                <a href={vehicleMakeHref(group.name)} className="make-group-link">
                  لوازم یدکی {group.name}
                </a>
              </h3>
              <div className="vehicle-pill-list">
                {group.models.map((model) => {
                  const active =
                    currentVehicleSlug === model.slug ||
                    currentVehicleSlug === vehicleModelBareSlug(model.name);
                  return (
                    <a
                      key={model.id}
                      href={model.href}
                      className={`vehicle-pill ${active ? 'is-active' : ''}`}
                      aria-current={active ? 'page' : undefined}
                    >
                      قطعات {model.name}
                    </a>
                  );
                })}
              </div>
              <div className="vehicle-pill-list" style={{ marginTop: 10 }}>
                {group.models.slice(0, 4).flatMap((model) => {
                  const defaultSpec = getDefaultIranianVehicleSpec(group.name, model.name);
                  const dbTrims = model.trims ?? [];
                  const trimNames =
                    dbTrims.length > 0
                      ? dbTrims.slice(0, 3).map((t) => t.name)
                      : (defaultSpec?.trims ?? [])
                          .filter((t) => /تیپ\s*۵|تیپ\s*۲|111|۱۱۱|SLX|EF7|دنا پلاس|تیبا ۲|ساینا/i.test(normalizeVehicleKey(t)) || /تیپ ۵|تیپ ۲|۱۱۱|SLX|EF7|دنا پلاس|تیبا ۲|ساینا S/.test(t))
                          .slice(0, 3);
                  return trimNames.map((trimName) => {
                    const trimHref = vehicleTrimHref(group.name, model.name, trimName);
                    const active = currentVehicleSlug === trimHref.replace('/vehicle/', '');
                    return (
                      <a
                        key={`${model.id}-${trimName}`}
                        href={trimHref}
                        className={`vehicle-pill is-trim-pill ${active ? 'is-active' : ''}`}
                      >
                        {model.name} {trimName}
                      </a>
                    );
                  });
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {validCategories.length > 0 && (
        <div className="category-directory-block">
          <h3 className="category-directory-title">دسته‌بندی قطعات خودرو</h3>
          <nav className="category-pill-grid" aria-label="دسته‌بندی قطعات خودرو">
            {validCategories.map((category) => {
              const active = currentCategorySlug === category.slug;
              return (
                <a
                  key={category.id}
                  href={categoryHref(category.slug)}
                  className={`category-pill ${active ? 'is-active' : ''}`}
                  aria-current={active ? 'page' : undefined}
                >
                  {category.name}
                </a>
              );
            })}
          </nav>
        </div>
      )}
    </section>
  );
}
