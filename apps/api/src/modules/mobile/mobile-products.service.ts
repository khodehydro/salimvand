import { BadRequestException, Injectable } from '@nestjs/common';
import {
  formatPersianNumber,
  normalizeDigits,
  scoreProductMatch,
  tokenizeSearchQuery,
  type ProductSearchFields,
} from '@salimvand/shared';
import { productImageUrl, productThumbUrl } from '../../common/sync/sync-payloads';
import {
  productSearchAndWhere,
  productSearchOrWhere,
  searchTokenAndWhere,
} from '../../common/search/prisma-search';
import { PrismaService } from '../../prisma.service';

/**
 * Android-facing product API: one tokenized, order-independent search over
 * the whole catalog, tuned for phones — compact rows, absolute image URLs,
 * string prices (BigInt-safe) and page-based pagination. See
 * docs/android-product-search-guide.md for the client contract.
 */
export interface MobileProductSearchParams {
  q?: string;
  page?: number;
  pageSize?: number;
  inStock?: boolean;
  categoryId?: string;
  brandId?: string;
  /** Product status filter; defaults to 'active'. Pass any stored status
   * (e.g. 'hidden') to browse the rest of the catalog from the app. */
  status?: string;
  /** Extended filter-dialog parameters (Android). All optional. When
   * none are sent the legacy query path runs unchanged and every
   * pre-existing field keeps its value; the response is additive only
   * (`matchedItems` + item placement fields, ignored by older clients).
   * `stock`: 'all' | 'low' | 'out' (default 'all'). */
  stock?: string;
  /** Shelf/basket/warehouse location id (UUID) — same scope semantics as
   * `GET /inventory/items?locationId=…` (see `locationScope`). */
  locationId?: string;
  /** Extra tokenized filter applied to `Product.name` only; ANDed with `q`. */
  nameQuery?: string;
  /** Inclusive rial bounds (decimal strings, Persian digits accepted) on
   * the effective price = cheapest active item's salePrice. Prefer
   * `stock=out` over `inStock=false` for out-of-stock browsing. */
  minPrice?: string;
  maxPrice?: string;
  /** 'server' (default) | 'name' | 'stock-desc' | 'stock-asc' |
   * 'price-desc' | 'price-asc'. */
  sort?: string;
}

type MobileStockFilter = 'all' | 'low' | 'out';
type MobileSort = 'server' | 'name' | 'stock-desc' | 'stock-asc' | 'price-desc' | 'price-asc';

const MOBILE_SORTS: MobileSort[] = [
  'server',
  'name',
  'stock-desc',
  'stock-asc',
  'price-desc',
  'price-asc',
];

type ExtendedFilters = {
  stock: MobileStockFilter;
  sort: MobileSort;
  locationId: string | null;
  /** True when the client sent a non-blank `nameQuery` (even one that
   * tokenizes to nothing — that case is an explicit empty result, never
   * an unfiltered listing; see `searchProducts`). */
  hasNameQuery: boolean;
  nameTokens: string[];
  minPrice: bigint | null;
  maxPrice: bigint | null;
};

/** Lightweight per-product entry carried between extended-path phases. */
type ExtendedEntry = {
  id: string;
  name: string;
  createdAt: Date;
  score: number;
  totalQuantity: number;
  effectivePrice: bigint | null;
  isLow: boolean;
};

const SEARCH_CANDIDATE_LIMIT = 2000;
const MAX_PAGE_SIZE = 50;
/** Extended-path batch size: candidate ids are walked in cursor batches
 * of this size and aggregates are computed per batch, so no query ever
 * pulls the whole catalog unbounded (see `searchProductsExtended`). */
const CANDIDATE_BATCH_SIZE = 1000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type LocationRef = {
  id: string;
  code: string;
  name: string;
  type: string;
  parentId: string | null;
  /** Shelf link, only selected for baskets: its `parentId` is the
   * warehouse (needed to evaluate warehouse-scoped `matchedItems`), and
   * id/code/name let the client label basket-only items with their shelf. */
  parent?: {
    id: string;
    code: string;
    name: string;
    type: string;
    parentId: string | null;
  } | null;
};

type MobileProductRow = {
  id: string;
  code: string;
  slug: string;
  name: string;
  description: string | null;
  partNumber: string | null;
  status: string;
  availabilityOverride: string | null;
  wholesalePrice: bigint | null;
  seoKeywords: string[];
  createdAt: Date;
  updatedAt: Date;
  category: { id: string; name: string; slug: string } | null;
  compatibilities: Array<{
    model: { name: string; make: { name: string } };
    trim: { name: string } | null;
  }>;
  images: Array<{ id: string; path: string; alt: string | null; isPrimary: boolean }>;
  inventoryItems: Array<{
    id: string;
    barcode: string;
    quantity: number;
    minStock: number | null;
    salePrice: bigint;
    purchasePrice: bigint;
    priceUpdatedAt: Date | null;
    brandId: string | null;
    brand: { id: string; name: string } | null;
    locationId?: string | null;
    basketId?: string | null;
    location?: LocationRef | null;
    basket?: LocationRef | null;
  }>;
};

