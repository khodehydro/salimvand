import type { ReactNode } from 'react';
import { formatPersianNumber, formatRial, vehicleHref } from '@salimvand/shared';
import { SmsInquiryLink } from './SmsInquiryLink';
import { UiIcon } from './UiIcon';
import { FlashSaleCountdown } from './FlashSaleCountdown';

/**
 * The single catalog card used by the homepage grid and every SEO landing
 * page (category, vehicle, location) so the storefront stays visually
 * consistent: image, category badge, availability state, brand chips with
 * per-brand stock, Latin product code and a play button that opens the
 * product's Aparat video. Prices appear only when the panel's price switch
 * (site-wide or per-product) lets them through — otherwise the card keeps
 * its inquiry-only footer.
 */
export type CardProduct = {
  slug: string;
  name: string;
  code: string;
  availability: string;
  /** Cheapest active brand price (rial, as a string) or null while hidden. */
  price?: string | null;
  /** Shamsi date of when the displayed price took effect (badge). */
  priceUpdatedAtJalali?: string | null;
  aparatVideoId?: string | null;
  brands?: Array<{ name: string; inStock: boolean }>;
  compatibilities?: Array<{
    model: { name: string; make: { name: string } };
    trim?: { name: string } | null;
  }>;
  images?: Array<{ path: string; thumbnailPath?: string; alt?: string }>;
  category?: { name: string; slug?: string };
  /** Optional contextual badge (e.g. «پرفروش فروشگاه», «قطعه پرمصرف»). */
  badge?: string | null;
  badgeTone?: 'best' | 'hot' | 'default';
  /** Whether this part matches the exact selected trim or all trims of the model. */
  trimMatch?: 'exact_trim' | 'all_trims' | null;
  /** Active timed Flash Sale discount metadata when included in a running campaign. */
  flashSale?: {
    campaignId?: string;
    campaignTitle: string;
    endsAt: string;
    discountPercent: number;
    originalPrice?: string | null;
    salePrice?: string | null;
  } | null;
};

// The public site only ever shows two states — «موجود» / «ناموجود». Low stock
// deliberately renders as plain «موجود»; scarcity stays an internal signal.
const availabilityLabels: Record<string, string> = {
  in_stock: 'موجود',
  low_stock: 'موجود',
  coming_soon: 'ناموجود',
  out_of_stock: 'ناموجود',
  discontinued: 'ناموجود',
};

/** Quick actions rendered under every catalog card: call / SMS / Telegram / Bale
 * without opening the product page. Passed down by each page from the store
 * settings so the numbers and links always match the panel. */
export type CardContact = {
  tel: string;
  telegram?: string;
  bale?: string;
};

