import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { CampaignsPage } from './CampaignsPage';

vi.mock('../lib/api', () => ({
  api: vi.fn().mockResolvedValue({ ok: true, data: [] }),
}));

afterEach(() => {
  vi.clearAllMocks();
});

describe('CampaignsPage', () => {
  it('renders Flash Sale studio and Targeted SMS campaign studio without emojis', () => {
    const html = renderToStaticMarkup(<CampaignsPage />);
    expect(html).toContain('حراج زمان‌دار (Flash Sale)');
    expect(html).toContain('پیامک هدفمند به مشتریان خودروی خاص');
    expect(html).toContain('انتخاب خودکار انبار خوابیده');
    expect(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(html)).toBe(false);
  });
});
