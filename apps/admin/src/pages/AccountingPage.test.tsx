import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { AccountingPage } from './AccountingPage';

vi.mock('../lib/api', () => ({
  api: vi.fn().mockResolvedValue({ ok: true, data: {} }),
}));

afterEach(() => {
  vi.clearAllMocks();
});

describe('AccountingPage', () => {
  it('renders all four accounting & treasury tabs without emojis', () => {
    const html = renderToStaticMarkup(<AccountingPage />);
    expect(html).toContain('دفتر معین اشخاص');
    expect(html).toContain('دفتر چک‌ها و یادآور');
    expect(html).toContain('سود و زیان خالص');
    expect(html).toContain('اقساط و دفتر دَکی');
    expect(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(html)).toBe(false);
  });
});
