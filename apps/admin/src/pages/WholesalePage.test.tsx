import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { WholesalePage } from './WholesalePage';

vi.mock('../lib/api', () => ({
  api: vi.fn().mockResolvedValue({ ok: true, data: [], store: { phone: '09355217757', address: 'میاندوآب', website: 'https://salimvand.ir' } }),
}));

afterEach(() => {
  vi.clearAllMocks();
});

describe('WholesalePage', () => {
  it('renders mechanics club, custom partner pricing, and direct order tabs without emojis', () => {
    const html = renderToStaticMarkup(<WholesalePage canManagePartners={true} />);
    expect(html).toContain('باشگاه تعمیرکاران و همکاران');
    expect(html).toContain('اعضا و قیمت اختصاصی تعمیرکاران');
    expect(html).toContain('سفارش‌های مستقیم همکاران');
    expect(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(html)).toBe(false);
  });
});
