import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GOOGLE_TAG_ID,
  buildGoogleTagSnippet,
  classifyGoogleTagId,
  isPrivateAnalyticsPath,
  normalizeGoogleTagId,
  parseGoogleTagSettings,
  resolveGoogleTagId,
} from './google-tag';

describe('normalizeGoogleTagId', () => {
  it('accepts valid bare GTM-, G-, and GT- IDs regardless of casing or Persian digits', () => {
    expect(normalizeGoogleTagId('GTM-P4CGDZGR')).toBe('GTM-P4CGDZGR');
    expect(normalizeGoogleTagId('  gtm-p4cgdzgr  ')).toBe('GTM-P4CGDZGR');
    expect(normalizeGoogleTagId('G-PSW1MY7HB4')).toBe('G-PSW1MY7HB4');
    expect(normalizeGoogleTagId('GT-ABC12345')).toBe('GT-ABC12345');
    expect(normalizeGoogleTagId('GTM-۱۲۳۴۵۶۷۸')).toBe('GTM-12345678');
  });

  it('extracts a valid tag ID from a full pasted Google snippet', () => {
    const gtmSnippet = `<script async src="https://www.googletagmanager.com/gtm.js?id=GTM-P4CGDZGR"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
</script>`;
    expect(normalizeGoogleTagId(gtmSnippet)).toBe('GTM-P4CGDZGR');

    const ga4Snippet = `<script async src="https://www.googletagmanager.com/gtag/js?id=G-ABC1234567"></script>
<script>gtag('config', 'G-ABC1234567');</script>`;
    expect(normalizeGoogleTagId(ga4Snippet)).toBe('G-ABC1234567');

    const configOnly = `<script>gtag('config', 'G-Z1XFM8MXSZ');</script>`;
    expect(normalizeGoogleTagId(configOnly)).toBe('G-Z1XFM8MXSZ');
  });

  it('rejects unsafe, malformed, or unsupported IDs', () => {
    expect(normalizeGoogleTagId('')).toBe('');
    expect(normalizeGoogleTagId('   ')).toBe('');
    expect(normalizeGoogleTagId(null)).toBe('');
    expect(normalizeGoogleTagId('<script>alert(1)</script>')).toBe('');
    expect(normalizeGoogleTagId('javascript:alert(1)')).toBe('');
    expect(normalizeGoogleTagId('UA-123456-1')).toBe('');
    expect(normalizeGoogleTagId('AW-123456789')).toBe('');
    expect(normalizeGoogleTagId('G-')).toBe('');
    expect(normalizeGoogleTagId('GTM-')).toBe('');
  });
});

describe('classifyGoogleTagId', () => {
  it('distinguishes GTM containers, GA4 measurement IDs, and GT IDs', () => {
    expect(classifyGoogleTagId('GTM-P4CGDZGR')).toBe('gtm');
    expect(classifyGoogleTagId('G-ABC1234567')).toBe('ga4');
    expect(classifyGoogleTagId('GT-ABC12345')).toBe('gt');
    expect(classifyGoogleTagId('invalid')).toBeNull();
  });
});

describe('parseGoogleTagSettings', () => {
  it('validates enabled and disabled settings', () => {
    expect(parseGoogleTagSettings({ enabled: true, googleTagId: 'GTM-P4CGDZGR' })).toEqual({
      enabled: true,
      googleTagId: 'GTM-P4CGDZGR',
    });
    expect(
      parseGoogleTagSettings({
        enabled: true,
        googleTagId:
          '<script async src="https://www.googletagmanager.com/gtm.js?id=GTM-P4CGDZGR"></script>',
      }),
    ).toEqual({
      enabled: true,
      googleTagId: 'GTM-P4CGDZGR',
    });
    expect(parseGoogleTagSettings({ enabled: false, googleTagId: '' })).toEqual({
      enabled: false,
      googleTagId: '',
    });
    expect(parseGoogleTagSettings({ enabled: false, googleTagId: 'G-ABC12345' })).toEqual({
      enabled: false,
      googleTagId: 'G-ABC12345',
    });
  });

  it('rejects invalid shapes or enabled config without a valid tag ID', () => {
    expect(parseGoogleTagSettings(null)).toBeNull();
    expect(parseGoogleTagSettings([])).toBeNull();
    expect(parseGoogleTagSettings({ enabled: true, googleTagId: '' })).toBeNull();
    expect(parseGoogleTagSettings({ enabled: true, googleTagId: '<img onerror=1>' })).toBeNull();
    expect(
      parseGoogleTagSettings({ enabled: false, googleTagId: '<script>x</script>' }),
    ).toBeNull();
  });
});

