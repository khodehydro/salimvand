import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import RootLayout from './layout';

function stubMeta(data: Record<string, unknown>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ ok: true, data }), { status: 200 })),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('RootLayout Google tag integration', () => {
  it('installs GTM-P4CGDZGR inside <head> by default when unset in API and env', async () => {
    vi.stubEnv('GOOGLE_TAG_ID', undefined);
    vi.stubEnv('NEXT_PUBLIC_GOOGLE_TAG_ID', undefined);
    stubMeta({ profile: { name: 'فروشگاه سلیم وند' } });

    const html = renderToStaticMarkup(await RootLayout({ children: <main>سلام</main> }));
    const head = html.match(/<head>[\s\S]*?<\/head>/)?.[0] ?? '';
    expect(head).toContain(
      '<script async="" src="https://www.googletagmanager.com/gtm.js?id=GTM-P4CGDZGR"></script>',
    );
    expect(head).toContain('window.dataLayer = window.dataLayer || [];');
    expect(head).toContain("gtag('js', new Date());");
    expect(head).not.toContain("gtag('config'");
    expect(html).toContain('https://www.googletagmanager.com/ns.html?id=GTM-P4CGDZGR');
  });

  it('renders a GA4 Measurement ID snippet when configured in Admin Settings', async () => {
    vi.stubEnv('GOOGLE_TAG_ID', undefined);
    vi.stubEnv('NEXT_PUBLIC_GOOGLE_TAG_ID', undefined);
    stubMeta({
      profile: { name: 'فروشگاه سلیم وند' },
      analytics: { enabled: true, googleTagId: 'G-TEST123456' },
    });

    const html = renderToStaticMarkup(await RootLayout({ children: <main>سلام</main> }));
    const head = html.match(/<head>[\s\S]*?<\/head>/)?.[0] ?? '';
    expect(head).toContain(
      '<script async="" src="https://www.googletagmanager.com/gtag/js?id=G-TEST123456"></script>',
    );
    expect(head).toContain("gtag('config', 'G-TEST123456');");
    expect(html).not.toContain('googletagmanager.com/ns.html');
  });

  it('omits Google tag scripts completely when disabled in Admin Settings or env', async () => {
    vi.stubEnv('GOOGLE_TAG_ID', undefined);
    vi.stubEnv('NEXT_PUBLIC_GOOGLE_TAG_ID', undefined);
    stubMeta({
      profile: { name: 'فروشگاه سلیم وند' },
      analytics: { enabled: false, googleTagId: '' },
    });
    const disabledInPanel = renderToStaticMarkup(await RootLayout({ children: <main>سلام</main> }));
    expect(disabledInPanel).not.toContain('googletagmanager.com');
    expect(disabledInPanel).not.toContain('dataLayer');

    stubMeta({ profile: { name: 'فروشگاه سلیم وند' } });
    vi.stubEnv('GOOGLE_TAG_ID', '');
    const disabledInEnv = renderToStaticMarkup(await RootLayout({ children: <main>سلام</main> }));
    expect(disabledInEnv).not.toContain('googletagmanager.com');
    expect(disabledInEnv).not.toContain('dataLayer');
  });

  it('ignores unsafe env values and falls back to default GTM-P4CGDZGR', async () => {
    vi.stubEnv('GOOGLE_TAG_ID', '<script>alert(1)</script>');
    vi.stubEnv('NEXT_PUBLIC_GOOGLE_TAG_ID', undefined);
    stubMeta({ profile: { name: 'فروشگاه سلیم وند' } });

    const html = renderToStaticMarkup(await RootLayout({ children: <main>سلام</main> }));
    expect(html).not.toContain('alert(1)');
    expect(html).toContain('https://www.googletagmanager.com/gtm.js?id=GTM-P4CGDZGR');
  });
});
