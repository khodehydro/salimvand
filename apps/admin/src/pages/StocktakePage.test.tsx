import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StocktakePage } from './StocktakePage';

vi.mock('../lib/api', () => ({
  api: vi.fn().mockResolvedValue({ ok: true, data: [] }),
}));

afterEach(() => {
  vi.clearAllMocks();
});

describe('StocktakePage', () => {
  it('renders mobile barcode stocktake and fast WAC purchase tabs without emojis', () => {
    const html = renderToStaticMarkup(<StocktakePage canManagePurchase={true} />);
    expect(html).toContain('انبارگردانی با بارکد موبایل');
    expect(html).toContain('ثبت سریع خرید (بارکد و اکسل + WAC)');
    expect(html).toContain('دوربین موبایل');
    expect(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(html)).toBe(false);
  });
});