export function ProductCard({
  product,
  heading = 'h3',
  contact,
}: {
  product: CardProduct;
  heading?: 'h2' | 'h3';
  contact?: CardContact;
}) {
  const image = product.images?.[0];
  const title: ReactNode = product.name;
  const compatibilities = (product.compatibilities ?? []).filter(
    (item) => item?.model?.make?.name && item?.model?.name,
  );
  // low_stock shares the in_stock look so the badge reads simply «موجود».
  const displayAvailability =
    product.availability === 'low_stock' ? 'in_stock' : product.availability;
  // The play button stays on our site: it jumps to the embedded Aparat player
  // on the product page (#video), it never opens aparat.com.
  const videoUrl = product.aparatVideoId
    ? `/product/${encodeURIComponent(product.slug)}#video`
    : '';
  return (
    <div className="product-card">
      <a className="card-link" href={`/product/${encodeURIComponent(product.slug)}`}>
        <div className="product-image">
          {image ? (
            <img
              src={image.thumbnailPath ?? image.path}
              srcSet={
                image.thumbnailPath ? `${image.thumbnailPath} 400w, ${image.path} 900w` : undefined
              }
              sizes="(max-width: 620px) 50vw, (max-width: 900px) 33vw, 25vw"
              alt={image.alt ?? product.name}
              loading="lazy"
              decoding="async"
              draggable={false}
            />
          ) : (
            <span>قطعه خودرو</span>
          )}
          <span className={`status-badge ${displayAvailability}`}>
            {availabilityLabels[product.availability] ?? 'استعلام'}
          </span>
          {product.flashSale && (
            <span className="flash-discount-badge">
              ٪{formatPersianNumber(product.flashSale.discountPercent)} تخفیف
            </span>
          )}
          {product.badge && !product.flashSale && (
            <span className={`card-context-badge is-${product.badgeTone ?? 'default'}`}>
              {product.badge}
            </span>
          )}
        </div>
        {product.flashSale && (
          <div className="card-flash-bar">
            <FlashSaleCountdown endsAt={product.flashSale.endsAt} compact />
          </div>
        )}
        {(product.category?.name || product.trimMatch) && (
          <div className="card-meta-tags">
            {product.category?.name && <span className="category-label">{product.category.name}</span>}
            {product.trimMatch === 'exact_trim' && (
              <span className="trim-match-badge is-exact">اختصاصی تیپ</span>
            )}
            {product.trimMatch === 'all_trims' && (
              <span className="trim-match-badge is-all">سازگار با تمام تیپ‌ها</span>
            )}
          </div>
        )}
        {heading === 'h2' ? <h2>{title}</h2> : <h3>{title}</h3>}
        {compatibilities.length === 0 && <p className="compatibility">مناسب خودروهای داخلی</p>}
        {product.brands && product.brands.length > 0 && (
          <div className="brand-list">
            {product.brands.slice(0, 4).map((brand) => (
              <span className={brand.inStock ? 'brand-in' : 'brand-out'} key={brand.name}>
                <UiIcon name={brand.inStock ? 'check' : 'x'} size={12} /> {brand.name}
              </span>
            ))}
          </div>
        )}
        <div className="card-footer">
          <code>{product.code}</code>
          {product.flashSale?.salePrice ? (
            <span className="card-price is-flash">
              {(product.brands?.length ?? 0) > 1 ? 'از ' : ''}
              {formatRial(Number(product.flashSale.salePrice))}
              {product.flashSale.originalPrice && Number(product.flashSale.originalPrice) > Number(product.flashSale.salePrice) && (
                <del className="flash-sale-old-price">{formatRial(Number(product.flashSale.originalPrice))}</del>
              )}
            </span>
          ) : product.price ? (
            <span className="card-price">
              {(product.brands?.length ?? 0) > 1 ? 'از ' : ''}
              {formatRial(Number(product.price))}
              {product.priceUpdatedAtJalali && (
                <small className="card-price-date">{product.priceUpdatedAtJalali}</small>
              )}
            </span>
          ) : (
            <span className="icon-inline">
              استعلام قیمت <UiIcon name="arrow-left" size={14} />
            </span>
          )}
        </div>
      </a>
      {compatibilities.length > 0 && (
        <p className="compatibility compat-links-row">
          {compatibilities.slice(0, 2).map((item, index) => (
            <span key={`${item.model.make.name}-${item.model.name}-${index}`}>
              {index > 0 ? ' · ' : ''}
              <a href={vehicleHref(item.model.make.name, item.model.name)} className="compat-link">
                {item.model.make.name} {item.model.name}
              </a>
            </span>
          ))}
        </p>
      )}
      {videoUrl && (
        <a
          className="video-play"
          href={videoUrl}
          aria-label={`پخش ویدیوی ${product.name}`}
          title="پخش ویدیوی این محصول"
        >
          <UiIcon name="play" size={13} />
          <span>پخش ویدیو</span>
        </a>
      )}
      {contact && (contact.tel.startsWith('tel:') || contact.telegram || contact.bale) && (
        <div className="card-quick-actions">
          {contact.tel.startsWith('tel:') && (
            <div className="quick-row">
              <a className="quick-call" href={contact.tel} aria-label={`تماس برای ${product.name}`}>
                تماس
              </a>
              <SmsInquiryLink
                phone={contact.tel}
                productName={product.name}
                className="quick-sms"
              />
            </div>
          )}
          <div className="quick-row">
            {/^https?:\/\/.+/.test(contact.telegram ?? '') && (
              <a
                className="quick-telegram"
                href={contact.telegram}
                target="_blank"
                rel="noreferrer"
                aria-label={`تلگرام برای ${product.name}`}
              >
                تلگرام
              </a>
            )}
            {/^https?:\/\/.+/.test(contact.bale ?? '') && (
              <a
                className="quick-bale"
                href={contact.bale}
                target="_blank"
                rel="noreferrer"
                aria-label={`بله برای ${product.name}`}
              >
                بله
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