describe('resolveGoogleTagId', () => {
  it('defaults to GTM-P4CGDZGR when neither panel nor env overrides it', () => {
    expect(resolveGoogleTagId()).toBe(DEFAULT_GOOGLE_TAG_ID);
    expect(resolveGoogleTagId({})).toBe('GTM-P4CGDZGR');
  });

  it('respects environment overrides including explicit empty string to disable', () => {
    expect(resolveGoogleTagId({ envTagId: 'G-ENV1234567' })).toBe('G-ENV1234567');
    expect(resolveGoogleTagId({ envTagId: '' })).toBe('');
  });

  it('gives saved panel settings precedence over env and default', () => {
    expect(
      resolveGoogleTagId({
        panelSettings: { enabled: false, googleTagId: '' },
        envTagId: 'GTM-ENV1234',
      }),
    ).toBe('');
    expect(
      resolveGoogleTagId({
        panelSettings: { enabled: true, googleTagId: 'G-PANEL1234' },
        envTagId: 'GTM-ENV1234',
      }),
    ).toBe('G-PANEL1234');
  });
});

describe('buildGoogleTagSnippet', () => {
  it('builds the exact gtm.js snippet for GTM- containers without deprecated gtag config', () => {
    const snippet = buildGoogleTagSnippet('GTM-P4CGDZGR');
    expect(snippet).not.toBeNull();
    expect(snippet!.kind).toBe('gtm');
    expect(snippet!.src).toBe('https://www.googletagmanager.com/gtm.js?id=GTM-P4CGDZGR');
    expect(snippet!.initScript).toContain('window.dataLayer = window.dataLayer || [];');
    expect(snippet!.initScript).toContain("gtag('js', new Date());");
    expect(snippet!.initScript).not.toContain("gtag('config'");
    expect(snippet!.noscriptSrc).toBe('https://www.googletagmanager.com/ns.html?id=GTM-P4CGDZGR');
  });

  it('builds the gtag/js snippet with config for G- GA4 IDs', () => {
    const snippet = buildGoogleTagSnippet('G-ABC1234567');
    expect(snippet).not.toBeNull();
    expect(snippet!.kind).toBe('ga4');
    expect(snippet!.src).toBe('https://www.googletagmanager.com/gtag/js?id=G-ABC1234567');
    expect(snippet!.initScript).toContain("gtag('config', 'G-ABC1234567');");
    expect(snippet!.noscriptSrc).toBeNull();
  });

  it('returns null for invalid tag IDs', () => {
    expect(buildGoogleTagSnippet('bad-id')).toBeNull();
    expect(buildGoogleTagSnippet('')).toBeNull();
  });
});

describe('isPrivateAnalyticsPath', () => {
  it('detects tokenized invoice routes and leaves public routes alone', () => {
    expect(isPrivateAnalyticsPath('/invoice/secret-token')).toBe(true);
    expect(isPrivateAnalyticsPath('/invoice')).toBe(true);
    expect(isPrivateAnalyticsPath('/i/Ab7kP2xQ9m')).toBe(true);
    expect(isPrivateAnalyticsPath('/i')).toBe(true);
    expect(isPrivateAnalyticsPath('/')).toBe(false);
    expect(isPrivateAnalyticsPath('/product/brake-pad')).toBe(false);
    expect(isPrivateAnalyticsPath('/mini/web')).toBe(false);
    expect(isPrivateAnalyticsPath('/location/miandoab')).toBe(false);
  });
});
