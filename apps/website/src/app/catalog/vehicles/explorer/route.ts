import { getVehicleExplorerData } from '../../../vehicle-explorer-data';

const ALLOWED_KEYS = [
  'makeId',
  'make',
  'modelId',
  'model',
  'trimId',
  'trim',
  'year',
  'q',
  'categorySlug',
  'brandId',
  'inStock',
  'page',
  'pageSize',
  'popularLimit',
] as const;

/** Same-origin proxy for the smart vehicle explorer: browser code never contacts
 * internal API URLs directly and query keys are strictly whitelisted. */
export async function GET(request: Request): Promise<Response> {
  try {
    const incoming = new URL(request.url).searchParams;
    const query: Record<string, string | boolean | number | undefined> = {};
    for (const key of ALLOWED_KEYS) {
      const raw = incoming.get(key);
      if (!raw) continue;
      if (key === 'inStock') {
        if (raw === 'true') query.inStock = true;
      } else if (key === 'page' || key === 'pageSize' || key === 'popularLimit') {
        const num = Number(raw);
        if (Number.isFinite(num) && num > 0) query[key] = Math.round(num);
      } else {
        query[key] = raw;
      }
    }
    const data = await getVehicleExplorerData(query);
    return Response.json({ ok: true, data });
  } catch {
    return Response.json({ ok: false, error: 'دریافت اطلاعات خودرو انجام نشد.' }, { status: 503 });
  }
}
