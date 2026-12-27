export type SiteVerificationSettings = {
  /** `content` of the `google-site-verification` meta tag (Search Console). */
  google: string;
  /** `content` of the `msvalidate.01` meta tag (Bing Webmaster Tools). */
  bing: string;
};

export const DEFAULT_SITE_VERIFICATION: SiteVerificationSettings = { google: '', bing: '' };

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{1,256}$/;

/** Accepts the bare token or a pasted full `<meta … content="…">` tag. */
function normalizeToken(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let cleaned = raw.trim();
  if (!cleaned) return '';
  if (/<meta/i.test(cleaned)) {
    const fromContent = cleaned.match(/content\s*=\s*["']([^"']+)["']/i);
    if (!fromContent?.[1]) return null;
    cleaned = fromContent[1].trim();
  }
  return TOKEN_PATTERN.test(cleaned) ? cleaned : null;
}

/**
 * Validate site-verification tokens (`store.verification`). Empty tokens
 * mean "not configured" and are valid; anything malformed rejects the
 * whole save so a bad paste can never break the <head> output.
 */
export function parseSiteVerification(input: unknown): SiteVerificationSettings | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const value = input as Record<string, unknown>;
  const google = normalizeToken(value.google);
  const bing = normalizeToken(value.bing);
  if (google === null || bing === null) return null;
  return { google, bing };
}