/** Lightweight phase-1 row for the extended filter/sort path: everything
 * the scorer and the in-memory aggregates need, without images. */
type MobileCandidateRow = {
  id: string;
  name: string;
  code: string;
  partNumber: string | null;
  description: string | null;
  seoKeywords: string[];
  createdAt: Date;
  category: { name: string } | null;
  compatibilities: MobileProductRow['compatibilities'];
  inventoryItems: Array<{
    barcode: string;
    quantity: number;
    minStock: number | null;
    salePrice: bigint;
    brandId: string | null;
    brand: { id: string; name: string } | null;
    locationId?: string | null;
    basketId?: string | null;
    location?: { parentId: string | null } | null;
    basket?: {
      parentId: string | null;
      parent?: { parentId: string | null } | null;
    } | null;
  }>;
};

function productSelect() {
  return {
    id: true,
    code: true,
    slug: true,
    name: true,
    description: true,
    partNumber: true,
    status: true,
    availabilityOverride: true,
    wholesalePrice: true,
    seoKeywords: true,
    createdAt: true,
    updatedAt: true,
    category: { select: { id: true, name: true, slug: true } },
    compatibilities: {
      select: {
        model: { select: { name: true, make: { select: { name: true } } } },
        trim: { select: { name: true } },
      },
    },
    images: {
      orderBy: [{ isPrimary: 'desc' as const }, { sort: 'asc' as const }],
      select: { id: true, path: true, alt: true, isPrimary: true },
    },
    inventoryItems: {
      where: { isActive: true },
      select: {
        id: true,
        barcode: true,
        quantity: true,
        minStock: true,
        salePrice: true,
        purchasePrice: true,
        priceUpdatedAt: true,
        brandId: true,
        brand: { select: { id: true, name: true } },
        locationId: true,
        basketId: true,
        location: {
          select: { id: true, code: true, name: true, type: true, parentId: true },
        },
        basket: {
          select: {
            id: true,
            code: true,
            name: true,
            type: true,
            parentId: true,
            // Parent = the shelf. Its parentId is the warehouse (needed to
            // evaluate warehouse-scoped `matchedItems`); id/code/name let
            // the client show the shelf label for basket-only items, whose
            // own `location` is null (see `toMobileProduct`).
            parent: {
              select: { id: true, code: true, name: true, type: true, parentId: true },
            },
          },
        },
      },
    },
  };
}

function candidateSelect() {
  return {
    id: true,
    name: true,
    code: true,
    partNumber: true,
    description: true,
    seoKeywords: true,
    createdAt: true,
    category: { select: { name: true } },
    compatibilities: {
      select: {
        model: { select: { name: true, make: { select: { name: true } } } },
        trim: { select: { name: true } },
      },
    },
    inventoryItems: {
      where: { isActive: true },
      select: {
        barcode: true,
        quantity: true,
        minStock: true,
        salePrice: true,
        brandId: true,
        brand: { select: { id: true, name: true } },
        // Placement is needed to evaluate item-scoped `low` (same item
        // must satisfy brandId + location scope + the low condition).
        locationId: true,
        basketId: true,
        location: { select: { parentId: true } },
        basket: {
          select: { parentId: true, parent: { select: { parentId: true } } },
        },
      },
    },
  };
}

function searchFields(product: {
  name: string;
  code: string;
  partNumber: string | null;
  description: string | null;
  category: { name: string } | null;
  inventoryItems: Array<{ barcode: string; brand: { name: string } | null }>;
  compatibilities: MobileProductRow['compatibilities'];
  seoKeywords: string[];
}): ProductSearchFields {
  return {
    name: product.name,
    code: product.code,
    partNumber: product.partNumber,
    description: product.description,
    categoryName: product.category?.name,
    brandNames: product.inventoryItems.map((item) => item.brand?.name),
    barcodes: product.inventoryItems.map((item) => item.barcode),
    vehicleNames: product.compatibilities.flatMap((compat) => [
      `${compat.model.make.name} ${compat.model.name}`,
      compat.trim?.name,
    ]),
    keywords: product.seoKeywords ?? [],
  };
}

