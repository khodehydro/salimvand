import {
  expandVehicleYears,
  formatVehiclePartsHeading,
  formatVehicleSelectionLabel,
  getDefaultIranianVehicleSpec,
  normalizeVehicleKey,
  scoreEssentialSparePart,
  vehicleMakeHref,
  vehicleMakeSlug,
  vehicleModelBareSlug,
  vehicleTrimHref,
  vehicleTrimSlug,
  vehicleSlug,
} from '@salimvand/shared';

const KNOWN_IRANIAN_CARS: ReadonlyArray<{ makeName: string; modelName: string }> = [
  { makeName: 'ایران خودرو', modelName: 'پژو ۲۰۶' },
  { makeName: 'ایران خودرو', modelName: 'پژو ۴۰۵' },
  { makeName: 'ایران خودرو', modelName: 'پژو پارس' },
  { makeName: 'ایران خودرو', modelName: 'پژو ۲۰۷' },
  { makeName: 'ایران خودرو', modelName: 'سمند' },
  { makeName: 'ایران خودرو', modelName: 'سورن' },
  { makeName: 'ایران خودرو', modelName: 'دنا' },
  { makeName: 'ایران خودرو', modelName: 'تارا' },
  { makeName: 'ایران خودرو', modelName: 'رانا' },
  { makeName: 'سایپا', modelName: 'پراید' },
  { makeName: 'سایپا', modelName: 'تیبا' },
  { makeName: 'سایپا', modelName: 'ساینا' },
  { makeName: 'سایپا', modelName: 'کوییک' },
  { makeName: 'سایپا', modelName: 'شاهین' },
];

export function findKnownIranianCarBySlug(rawSlug: string): {
  makeName: string;
  modelName: string;
  trimName?: string;
} | null {
  const key = normalizeVehicleKey(rawSlug);
  if (!key) return null;
  for (const car of KNOWN_IRANIAN_CARS) {
    const modelKey = normalizeVehicleKey(car.modelName);
    const fullSlugKey = normalizeVehicleKey(vehicleSlug(car.makeName, car.modelName));
    const bareSlugKey = normalizeVehicleKey(vehicleModelBareSlug(car.modelName));
    if (key === modelKey || key === fullSlugKey || key === bareSlugKey) {
      return car;
    }
    const defaultSpec = getDefaultIranianVehicleSpec(car.makeName, car.modelName);
    if (!defaultSpec) continue;
    for (const trimName of defaultSpec.trims) {
      const trimKey = normalizeVehicleKey(trimName);
      const fullTrimKey = normalizeVehicleKey(vehicleTrimSlug(car.makeName, car.modelName, trimName));
      const bareTrimKey = normalizeVehicleKey(
        vehicleTrimSlug('', car.modelName, trimName).replace(/^-/, ''),
      );
      if (key === fullTrimKey || key === bareTrimKey || key === `${modelKey} ${trimKey}`) {
        return { makeName: car.makeName, modelName: car.modelName, trimName };
      }
    }
  }
  return null;
}
import { API_URL } from './config';
import { getCatalogPage } from './catalog-data';
import type { CatalogPage } from './catalog-pagination';
import type { CardProduct } from './ProductCard';
import {
  buildVehicleGroups,
  getStoreFilters,
  vehicleHref,
  type PublicStoreFilters,
} from './seo-helpers';

export type VehicleTreeTrim = {
  id: string;
  name: string;
  slug: string;
  href: string;
  productCount: number;
  isVirtual?: boolean;
};

export type VehicleTreeModel = {
  id: string;
  name: string;
  slug: string;
  bareSlug: string;
  href: string;
  productionFrom: number | null;
  productionTo: number | null;
  years: number[];
  productCount: number;
  trims: VehicleTreeTrim[];
};

export type VehicleTreeMake = {
  id: string;
  name: string;
  slug: string;
  href: string;
  productCount: number;
  models: VehicleTreeModel[];
};

