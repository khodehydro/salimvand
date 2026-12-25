import { describe, expect, it } from 'vitest';
import { buildInvoiceShareMetadata } from './invoice-share';
import type { PublicInvoice } from './InvoiceDocument';

const invoice = {
  number: 'INV-1042',
  customerName: 'علی رضایی',
  customerMobile: '09123456789',
  customerAddress: 'خیابان امام',
  subtotal: '2500000',
  discount: '0',
  total: '2500000',
  netTotal: '2400000',
  issuedAt: '2026-12-20T10:00:00.000Z',
  paymentStatus: 'paid',
  storeLogoUrl: '/uploads/site/logo.png',
  items: [{ productName: 'لنت ترمز پژو ۲۰۶', quantity: 2, unitPrice: '1250000', lineTotal: '2500000' }],
} as unknown as PublicInvoice;

describe('buildInvoiceShareMetadata', () => {
  it('describes the invoice with number, amount and date', () => {
    const meta = buildInvoiceShareMetadata({
      invoice,
      shareUrl: 'https://salimvand.ir/i/abc',
      base: 'https://salimvand.ir',
    });
    expect(meta.title).toBe('فاکتور شماره INV-1042');
    const description = String(meta.description);
    expect(description).toContain('مبلغ نهایی');
    expect(description).toContain('تاریخ صدور');
    expect(description).toContain('۲٬۴۰۰٬۰۰۰');
    expect((meta.openGraph as { url?: string }).url).toBe('https://salimvand.ir/i/abc');
    expect((meta.openGraph as { images?: Array<{ url: string }> }).images?.[0]?.url).toBe(
      'https://salimvand.ir/uploads/site/logo.png',
    );
  });

  it('never exposes customer details or line items in the preview', () => {
    const meta = buildInvoiceShareMetadata({
      invoice,
      shareUrl: 'https://salimvand.ir/i/abc',
      base: 'https://salimvand.ir',
    });
    const text = JSON.stringify(meta);
    expect(text).not.toContain('علی رضایی');
    expect(text).not.toContain('09123456789');
    expect(text).not.toContain('لنت ترمز');
  });

  it('keeps the page out of search results', () => {
    const meta = buildInvoiceShareMetadata({ invoice, shareUrl: 'https://x/i/a', base: 'https://x' });
    expect(meta.robots).toEqual({ index: false, follow: false });
  });

  it('falls back to a generic preview when the invoice is unavailable', () => {
    const meta = buildInvoiceShareMetadata({ invoice: null, shareUrl: 'https://x/i/a', base: 'https://x' });
    expect(meta.title).toBe('فاکتور آنلاین');
    expect((meta.openGraph as { images?: unknown }).images).toBeUndefined();
  });
});