function toPositiveInt(value: number | undefined, fallback: number): number {
  return value != null && Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

/** Rial bound sent as a decimal string (Persian/Arabic digits and thousand
 * separators tolerated); anything else is a client bug worth a clear 400. */
function parsePriceBound(raw: string | undefined, label: string): bigint | null {
  if (raw == null || !String(raw).trim()) return null;
  const cleaned = normalizeDigits(String(raw)).replace(/[,٬\s]/gu, '');
  if (!/^\d+$/.test(cleaned))
    throw new BadRequestException(`پارامتر ${label} باید رشته عددی ریال باشد`);
  return BigInt(cleaned);
}

@Injectable()
export class MobileProductsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Search (or page through) the catalog for the Android app.
   *
   * `q` is tokenized and order-independent — «دستگیره سقف سمند» and
   * «سمند سقف دستگیره» return the same set — with Persian/Arabic/digit
   * normalization, synonym and typo tolerance, and relevance ranking
   * (exact code/barcode first). Without `q` this is a newest-first listing
   * with the same filters and pagination.
   *
   * With any extended filter-dialog parameter (`stock`, `locationId`,
   * `nameQuery`, `minPrice`/`maxPrice`, explicit `sort`) the request is
   * ANDed together and answered by `searchProductsExtended`; with none of
   * them the legacy path below runs unchanged.
   */
  async searchProducts(params: MobileProductSearchParams) {
    const rawQ = params.q ?? '';
    if (rawQ.trim().length > 100) throw new BadRequestException('عبارت جست‌وجو بیش از حد مجاز است');
    const tokens = tokenizeSearchQuery(rawQ);
    const page = toPositiveInt(params.page, 1);
    const pageSize = Math.min(MAX_PAGE_SIZE, toPositiveInt(params.pageSize, 24));
    const meta = { page, pageSize, q: rawQ.trim(), tokens };
    // Validate the extended parameters up front (400s for malformed
    // stock/sort/locationId/prices) — older clients send none of them.
    const filters = this.parseExtendedFilters(params);
    // Punctuation-only queries have no tokens to match — answer empty
    // instead of silently listing the catalog. The same rule applies to
    // a non-blank `nameQuery` that tokenizes to nothing (e.g. "!!!"):
    // the filter was sent, so the result is explicitly empty, never the
    // unfiltered catalog.
    if ((rawQ.trim() && tokens.length === 0) || (filters.hasNameQuery && filters.nameTokens.length === 0))
      return { ok: true, data: [], meta: { ...meta, total: 0, totalPages: 0 } };
    const extended =
      filters.stock !== 'all' ||
      filters.sort !== 'server' ||
      filters.locationId != null ||
      filters.nameTokens.length > 0 ||
      filters.minPrice != null ||
      filters.maxPrice != null;
    if (extended)
      return this.searchProductsExtended(params, tokens, page, pageSize, meta, filters);
    return this.searchProductsDefault(params, tokens, page, pageSize, meta);
  }

  /** Validate the filter-dialog parameters. Unknown enum values and
   * malformed/inverted price bounds are 400s with a readable message —
   * older clients never send these, so this cannot break them. */
  private parseExtendedFilters(params: MobileProductSearchParams): ExtendedFilters {
    const stockRaw = (params.stock ?? '').trim() || 'all';
    if (stockRaw !== 'all' && stockRaw !== 'low' && stockRaw !== 'out')
      throw new BadRequestException('پارامتر stock نامعتبر است؛ مقادیر مجاز: all, low, out');
    const sortRaw = (params.sort ?? '').trim() || 'server';
    if (!MOBILE_SORTS.includes(sortRaw as MobileSort))
      throw new BadRequestException(
        'پارامتر sort نامعتبر است؛ مقادیر مجاز: server, name, stock-desc, stock-asc, price-desc, price-asc',
      );
    const rawNameQuery = params.nameQuery ?? '';
    if (rawNameQuery.trim().length > 100)
      throw new BadRequestException('عبارت جست‌وجو بیش از حد مجاز است');
    const locationId = params.locationId?.trim() || null;
    if (locationId != null && !UUID_PATTERN.test(locationId))
      throw new BadRequestException('پارامتر locationId باید یک UUID معتبر باشد');
    const minPrice = parsePriceBound(params.minPrice, 'minPrice');
    const maxPrice = parsePriceBound(params.maxPrice, 'maxPrice');
    if (minPrice != null && maxPrice != null && minPrice > maxPrice)
      throw new BadRequestException('minPrice نمی‌تواند از maxPrice بزرگ‌تر باشد');
    return {
      stock: stockRaw as MobileStockFilter,
      sort: sortRaw as MobileSort,
      locationId,
      hasNameQuery: rawNameQuery.trim().length > 0,
      nameTokens: tokenizeSearchQuery(rawNameQuery),
      minPrice,
      maxPrice,
    };
  }

  /** Legacy path (no extended parameters): DB-paginated listing without
   * `q`, relevance-ranked candidates (capped at SEARCH_CANDIDATE_LIMIT)
   * with `q`. Query shapes are unchanged from the pre-filter-dialog
   * version; the response additionally carries `matchedItems` (additive,
   * never narrowing `items`). */
  private async searchProductsDefault(
    params: MobileProductSearchParams,
    tokens: string[],
    page: number,
    pageSize: number,
    meta: { page: number; pageSize: number; q: string; tokens: string[] },
  ) {
    const baseWhere = {
      deletedAt: null,
      status: params.status?.trim() || 'active',
      ...(params.categoryId ? { categoryId: params.categoryId } : {}),
      ...(params.inStock || params.brandId
        ? {
            inventoryItems: {
              some: {
                ...(params.inStock ? { quantity: { gt: 0 } } : {}),
                ...(params.brandId ? { brandId: params.brandId } : {}),
                isActive: true,
              },
            },
          }
        : {}),
    };
    const where = {
      ...baseWhere,
      ...(tokens.length ? { AND: productSearchAndWhere(tokens) } : {}),
    } as never;

    const searching = tokens.length > 0;
    const [rows, total] = searching
      ? await Promise.all([
          this.prisma.product.findMany({
            where,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: SEARCH_CANDIDATE_LIMIT,
            select: productSelect(),
          }),
          this.prisma.product.count({ where }),
        ])
      : await Promise.all([
          this.prisma.product.findMany({
            where,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            skip: (page - 1) * pageSize,
            take: pageSize,
            select: productSelect(),
          }),
          this.prisma.product.count({ where }),
        ]);

    const products = rows as unknown as MobileProductRow[];
    let effectiveTotal = total;
    let ranked: Array<{ product: MobileProductRow; score: number }> | null = null;
    if (searching) {
      ranked = this.rankCandidates(products, tokens);
      // No literal hit for the whole token set (e.g. a one-letter typo):
      // widen to ANY-token candidates and let the scorer decide. Only
      // fires on an empty strict result, keeping the normal path precise.
      if (total === 0 && tokens.length > 1) {
        const broader = await this.prisma.product.findMany({
          where: { ...baseWhere, OR: productSearchOrWhere(tokens) } as never,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: SEARCH_CANDIDATE_LIMIT,
          select: productSelect(),
        });
        ranked = this.rankCandidates(broader as unknown as MobileProductRow[], tokens);
        effectiveTotal = ranked.length;
      }
    }
    // Legacy item-level filters only: brandId and inStock (see the
    // `matchedItems` contract on `toMobileProduct`).
    const legacyMatched = (item: MobileProductRow['inventoryItems'][number]) =>
      (!params.brandId || item.brandId === params.brandId) &&
      (!params.inStock || item.quantity > 0);
    const data = ranked
      ? ranked
          .slice((page - 1) * pageSize, page * pageSize)
          .map((entry) => this.toMobileProduct(entry.product, entry.score, legacyMatched))
      : products.map((product) => this.toMobileProduct(product, undefined, legacyMatched));

    return {
      ok: true,
      data,
      meta: { ...meta, total: effectiveTotal, totalPages: Math.ceil(effectiveTotal / pageSize) },
    };
  }

  /**
   * Extended filter-dialog path, in three bounded phases so large
   * catalogs stay exact (global sort + total) without any unbounded
   * query:
   *
   *  1. Candidate ids — everything pushable goes into the WHERE
   *     (status/category/brand/location scope/stock=out/q tokens/name
   *     tokens); ids are walked in cursor batches of
   *     `CANDIDATE_BATCH_SIZE` (id-only rows).
   *  2. Per-batch aggregates over ACTIVE items only — with `q` the
   *     scorer fields are fetched per batch and discarded after scoring
   *     (only the lightweight entry is kept); without `q` a `groupBy`
   *     aggregation (`_sum` quantity / `_min` salePrice) plus, for
   *     `stock=low`, a targeted low-item scan (`0<quantity`,
   *     `minStock` set — the `quantity<=minStock` comparison itself runs
   *     in memory because Prisma cannot compare two fields).
   *  3. Full rows (with images) are fetched only for the requested page.
   *
   * Entries retained between phases are small ({id,name,createdAt,score,
   * totalQuantity,effectivePrice,isLow}), so memory stays proportional
   * to the number of MATCHING products, not their row sizes.
   * `low` = some active item with `0 < quantity <= minStock` that also
   * satisfies the other item-level filters (brandId/location scope) —
   * i.e. exactly the `matchedItems` predicate; `out`
   * (pushed as `none`) = no active item with quantity > 0 — mirroring
   * `availability()` below. `inStock=false` is NOT `stock=out`.
   *
   * Response contract (explicit): product-level — `items[]` carries ALL
   * active items; `matchedItems[]` carries only the items matching the
   * item-level filters (brandId/inStock/location scope/(low) condition).
   * Price bounds filter on the product's effective price and do not
   * narrow `matchedItems` (see `toMobileProduct`).
   */
  private async searchProductsExtended(
    params: MobileProductSearchParams,
    tokens: string[],
    page: number,
    pageSize: number,
    meta: { page: number; pageSize: number; q: string; tokens: string[] },
    filters: ExtendedFilters,
  ) {
    const scope = filters.locationId
      ? await this.resolveLocationScope(filters.locationId)
      : null;
    const itemAnd: Array<Record<string, unknown>> = [];
    if (params.brandId) itemAnd.push({ brandId: params.brandId });
    if (params.inStock) itemAnd.push({ quantity: { gt: 0 } });
    if (scope) itemAnd.push(scope.where);
    const inventoryItems: Record<string, unknown> = {};
    if (itemAnd.length) inventoryItems.some = { isActive: true, AND: itemAnd };
    if (filters.stock === 'out')
      inventoryItems.none = { isActive: true, quantity: { gt: 0 } };

    const baseWhere: Record<string, unknown> = {
      deletedAt: null,
      status: params.status?.trim() || 'active',
      ...(params.categoryId ? { categoryId: params.categoryId } : {}),
      ...(Object.keys(inventoryItems).length ? { inventoryItems } : {}),
    };
    // nameQuery: every token must hit the product NAME (same variants —
    // Persian digits, synonyms — as the main search), ANDed with `q`.
    const nameConds = searchTokenAndWhere(filters.nameTokens, (variant) => [
      { name: { contains: variant, mode: 'insensitive' as const } },
    ]);
    const strictWhere = {
      ...baseWhere,
      ...(tokens.length || nameConds.length
        ? { AND: [...(tokens.length ? productSearchAndWhere(tokens) : []), ...nameConds] }
        : {}),
    };

    let candidateIds = await this.resolveCandidateIds(strictWhere);
    // Same typo fallback as the legacy path: strict set empty -> widen
    // the `q` part to ANY-token (name/filter conditions stay ANDed) and
    // let the scorer decide below.
    if (candidateIds.length === 0 && tokens.length > 1) {
      candidateIds = await this.resolveCandidateIds({
        ...baseWhere,
        ...(nameConds.length ? { AND: nameConds } : {}),
        OR: productSearchOrWhere(tokens),
      });
    }
    const entries = await this.buildExtendedEntries(candidateIds, tokens, filters, params, scope);

    const filtered = entries.filter(
      (entry) =>
        (!tokens.length || entry.score > 0) &&
        (filters.stock !== 'low' || entry.isLow) &&
        (filters.minPrice == null ||
          (entry.effectivePrice != null && entry.effectivePrice >= filters.minPrice)) &&
        (filters.maxPrice == null ||
          (entry.effectivePrice != null && entry.effectivePrice <= filters.maxPrice)),
    );

    const collator = new Intl.Collator('fa');
    const byName = (a: ExtendedEntry, b: ExtendedEntry) =>
      collator.compare(a.name, b.name);
    const byIdAsc = (a: ExtendedEntry, b: ExtendedEntry) =>
      a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    const byScore = (a: ExtendedEntry, b: ExtendedEntry) => b.score - a.score;
    const byRecency = (a: ExtendedEntry, b: ExtendedEntry) => {
      const byDate = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      return byDate !== 0 ? byDate : a.id < b.id ? 1 : -1;
    };
    // Tie-break after the explicit primary sort (contract): Persian
    // name first, then relevance score (only with `q`), then id. In
    // `sort=name` the primary key is the name itself, so this reduces
    // to name -> score -> id there as well.
    const tieBreak = (a: ExtendedEntry, b: ExtendedEntry) =>
      byName(a, b) || (tokens.length ? byScore(a, b) : 0) || byIdAsc(a, b);
    const byPrice = (dir: 1 | -1) => (a: ExtendedEntry, b: ExtendedEntry) => {
      // Priceless products stay last in BOTH directions.
      if (a.effectivePrice == null && b.effectivePrice == null) return tieBreak(a, b);
      if (a.effectivePrice == null) return 1;
      if (b.effectivePrice == null) return -1;
      if (a.effectivePrice !== b.effectivePrice)
        return dir * (a.effectivePrice < b.effectivePrice ? -1 : 1);
      return tieBreak(a, b);
    };
    const comparators: Record<MobileSort, (a: ExtendedEntry, b: ExtendedEntry) => number> = {
      server: tokens.length ? (a, b) => byScore(a, b) || byRecency(a, b) : byRecency,
      name: (a, b) => byName(a, b) || (tokens.length ? byScore(a, b) : 0) || byIdAsc(a, b),
      'stock-desc': (a, b) => b.totalQuantity - a.totalQuantity || tieBreak(a, b),
      'stock-asc': (a, b) => a.totalQuantity - b.totalQuantity || tieBreak(a, b),
      'price-desc': byPrice(-1),
      'price-asc': byPrice(1),
    };
    filtered.sort(comparators[filters.sort]);

    const total = filtered.length;
    const pageEntries = filtered.slice((page - 1) * pageSize, page * pageSize);
    const pageIds = pageEntries.map((entry) => entry.id);
    const rows =
      pageIds.length > 0
        ? ((await this.prisma.product.findMany({
            where: { id: { in: pageIds } },
            select: productSelect(),
          })) as unknown as MobileProductRow[])
        : [];
    const byId = new Map(rows.map((row) => [row.id, row]));
    const entryById = new Map(pageEntries.map((entry) => [entry.id, entry]));
    // Item-level filter predicate for `matchedItems` (see contract above):
    // brandId / inStock / location scope / the per-item low condition.
    // Price bounds intentionally excluded (product-level).
    const matchedPredicate = (
      item: MobileProductRow['inventoryItems'][number],
    ): boolean =>
      (!params.brandId || item.brandId === params.brandId) &&
      (!params.inStock || item.quantity > 0) &&
      (filters.stock !== 'low' ||
        (item.quantity > 0 && item.minStock != null && item.quantity <= item.minStock)) &&
      (!scope ||
        this.matchesLocationScope(item, {
          location: scope.location,
          requestedId: filters.locationId ?? undefined,
        }));
    const data = pageIds.flatMap((id) => {
      const row = byId.get(id);
      const entry = entryById.get(id);
      return row
        ? [
            this.toMobileProduct(
              row,
              tokens.length ? entry?.score : undefined,
              matchedPredicate,
            ),
          ]
        : [];
    });

    return {
      ok: true,
      data,
      meta: { ...meta, total, totalPages: Math.ceil(total / pageSize) },
    };
  }

  /** Phase 1: resolve ALL matching candidate ids with cursor batches
   * (id-desc, `take=CANDIDATE_BATCH_SIZE` per query) — bounded query
   * sizes, complete id set, deterministic order-independent result. */
  private async resolveCandidateIds(where: Record<string, unknown>): Promise<string[]> {
    const ids: string[] = [];
    let cursorId: string | undefined;
    for (;;) {
      const rows = (await this.prisma.product.findMany({
        where: where as never,
        select: { id: true },
        orderBy: { id: 'desc' },
        take: CANDIDATE_BATCH_SIZE,
        ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
      })) as unknown as Array<{ id: string }>;
      ids.push(...rows.map((row) => row.id));
      if (rows.length < CANDIDATE_BATCH_SIZE) break;
      cursorId = rows[rows.length - 1].id;
    }
    return ids;
  }

  /** Phase 2: lightweight entries (score + aggregates) per id batch.
   * With `q`, scorer fields are fetched per batch and discarded; without
   * `q`, totals/prices come from a `groupBy` aggregation over active
   * items and `stock=low` from a targeted scan — `isLow` is the only
   * aggregate Prisma cannot express (field-to-field comparison). */
  private async buildExtendedEntries(
    candidateIds: string[],
    tokens: string[],
    filters: ExtendedFilters,
    params: MobileProductSearchParams,
    scope: { location: { id: string; type: string } | null } | null,
  ): Promise<ExtendedEntry[]> {
    // `low` is ITEM-scoped, exactly like `matchedItems`: the same active
    // item must satisfy brandId + location scope + the low condition
    // (0 < quantity <= minStock). So a product matches `stock=low` iff
    // its `matchedItems` is non-empty — no out-of-scope low item can
    // pull a product into the result.
    const isScopedLowItem = (item: {
      quantity: number;
      minStock: number | null;
      brandId: string | null;
      locationId?: string | null;
      basketId?: string | null;
      location?: { parentId: string | null } | null;
      basket?: {
        parentId: string | null;
        parent?: { parentId: string | null } | null;
      } | null;
    }): boolean =>
      item.quantity > 0 &&
      item.minStock != null &&
      item.quantity <= item.minStock &&
      (!params.brandId || item.brandId === params.brandId) &&
      (!scope ||
        this.matchesLocationScope(item, {
          location: scope.location,
          requestedId: filters.locationId ?? undefined,
        }));
    const entries: ExtendedEntry[] = [];
    for (let start = 0; start < candidateIds.length; start += CANDIDATE_BATCH_SIZE) {
      const chunk = candidateIds.slice(start, start + CANDIDATE_BATCH_SIZE);
      if (tokens.length) {
        const rows = (await this.prisma.product.findMany({
          where: { id: { in: chunk } },
          select: candidateSelect(),
        })) as unknown as MobileCandidateRow[];
        for (const candidate of rows) {
          const items = candidate.inventoryItems;
          entries.push({
            id: candidate.id,
            name: candidate.name,
            createdAt: candidate.createdAt,
            score: scoreProductMatch(tokens, searchFields(candidate)),
            totalQuantity: items.reduce((sum, item) => sum + item.quantity, 0),
            effectivePrice: items.length
              ? items.map((item) => item.salePrice).reduce((min, v) => (v < min ? v : min))
              : null,
            isLow: items.some(isScopedLowItem),
          });
        }
        continue;
      }

      const [metaRows, aggregates] = await Promise.all([
        this.prisma.product.findMany({
          where: { id: { in: chunk } },
          select: { id: true, name: true, createdAt: true },
        }) as unknown as Promise<Array<{ id: string; name: string; createdAt: Date }>>,
        this.prisma.inventoryItem.groupBy({
          by: ['productId'],
          where: { productId: { in: chunk }, isActive: true },
          _sum: { quantity: true },
          _min: { salePrice: true },
        }) as unknown as Promise<
          Array<{
            productId: string;
            _sum: { quantity: number | null };
            _min: { salePrice: bigint | null };
          }>
        >,
      ]);
      const aggregateById = new Map(aggregates.map((row) => [row.productId, row]));
      const lowIds = new Set<string>();
      if (filters.stock === 'low') {
        const lowItems = (await this.prisma.inventoryItem.findMany({
          where: {
            productId: { in: chunk },
            isActive: true,
            quantity: { gt: 0 },
            minStock: { not: null },
            ...(params.brandId ? { brandId: params.brandId } : {}),
          },
          select: {
            productId: true,
            quantity: true,
            minStock: true,
            brandId: true,
            locationId: true,
            basketId: true,
            location: { select: { parentId: true } },
            basket: {
              select: { parentId: true, parent: { select: { parentId: true } } },
            },
          },
        })) as unknown as Array<{
          productId: string;
          quantity: number;
          minStock: number | null;
          brandId: string | null;
          locationId?: string | null;
          basketId?: string | null;
          location?: { parentId: string | null } | null;
          basket?: {
            parentId: string | null;
            parent?: { parentId: string | null } | null;
          } | null;
        }>;
        for (const item of lowItems) {
          if (isScopedLowItem(item)) lowIds.add(item.productId);
        }
      }
      for (const row of metaRows) {
        const aggregate = aggregateById.get(row.id);
        entries.push({
          id: row.id,
          name: row.name,
          createdAt: row.createdAt,
          score: 0,
          totalQuantity: aggregate?._sum.quantity ?? 0,
          effectivePrice: aggregate?._min.salePrice ?? null,
          isLow: lowIds.has(row.id),
        });
      }
    }
    return entries;
  }

  /** Same scope semantics as `InventoryService.locationScope`
   * (`GET /inventory/items?locationId=…`): a shelf covers its own items
   * plus items in its baskets; a basket covers only its items; a
   * warehouse covers every shelf/basket under it. Unknown ids fall back
   * to a direct shelf match (empty result, like the panel). Also returns
   * the resolved location so `matchedItems` can re-evaluate the same
   * scope per item in memory (`matchesLocationScope`). */
  private async resolveLocationScope(
    locationId: string,
  ): Promise<{ where: Record<string, unknown>; location: { id: string; type: string } | null }> {
    const location = await this.prisma.location.findUnique({ where: { id: locationId } });
    if (!location) return { where: { locationId }, location: null };
    if (location.type === 'basket')
      return { where: { basketId: location.id }, location: { id: location.id, type: location.type } };
    if (location.type === 'warehouse')
      return {
        where: {
          OR: [
            { location: { parentId: location.id } },
            { basket: { parent: { parentId: location.id } } },
          ],
        },
        location: { id: location.id, type: location.type },
      };
    return {
      where: { OR: [{ locationId: location.id }, { basket: { parentId: location.id } }] },
      location: { id: location.id, type: location.type },
    };
  }

  /** In-memory twin of `resolveLocationScope` for `matchedItems`: does
   * this active item fall inside the requested location scope? Uses the
   * item's shelf/basket refs selected by `productSelect` (basket.parent
   * is its shelf, whose parentId is the warehouse). */
  private matchesLocationScope(
    item: {
      locationId?: string | null;
      basketId?: string | null;
      location?: { parentId: string | null } | null;
      basket?: {
        parentId: string | null;
        parent?: { parentId: string | null } | null;
      } | null;
    },
    scope: { location: { id: string; type: string } | null; requestedId?: string },
  ): boolean {
    const location = scope.location;
    if (!location) return item.locationId === (scope.requestedId ?? null);
    if (location.type === 'basket') return item.basketId === location.id;
    if (location.type === 'warehouse')
      return (
        item.location?.parentId === location.id ||
        item.basket?.parent?.parentId === location.id
      );
    return item.locationId === location.id || item.basket?.parentId === location.id;
  }

  /**
   * Scanner lookup: the product behind one barcode (any digit script).
   * Returns `data: null` with HTTP 200 when nothing carries that barcode so
   * the app can show its own "not found" state without an error branch.
   */
  async productByBarcode(barcode: string) {
    const raw = barcode.trim();
    if (!raw) return { ok: true, data: null };
    const variants = [...new Set([raw, normalizeDigits(raw), formatPersianNumber(raw)])];
    const item = await this.prisma.inventoryItem.findFirst({
      where: { isActive: true, barcode: { in: variants } },
      select: { id: true, productId: true },
    });
    if (!item) return { ok: true, data: null };
    const product = await this.prisma.product.findFirst({
      where: { id: item.productId, deletedAt: null },
      select: productSelect(),
    });
    return {
      ok: true,
      data: product ? this.toMobileProduct(product as unknown as MobileProductRow) : null,
    };
  }

  /** Best matches first; creation order (newest first) breaks ties. */
  private rankCandidates(products: MobileProductRow[], tokens: string[]) {
    return products
      .map((product) => ({
        product,
        score: scoreProductMatch(tokens, searchFields(product)),
      }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        const byDate =
          new Date(b.product.createdAt).getTime() - new Date(a.product.createdAt).getTime();
        return byDate !== 0 ? byDate : a.product.id < b.product.id ? 1 : -1;
      });
  }

  /**
   * Phone-shaped product row: stock totals, deduped brands, string prices
   * and absolute image URLs ready for an image loader.
   *
   * The response stays product-level: `items[]` always carries ALL active
   * inventory items (and `totalQuantity`/`price`/`brands` describe the
   * whole product). When the caller passes `matchedPredicate` (it knows
   * the request's item-level filters), the row additionally carries
   * `matchedItems[]`: exactly the active items matching those item-level
   * conditions (`brandId`, `inStock`, location scope, and — for
   * `stock=low` — the per-item low condition). Price bounds are
   * product-level (effective price) and deliberately do NOT narrow
   * `matchedItems` — Android should display the first matched item for
   * brand/shelf context when present and fall back to `items[0]`.
   * Deliberate asymmetry: `low` is item-scoped (same item as
   * brand/location), while `out` stays product-wide by definition (no
   * positive active item anywhere on the product); under `stock=out`
   * `matchedItems` holds the scoped (typically zero-quantity) items and
   * is empty only when the product has no active items at all.
   * Without a predicate (barcode lookup) `matchedItems` equals `items`.
   */
  private toMobileProduct(
    product: MobileProductRow,
    score?: number,
    matchedPredicate?: (item: MobileProductRow['inventoryItems'][number]) => boolean,
  ) {
    const items = product.inventoryItems;
    const mapItem = (item: MobileProductRow['inventoryItems'][number]) => ({
      id: item.id,
      barcode: item.barcode,
      quantity: item.quantity,
      minStock: item.minStock,
      salePrice: item.salePrice.toString(),
      purchasePrice: item.purchasePrice.toString(),
      brandId: item.brandId,
      brand: item.brand,
      // Shelf/basket placement (nullable): lets the app show where the
      // part lives without a separate bootstrap fetch.
      locationId: item.locationId ?? null,
      basketId: item.basketId ?? null,
      location: item.location ?? null,
      basket: item.basket ?? null,
    });
    const brandsById = new Map<string, { id: string; name: string }>();
    for (const item of items) {
      if (item.brand) brandsById.set(item.brand.id, item.brand);
    }
    const salePrices = items.map((item) => item.salePrice);
    const latestPriceChange = items.reduce<Date | null>((latest, item) => {
      if (!item.priceUpdatedAt) return latest;
      const at = new Date(item.priceUpdatedAt);
      return latest && latest >= at ? latest : at;
    }, null);
    return {
      id: product.id,
      code: product.code,
      slug: product.slug,
      name: product.name,
      partNumber: product.partNumber,
      status: product.status,
      category: product.category,
      brands: [...brandsById.values()],
      compatibilities: product.compatibilities,
      totalQuantity: items.reduce((sum, item) => sum + item.quantity, 0),
      availability: this.availability(items, product.availabilityOverride),
      // Money travels as decimal strings: Prisma BigInt columns would lose
      // precision as JSON numbers on the client.
      price: salePrices.length
        ? salePrices.reduce((min, v) => (v < min ? v : min)).toString()
        : null,
      wholesalePrice: product.wholesalePrice != null ? product.wholesalePrice.toString() : null,
      priceUpdatedAt: latestPriceChange ? latestPriceChange.toISOString() : null,
      items: items.map(mapItem),
      // See the doc comment: active items matching the request's
      // item-level filters (all of them when no predicate was supplied).
      matchedItems: (matchedPredicate ? items.filter(matchedPredicate) : items).map(mapItem),
      images: product.images.map((image) => ({
        id: image.id,
        path: image.path,
        alt: image.alt,
        isPrimary: image.isPrimary,
        imageUrl: productImageUrl(image.path),
        thumbUrl: productThumbUrl(image.path),
      })),
      updatedAt: new Date(product.updatedAt).toISOString(),
      ...(score != null ? { score } : {}),
    };
  }

  private availability(items: MobileProductRow['inventoryItems'], override: string | null): string {
    if (override === 'coming_soon' || override === 'discontinued') return override;
    if (
      items.some(
        (item) => item.quantity > 0 && item.minStock != null && item.quantity <= item.minStock,
      )
    )
      return 'low_stock';
    return items.some((item) => item.quantity > 0) ? 'in_stock' : 'out_of_stock';
  }
}