export type ExplorerProduct = CardProduct & {
  id?: string;
  category?: { id?: string; name: string; slug?: string };
  trimMatch?: 'exact_trim' | 'all_trims' | null;
  isBestSeller?: boolean;
  isHighConsumption?: boolean;
  salesCount?: number;
  viewCount?: number;
  reason?: 'best_seller' | 'popular' | 'high_consumption' | 'recommended';
  reasonLabel?: string;
};

export type VehicleSelection = {
  make: { id: string; name: string; slug: string } | null;
  model: { id: string; name: string; slug: string; bareSlug: string } | null;
  trim: { id: string; name: string; slug: string; isVirtual?: boolean } | null;
  year: number | null;
  productionFrom: number | null;
  productionTo: number | null;
  yearInProductionRange: boolean | null;
  isFamilyMatch: boolean;
  familyModels: Array<{ id: string; name: string; slug: string }>;
  label: string;
  heading: string;
  href: string;
  hasVehicleScope: boolean;
};

export type VehicleExplorerData = {
  selection: VehicleSelection;
  tree: VehicleTreeMake[];
  categories: Array<{ id: string; name: string; slug: string; productCount: number }>;
  brands: Array<{ id: string; name: string; count: number }>;
  siblingTrims: Array<VehicleTreeTrim & { isSelected?: boolean }>;
  popularAndBestSellers: ExplorerProduct[];
  products: ExplorerProduct[];
  suggestionsWhenEmpty: {
    sameMakeModels: VehicleTreeModel[];
    popularVehicles: Array<{
      makeName: string;
      modelName: string;
      slug: string;
      href: string;
      productCount: number;
    }>;
  };
  meta: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
};

export type VehicleExplorerQuery = {
  makeId?: string;
  make?: string;
  modelId?: string;
  model?: string;
  trimId?: string;
  trim?: string;
  year?: string;
  q?: string;
  categorySlug?: string;
  brandId?: string;
  inStock?: boolean;
  page?: number;
  pageSize?: number;
  popularLimit?: number;
};

export const EMPTY_EXPLORER_DATA: VehicleExplorerData = {
  selection: {
    make: null,
    model: null,
    trim: null,
    year: null,
    productionFrom: null,
    productionTo: null,
    yearInProductionRange: null,
    isFamilyMatch: false,
    familyModels: [],
    label: 'خودروهای ایرانی',
    heading: 'همهٔ قطعات خودروهای ایرانی',
    href: '/vehicles',
    hasVehicleScope: false,
  },
  tree: [],
  categories: [],
  brands: [],
  siblingTrims: [],
  popularAndBestSellers: [],
  products: [],
  suggestionsWhenEmpty: { sameMakeModels: [], popularVehicles: [] },
  meta: { page: 1, pageSize: 24, total: 0, totalPages: 1 },
};

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

export function buildExplorerQueryString(query: VehicleExplorerQuery): string {
  const params = new URLSearchParams();
  if (query.makeId) params.set('makeId', query.makeId);
  if (query.make) params.set('make', query.make);
  if (query.modelId) params.set('modelId', query.modelId);
  if (query.model) params.set('model', query.model);
  if (query.trimId) params.set('trimId', query.trimId);
  if (query.trim) params.set('trim', query.trim);
  if (query.year) params.set('year', query.year);
  if (query.q) params.set('q', query.q);
  if (query.categorySlug) params.set('categorySlug', query.categorySlug);
  if (query.brandId) params.set('brandId', query.brandId);
  if (query.inStock) params.set('inStock', 'true');
  if (query.page && query.page > 1) params.set('page', String(query.page));
  if (query.pageSize) params.set('pageSize', String(query.pageSize));
  if (query.popularLimit) params.set('popularLimit', String(query.popularLimit));
  return params.toString();
}

/** Build a complete VehicleExplorerData fallback directly from `/public/filters`
 * and `/public/products` when `/public/vehicles/explorer` is unavailable (e.g.
 * offline build, temporary API hiccup, or lightweight test mocks). */
