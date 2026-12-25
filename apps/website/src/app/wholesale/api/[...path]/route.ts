const apiUrl = process.env.API_URL ?? 'https://api.salimvand.ir/api/v1';

const ALLOWED_MAP: Record<string, { method: 'GET' | 'POST'; upstream: string }> = {
  login: { method: 'POST', upstream: '/public/wholesale/login' },
  catalog: { method: 'GET', upstream: '/public/wholesale/catalog' },
  orders: { method: 'GET', upstream: '/public/wholesale/orders' },
  'orders/create': { method: 'POST', upstream: '/public/wholesale/orders' },
};

async function proxy(request: Request, pathParts: string[]): Promise<Response> {
  const key = pathParts.join('/');
  const target = ALLOWED_MAP[key];
  if (!target) return Response.json({ ok: false, error: 'مسیر نامعتبر است.' }, { status: 404 });
  if (request.method !== target.method) {
    return Response.json({ ok: false, error: 'روش درخواست نامعتبر است.' }, { status: 405 });
  }
  try {
    const incomingUrl = new URL(request.url);
    const upstreamUrl = `${apiUrl}${target.upstream}${incomingUrl.search}`;
    const headers: Record<string, string> = {};
    const auth = request.headers.get('authorization');
    if (auth) headers.authorization = auth;
    let body: string | undefined;
    if (target.method === 'POST') {
      headers['content-type'] = 'application/json';
      body = await request.text();
    }
    const upstream = await fetch(upstreamUrl, { method: target.method, headers, body, cache: 'no-store' });
    const text = await upstream.text();
    return new Response(text, {
      status: upstream.status,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  } catch {
    return Response.json({ ok: false, error: 'ارتباط با سرور فروشگاه برقرار نشد.' }, { status: 503 });
  }
}

export async function GET(
  request: Request,
  context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  const { path } = await context.params;
  return proxy(request, path);
}

export async function POST(
  request: Request,
  context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  const { path } = await context.params;
  return proxy(request, path);
}
