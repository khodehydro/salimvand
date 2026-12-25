import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { WholesalePortalClient } from './WholesalePortalClient';

describe('WholesalePortalClient', () => {
  it('renders mobile-first mechanic partner login without emojis', () => {
    const html = renderToStaticMarkup(<WholesalePortalClient />);
    expect(html).toContain('باشگاه تعمیرکاران و همکاران');
    expect(html).toContain('ورود به پنل سفارش مستقیم همکاران');
    expect(html).toContain('کد همکاری');
    expect(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(html)).toBe(false);
  });
});
