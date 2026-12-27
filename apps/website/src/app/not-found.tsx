import { getStoreInfo, telHref } from './store-info';
import { UiIcon } from './UiIcon';

/**
 * Branded 404: keeps dead-end visits inside the shop (catalog, vehicle
 * finder, phone inquiry) instead of bouncing them away. Next serves it
 * with a real 404 status; the layout's robots metadata stays indexable
 * for real pages, while the 404 status itself keeps this out of the index.
 */
export default async function NotFound() {
  const info = await getStoreInfo();
  return (
    <main className="site-shell">
      <section className="not-found" aria-label="صفحه یافت نشد">
        <p className="not-found-code" aria-hidden="true">
          ۴۰۴
        </p>
        <h1>این صفحه پیدا نشد</h1>
        <p>
          ممکن است آدرس تغییر کرده باشد یا محصولی که دنبالش بودید جابه‌جا شده باشد. از
          کاتالوگ شروع کنید یا با جستجو قطعه‌تان را پیدا کنید؛ اگر پیدا نشد، تلفنی
          استعلام بگیرید.
        </p>
        <div className="not-found-links">
          <a className="button button-primary" href="/#catalog">
            <UiIcon name="search" size={16} /> مشاهدهٔ کاتالوگ
          </a>
          <a className="button button-outline" href="/vehicles">
            <UiIcon name="grid" size={16} /> لوازم یدکی هر خودرو
          </a>
          <a className="button button-outline" href={telHref(info)}>
            <UiIcon name="phone" size={16} /> تماس با فروشگاه
          </a>
        </div>
      </section>
    </main>
  );
}
