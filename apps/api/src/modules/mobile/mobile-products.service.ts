import { BadRequestException, Injectable } from '@nestjs/common';
import {
  formatPersianNumber,
  normalizeDigits,
  scoreProductMatch,
  tokenizeSearchQuery,
  type ProductSearchFields,
} from '@salimvand/shared';
import { productImageUrl, productThumbUrl } from '../../common/sync/sync-payloads';
import { productSearchAndWhere, productSearchOrWhere } from '../../common/search/prisma-search';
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
}

const SEARCH_CANDIDATE_LIMIT = 2000;
const MAX_PAGE_SIZE = 50;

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
      },
    },
  };
}

function searchFields(product: MobileProductRow): ProductSearchFields {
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
   */
  async searchProducts(params: MobileProductSearchParams) {
    const rawQ = params.q ?? '';
    if (rawQ.trim().length > 100) throw new BadRequestException('عبارت جست‌وجو بیش از حد مجاز است');
    const tokens = tokenizeSearchQuery(rawQ);
    const page = toPositiveInt(params.page, 1);
    const pageSize = Math.min(MAX_PAGE_SIZE, toPositiveInt(params.pageSize, 24));
    const meta = { page, pageSize, q: rawQ.trim(), tokens };
    // Punctuation-only queries have no tokens to match — answer empty
    // instead of silently listing the catalog.
    if (rawQ.trim() && tokens.length === 0)
      return { ok: true, data: [], meta: { ...meta, total: 0, totalPages: 0 } };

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
    const data = ranked
      ? ranked
          .slice((page - 1) * pageSize, page * pageSize)
          .map((entry) => this.toMobileProduct(entry.product, entry.score))
      : products.map((product) => this.toMobileProduct(product));

    return {
      ok: true,
      data,
      meta: { ...meta, total: effectiveTotal, totalPages: Math.ceil(effectiveTotal / pageSize) },
    };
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

  /** Phone-shaped product row: stock totals, deduped brands, string prices
   * and absolute image URLs ready for an image loader. */
  private toMobileProduct(product: MobileProductRow, score?: number) {
    const items = product.inventoryItems;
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
      items: items.map((item) => ({
        id: item.id,
        barcode: item.barcode,
        quantity: item.quantity,
        minStock: item.minStock,
        salePrice: item.salePrice.toString(),
        purchasePrice: item.purchasePrice.toString(),
        brandId: item.brandId,
        brand: item.brand,
      })),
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
