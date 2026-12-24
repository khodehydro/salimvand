import {
  categoryHref,
  groupVehiclesByMake,
  toAbsoluteUrl,
  vehicleHref,
  vehicleSlug,
} from '@salimvand/shared';
import { API_URL } from './config';
import { getCatalogPage } from './catalog-data';
import type { CardProduct } from './ProductCard';

export type PublicCategory = {
  id: string;
  name: string;
  slug: string;
  parentId?: string | null;
};

export type PublicVehicleMake = {
  id: string;
  name: string;
  models: Array<{
    id: string;
    name: string;
    productionFrom?: number | null;
    productionTo?: number | null;
    trims?: Array<{ id: string; name: string }>;
  }>;
};

export type PublicVehicleModel = {
  id: string;
  name: string;
  makeName: string;
  slug: string;
  href: string;
  productionFrom?: number | null;
  productionTo?: number | null;
  trims?: Array<{ id: string; name: string }>;
};

export type VehicleMakeGroup = {
  id: string;
  name: string;
  models: PublicVehicleModel[];
};

export type PublicStoreFilters = {
  categories: PublicCategory[];
  brands: Array<{ id: string; name: string }>;
  vehicles: PublicVehicleMake[];
};

const EMPTY_FILTERS: PublicStoreFilters = {
  categories: [],
  brands: [],
  vehicles: [],
};

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

/** Fetch public categories, brands and vehicle makes/models safely (never throws). */
export async function getStoreFilters(): Promise<PublicStoreFilters> {
  try {
    const response = await fetch(`${API_URL}/public/filters`, { next: { revalidate: 300 } });
    if (!response.ok) return EMPTY_FILTERS;
    const body = (await response.json()) as { data?: Partial<PublicStoreFilters> };
    const data = body.data ?? {};
    return {
      categories: asArray<PublicCategory>(data.categories).filter(
        (item) => item && typeof item.name === 'string' && typeof item.slug === 'string',
      ),
      brands: asArray<{ id: string; name: string }>(data.brands),
      vehicles: asArray<PublicVehicleMake>(data.vehicles).filter(
        (make) => make && typeof make.name === 'string',
      ),
    };
  } catch {
    return EMPTY_FILTERS;
  }
}

/** Build grouped Iranian car makes (ایران خودرو / سایپا first) with canonical hrefs. */
export function buildVehicleGroups(vehicles: PublicVehicleMake[]): VehicleMakeGroup[] {
  return groupVehiclesByMake(vehicles);
}

/** Flatten vehicle models with canonical slugs and hrefs. */
export function flattenVehicleModels(vehicles: PublicVehicleMake[]): PublicVehicleModel[] {
  return buildVehicleGroups(vehicles).flatMap((group) => group.models);
}

/** Resolve a vehicle model by incoming URL slug (handles percent-encoded and decoded slugs). */
export function findVehicleBySlug(
  vehicles: PublicVehicleMake[],
  rawSlug: string,
): { vehicle: PublicVehicleModel; allGroups: VehicleMakeGroup[] } | null {
  const groups = buildVehicleGroups(vehicles);
  let decoded = rawSlug;
  try {
    decoded = decodeURIComponent(rawSlug);
  } catch {
    decoded = rawSlug;
  }
  for (const group of groups) {
    for (const model of group.models) {
      if (
        model.slug === decoded ||
        model.slug === rawSlug ||
        vehicleSlug(group.name, model.name) === decoded
      ) {
        return { vehicle: model, allGroups: groups };
      }
    }
  }
  return null;
}

/** Extract unique compatible Iranian cars referenced across a list of products,
 * returning canonical links for internal SEO navigation. */
export function extractCompatibleVehiclesFromProducts(
  products: Array<Pick<CardProduct, 'compatibilities'>>,
): Array<{ name: string; makeName: string; slug: string; href: string }> {
  const map = new Map<string, { name: string; makeName: string; slug: string; href: string }>();
  for (const product of products) {
    for (const entry of product.compatibilities ?? []) {
      const makeName = entry?.model?.make?.name?.trim();
      const modelName = entry?.model?.name?.trim();
      if (!makeName || !modelName) continue;
      const slug = vehicleSlug(makeName, modelName);
      if (!map.has(slug)) {
        map.set(slug, {
          name: modelName,
          makeName,
          slug,
          href: vehicleHref(makeName, modelName),
        });
      }
    }
  }
  return Array.from(map.values());
}

/** Fetch up to `limit` related products for a product detail page (same
 * category first, then same compatible vehicle model) to strengthen internal
 * linking and keep visitors browsing. Never throws. */
export async function getRelatedProducts(options: {
  currentSlug: string;
  categorySlug?: string;
  vehicleModelId?: string;
  limit?: number;
}): Promise<CardProduct[]> {
  const limit = options.limit ?? 4;
  const seen = new Set<string>([options.currentSlug]);
  const collected: CardProduct[] = [];

  const tryFetch = async (params: Record<string, string>) => {
    if (collected.length >= limit) return;
    try {
      const query = new URLSearchParams(params);
      const page = await getCatalogPage(query);
      for (const item of page.items) {
        if (collected.length >= limit) break;
        if (seen.has(item.slug)) continue;
        seen.add(item.slug);
        collected.push(item);
      }
    } catch {
      // Related products are best-effort SEO/engagement enrichment.
    }
  };

  if (options.categorySlug) {
    await tryFetch({ categorySlug: options.categorySlug, page: '1' });
  }
  if (options.vehicleModelId && collected.length < limit) {
    await tryFetch({ vehicleModelId: options.vehicleModelId, page: '1' });
  }
  if (collected.length < limit) {
    await tryFetch({ page: '1' });
  }

  return collected.slice(0, limit);
}

/** Build schema.org ItemList structured data for product listing pages. */
export function buildProductItemListJsonLd(
  items: Array<Pick<CardProduct, 'slug' | 'name'>>,
  siteUrl: string,
) {
  if (!items.length) return null;
  const base = siteUrl.replace(/\/+$/, '');
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    numberOfItems: items.length,
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      url: `${base}/product/${encodeURIComponent(item.slug)}`,
    })),
  };
}

/** Resolve full absolute image URLs for sitemap.xml and OpenGraph. */
export function resolveAbsoluteImages(siteUrl: string, paths: Array<string | null | undefined>) {
  return Array.from(
    new Set(
      paths
        .map((path) => toAbsoluteUrl(siteUrl, path))
        .filter((url): url is string => Boolean(url)),
    ),
  );
}

export { categoryHref, vehicleHref, vehicleSlug };
