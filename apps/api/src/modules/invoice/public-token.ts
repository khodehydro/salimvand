import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const SHORT_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

export function createPublicShortCode(length = 10): { code: string; hash: string } {
  const bytes = randomBytes(length);
  const code = Array.from(
    bytes,
    (byte) => SHORT_CODE_ALPHABET[byte % SHORT_CODE_ALPHABET.length],
  ).join('');
  return { code, hash: hashPublicToken(code) };
}

export function createPublicToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashPublicToken(token) };
}

export function hashPublicToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function matchesPublicToken(token: string, expectedHash: string): boolean {
  const actual = Buffer.from(hashPublicToken(token), 'utf8');
  const expected = Buffer.from(expectedHash, 'utf8');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/**
 * The short code is stored as a hash for lookups, so the admin cannot read it
 * back. To show the link that was already sent, the code is also kept
 * encrypted (AES-256-GCM). The key is derived from a server secret; if that
 * secret changes, sealed codes stop opening and the admin is asked to refresh.
 */
function linkSealKey(): Buffer {
  const secret =
    process.env.INVOICE_LINK_SECRET ??
    process.env.JWT_ACCESS_SECRET ??
    'development-invoice-link-secret-change-me';
  return createHash('sha256').update(`invoice-short-code:${secret}`, 'utf8').digest();
}

export function sealShortCode(code: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', linkSealKey(), iv);
  const body = Buffer.concat([cipher.update(code, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString('base64url')}.${tag.toString('base64url')}.${body.toString('base64url')}`;
}

export function openShortCode(sealed: string | null | undefined): string | null {
  if (!sealed) return null;
  const parts = sealed.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') return null;
  try {
    const decipher = createDecipheriv('aes-256-gcm', linkSealKey(), Buffer.from(parts[1]!, 'base64url'));
    decipher.setAuthTag(Buffer.from(parts[2]!, 'base64url'));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(parts[3]!, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
    return /^[A-Za-z0-9]{6,32}$/.test(plain) ? plain : null;
  } catch {
    return null;
  }
}
