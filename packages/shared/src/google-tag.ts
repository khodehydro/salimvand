/** Convert Persian (۰-۹) and Arabic (٠-٩) digits to ASCII digits so operators
 * using a Persian keyboard layout can paste IDs seamlessly. */
function normalizeAsciiDigits(value: string): string {
  return value
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660));
}

/** Default Google Tag / Google Tag Manager container ID for salimvand.ir.
 * Active out of the box until overridden in Admin Settings or via env. */
export const DEFAULT_GOOGLE_TAG_ID = 'GTM-P4CGDZGR';

export type GoogleTagKind = 'gtm' | 'ga4' | 'gt';

export type GoogleTagSettings = {
  enabled: boolean;
  googleTagId: string;
};

export const DEFAULT_GOOGLE_TAG_SETTINGS: GoogleTagSettings = {
  enabled: true,
  googleTagId: DEFAULT_GOOGLE_TAG_ID,
};

const VALID_TAG_ID_PATTERN = /^(?:GTM|G|GT)-[A-Z0-9]{4,20}$/;

/**
 * Extract and validate a Google Tag ID from either a bare identifier
 * (`GTM-P4CGDZGR`, `G-XXXXXXXXXX`, `GT-XXXXXXXXX`) or a full `<script>`
 * snippet pasted straight from Google Analytics / Google Tag Manager.
 * Strictly validates the extracted value against an allowlist so arbitrary
 * script injection is impossible.
 */
export function normalizeGoogleTagId(input: unknown): string {
  if (typeof input !== 'string') return '';
  const cleaned = normalizeAsciiDigits(input).trim();
  if (!cleaned) return '';

  let candidate = cleaned;
  const fromSrc = cleaned.match(/[?&]id=([A-Za-z0-9-]+)/i);
  if (fromSrc?.[1]) {
    candidate = fromSrc[1];
  } else {
    const fromConfig = cleaned.match(
      /gtag\s*\(\s*['"]config['"]\s*,\s*['"]([A-Za-z0-9-]+)['"]\s*\)/i,
    );
    if (fromConfig?.[1]) candidate = fromConfig[1];
  }

  const upper = candidate.trim().toUpperCase();
  return VALID_TAG_ID_PATTERN.test(upper) ? upper : '';
}

/** Classify a valid Google Tag ID into its script format. */
export function classifyGoogleTagId(tagId: string): GoogleTagKind | null {
  const normalized = normalizeGoogleTagId(tagId);
  if (!normalized) return null;
  if (normalized.startsWith('GTM-')) return 'gtm';
  if (normalized.startsWith('G-')) return 'ga4';
  if (normalized.startsWith('GT-')) return 'gt';
  return null;
}

/** Validate operator-configured Google Analytics settings stored in DB. */
export function parseGoogleTagSettings(input: unknown): GoogleTagSettings | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const value = input as Record<string, unknown>;
  if (typeof value.enabled !== 'boolean' || typeof value.googleTagId !== 'string') return null;
  const rawId = value.googleTagId.trim();
  if (value.enabled) {
    const normalized = normalizeGoogleTagId(rawId);
    return normalized ? { enabled: true, googleTagId: normalized } : null;
  }
  if (!rawId) return { enabled: false, googleTagId: '' };
  const normalized = normalizeGoogleTagId(rawId);
  return normalized ? { enabled: false, googleTagId: normalized } : null;
}

/**
 * Resolve the active Google Tag ID for the storefront.
 * Precedence:
 *  1. Explicit setting saved in the admin panel (`store.analytics`):
 *     `enabled: false` disables tracking; `enabled: true` uses its validated ID.
 *  2. Explicit environment variable (`GOOGLE_TAG_ID` / `NEXT_PUBLIC_GOOGLE_TAG_ID`):
 *     empty string disables tracking; valid ID overrides the default.
 *  3. Fallback to `DEFAULT_GOOGLE_TAG_ID` (`GTM-P4CGDZGR`).
 */
export function resolveGoogleTagId(options?: {
  panelSettings?: unknown;
  envTagId?: string | null;
}): string {
  if (options?.panelSettings !== undefined && options?.panelSettings !== null) {
    const parsed = parseGoogleTagSettings(options.panelSettings);
    if (parsed) return parsed.enabled ? parsed.googleTagId : '';
  }
  if (
    options &&
    'envTagId' in options &&
    options.envTagId !== undefined &&
    options.envTagId !== null
  ) {
    if (String(options.envTagId).trim() === '') return '';
    const normalized = normalizeGoogleTagId(options.envTagId);
    if (normalized) return normalized;
  }
  return DEFAULT_GOOGLE_TAG_ID;
}

/** Private customer invoice routes must not send customer tokens to Google Analytics. */
export function isPrivateAnalyticsPath(pathname: string): boolean {
  const path = String(pathname ?? '')
    .trim()
    .toLowerCase();
  return (
    path === '/invoice' || path.startsWith('/invoice/') || path === '/i' || path.startsWith('/i/')
  );
}

export type GoogleTagSnippet = {
  id: string;
  kind: GoogleTagKind;
  src: string;
  initScript: string;
  noscriptSrc: string | null;
};

/**
 * Build the exact `<head>` Google tag snippet Google Analytics expects.
 * - `GTM-...` uses `gtm.js` + `dataLayer` + `gtag('js', new Date())` (no `gtag('config')`).
 * - `G-...` / `GT-...` uses `gtag/js` + `dataLayer` + `gtag('js', new Date())` + `gtag('config', id)`.
 */
export function buildGoogleTagSnippet(tagId: string): GoogleTagSnippet | null {
  const id = normalizeGoogleTagId(tagId);
  const kind = classifyGoogleTagId(id);
  if (!id || !kind) return null;

  if (kind === 'gtm') {
    return {
      id,
      kind,
      src: `https://www.googletagmanager.com/gtm.js?id=${id}`,
      initScript:
        "window.dataLayer = window.dataLayer || [];\nfunction gtag(){dataLayer.push(arguments);}\nwindow.gtag = gtag;\ngtag('js', new Date());",
      noscriptSrc: `https://www.googletagmanager.com/ns.html?id=${id}`,
    };
  }

  return {
    id,
    kind,
    src: `https://www.googletagmanager.com/gtag/js?id=${id}`,
    initScript:
      `window.dataLayer = window.dataLayer || [];\n` +
      `function gtag(){dataLayer.push(arguments);}\n` +
      `window.gtag = gtag;\n` +
      `(function(){var p=window.location&&window.location.pathname||'';if(p==='/invoice'||p.indexOf('/invoice/')===0||p==='/i'||p.indexOf('/i/')===0){window['ga-disable-${id}']=true;return;}gtag('js', new Date());gtag('config', '${id}');})();`,
    noscriptSrc: null,
  };
}
