/**
 * IndexNow notifications: when a product is created, edited, hidden,
 * restored or deleted, ping Bing/Yandex/Seznam (via api.indexnow.org) so
 * they recrawl the product URL within minutes instead of waiting for the
 * next scheduled crawl. Fire-and-forget by design — a search-engine outage
 * must never fail an admin request — and a no-op until INDEXNOW_KEY is set.
 * The matching key file is served by the storefront at `/<key>.txt`.
 */

const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';
const MAX_URLS_PER_SUBMIT = 100;

export function indexNowKey(): string | null {
  const key = (process.env.INDEXNOW_KEY ?? '').trim();
  return /^[A-Za-z0-9-]{8,128}$/.test(key) ? key : null;
}

export function indexNowHost(): string {
  const siteUrl = process.env.PUBLIC_SITE_URL ?? 'https://salimvand.ir';
  try {
    return new URL(siteUrl).hostname;
  } catch {
    return 'salimvand.ir';
  }
}

export async function submitIndexNow(
  slugs: string[],
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const key = indexNowKey();
  if (!key) return false;
  const host = indexNowHost();
  const urlList = [...new Set(slugs.filter(Boolean))]
    .slice(0, MAX_URLS_PER_SUBMIT)
    .map((slug) => `https://${host}/product/${encodeURIComponent(slug)}`);
  if (!urlList.length) return false;
  try {
    const response = await fetchImpl(INDEXNOW_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        host,
        key,
        keyLocation: `https://${host}/${key}.txt`,
        urlList,
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      console.warn(`[indexnow] submit رد شد (HTTP ${response.status}) برای ${urlList.length} URL`);
      return false;
    }
    return true;
  } catch (error) {
    console.warn(`[indexnow] ارسال ناموفق بود: ${(error as Error).message}`);
    return false;
  }
}

/** Detached notification after a product mutation (mirrors the social
 * channel publisher): short delay, unref'd timer, never throws. */
export function scheduleIndexNow(slugs: string[]): void {
  if (!indexNowKey() || !slugs.some(Boolean)) return;
  const unique = [...new Set(slugs.filter(Boolean))];
  const timer = setTimeout(() => {
    void submitIndexNow(unique).then((sent) => {
      if (sent) console.log(`[indexnow] ${unique.length} URL برای ایندکس ارسال شد`);
    });
  }, 250);
  timer.unref?.();
}
