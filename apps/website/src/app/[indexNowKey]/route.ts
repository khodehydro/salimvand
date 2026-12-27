/**
 * IndexNow key file: the API submits changed product URLs to
 * api.indexnow.org with `keyLocation=https://<host>/<INDEXNOW_KEY>.txt`;
 * search engines fetch this route to verify ownership of the domain.
 * Static top-level pages (/vehicles, /product, …) always win over this
 * dynamic segment; everything else 404s unless the path is exactly
 * `/<INDEXNOW_KEY>.txt`, so real pages are never shadowed.
 */
export async function GET(request: Request) {
  const key = (process.env.INDEXNOW_KEY ?? '').trim();
  const match = new URL(request.url).pathname.match(/^\/([^/]+)\.txt$/);
  if (!key || !match || match[1] !== key) {
    return new Response('Not found', { status: 404 });
  }
  return new Response(key, {
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'public, max-age=86400',
    },
  });
}
