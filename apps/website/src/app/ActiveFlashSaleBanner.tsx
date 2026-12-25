'use client';

import { useEffect, useState } from 'react';
import { formatPersianNumber, formatRial } from '@salimvand/shared';
import { FlashSaleCountdown } from './FlashSaleCountdown';
import { UiIcon } from './UiIcon';

export type ActiveFlashSaleCampaign = {
  id: string;
  title: string;
  slug: string;
  description: string | null;
  endsAt: string;
  discountPercent: number;
  remainingSeconds: number;
  items: Array<{
    productId: string;
    slug: string;
    name: string;
    code: string;
    categoryName: string;
    image: { path: string; alt: string | null } | null;
    discountPercent: number;
    originalPrice: string | null;
    salePrice: string | null;
    campaignTitle: string;
    endsAt: string;
  }>;
};

export function ActiveFlashSaleBanner({
  initialCampaigns,
}: {
  initialCampaigns?: ActiveFlashSaleCampaign[];
}) {
  const [campaigns, setCampaigns] = useState<ActiveFlashSaleCampaign[]>(initialCampaigns ?? []);

  useEffect(() => {
    if (initialCampaigns && initialCampaigns.length > 0) return;
    let active = true;
    fetch('/catalog/flash-sales/active')
      .then((r) => r.json())
      .then((body: { ok?: boolean; data?: { campaigns?: ActiveFlashSaleCampaign[] } }) => {
        if (active && body?.ok && Array.isArray(body.data?.campaigns)) {
          setCampaigns(body.data.campaigns.filter((c) => c.items.length > 0));
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [initialCampaigns]);

  const live = campaigns.filter((c) => c.items.length > 0);
  if (!live.length) return null;

  const primary = live[0];

  return (
    <section className="flash-sale-section" aria-label="پیشنهاد شگفت‌انگیز و حراج زمان‌دار">
      <div className="flash-sale-banner-head">
        <div className="flash-sale-banner-title">
          <span className="flash-sale-pill">
            <UiIcon name="flame" size={15} /> پیشنهاد شگفت‌انگیز · حراج زمان‌دار
          </span>
          <h2>{primary.title}</h2>
          {primary.description && <p>{primary.description}</p>}
        </div>
        <FlashSaleCountdown endsAt={primary.endsAt} initialSeconds={primary.remainingSeconds} />
      </div>

      <div className="flash-sale-grid">
        {primary.items.slice(0, 8).map((item) => (
          <a key={item.productId} href={`/product/${encodeURIComponent(item.slug)}`} className="flash-sale-card">
            <div className="flash-sale-card-media">
              {item.image ? (
                <img src={item.image.path} alt={item.image.alt ?? item.name} loading="lazy" />
              ) : (
                <span className="muted">قطعه خودرو</span>
              )}
              <span className="flash-discount-badge">
                ٪{formatPersianNumber(item.discountPercent)} تخفیف
              </span>
            </div>
            <div className="flash-sale-card-body">
              <small>{item.categoryName}</small>
              <strong>{item.name}</strong>
              {item.salePrice ? (
                <div className="flash-sale-prices">
                  <span className="flash-sale-new-price">{formatRial(Number(item.salePrice))}</span>
                  {item.originalPrice && Number(item.originalPrice) > Number(item.salePrice) && (
                    <del className="flash-sale-old-price">{formatRial(Number(item.originalPrice))}</del>
                  )}
                </div>
              ) : (
                <span className="icon-inline" style={{ color: '#ea580c', fontSize: 12 }}>
                  مشاهده تخفیف <UiIcon name="arrow-left" size={13} />
                </span>
              )}
              <FlashSaleCountdown endsAt={item.endsAt} compact />
            </div>
          </a>
        ))}
      </div>
    </section>
  );
}
