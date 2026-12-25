const apiUrl = process.env.API_URL ?? 'https://api.salimvand.ir/api/v1';

/** Same-origin proxy for conversational Persian smart part search. */
export async function POST(request: Request): Promise<Response> {
  try {
    const body = (await request.json()) as { q?: string; inStockOnly?: boolean; limit?: number };
    const q = String(body?.q ?? '').trim().slice(0, 240);
    if (q.length < 2) {
      return Response.json({ ok: false, error: 'عبارت جست‌وجو کوتاه است.' }, { status: 400 });
    }
    const upstream = await fetch(`${apiUrl}/public/ai/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        q,
        inStockOnly: Boolean(body?.inStockOnly),
        limit: Math.min(12, Math.max(1, Number(body?.limit) || 6)),
      }),
      cache: 'no-store',
    });
    if (!upstream.ok) {
      return Response.json({ ok: false, error: 'جست‌وجوی هوشمند موقتاً در دسترس نیست.' }, { status: 503 });
    }
    const payload = (await upstream.json()) as unknown;
    return Response.json(payload);
  } catch {
    return Response.json({ ok: false, error: 'خطا در ارتباط با سرویس جست‌وجو.' }, { status: 503 });
  }
}
