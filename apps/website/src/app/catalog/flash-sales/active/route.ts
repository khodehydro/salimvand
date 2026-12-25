const apiUrl = process.env.API_URL ?? 'https://api.salimvand.ir/api/v1';

export async function GET(): Promise<Response> {
  try {
    const upstream = await fetch(`${apiUrl}/public/flash-sales/active`, { cache: 'no-store' });
    const text = await upstream.text();
    return new Response(text, {
      status: upstream.status,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  } catch {
    return Response.json({ ok: true, data: { campaigns: [], showPrices: false } }, { status: 200 });
  }
}
