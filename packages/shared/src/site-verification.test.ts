import { describe, expect, it } from 'vitest';
import { parseSiteVerification } from './site-verification';

describe('parseSiteVerification', () => {
  it('accepts empty settings and bare tokens', () => {
    expect(parseSiteVerification({ google: '', bing: '' })).toEqual({ google: '', bing: '' });
    expect(
      parseSiteVerification({ google: 'abcDEF123_-xyz', bing: '0123456789ABCDEF0123456789ABCDEF' }),
    ).toEqual({
      google: 'abcDEF123_-xyz',
      bing: '0123456789ABCDEF0123456789ABCDEF',
    });
  });

  it('extracts the token from a pasted meta tag', () => {
    expect(
      parseSiteVerification({
        google: '<meta name="google-site-verification" content="tokABC123" />',
        bing: "<meta name='msvalidate.01' content='BINGTOKEN9' />",
      }),
    ).toEqual({ google: 'tokABC123', bing: 'BINGTOKEN9' });
  });

  it('rejects malformed tokens and non-objects', () => {
    expect(parseSiteVerification({ google: 'has spaces', bing: '' })).toBeNull();
    expect(parseSiteVerification({ google: '<meta name="x" />', bing: '' })).toBeNull();
    expect(parseSiteVerification({ google: 42, bing: '' })).toBeNull();
    expect(parseSiteVerification(null)).toBeNull();
    expect(parseSiteVerification('tok')).toBeNull();
  });
});
