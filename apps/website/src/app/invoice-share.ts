import type { Metadata } from 'next';
import { STORE_BRAND, formatJalaliDate, formatRial } from '@salimvand/shared';
import type { PublicInvoice } from './InvoiceDocument';

const SITE_FALLBACK = 'https://salimvand.ir';

export function siteBaseUrl(): string {
  return (process.env.PUBLIC_SITE_URL ?? SITE_FALLBACK).replace(/\/+$/, '');
}

/** Loads a public invoice from the API. Returns null when missing or on error. */
export async function fetchPublicInvoice(apiPath: string): Promise<PublicInvoice | null> {
  const api = process.env.API_URL ?? 'https://api.salimvand.ir/api/v1';
  try {
    const response = await fetch(`${api}${apiPath}`, { cache: 'no-store' });
    if (!response.ok) return null;
    const data = ((await response.json()) as { data?: PublicInvoice }).data;
    if (!data) return null;
    return { ...data, items: Array.isArray(data.items) ? data.items : [] };
  } catch {
    return null;
  }
}

function absoluteUrl(base: string, value: string | null | undefined): string | undefined {
  const raw = (value ?? '').trim();
  if (!raw) return undefined;
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith('/')) return `${base}${raw}`;
  return undefined;
}

/**
 * Open Graph / Twitter metadata for a shared invoice link, so Telegram, Bale,
 * WhatsApp and SMS previews show the store, the invoice number, the final
 * amount and the date. Customer details and line items are deliberately left
 * out: a preview can be cached and forwarded. The page itself stays noindex.
 */
export function buildInvoiceShareMetadata(input: {
  invoice: PublicInvoice | null;
  shareUrl: string;
  base?: string;
}): Metadata {
  const base = input.base ?? siteBaseUrl();
  const { invoice, shareUrl } = input;
  const robots = { index: false, follow: false };
  if (!invoice) {
    const title = 'فاکتور آنلاین';
    const description = `فاکتور فروشگاه ${STORE_BRAND} را در این صفحه ببینید.`;
    return {
      title,
      description,
      robots,
      openGraph: { type: 'website', locale: 'fa_IR', siteName: STORE_BRAND, title, description, url: shareUrl },
      twitter: { card: 'summary', title, description },
    };
  }
  const title = `فاکتور شماره ${invoice.number}`;
  const amount = formatRial(invoice.netTotal ?? invoice.total);
  const date = formatJalaliDate(invoice.issuedAt);
  const description = [
    STORE_BRAND,
    `مبلغ نهایی: ${amount}`,
    date ? `تاریخ صدور: ${date}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const image = absoluteUrl(base, invoice.storeLogoUrl);
  return {
    title,
    description,
    robots,
    openGraph: {
      type: 'website',
      locale: 'fa_IR',
      siteName: STORE_BRAND,
      title,
      description,
      url: shareUrl,
      images: image ? [{ url: image, alt: STORE_BRAND }] : undefined,
    },
    twitter: {
      card: image ? 'summary_large_image' : 'summary',
      title,
      description,
      images: image ? [image] : undefined,
    },
  };
}
