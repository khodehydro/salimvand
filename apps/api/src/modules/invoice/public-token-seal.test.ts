import { describe, expect, it, afterEach } from 'vitest';
import { createPublicShortCode, hashPublicToken, openShortCode, sealShortCode } from './public-token';

describe('sealed short code', () => {
  afterEach(() => {
    delete process.env.INVOICE_LINK_SECRET;
  });

  it('round-trips the code it was sealed from', () => {
    const { code } = createPublicShortCode();
    const sealed = sealShortCode(code);
    expect(sealed).not.toContain(code);
    expect(openShortCode(sealed)).toBe(code);
  });

  it('produces a different ciphertext each time (random IV)', () => {
    const { code } = createPublicShortCode();
    expect(sealShortCode(code)).not.toBe(sealShortCode(code));
  });

  it('returns null for missing, tampered or foreign values', () => {
    const { code } = createPublicShortCode();
    const sealed = sealShortCode(code);
    expect(openShortCode(null)).toBeNull();
    expect(openShortCode(undefined)).toBeNull();
    expect(openShortCode('')).toBeNull();
    expect(openShortCode('not-a-sealed-value')).toBeNull();
    const parts = sealed.split('.');
    parts[3] = parts[3]!.slice(0, -2) + (parts[3]!.endsWith('AA') ? 'BB' : 'AA');
    expect(openShortCode(parts.join('.'))).toBeNull();
  });

  it('stops opening when the server secret changes', () => {
    process.env.INVOICE_LINK_SECRET = 'first-secret-value';
    const { code } = createPublicShortCode();
    const sealed = sealShortCode(code);
    process.env.INVOICE_LINK_SECRET = 'second-secret-value';
    expect(openShortCode(sealed)).toBeNull();
  });

  it('never stores the lookup hash in plain form', () => {
    const { code, hash } = createPublicShortCode();
    expect(hash).toBe(hashPublicToken(code));
    expect(sealShortCode(code)).not.toContain(hash);
  });
});
