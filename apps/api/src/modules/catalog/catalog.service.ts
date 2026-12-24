import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma.service';
import { AnalyticsService } from '../analytics/analytics.service';
import {
  formatJalaliDate,
  parseStoreSlider,
  parseMiniAppSettings,
  parseGoogleTagSettings,
  vehicleSlug,
  DEFAULT_MINI_APP_SETTINGS,
} from '@salimvand/shared';

type PublicProduct = {
  slug: string;
  availabilityOverride: string | null;
  priceDisplay: string;
  inventoryItems: Array<{
    quantity: number;
    minStock: number | null;
    salePrice: bigint;
    priceUpdatedAt?: Date | null;
    brand: { name: string } | null;
  }>;
  images: Array<{ path: string; alt: string | null; isPrimary: boolean }>;
  [key: string]: unknown;
};

@Injectable()
export class CatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly analytics?: AnalyticsService,
  ) {}

  async listPublicProducts(query: {
    q?: string;
    categoryId?: string;
    categorySlug?: string;
    vehicleModelId?: string;
    vehicleTrimId?: string;
    brandId?: string;
    slug?: string;
    inStock?: boolean;
    page?: number;
    pageSize?: number;
  }) {
    const where = {
      status: 'active',
      deletedAt: null,
      ...(query.slug ? { slug: query.slug } : {}),
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(query.categorySlug ? { category: { slug: query.categorySlug } } : {}),
      ...(query.vehicleModelId || query.vehicleTrimId
        ? {
            compatibilities: {
              some: {
                ...(query.vehicleModelId ? { modelId: query.vehicleModelId } : {}),
                ...(query.vehicleTrimId ? { trimId: query.vehicleTrimId } : {}),
              },
            },
          }
        : {}),
      ...(query.q
        ? {
            OR: [
              { name: { contains: query.q, mode: 'insensitive' } },
              { partNumber: { contains: query.q, mode: 'insensitive' } },
              { seoKeywords: { has: query.q.trim() } },
              {
                inventoryItems: {
                  some: { barcode: { contains: query.q, mode: 'insensitive' }, isActive: true },
                },
              },
              {
                inventoryItems: {
                  some: {
                    brand: { name: { contains: query.q, mode: 'insensitive' } },
                    isActive: true,
                  },
                },
              },
            ],
          }
        : {}),
      ...(query.inStock || query.brandId
        ? {
            inventoryItems: {
              some: {
                ...(query.inStock ? { quantity: { gt: 0 } } : {}),
                ...(query.brandId ? { brandId: query.brandId } : {}),
                isActive: true,
              },
            },
          }
        : {}),
    };
    // Site analytics: a non-empty q is a catalog search — record the term
    // (fire-and-forget; an analytics hiccup must never break the listing).
    const searchTerm = query.q?.trim();
    if (searchTerm)
      void this.analytics?.record({ kind: 'search', path: '/catalog', term: searchTerm });
    const page = Math.max(1, query.page ?? 1);
    const pageSize = Math.min(50, Math.max(1, query.pageSize ?? 24));
    // Site-wide master switch (settings › نمایش قیمت در سایت): when off, prices
    // stay internal unless a single product opts in with priceDisplay='show'.
    const showPrices = await this.showPrices();
    const [products, total] = await Promise.all([
      this.prisma.product.findMany({
        where: where as never,
        // A deterministic tie-breaker keeps offset pages stable when products
        // share a creation timestamp (imports and bulk registration).
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          code: true,
          slug: true,
          name: true,
          description: true,
          specs: true,
          partNumber: true,
          aparatVideoId: true,
          seoTitle: true,
          seoDescription: true,
          status: true,
          availabilityOverride: true,
          priceDisplay: true,
          category: { select: { name: true, slug: true } },
          images: { orderBy: { sort: 'asc' }, select: { path: true, alt: true, isPrimary: true } },
          inventoryItems: {
            where: { isActive: true },
            select: {
              quantity: true,
              minStock: true,
              salePrice: true,
              priceUpdatedAt: true,
              brand: { select: { name: true } },
            },
          },
          compatibilities: {
            select: {
              model: { select: { name: true, make: { select: { name: true } } } },
              trim: { select: { name: true } },
            },
          },
        },
      }),
      this.prisma.product.count({ where: where as never }),
    ]);
    const publicProducts = products as unknown as PublicProduct[];
    return {
      ok: true,
      data: publicProducts.map((product) => ({
        ...product,
        images: product.images.map((image) => ({
          ...image,
          thumbnailPath: image.path.endsWith('/large.webp')
            ? image.path.replace(/\/large\.webp$/, '/small.webp')
            : image.path,
        })),
        availability: this.availability(product.inventoryItems, product.availabilityOverride),
        price: this.publicPrice(product, showPrices),
        // Shamsi date of when the displayed price took effect — the badge that
        // tells customers (and the operator) the number is current.
        priceUpdatedAtJalali: this.publicPriceDate(product, showPrices),
        brands: product.inventoryItems
          .filter((item) => item.brand)
          .map((item) => ({
            name: item.brand!.name,
            inStock: item.quantity > 0,
          })),
        inventoryItems: undefined,
      })),
      meta: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
    };
  }

  async getPublicProduct(slug: string) {
    const result = await this.listPublicProducts({ slug, page: 1, pageSize: 1 });
    const product = result.data[0];
    if (!product) throw new NotFoundException('محصول پیدا نشد');
    // Site analytics: every product-page render counts as one product view.
    const productId = (product as { id?: string }).id;
    if (productId)
      void this.analytics?.record({
        kind: 'product',
        path: `/product/${encodeURIComponent(slug)}`,
        productId,
      });
    return { ok: true, data: product };
  }

  /** Cheapest active brand price, exposed only when this product's price is
   * visible under the current site-wide setting. `null` keeps the storefront
   * on its «استعلام قیمت» default. */
  private publicPrice(product: PublicProduct, showPrices: boolean): string | null {
    const visible = showPrices ? product.priceDisplay !== 'hide' : product.priceDisplay === 'show';
    if (!visible || product.inventoryItems.length === 0) return null;
    const min = product.inventoryItems.reduce(
      (lowest, item) => (item.salePrice < lowest ? item.salePrice : lowest),
      product.inventoryItems[0].salePrice,
    );
    return min.toString();
  }

  /** Shamsi date stamp of the cheapest active brand price — only meaningful
   * while the price itself is visible. `null` when no price change has been
   * recorded since the price-history feature was deployed. */
  private publicPriceDate(product: PublicProduct, showPrices: boolean): string | null {
    const visible = showPrices ? product.priceDisplay !== 'hide' : product.priceDisplay === 'show';
    if (!visible || product.inventoryItems.length === 0) return null;
    const cheapest = product.inventoryItems.reduce(
      (lowest, item) => (item.salePrice < lowest.salePrice ? item : lowest),
      product.inventoryItems[0],
    );
    return cheapest.priceUpdatedAt ? formatJalaliDate(cheapest.priceUpdatedAt) : null;
  }

  /** Reads the site-wide price display switch (store.pricing.showPrices). */
  private async showPrices(): Promise<boolean> {
    const rows = await this.prisma.setting.findMany({
      where: { key: { in: ['store.pricing'] } },
      select: { value: true },
    });
    const value = rows[0]?.value as { showPrices?: unknown } | undefined;
    return value?.showPrices === true;
  }

  private availability(
    items: Array<{ quantity: number; minStock?: number | null }>,
    override: string | null,
  ) {
    if (override === 'coming_soon' || override === 'discontinued') return override;
    if (
      items.some(
        (item) => item.quantity > 0 && item.minStock != null && item.quantity <= item.minStock,
      )
    )
      return 'low_stock';
    return items.some((item) => item.quantity > 0) ? 'in_stock' : 'out_of_stock';
  }

  async sitemap() {
    const [products, categories, vehicles] = await Promise.all([
      this.prisma.product.findMany({
        where: { status: 'active', deletedAt: null },
        select: {
          slug: true,
          updatedAt: true,
          images: {
            where: { isPrimary: true },
            take: 1,
            select: { path: true },
          },
        },
      }),
      this.prisma.category.findMany({
        where: { isActive: true },
        select: { slug: true, updatedAt: true },
      }),
      this.prisma.vehicleMake.findMany({ include: { models: true } }),
    ]);
    return {
      ok: true,
      data: {
        products: products.map(
          (product: { slug: string; updatedAt: Date; images?: Array<{ path: string }> }) => ({
            slug: product.slug,
            updatedAt: product.updatedAt,
            images: (product.images ?? []).map((img) => img.path).filter(Boolean),
          }),
        ),
        categories,
        vehicles: vehicles.flatMap(
          (make: { name: string; models: Array<{ name: string; id: string }> }) =>
            make.models.map((model) => ({
              id: model.id,
              slug: vehicleSlug(make.name, model.name),
              name: `${make.name} ${model.name}`,
            })),
        ),
      },
    };
  }

  async meta() {
    const rows = await this.prisma.setting.findMany({
      where: {
        key: {
          in: [
            'store.profile',
            'store.trust_video',
            'store.slider',
            'store.miniapp',
            'store.analytics',
            'store.pricing',
            'integrations.telegram',
            'integrations.bale',
          ],
        },
      },
      select: { key: true, value: true },
    });
    const values = Object.fromEntries(
      rows.map((row: { key: string; value: unknown }) => [row.key, row.value]),
    );
    return {
      ok: true,
      data: {
        profile: values['store.profile'] ?? {},
        pricing: {
          showPrices:
            (values['store.pricing'] as { showPrices?: boolean } | undefined)?.showPrices === true,
        },
        trustVideo: values['store.trust_video'] ?? null,
        miniapp: parseMiniAppSettings(values['store.miniapp']) ?? DEFAULT_MINI_APP_SETTINGS,
        analytics: parseGoogleTagSettings(values['store.analytics']) ?? null,
        slider: parseStoreSlider(values['store.slider']) ?? { slides: [] },
        telegram: values['integrations.telegram'] ?? {},
        bale: values['integrations.bale'] ?? {},
      },
    };
  }

  async listFilters() {
    const [categories, vehicles, brands] = await Promise.all([
      this.prisma.category.findMany({
        where: { isActive: true },
        orderBy: { sort: 'asc' },
        select: { id: true, name: true, slug: true, parentId: true },
      }),
      this.prisma.vehicleMake.findMany({
        orderBy: { name: 'asc' },
        include: {
          models: { orderBy: { name: 'asc' }, include: { trims: { orderBy: { name: 'asc' } } } },
        },
      }),
      this.prisma.brand.findMany({
        where: { isActive: true },
        orderBy: { name: 'asc' },
        select: { id: true, name: true },
      }),
    ]);
    return { ok: true, data: { categories, vehicles, brands } };
  }
}