export function buildFallbackVehicleExplorer(
  filters: PublicStoreFilters,
  catalogPage: CatalogPage,
  query: VehicleExplorerQuery = {},
): VehicleExplorerData {
  const groups = buildVehicleGroups(filters.vehicles);
  const allProducts = (catalogPage.items ?? []) as ExplorerProduct[];

  const tree: VehicleTreeMake[] = groups.map((group) => {
    let makeTotal = 0;
    const models: VehicleTreeModel[] = group.models.map((model) => {
      const defaultSpec = getDefaultIranianVehicleSpec(group.name, model.name);
      const productionFrom =
        (model as { productionFrom?: number | null }).productionFrom ??
        defaultSpec?.productionFrom ??
        null;
      const productionTo =
        (model as { productionTo?: number | null }).productionTo ??
        defaultSpec?.productionTo ??
        null;
      const years = expandVehicleYears({
        productionFrom,
        productionTo,
        makeName: group.name,
        modelName: model.name,
      });

      const modelKey = normalizeVehicleKey(model.name);
      const matchingProducts = allProducts.filter((p) =>
        (p.compatibilities ?? []).some(
          (c) => normalizeVehicleKey(c?.model?.name) === modelKey,
        ),
      );
      const count = matchingProducts.length;
      makeTotal += count;

      const dbTrims = (model.trims ?? []).map((trim) => ({
        id: trim.id,
        name: trim.name,
        slug: vehicleTrimSlug(group.name, model.name, trim.name),
        href: vehicleTrimHref(group.name, model.name, trim.name),
        productCount: count,
        isVirtual: false,
      }));
      const seen = new Set(dbTrims.map((t) => normalizeVehicleKey(t.name)));
      const virtualTrims: VehicleTreeTrim[] = [];
      for (const fallbackTrim of defaultSpec?.trims ?? []) {
        const key = normalizeVehicleKey(fallbackTrim);
        if (seen.has(key)) continue;
        seen.add(key);
        virtualTrims.push({
          id: `virtual:${model.id}:${fallbackTrim}`,
          name: fallbackTrim,
          slug: vehicleTrimSlug(group.name, model.name, fallbackTrim),
          href: vehicleTrimHref(group.name, model.name, fallbackTrim),
          productCount: count,
          isVirtual: true,
        });
      }

      return {
        id: model.id,
        name: model.name,
        slug: model.slug,
        bareSlug: vehicleModelBareSlug(model.name),
        href: model.href,
        productionFrom,
        productionTo,
        years,
        productCount: count,
        trims: [...dbTrims, ...virtualTrims],
      };
    });

    return {
      id: group.id,
      name: group.name,
      slug: vehicleMakeSlug(group.name),
      href: vehicleMakeHref(group.name),
      productCount: makeTotal,
      models,
    };
  });

  // Resolve selection cleanly against the fallback tree
  const rawInput = query.trim || query.model || query.make || query.q || '';
  const normInput = normalizeVehicleKey(rawInput);
  let selectedMake: VehicleTreeMake | null = null;
  let selectedModel: VehicleTreeModel | null = null;
  let selectedTrim: VehicleTreeTrim | null = null;
  let isFamilyMatch = false;
  let familyModels: VehicleTreeModel[] = [];
  let familyLabel: string | null = null;

  const allModels = tree.flatMap((make) => make.models.map((model) => ({ make, model })));

  if (query.makeId || query.make) {
    const makeKey = normalizeVehicleKey(query.make);
    selectedMake =
      tree.find((m) => m.id === query.makeId || (makeKey && normalizeVehicleKey(m.name) === makeKey)) ??
      null;
  }

  if (query.trimId || query.trim) {
    const trimKey = normalizeVehicleKey(query.trim);
    for (const entry of allModels) {
      const found = entry.model.trims.find((t) => {
        if (query.trimId && (t.id === query.trimId || normalizeVehicleKey(t.name) === normalizeVehicleKey(query.trimId))) {
          return true;
        }
        if (!trimKey) return false;
        return (
          normalizeVehicleKey(t.slug) === trimKey ||
          normalizeVehicleKey(t.name) === trimKey
        );
      });
      if (found) {
        selectedMake = entry.make;
        selectedModel = entry.model;
        selectedTrim = found;
        break;
      }
    }
  }

  if (!selectedModel && (query.modelId || query.model)) {
    const modelKey = normalizeVehicleKey(query.model);
    const exact = allModels.find(
      ({ make, model }) =>
        (query.modelId && model.id === query.modelId) ||
        (modelKey &&
          (normalizeVehicleKey(model.slug) === modelKey ||
            normalizeVehicleKey(model.bareSlug) === modelKey ||
            normalizeVehicleKey(model.name) === modelKey ||
            normalizeVehicleKey(`${make.name} ${model.name}`) === modelKey)),
    );
    if (exact) {
      selectedMake = exact.make;
      selectedModel = exact.model;
    } else if (modelKey) {
      const fam = allModels.filter(
        ({ model }) =>
          normalizeVehicleKey(model.name) === modelKey ||
          normalizeVehicleKey(model.name).startsWith(`${modelKey} `),
      );
      if (fam.length > 0) {
        isFamilyMatch = true;
        familyLabel = String(query.model ?? '').replace(/-/g, ' ');
        selectedMake = fam[0].make;
        familyModels = fam.map((f) => f.model);
        selectedModel = fam[0].model;
      }
    }
  }

  if (!selectedModel && !selectedTrim && !selectedMake && normInput) {
    const exactMake = tree.find(
      (m) => normalizeVehicleKey(m.name) === normInput || normalizeVehicleKey(m.slug) === normInput,
    );
    if (exactMake) {
      selectedMake = exactMake;
    } else {
      for (const entry of allModels) {
        const mKey = normalizeVehicleKey(entry.model.name);
        if (normInput === mKey || normInput.startsWith(`${mKey} `)) {
          selectedMake = entry.make;
          selectedModel = entry.model;
          const rem = normInput.slice(mKey.length).trim();
          if (rem) {
            const matchedTrim = entry.model.trims.find(
              (t) => normalizeVehicleKey(t.name) === rem,
            );
            if (matchedTrim) selectedTrim = matchedTrim;
          }
          break;
        }
      }
    }
  }

  let hasVehicleScope = Boolean(selectedMake || selectedModel || selectedTrim);
  if (!hasVehicleScope && rawInput) {
    const known = findKnownIranianCarBySlug(rawInput);
    if (known) {
      const defaultSpec = getDefaultIranianVehicleSpec(known.makeName, known.modelName);
      const prodFrom = defaultSpec?.productionFrom ?? null;
      const prodTo = defaultSpec?.productionTo ?? null;
      const syntheticMakeId = `known-make:${known.makeName}`;
      const syntheticModelId = `known-model:${known.modelName}`;
      const syntheticTrims: VehicleTreeTrim[] = (defaultSpec?.trims ?? []).map((tName) => ({
        id: `virtual:${syntheticModelId}:${tName}`,
        name: tName,
        slug: vehicleTrimSlug(known.makeName, known.modelName, tName),
        href: vehicleTrimHref(known.makeName, known.modelName, tName),
        productCount: 0,
        isVirtual: true,
      }));
      selectedMake =
        tree.find((m) => normalizeVehicleKey(m.name) === normalizeVehicleKey(known.makeName)) ?? {
          id: syntheticMakeId,
          name: known.makeName,
          slug: vehicleMakeSlug(known.makeName),
          href: vehicleMakeHref(known.makeName),
          productCount: 0,
          models: [],
        };
      if (!tree.some((m) => m.id === selectedMake!.id)) {
        tree.push(selectedMake);
      }
      selectedModel = {
        id: syntheticModelId,
        name: known.modelName,
        slug: vehicleSlug(known.makeName, known.modelName),
        bareSlug: vehicleModelBareSlug(known.modelName),
        href: `/vehicle/${encodeURIComponent(vehicleSlug(known.makeName, known.modelName))}`,
        productionFrom: prodFrom,
        productionTo: prodTo,
        years: expandVehicleYears({
          productionFrom: prodFrom,
          productionTo: prodTo,
          makeName: known.makeName,
          modelName: known.modelName,
        }),
        productCount: 0,
        trims: syntheticTrims,
      };
      if (!selectedMake.models.some((m) => m.id === selectedModel!.id)) {
        selectedMake.models.push(selectedModel);
      }
      if (known.trimName) {
        selectedTrim =
          syntheticTrims.find((t) => normalizeVehicleKey(t.name) === normalizeVehicleKey(known.trimName)) ?? {
            id: `virtual:${syntheticModelId}:${known.trimName}`,
            name: known.trimName,
            slug: vehicleTrimSlug(known.makeName, known.modelName, known.trimName),
            href: vehicleTrimHref(known.makeName, known.modelName, known.trimName),
            productCount: 0,
            isVirtual: true,
          };
      }
      hasVehicleScope = true;
    }
  }
  const scopeModelNames = new Set<string>();
  if (isFamilyMatch && familyModels.length > 0) {
    familyModels.forEach((m) => scopeModelNames.add(normalizeVehicleKey(m.name)));
  } else if (selectedModel) {
    scopeModelNames.add(normalizeVehicleKey(selectedModel.name));
  }

  const scopedProducts = hasVehicleScope && scopeModelNames.size > 0
    ? allProducts.filter((p) =>
        (p.compatibilities ?? []).some((c) => scopeModelNames.has(normalizeVehicleKey(c?.model?.name))),
      )
    : allProducts;

  const parsedYear = query.year && /^\d{4}$/.test(query.year) ? Number(query.year) : null;
  const selectedYear = parsedYear && parsedYear >= 1350 && parsedYear <= 1420 ? parsedYear : null;
  const productionFrom = selectedModel?.productionFrom ?? null;
  const productionTo = selectedModel?.productionTo ?? null;
  const yearInProductionRange =
    selectedYear !== null && (productionFrom !== null || productionTo !== null)
      ? (productionFrom === null || selectedYear >= productionFrom) &&
        (productionTo === null || selectedYear <= productionTo)
      : null;

  const modelNameForLabel = isFamilyMatch && familyLabel ? familyLabel : selectedModel?.name ?? null;
  const trimName = selectedTrim?.name ?? null;

  const popularAndBestSellers: ExplorerProduct[] = [...scopedProducts]
    .map((p) => {
      const essential = scoreEssentialSparePart(p.name, p.category?.name);
      const inStock = p.availability === 'in_stock' || p.availability === 'low_stock';
      const score = (inStock ? 24 : 0) + essential.score;
      return {
        product: {
          ...p,
          isBestSeller: false,
          isHighConsumption: essential.score >= 22,
          reason: essential.score >= 22 ? ('high_consumption' as const) : ('recommended' as const),
          reasonLabel: essential.score >= 22 ? 'قطعه پرمصرف' : 'پیشنهاد این خودرو',
        },
        score,
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, query.popularLimit ?? 8)
    .map((entry) => entry.product);

  const selectionHref = selectedModel
    ? trimName
      ? vehicleTrimHref(selectedMake?.name ?? '', selectedModel.name, trimName)
      : vehicleHref(selectedMake?.name ?? '', selectedModel.name)
    : selectedMake
      ? vehicleMakeHref(selectedMake.name)
      : '/vehicles';

  const categoryCountsMap = new Map<string, number>();
  for (const p of scopedProducts) {
    const slug = p.category?.slug;
    if (slug) categoryCountsMap.set(slug, (categoryCountsMap.get(slug) ?? 0) + 1);
  }

  const siblingTrims = (selectedModel?.trims ?? []).map((t) => ({
    ...t,
    isSelected: Boolean(trimName && normalizeVehicleKey(t.name) === normalizeVehicleKey(trimName)),
  }));

  return {
    selection: {
      make: selectedMake ? { id: selectedMake.id, name: selectedMake.name, slug: selectedMake.slug } : null,
      model: selectedModel
        ? { id: selectedModel.id, name: selectedModel.name, slug: selectedModel.slug, bareSlug: selectedModel.bareSlug }
        : null,
      trim: selectedTrim
        ? { id: selectedTrim.id, name: selectedTrim.name, slug: selectedTrim.slug, isVirtual: selectedTrim.isVirtual }
        : null,
      year: selectedYear,
      productionFrom,
      productionTo,
      yearInProductionRange,
      isFamilyMatch,
      familyModels: familyModels.map((m) => ({ id: m.id, name: m.name, slug: m.slug })),
      label: formatVehicleSelectionLabel({
        makeName: selectedMake?.name,
        modelName: modelNameForLabel,
        trimName,
        year: selectedYear,
      }),
      heading: formatVehiclePartsHeading({
        makeName: selectedMake?.name,
        modelName: modelNameForLabel,
        trimName,
        year: selectedYear,
      }),
      href: selectionHref,
      hasVehicleScope,
    },
    tree,
    categories: filters.categories.map((c) => ({
      id: c.id,
      name: c.name,
      slug: c.slug,
      productCount: categoryCountsMap.get(c.slug) ?? 0,
    })),
    brands: filters.brands.map((b) => ({ id: b.id, name: b.name, count: 0 })),
    siblingTrims,
    popularAndBestSellers,
    products: scopedProducts,
    suggestionsWhenEmpty: {
      sameMakeModels: selectedMake
        ? selectedMake.models.filter((m) => m.id !== selectedModel?.id).slice(0, 6)
        : [],
      popularVehicles: tree
        .flatMap((mk) =>
          mk.models.map((m) => ({
            makeName: mk.name,
            modelName: m.name,
            slug: m.slug,
            href: m.href,
            productCount: m.productCount,
          })),
        )
        .slice(0, 8),
    },
    meta: {
      page: catalogPage.page ?? 1,
      pageSize: 24,
      total: catalogPage.total ?? scopedProducts.length,
      totalPages: Math.max(1, catalogPage.totalPages ?? 1),
    },
  };
}

/** Fetch smart vehicle explorer data from the public API, with full resilient
 * fallback to `/public/filters` + `/public/products` when needed. Never throws. */
export async function getVehicleExplorerData(
  query: VehicleExplorerQuery = {},
  fallbackCache?: { filters?: PublicStoreFilters; products?: CatalogPage },
): Promise<VehicleExplorerData> {
  try {
    const qs = buildExplorerQueryString(query);
    const response = await fetch(
      `${API_URL}/public/vehicles/explorer${qs ? `?${qs}` : ''}`,
      query.q || query.inStock
        ? { cache: 'no-store' }
        : { next: { revalidate: 120 } },
    );
    if (response.ok) {
      const body = (await response.json()) as { data?: Partial<VehicleExplorerData> };
      const d = body.data;
      if (d && Array.isArray(d.tree)) {
        return {
          selection: d.selection ?? EMPTY_EXPLORER_DATA.selection,
          tree: asArray<VehicleTreeMake>(d.tree),
          categories: asArray(d.categories),
          brands: asArray(d.brands),
          siblingTrims: asArray(d.siblingTrims),
          popularAndBestSellers: asArray(d.popularAndBestSellers),
          products: asArray(d.products),
          suggestionsWhenEmpty: d.suggestionsWhenEmpty ?? {
            sameMakeModels: [],
            popularVehicles: [],
          },
          meta: d.meta ?? { page: 1, pageSize: 24, total: 0, totalPages: 1 },
        };
      }
    }
  } catch {
    // Fall through to local fallback builder
  }

  const filters = fallbackCache?.filters ?? (await getStoreFilters());
  let products = fallbackCache?.products;
  if (!products) {
    try {
      const params = new URLSearchParams();
      if (query.modelId) params.set('vehicleModelId', query.modelId);
      if (query.trimId) params.set('vehicleTrimId', query.trimId);
      if (query.categorySlug) params.set('categorySlug', query.categorySlug);
      if (query.brandId) params.set('brandId', query.brandId);
      if (query.q) params.set('q', query.q);
      if (query.inStock) params.set('inStock', 'true');
      params.set('page', String(query.page ?? 1));
      products = await getCatalogPage(params);
    } catch {
      products = { items: [], total: 0, totalPages: 1, page: 1 };
    }
  }
  return buildFallbackVehicleExplorer(filters, products, query);
}
