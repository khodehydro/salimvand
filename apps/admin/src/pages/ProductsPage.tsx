import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  createEan13,
  formatGroupedPersian,
  formatJalaliDate,
  formatPersianNumber,
  formatRial,
  calculateProductSeoScore,
  scoreProductMatch,
  tokenizeSearchQuery,
  type UserRole,
} from '@salimvand/shared';
import { FaNumberInput } from '../components/FaNumberInput';
import { basketLabel, locationChip, locationLabel } from '../lib/location-label';
import { api, downloadFile } from '../lib/api';
import { hashForPage } from '../lib/admin-route';
import { publicSiteUrl } from '../lib/public-site';
import { MediaPicker, type PickerItem } from '../components/MediaPicker';
import { MediaImage } from '../components/MediaImage';
import { StockStepper } from '../components/StockStepper';
import { BulkPublishButton } from '../components/BulkPublishButton';
import { ProductCreateModal } from '../components/ProductCreateModal';
import { BulkPriceModal } from '../components/BulkPriceModal';
import { InventoryExcelModal } from '../components/InventoryExcelModal';
import { ReorderSuggestionsPanel } from '../components/ReorderSuggestionsPanel';
import '../components/inventory-tools.css';
import {
  PwBadge,
  PwButton,
  PwIcon,
  PwIconButton,
  PwKpiCard,
  PwSegmented,
  PwSwitch,
} from '../components/products-ui';
import { InventoryItemSheet, WarehouseStructureSection } from './InventoryParts';
import type { Item as SheetItem } from './InventoryParts';
import '../products-workspace.css';

type ProductRow = {
  id: string;
  name: string;
  code: string;
  slug: string;
  status: string;
  /** Added-to-catalog timestamp (API list is newest-first by this). */
  createdAt?: string | null;
  deletedAt?: string | null;
  partNumber?: string | null;
  description?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  seoKeywords?: string[];
  category?: { name: string };
  supplier?: { id: string; name: string } | null;
  compatibilities?: Array<{ model: { name: string; make: { name: string } } }>;
  images?: Array<{ path: string; alt?: string | null; isPrimary: boolean }>;
  inventoryItems?: Array<{
    id: string;
    quantity: number;
    minStock?: number | null;
    /** Inactive lines still arrive (the panel manages them) but never
     * count toward brand/low filters — mobile parity. Missing = active
     * (older payloads/test fixtures). */
    isActive?: boolean;
    salePrice: string;
    purchasePrice?: string;
    /** Last sale-price change of this line (Shamsi-stamped in the list). */
    priceUpdatedAt?: string | null;
    barcode?: string | null;
    brand?: { name: string } | null;
    supplier?: { id: string; name: string } | null;
    location?: { id: string; code: string; name: string; parent?: { name: string } | null } | null;
    basket?: { id: string; code: string; name?: string } | null;
  }>;
};
type ProductDetail = {
  id: string;
  name: string;
  code: string;
  slug: string;
  status: string;
  /** Storefront price visibility: 'inherit' follows the site-wide switch. */
  priceDisplay?: string;
  description?: string | null;
  partNumber?: string | null;
  supplierId?: string | null;
  supplier?: { id: string; name: string } | null;
  aparatVideoId?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  seoKeywords?: string[];
  /** Optimistic shell built from the list row before the detail GET lands. */
  partial?: boolean;
  category?: { id: string; name: string };
  images?: Array<{
    id: string;
    path: string;
    alt?: string | null;
    isPrimary: boolean;
    sort: number;
  }>;
  compatibilities?: Array<{
    id: string;
    model: { id: string; name: string; make: { id: string; name: string } };
    trim?: { id: string; name: string } | null;
  }>;
  inventoryItems?: Array<{
    id: string;
    barcode: string;
    quantity: number;
    salePrice: string;
    purchasePrice: string;
    minStock?: number | null;
    isActive: boolean;
    priceUpdatedAt?: string | null;
    brand?: { id: string; name: string } | null;
    supplierId?: string | null;
    supplier?: { id: string; name: string } | null;
    location?: { id: string; code: string; name: string } | null;
    /** سبد — the basket of this line inside its shelf. */
    basket?: { id: string; code: string; name: string } | null;
  }>;
};
type Category = { id: string; name: string };
type Brand = { id: string; name: string };
type Supplier = { id: string; name: string };
type Location = {
  id: string;
  code: string;
  name: string;
  type: string;
  parentId?: string | null;
  parent?: { id: string; name: string } | null;
};
type VehicleMake = {
  id: string;
  name: string;
  models: Array<{ id: string; name: string; trims: Array<{ id: string; name: string }> }>;
};

const tabs = [
  { id: 'basic', label: 'پایه و سئو' },
  { id: 'images', label: 'تصاویر' },
  { id: 'aparat', label: 'ویدیوی آپارات' },
  { id: 'vehicles', label: 'سازگاری خودرو' },
  { id: 'items', label: 'قلم‌ها، قیمت و موجودی' },
] as const;
type Tab = (typeof tabs)[number]['id'];

const aparatEmbed = (videoId: string) =>
  `https://www.aparat.com/video/video/embed/videohash/${videoId}/vt/frame`;

const totalStock = (product: ProductRow) =>
  product.inventoryItems?.reduce((sum, item) => sum + item.quantity, 0) ?? 0;
const cheapestSalePrice = (product: ProductRow) => {
  const prices = (product.inventoryItems ?? []).map((item) => Number(item.salePrice));
  return prices.length ? Math.min(...prices) : null;
};

/* ── List sorting («مرتب‌سازی» menu) ───────────────────────────────────────
   'server' keeps the API order (newest createdAt first; text search then
   relevance-ranks). Every other key reorders the filtered rows client-side;
   undated/unpriced products always sink to the end in both directions and
   remaining ties break by Persian name, then the original list position. */
export type ProductSortKey =
  | 'server'
  | 'newest'
  | 'oldest'
  | 'name'
  | 'name-desc'
  | 'stock-desc'
  | 'stock-asc'
  | 'out-first'
  | 'lines-desc'
  | 'price-desc'
  | 'price-asc';

export const PRODUCT_SORT_OPTIONS: Array<{ key: ProductSortKey; label: string; group: string }> = [
  { key: 'server', label: 'پیش‌فرض', group: 'زمان افزودن' },
  { key: 'newest', label: 'آخرین افزودن به لیست', group: 'زمان افزودن' },
  { key: 'oldest', label: 'اولین افزودن به لیست', group: 'زمان افزودن' },
  { key: 'name', label: 'الفبا (آ تا ی)', group: 'نام' },
  { key: 'name-desc', label: 'الفبا معکوس (ی تا آ)', group: 'نام' },
  { key: 'stock-desc', label: 'بیشترین تعداد موجودی', group: 'موجودی و اقلام' },
  { key: 'stock-asc', label: 'کمترین تعداد موجودی', group: 'موجودی و اقلام' },
  { key: 'out-first', label: 'ناموجودها اول', group: 'موجودی و اقلام' },
  { key: 'lines-desc', label: 'بیشترین تعداد قلم', group: 'موجودی و اقلام' },
  { key: 'price-desc', label: 'بیشترین قیمت', group: 'قیمت فروش' },
  { key: 'price-asc', label: 'کمترین قیمت', group: 'قیمت فروش' },
];

const PRODUCT_SORT_STORAGE_KEY = 'salimvand:products-sort';

const readStoredProductSort = (): ProductSortKey => {
  try {
    const raw = window.localStorage.getItem(PRODUCT_SORT_STORAGE_KEY);
    return PRODUCT_SORT_OPTIONS.some((option) => option.key === raw)
      ? (raw as ProductSortKey)
      : 'server';
  } catch {
    return 'server';
  }
};

type SortableProduct = {
  name: string;
  createdAt?: string | null;
  inventoryItems?: Array<{ quantity: number; salePrice: string }> | null;
};

export function sortProductsForAdmin<T extends SortableProduct>(
  list: readonly T[],
  key: ProductSortKey,
  tieBreak?: (a: T, b: T) => number,
): T[] {
  if (key === 'server') return [...list];
  const timeOf = (product: T) => {
    const time = product.createdAt ? Date.parse(product.createdAt) : NaN;
    return Number.isNaN(time) ? null : time;
  };
  const priceOf = (product: T) => {
    const prices = (product.inventoryItems ?? [])
      .map((item) => Number(item.salePrice))
      .filter((value) => Number.isFinite(value));
    return prices.length ? Math.min(...prices) : null;
  };
  const stockOf = (product: T) =>
    (product.inventoryItems ?? []).reduce((sum, item) => sum + (item.quantity || 0), 0);
  const byNamed = (a: T, b: T) => a.name.localeCompare(b.name, 'fa');
  const byNullable = (aValue: number | null, bValue: number | null, dir: 1 | -1) => {
    if (aValue == null && bValue == null) return 0;
    if (aValue == null) return 1;
    if (bValue == null) return -1;
    return (aValue - bValue) * dir;
  };
  return list
    .map((item, index) => ({ item, index }))
    .sort((x, y) => {
      const a = x.item;
      const b = y.item;
      let diff = 0;
      switch (key) {
        case 'newest':
          diff = byNullable(timeOf(a), timeOf(b), -1);
          break;
        case 'oldest':
          diff = byNullable(timeOf(a), timeOf(b), 1);
          break;
        case 'name':
          diff = byNamed(a, b);
          break;
        case 'name-desc':
          diff = byNamed(b, a);
          break;
        case 'stock-desc':
          diff = stockOf(b) - stockOf(a);
          break;
        case 'stock-asc':
          diff = stockOf(a) - stockOf(b);
          break;
        case 'price-desc':
          diff = byNullable(priceOf(a), priceOf(b), -1);
          break;
        case 'price-asc':
          diff = byNullable(priceOf(a), priceOf(b), 1);
          break;
        case 'out-first':
          diff = Number(stockOf(a) > 0) - Number(stockOf(b) > 0);
          if (!diff) diff = byNullable(timeOf(a), timeOf(b), -1);
          break;
        case 'lines-desc':
          diff = (b.inventoryItems?.length ?? 0) - (a.inventoryItems?.length ?? 0);
          break;
      }
      if (!diff && tieBreak) diff = tieBreak(a, b);
      if (!diff && key !== 'name' && key !== 'name-desc') diff = byNamed(a, b);
      return diff || x.index - y.index;
    })
    .map((entry) => entry.item);
}

/**
 * Newest sale-price change across the product's stock lines — the
 * «آخرین قیمت فروش» stamp shown on the list row even when the per-line
 * subtable is collapsed. Lines that were never priced (or predate the
 * stamp) carry null and are ignored; null means no line has a stamp.
 */
export function latestPriceUpdatedAt(product: ProductRow): string | null {
  let latest: number | null = null;
  for (const item of product.inventoryItems ?? []) {
    if (!item.priceUpdatedAt) continue;
    const time = new Date(item.priceUpdatedAt).getTime();
    if (!Number.isNaN(time) && (latest === null || time > latest)) latest = time;
  }
  return latest === null ? null : new Date(latest).toISOString();
}

export type ProductsPageProps = {
  role?: UserRole | '';
  initialMode?: 'catalog' | 'inventory';
};

export function ProductsPage({ role = '', initialMode = 'catalog' }: ProductsPageProps = {}) {
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [vehicles, setVehicles] = useState<VehicleMake[]>([]);
  const [filter, setFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [brandFilter, setBrandFilter] = useState('');
  const [vehicleFilter, setVehicleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [keywordBusy, setKeywordBusy] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);
  const toolsMenuRef = useRef<HTMLDivElement | null>(null);
  const [message, setMessage] = useState('');
  const [draft, setDraft] = useState<ProductDetail | null>(null);
  const [tab, setTab] = useState<Tab>('basic');
  // Unified registration window: catalog + stock lines in one atomic submit.
  const [createOpen, setCreateOpen] = useState(false);
  // «تغییر گروهی قیمت‌ها» modal — supports percent & fixed increase/decrease.
  const [bulkPriceOpen, setBulkPriceOpen] = useState(false);
  const [excelModalOpen, setExcelModalOpen] = useState(false);
  const [reorderModalOpen, setReorderModalOpen] = useState(false);
  // Workspace view switcher: unified products+stock list vs warehouse layout.
  const [workspaceTab, setWorkspaceTab] = useState<'list' | 'structure'>('list');
  // «کارت قلم» sheet of one stock line + the «فقط زیرِ حد نصاب» view.
  const [sheetItem, setSheetItem] = useState<SheetItem | null>(null);
  const [lowOnly, setLowOnly] = useState(false);
  const [sortKey, setSortKey] = useState<ProductSortKey>(readStoredProductSort);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const sortMenuRef = useRef<HTMLDivElement | null>(null);
  // Multi-select products & individual stock lines for targeted bulk pricing.
  const [selectedProductIds, setSelectedProductIds] = useState<Set<string>>(new Set());
  const [selectedItemIds, setSelectedItemIds] = useState<Set<string>>(new Set());
  // Which product cards keep their stock table folded away.
  const [collapsedRows, setCollapsedRows] = useState<Set<string>>(new Set());
  const canManageCatalog = role !== 'warehouse';
  const toggleRow = (id: string) =>
    setCollapsedRows((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  useEffect(() => {
    if (!toolsOpen) return;
    const onDocClick = (event: MouseEvent) => {
      if (toolsMenuRef.current && !toolsMenuRef.current.contains(event.target as Node)) {
        setToolsOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [toolsOpen]);

  useEffect(() => {
    try {
      window.localStorage.setItem(PRODUCT_SORT_STORAGE_KEY, sortKey);
    } catch {
      /* storage unavailable — the choice just lives for this session */
    }
  }, [sortKey]);

  useEffect(() => {
    if (!sortMenuOpen) return;
    const onDocClick = (event: MouseEvent) => {
      if (sortMenuRef.current && !sortMenuRef.current.contains(event.target as Node)) {
        setSortMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSortMenuOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [sortMenuOpen]);

  const load = () =>
    api<{ data: ProductRow[] }>('/products')
      .then((result) => setProducts(result.data))
      .catch((error: Error) => setMessage(error.message));
  const refresh = async (id: string) => {
    const fresh = await api<{ data: ProductDetail }>(`/products/${id}`);
    // Update the open editor only: the header save closes the editor and a
    // refresh that was still in flight must never resurrect it.
    setDraft((current) => (current?.id === id ? fresh.data : current));
    await load();
    return fresh.data;
  };
  /** Optimistic shell from the list row: the editor opens INSTANTLY (the
   *  reported «دکمهٔ ویرایش کار نمی‌کند» felt dead during two sequential
   *  GETs) and the detail GET overwrites it on arrival. Tabs that need ids
   *  the list does not carry (stock lines, compatibilities) stay empty until
   *  the detail lands; a failed detail GET keeps the shell open + noticed. */
  const rowToDraft = (row: ProductRow): ProductDetail => {
    const categoryId = categories.find((entry) => entry.name === row.category?.name)?.id;
    return {
      id: row.id,
      name: row.name,
      code: row.code,
      slug: row.slug,
      status: row.status,
      priceDisplay: 'inherit',
      description: null,
      partNumber: row.partNumber ?? null,
      supplierId: row.supplier?.id ?? null,
      supplier: row.supplier ?? null,
      aparatVideoId: null,
      seoTitle: null,
      seoDescription: null,
      seoKeywords: row.seoKeywords ?? [],
      ...(categoryId ? { category: { id: categoryId, name: row.category?.name ?? '' } } : {}),
      images: (row.images ?? []).map((image, index) => ({
        id: `row-${index}`,
        path: image.path,
        alt: image.alt ?? null,
        isPrimary: image.isPrimary,
        sort: index,
      })),
      compatibilities: [],
      inventoryItems: [],
      partial: true,
    };
  };
  /** Opens the editor for a product — refresh() alone only updates an
   *  already-open draft, so every entry point (row button, deep link) must
   *  set the draft explicitly. A failed load used to swallow the error and
   *  the button just looked dead; now the shell stays open and the reason
   *  is shown. */
  const openEditor = (id: string) => {
    const row = products.find((entry) => entry.id === id);
    if (row) {
      setTab('basic');
      setDraft(rowToDraft(row));
    }
    void refresh(id)
      .then((fresh) => {
        setTab('basic');
        setDraft(fresh);
      })
      .catch((error: Error) =>
        setMessage(
          row
            ? `ویرایشگر با اطلاعات لیست باز شد؛ دریافت کامل اطلاعات محصول ناموفق بود: ${error.message}`
            : `باز کردن ویرایشگر محصول ناموفق بود: ${error.message}`,
        ),
      );
  };

  // Deep link from the global palette (#/products?edit=<id>) opens the editor.
  useEffect(() => {
    const openFromHash = () => {
      const editId = paramsFromHash(window.location.hash).edit;
      if (editId) openEditor(editId);
    };
    openFromHash();
    window.addEventListener('hashchange', openFromHash);
    return () => window.removeEventListener('hashchange', openFromHash);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Reloads every list the create window and the editor pick from. */
  const reloadOptions = () => {
    void api<{ data: Category[] }>('/categories')
      .then((result) => setCategories(result.data))
      .catch(() => undefined);
    void api<{ data: Brand[] }>('/brands')
      .then((result) => setBrands(result.data))
      .catch(() => undefined);
    void api<{ data: Supplier[] }>('/suppliers')
      .then((result) => setSuppliers(result.data))
      .catch(() => undefined);
    void api<{ data: Location[] }>('/locations')
      // Warehouses first, then shelves in numeric code order (۱.۱ … ۱۰.۱ … ۲۰.۷)
      // — mirrors the inventory page's ordering for the shelf pickers.
      .then((result) =>
        setLocations(
          [...result.data].sort(
            (a, b) =>
              Number(b.type === 'warehouse') - Number(a.type === 'warehouse') ||
              a.code.localeCompare(b.code, 'en', { numeric: true }),
          ),
        ),
      )
      .catch(() => undefined);
    void api<{ data: VehicleMake[] }>('/vehicles/tree')
      .then((result) => setVehicles(result.data))
      .catch(() => undefined);
  };

  useEffect(() => {
    void load();
    reloadOptions();
  }, []);

  /** Builds the «کارت قلم» payload of one stock line from the list row. */
  const openLineCard = (
    product: ProductRow,
    entry: NonNullable<ProductRow['inventoryItems']>[number],
  ) => {
    setSheetItem({
      id: entry.id,
      barcode: entry.barcode ?? '',
      quantity: entry.quantity,
      salePrice: entry.salePrice,
      purchasePrice: entry.purchasePrice,
      minStock: entry.minStock ?? null,
      product: {
        id: product.id,
        name: product.name,
        code: product.code,
        images: (product.images ?? []).map((image) => ({ path: image.path })),
        category: product.category ? { name: product.category.name } : null,
        compatibilities: [],
      },
      brand: entry.brand ? { name: entry.brand.name } : undefined,
      supplier: entry.supplier ?? null,
      location: entry.location ?? undefined,
      basket: entry.basket
        ? { id: entry.basket.id, name: entry.basket.name ?? '', code: entry.basket.code }
        : null,
    });
  };

  /** Publishes one product's announcement to the Telegram/Bale channels —
   * the manual half of auto-publish (every new ACTIVE product is posted
   * automatically ~10s after registration; this button is the retry/manual
   * path with per-channel feedback). */
  const publishToChannels = async (product: ProductRow) => {
    setMessage(`در حال انتشار «${product.name}» در کانال‌ها…`);
    try {
      const result = await api<{
        data: {
          telegram: { ok: boolean; skipped?: boolean; reason?: string };
          bale: { ok: boolean; skipped?: boolean; reason?: string };
        };
      }>(`/products/${product.id}/publish`, { method: 'POST' });
      const label = (name: string, channel: { ok: boolean; skipped?: boolean; reason?: string }) =>
        channel.skipped
          ? `${name}: پیکربندی نشده`
          : channel.ok
            ? `${name}: ارسال شد`
            : `${name}: خطا — ${channel.reason}`;
      setMessage(
        `انتشار «${product.name}» — ${label('تلگرام', result.data.telegram)} · ${label(
          'بله',
          result.data.bale,
        )}`,
      );
    } catch (error) {
      setMessage((error as Error).message);
    }
  };

  const visible = useMemo(() => {
    // Order-independent token search: every word of the filter must hit
    // somewhere in the product (name, code, part number, category, brands,
    // barcodes, compatible vehicles, keywords, description) — so typing
    // «سقف سمند دستگیره» finds the same rows as «دستگیره سقف سمند». While a
    // filter is active the rows are relevance-ranked (exact codes first);
    // with no filter the server order is untouched.
    const tokens = tokenizeSearchQuery(filter);
    const matched: Array<{ product: ProductRow; score: number }> = [];
    for (const product of products) {
      const categoryMatch = !categoryFilter || product.category?.name === categoryFilter;
      const statusMatch = !statusFilter || product.status === statusFilter;
      // Brand/low filters consider ACTIVE lines only (mobile parity);
      // inactive lines stay visible in the card for management.
      const brandMatch =
        !brandFilter ||
        product.inventoryItems?.some(
          (entry) =>
            entry.isActive !== false && (entry.brand?.name ?? 'بدون برند') === brandFilter,
        );
      const vehicleMatch =
        !vehicleFilter ||
        product.compatibilities?.some(
          (entry) => `${entry.model.make.name} ${entry.model.name}` === vehicleFilter,
        );
      // Same `low` semantics as the mobile API: some line with
      // 0 < quantity <= minStock (zero-quantity lines are `out`, not
      // `low`) — and, like the mobile item-scoped filter, that SAME line
      // must satisfy the active brand filter when one is set, so a low
      // line of another brand cannot pull the product in.
      const lowMatch =
        !lowOnly ||
        (product.inventoryItems ?? []).some(
          (entry) =>
            entry.isActive !== false &&
            entry.quantity > 0 &&
            entry.minStock != null &&
            entry.quantity <= entry.minStock &&
            (!brandFilter || (entry.brand?.name ?? 'بدون برند') === brandFilter),
        );
      if (!categoryMatch || !statusMatch || !brandMatch || !vehicleMatch || !lowMatch) continue;
      let score = 0;
      if (tokens.length) {
        score = scoreProductMatch(tokens, {
          name: product.name,
          code: product.code,
          partNumber: product.partNumber,
          description: product.description,
          categoryName: product.category?.name,
          brandNames: product.inventoryItems?.map((entry) => entry.brand?.name),
          barcodes: product.inventoryItems?.map((entry) => entry.barcode),
          vehicleNames: product.compatibilities?.flatMap((entry) => [
            `${entry.model.make.name} ${entry.model.name}`,
          ]),
          keywords: product.seoKeywords,
        });
        if (score <= 0) continue;
      }
      matched.push({ product, score });
    }
    // An explicitly chosen sort always wins (search relevance then only
    // breaks ties); with the default «پیش‌فرض» sort the server order is
    // kept and a text search is relevance-ranked. Stable: equal scores
    // keep the existing list order.
    if (sortKey !== 'server') {
      const scoreById = new Map(matched.map((entry) => [entry.product.id, entry.score]));
      return sortProductsForAdmin(
        matched.map((entry) => entry.product),
        sortKey,
        (a, b) => (scoreById.get(b.id) ?? 0) - (scoreById.get(a.id) ?? 0),
      );
    }
    if (tokens.length) matched.sort((a, b) => b.score - a.score);
    return matched.map((entry) => entry.product);
  }, [products, filter, categoryFilter, brandFilter, vehicleFilter, statusFilter, lowOnly, sortKey]);

  const vehicleOptions = useMemo(
    () => [
      ...new Set(
        products.flatMap(
          (product) =>
            product.compatibilities?.map((entry) => `${entry.model.make.name} ${entry.model.name}`) ??
            [],
        ),
      ),
    ],
    [products],
  );

  const allCategoryNames = useMemo(
    () => [
      ...new Set([
        ...categories.map((c) => c.name),
        ...products.map((p) => p.category?.name).filter((n): n is string => Boolean(n)),
      ]),
    ],
    [categories, products],
  );

  const kpis = useMemo(() => {
    let activeCount = 0;
    let hiddenCount = 0;
    let itemCount = 0;
    let totalQty = 0;
    let saleValue = 0;
    let purchaseValue = 0;
    let lowOrOutCount = 0;
    for (const product of products) {
      if (product.status === 'active') activeCount += 1;
      else hiddenCount += 1;
      let productFlagged = false;
      for (const item of product.inventoryItems ?? []) {
        itemCount += 1;
        totalQty += item.quantity;
        saleValue += item.quantity * Number(item.salePrice || 0);
        purchaseValue += item.quantity * Number(item.purchasePrice || 0);
        if (item.quantity <= 0 || (item.minStock != null && item.quantity <= item.minStock)) {
          productFlagged = true;
        }
      }
      if (productFlagged) lowOrOutCount += 1;
    }
    return {
      totalProducts: products.length,
      activeCount,
      hiddenCount,
      itemCount,
      totalQty,
      saleValue,
      purchaseValue,
      lowOrOutCount,
    };
  }, [products]);

  const filteredItemCount = useMemo(
    () => visible.reduce((sum, p) => sum + (p.inventoryItems?.length ?? 0), 0),
    [visible],
  );

  const hasActiveFilters = Boolean(
    filter ||
      categoryFilter ||
      brandFilter ||
      vehicleFilter ||
      statusFilter ||
      lowOnly ||
      sortKey !== 'server',
  );

  const activeSortLabel =
    PRODUCT_SORT_OPTIONS.find((option) => option.key === sortKey)?.label ?? '';

  const allVisibleSelected =
    visible.length > 0 && visible.every((product) => selectedProductIds.has(product.id));

  const toggleSelectProduct = (productId: string) => {
    setSelectedProductIds((current) => {
      const next = new Set(current);
      if (next.has(productId)) next.delete(productId);
      else next.add(productId);
      return next;
    });
    const product = products.find((entry) => entry.id === productId);
    if (product?.inventoryItems?.length) {
      const ids = new Set(product.inventoryItems.map((i) => i.id));
      setSelectedItemIds((current) => new Set([...current].filter((id) => !ids.has(id))));
    }
  };

  const toggleSelectItem = (productId: string, itemId: string) => {
    setSelectedItemIds((current) => {
      const next = new Set(current);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
    setSelectedProductIds((current) => {
      if (!current.has(productId)) return current;
      const next = new Set(current);
      next.delete(productId);
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedProductIds(new Set());
      setSelectedItemIds(new Set());
    } else {
      setSelectedProductIds(new Set(visible.map((p) => p.id)));
      setSelectedItemIds(new Set());
    }
  };

  const clearSelection = () => {
    setSelectedProductIds(new Set());
    setSelectedItemIds(new Set());
  };

  const selectedStockLineCount = useMemo(() => {
    const fromProducts = products
      .filter((p) => selectedProductIds.has(p.id))
      .reduce((sum, p) => sum + (p.inventoryItems?.length ?? 0), 0);
    return fromProducts + selectedItemIds.size;
  }, [products, selectedProductIds, selectedItemIds]);

  const hasAnySelection = selectedProductIds.size > 0 || selectedItemIds.size > 0;

  const allCollapsed = visible.length > 0 && visible.every((p) => collapsedRows.has(p.id));
  const toggleCollapseAll = () => {
    if (allCollapsed) setCollapsedRows(new Set());
    else setCollapsedRows(new Set(visible.map((p) => p.id)));
  };

  const exportCsv = async () => {
    try {
      await downloadFile(
        '/reports/inventory/export',
        initialMode === 'inventory' ? 'salimvand-inventory.csv' : 'salimvand-products-inventory.csv',
      );
    } catch (error) {
      setMessage((error as Error).message);
    }
  };

  return (
    <section className="products-page products-workspace">
      <header className="pw-header">
        <div className="pw-header-title">
          <span className="pw-header-emblem">
            <PwIcon name="warehouse" size={20} />
          </span>
          <div className="pw-header-text">
            <h1>محصولات و انبار</h1>
            <div className="pw-header-sub">
              <span>کاتالوگ، قیمت‌گذاری یکپارچه و کنترل موجودی زنده</span>
              <span className="pw-header-dot">·</span>
              <span>
                <b>{formatPersianNumber(kpis.totalProducts)}</b> محصول
              </span>
              <span className="pw-header-dot">·</span>
              <span>
                <b>{formatPersianNumber(kpis.itemCount)}</b> قلم انبار
              </span>
            </div>
          </div>
        </div>

        <div className="pw-header-actions">
          {canManageCatalog && (
            <PwButton variant="primary" size="md" icon="plus" onClick={() => setCreateOpen(true)}>
              محصول جدید
            </PwButton>
          )}
          <PwButton
            variant="accent"
            size="md"
            icon="price-tag"
            onClick={() => setBulkPriceOpen(true)}
          >
            تغییر گروهی قیمت‌ها
          </PwButton>
          {canManageCatalog && (
            <BulkPublishButton categories={categories} brands={brands} vehicles={vehicles} />
          )}
          <PwButton
            variant="secondary"
            size="md"
            icon="file-spreadsheet"
            onClick={() => setExcelModalOpen(true)}
          >
            اکسل کالاها و قیمت‌ها
          </PwButton>
          <PwButton
            variant="secondary"
            size="md"
            icon="truck"
            onClick={() => setReorderModalOpen(true)}
          >
            پیشنهاد خرید تأمین‌کننده
          </PwButton>
          <PwButton variant="secondary" size="md" icon="download" onClick={() => void exportCsv()}>
            خروجی CSV
          </PwButton>
          {canManageCatalog && (
            <div className="pw-menu-wrap" ref={toolsMenuRef}>
              <PwButton
                variant="secondary"
                size="md"
                icon="more"
                iconEnd="chevron-down"
                aria-expanded={toolsOpen}
                onClick={() => setToolsOpen((prev) => !prev)}
              >
                ابزارها و پشتیبان
              </PwButton>
              {toolsOpen && (
                <div className="pw-menu-panel" role="menu" aria-label="ابزارها و پشتیبان">
                  <button
                    type="button"
                    role="menuitem"
                    className="pw-menu-item products-backup-export"
                    disabled={backupBusy}
                    onClick={async () => {
                      setToolsOpen(false);
                      setBackupBusy(true);
                      try {
                        await downloadFile(
                          '/products/backup/export',
                          `salimvand-products-backup-${new Date().toISOString().slice(0, 10)}.zip`,
                        );
                      } catch (error) {
                        setMessage((error as Error).message);
                      } finally {
                        setBackupBusy(false);
                      }
                    }}
                  >
                    <PwIcon name="download" size={15} />
                    <span>{backupBusy ? 'در حال ساخت پشتیبان…' : 'پشتیبان‌گیری کامل (ZIP)'}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="pw-menu-item products-backup-restore"
                    disabled={restoreBusy}
                    onClick={() => {
                      setToolsOpen(false);
                      restoreInputRef.current?.click();
                    }}
                  >
                    <PwIcon name="upload" size={15} />
                    <span>{restoreBusy ? 'در حال بازگردانی…' : 'بازگردانی از پشتیبان…'}</span>
                  </button>
                  <div className="pw-menu-divider" />
                  <button
                    type="button"
                    role="menuitem"
                    className="pw-menu-item keyword-regenerate"
                    disabled={keywordBusy}
                    onClick={async () => {
                      setToolsOpen(false);
                      if (!window.confirm('کلیدواژه‌های همه محصولات بازسازی شود؟')) return;
                      setKeywordBusy(true);
                      try {
                        await api('/products/seo-keywords/regenerate', { method: 'POST' });
                        setMessage('کلیدواژه‌های محصولات بازسازی شد.');
                        await load();
                      } catch (error) {
                        setMessage((error as Error).message);
                      } finally {
                        setKeywordBusy(false);
                      }
                    }}
                  >
                    <PwIcon name="sparkles" size={15} />
                    <span>{keywordBusy ? 'در حال ساخت…' : 'بازسازی کلیدواژه‌های سئو'}</span>
                  </button>
                </div>
              )}
            </div>
          )}
          <input
            ref={restoreInputRef}
            type="file"
            accept=".zip,application/zip"
            hidden
            onChange={async (event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (!file) return;
              if (
                !window.confirm(
                  'بازگردانی از فایل پشتیبان؟\nهیچ داده‌ای حذف نمی‌شود — محصولات موجود بر اساس کد به‌روزرسانی می‌شوند و محصولات غایب با همان کد قبلی دوباره ساخته می‌شوند.\nتصاویر موجود در فایل ZIP نیز در پوشهٔ آپلودها بازیابی می‌شوند.',
                )
              )
                return;
              setRestoreBusy(true);
              try {
                const form = new FormData();
                form.append('file', file);
                const result = await api<{
                  data: {
                    productsCreated: number;
                    productsUpdated: number;
                    itemsCreated: number;
                    itemsUpdated: number;
                    imagesWritten: number;
                    errors: string[];
                  };
                }>('/products/backup/import', { method: 'POST', body: form });
                const summary = result.data;
                const parts = [
                  `${summary.productsCreated.toLocaleString('fa-IR')} محصول جدید`,
                  `${summary.productsUpdated.toLocaleString('fa-IR')} محصول به‌روزرسانی‌شده`,
                  `${(summary.itemsCreated + summary.itemsUpdated).toLocaleString('fa-IR')} قلم انبار`,
                  `${summary.imagesWritten.toLocaleString('fa-IR')} تصویر`,
                ];
                setMessage(
                  `بازگردانی انجام شد — ${parts.join('، ')}` +
                    (summary.errors.length
                      ? ` (${summary.errors.length.toLocaleString('fa-IR')} خطا: ${summary.errors.slice(0, 3).join('؛ ')}${summary.errors.length > 3 ? '…' : ''})`
                      : ''),
                );
                await load();
              } catch (error) {
                setMessage((error as Error).message);
              } finally {
                setRestoreBusy(false);
              }
            }}
          />
        </div>
      </header>

      <div className="pw-kpis" aria-label="خلاصهٔ آمار محصولات و انبار">
        <PwKpiCard
          icon="package"
          tone="brand"
          label="کل محصولات"
          value={`${formatPersianNumber(kpis.totalProducts)} محصول`}
          hint={`${formatPersianNumber(kpis.activeCount)} فعال · ${formatPersianNumber(kpis.hiddenCount)} مخفی`}
        />
        <PwKpiCard
          icon="layers"
          tone="ok"
          label="اقلام و موجودی انبار"
          value={`${formatPersianNumber(kpis.itemCount)} قلم`}
          hint={`مجموع موجودی: ${formatGroupedPersian(kpis.totalQty)} عدد`}
        />
        <PwKpiCard
          icon="price-tag"
          tone="neutral"
          label="ارزش ریالی موجودی"
          value={`${formatGroupedPersian(kpis.saleValue)} ریال`}
          hint={`ارزش خرید: ${formatGroupedPersian(kpis.purchaseValue)} ریال`}
        />
        <PwKpiCard
          icon="alert"
          tone={kpis.lowOrOutCount > 0 ? 'danger' : 'ok'}
          alert={kpis.lowOrOutCount > 0}
          active={lowOnly}
          label="هشدار موجودی"
          value={
            kpis.lowOrOutCount > 0 ? `${formatPersianNumber(kpis.lowOrOutCount)} محصول` : 'بدون هشدار'
          }
          hint={lowOnly ? 'فیلتر هشدار فعال است (کلیک برای لغو)' : 'ناموجود یا زیر حد نصاب'}
          onClick={() => {
            setWorkspaceTab('list');
            setLowOnly((current) => !current);
          }}
        />
      </div>

      <div className="pw-nav-bar">
        <div className="pw-nav-tabs" role="tablist" aria-label="بخش‌های محصولات و انبار">
          <button
            type="button"
            role="tab"
            aria-selected={workspaceTab === 'list'}
            className={`pw-nav-tab ${workspaceTab === 'list' ? 'is-active' : ''}`.trim()}
            onClick={() => setWorkspaceTab('list')}
          >
            <PwIcon name="package" size={16} />
            <span>محصولات و موجودی</span>
            <span className="pw-nav-count">{formatPersianNumber(kpis.totalProducts)}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={workspaceTab === 'structure'}
            className={`pw-nav-tab ${workspaceTab === 'structure' ? 'is-active' : ''}`.trim()}
            onClick={() => setWorkspaceTab('structure')}
          >
            <PwIcon name="warehouse" size={16} />
            <span>ساختار انبار</span>
          </button>
        </div>
        <div className="pw-nav-meta">
          {workspaceTab === 'list' ? (
            <span>برای تغییر قیمت چند کالا، آن‌ها را تیک بزنید یا روی «تغییر گروهی قیمت‌ها» کلیک کنید.</span>
          ) : (
            <span>مدیریت یکپارچهٔ انبارها، قفسه‌ها و سبدهای نگهداری قطعات</span>
          )}
        </div>
      </div>

      {message && (
        <div className="notice" role="status">
          {message}
        </div>
      )}

      {workspaceTab === 'structure' ? (
        <WarehouseStructureSection onMessage={setMessage} />
      ) : (
        <>
          <div className="pw-filter-bar">
            <div className="pw-search-row">
              <label className="pw-search">
                <PwIcon name="search" size={17} />
                <input
                  placeholder="جست‌وجوی سریع نام، کد کالا، شماره فنی، بارکد یا خودرو…"
                  value={filter}
                  onChange={(event) => setFilter(event.target.value)}
                  aria-label="جست‌وجوی محصولات و انبار"
                />
                {filter && (
                  <button
                    type="button"
                    className="pw-search-clear"
                    onClick={() => setFilter('')}
                    aria-label="پاک کردن جست‌وجو"
                  >
                    <PwIcon name="x" size={13} />
                  </button>
                )}
              </label>
              <span className="pw-search-summary">
                نمایش {formatPersianNumber(visible.length)} از {formatPersianNumber(products.length)}{' '}
                محصول · {formatPersianNumber(filteredItemCount)} قلم
                {sortKey !== 'server' && <> · مرتب‌سازی: {activeSortLabel}</>}
              </span>
            </div>

            <div className="pw-filter-controls">
              <label
                className={`pw-filter-select ${categoryFilter ? 'is-active' : ''}`.trim()}
                aria-label="فیلتر دسته‌بندی"
              >
                <PwIcon name="folder" size={15} />
                <select
                  value={categoryFilter}
                  onChange={(event) => setCategoryFilter(event.target.value)}
                  aria-label="فیلتر دسته‌بندی"
                >
                  <option value="">همه دسته‌ها</option>
                  {allCategoryNames.map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>
              </label>

              <label
                className={`pw-filter-select ${brandFilter ? 'is-active' : ''}`.trim()}
                aria-label="فیلتر برند"
              >
                <PwIcon name="award" size={15} />
                <select
                  value={brandFilter}
                  onChange={(event) => setBrandFilter(event.target.value)}
                  aria-label="فیلتر برند"
                >
                  <option value="">همه برندها</option>
                  {brands.map((brand) => (
                    <option key={brand.id} value={brand.name}>
                      {brand.name}
                    </option>
                  ))}
                </select>
              </label>

              {vehicleOptions.length > 0 && (
                <label
                  className={`pw-filter-select ${vehicleFilter ? 'is-active' : ''}`.trim()}
                  aria-label="فیلتر خودرو"
                >
                  <PwIcon name="box" size={15} />
                  <select
                    value={vehicleFilter}
                    onChange={(event) => setVehicleFilter(event.target.value)}
                    aria-label="فیلتر خودرو"
                  >
                    <option value="">همه خودروها</option>
                    {vehicleOptions.map((vehicle) => (
                      <option key={vehicle} value={vehicle}>
                        {vehicle}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <PwSegmented<'' | 'active' | 'hidden'>
                size="sm"
                value={statusFilter as '' | 'active' | 'hidden'}
                onChange={(next) => setStatusFilter(next)}
                ariaLabel="وضعیت محصول"
                options={[
                  { value: '', label: 'همه' },
                  { value: 'active', label: 'فعال' },
                  { value: 'hidden', label: 'مخفی' },
                ]}
              />

              <button
                type="button"
                className={`pw-toggle-chip ${lowOnly ? 'is-active' : ''}`.trim()}
                aria-pressed={lowOnly}
                onClick={() => setLowOnly((current) => !current)}
              >
                <PwIcon name="alert" size={14} />
                <span>فقط زیرِ حد نصاب</span>
              </button>

              {/* Sort menu: clicking opens the grouped option list; the
                  active choice stays marked and the button turns active. */}
              <div className="pw-menu-wrap" ref={sortMenuRef}>
                <button
                  type="button"
                  className={`pw-filter-select pw-sort-btn ${sortKey !== 'server' ? 'is-active' : ''}`.trim()}
                  aria-haspopup="menu"
                  aria-expanded={sortMenuOpen}
                  aria-label="مرتب‌سازی محصولات"
                  onClick={() => setSortMenuOpen((open) => !open)}
                >
                  <PwIcon name="sort" size={15} />
                  <span>
                    {sortKey === 'server' ? 'مرتب‌سازی' : `مرتب‌سازی: ${activeSortLabel}`}
                  </span>
                  <PwIcon
                    name="chevron-down"
                    size={14}
                    className={`pw-sort-chevron${sortMenuOpen ? ' is-open' : ''}`}
                  />
                </button>
                {sortMenuOpen && (
                  <div className="pw-menu-panel pw-sort-panel" role="menu" aria-label="مرتب‌سازی محصولات">
                    {[...new Set(PRODUCT_SORT_OPTIONS.map((option) => option.group))].map(
                      (group, groupIndex) => (
                        <div key={group} className="pw-sort-group">
                          {groupIndex > 0 && <div className="pw-menu-divider" aria-hidden="true" />}
                          <div className="pw-sort-group-title">{group}</div>
                          {PRODUCT_SORT_OPTIONS.filter((option) => option.group === group).map(
                            (option) => (
                              <button
                                key={option.key}
                                type="button"
                                role="menuitemradio"
                                aria-checked={sortKey === option.key}
                                className={`pw-menu-item${sortKey === option.key ? ' is-active' : ''}`}
                                onClick={() => {
                                  setSortKey(option.key);
                                  setSortMenuOpen(false);
                                }}
                              >
                                <span>{option.label}</span>
                                {sortKey === option.key && (
                                  <PwIcon name="check" size={15} className="pw-menu-check" />
                                )}
                              </button>
                            ),
                          )}
                        </div>
                      ),
                    )}
                  </div>
                )}
              </div>

              {hasActiveFilters && (
                <PwButton
                  variant="ghost"
                  size="sm"
                  icon="x"
                  onClick={() => {
                    setFilter('');
                    setCategoryFilter('');
                    setBrandFilter('');
                    setVehicleFilter('');
                    setStatusFilter('');
                    setLowOnly(false);
                    setSortKey('server');
                  }}
                >
                  پاک کردن فیلترها
                </PwButton>
              )}

              <span className="pw-filter-spacer" />

              {visible.length > 0 && (
                <PwButton variant="ghost" size="sm" icon="layers" onClick={toggleCollapseAll}>
                  {allCollapsed ? 'باز کردن همهٔ اقلام' : 'جمع کردن همهٔ اقلام'}
                </PwButton>
              )}
            </div>
          </div>

          {hasAnySelection && (
            <div className="pw-bulk-bar" role="region" aria-label="عملیات روی اقلام انتخاب‌شده">
              <div className="pw-bulk-bar-info">
                <PwBadge tone="brand" icon="check-circle">
                  {selectedProductIds.size > 0
                    ? `${formatPersianNumber(selectedProductIds.size)} محصول`
                    : ''}
                  {selectedProductIds.size > 0 && selectedItemIds.size > 0 ? ' و ' : ''}
                  {selectedItemIds.size > 0
                    ? `${formatPersianNumber(selectedItemIds.size)} قلم مجزا`
                    : ''}{' '}
                  ({formatPersianNumber(selectedStockLineCount)} قلم انبار) انتخاب شد
                </PwBadge>
              </div>
              <div className="pw-bulk-bar-actions">
                <PwButton
                  variant="primary"
                  size="sm"
                  icon="price-tag"
                  onClick={() => setBulkPriceOpen(true)}
                >
                  تغییر گروهی قیمت انتخاب‌شده‌ها
                </PwButton>
                <PwButton variant="ghost" size="sm" onClick={toggleSelectAllVisible}>
                  {allVisibleSelected
                    ? 'لغو انتخاب همه'
                    : `انتخاب همه (${formatPersianNumber(visible.length)})`}
                </PwButton>
                <PwButton variant="ghost" size="sm" icon="x" onClick={clearSelection}>
                  لغو انتخاب
                </PwButton>
              </div>
            </div>
          )}

          <div className="pw-table-card" role="table" aria-label="فهرست محصولات">
            <div className="pw-thead" role="row">
              <span role="columnheader">
                <input
                  type="checkbox"
                  className="pw-check"
                  checked={allVisibleSelected}
                  onChange={toggleSelectAllVisible}
                  aria-label="انتخاب همه محصولات نمایش‌داده‌شده"
                />
              </span>
              <span role="columnheader">محصول و اقلام موجود</span>
              <span role="columnheader">دسته‌بندی و خودرو</span>
              <span role="columnheader">نمایش در سایت</span>
              <span role="columnheader">موجودی کل</span>
              <span role="columnheader">عملیات</span>
            </div>

            {visible.map((product) => {
              const stock = totalStock(product);
              const items = product.inventoryItems ?? [];
              const lowStock = items.some(
                (entry) =>
                  entry.quantity <= 0 || (entry.minStock != null && entry.quantity <= entry.minStock),
              );
              const collapsed = collapsedRows.has(product.id);
              const isProductSelected = selectedProductIds.has(product.id);
              const hasSelectedLine = items.some((entry) => selectedItemIds.has(entry.id));
              const productSuppliers = [
                ...new Set(items.map((i) => i.supplier?.name).filter((s): s is string => Boolean(s))),
              ];
              const stockBadge =
                stock <= 0
                  ? { tone: 'danger' as const, label: 'ناموجود' }
                  : lowStock
                    ? { tone: 'warn' as const, label: 'کم‌موجودی' }
                    : { tone: 'ok' as const, label: 'موجود' };
              const latestPriceDate = latestPriceUpdatedAt(product);

              return (
                <article
                  className={`pw-card${stock === 0 ? ' is-out' : ''}${isProductSelected || hasSelectedLine ? ' is-selected' : ''}`}
                  key={product.id}
                >
                  <div className="pw-row" role="row">
                    <div className="pw-cell pw-cell-center" role="cell">
                      <input
                        type="checkbox"
                        className="pw-check"
                        checked={isProductSelected}
                        onChange={() => toggleSelectProduct(product.id)}
                        aria-label={`انتخاب ${product.name}`}
                      />
                    </div>

                    <div className="pw-product-col" role="cell" data-label="محصول">
                      <div className="pw-product-head">
                        <span className="pw-thumb">
                          {product.images?.[0] ? (
                            <MediaImage
                              src={product.images[0].path}
                              alt={product.images[0].alt ?? product.name}
                            />
                          ) : (
                            <span className="pw-thumb-empty">قطعه</span>
                          )}
                        </span>
                        <div className="pw-product-meta">
                          <div className="pw-product-name-row">
                            <span className="pw-product-name" title={product.name}>
                              {product.name}
                            </span>
                            {items.length > 0 && (
                              <button
                                type="button"
                                className={`pw-collapse-btn ${!collapsed ? 'is-open' : ''}`.trim()}
                                aria-expanded={!collapsed}
                                onClick={() => toggleRow(product.id)}
                              >
                                <span>{formatPersianNumber(items.length)} قلم انبار</span>
                                <PwIcon name="chevron-down" size={13} />
                              </button>
                            )}
                          </div>
                          {/* Fixed-slot meta grid (products-workspace.css):
                              code | part number | suppliers on row 1, the
                              last-price stamp always on row 2 — every slot
                              is rendered on every card (empty when the data
                              is absent) so nothing shifts or wraps between
                              cards. */}
                          <div className="pw-product-codes">
                            <span className="pw-codes-slot" title={product.code}>
                              <span className="pw-code">{product.code}</span>
                            </span>
                            <span
                              className="pw-codes-slot pw-codes-part"
                              title={product.partNumber ?? undefined}
                            >
                              {product.partNumber ? (
                                <span dir="ltr">فنی: {product.partNumber}</span>
                              ) : null}
                            </span>
                            <span
                              className="pw-codes-slot pw-codes-suppliers"
                              title={productSuppliers.length ? productSuppliers.join('، ') : undefined}
                            >
                              {productSuppliers.map((sup) => (
                                <PwBadge key={sup} tone="neutral">
                                  {sup}
                                </PwBadge>
                              ))}
                            </span>
                            <span className="pw-codes-slot pw-codes-date">
                              {items.length > 0 ? (
                                latestPriceDate ? (
                                  <span className="pw-price-date">
                                    آخرین قیمت فروش: {formatJalaliDate(latestPriceDate)}
                                  </span>
                                ) : (
                                  <PwBadge tone="warn">بدون تاریخ قیمت فروش</PwBadge>
                                )
                              ) : (
                                <span aria-hidden="true">&nbsp;</span>
                              )}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Collapsed-only per-line summary: when the subtable
                          below is expanded it already carries every value
                          these pills repeat (brand, buy/sale, qty, shelf),
                          so showing both side by side is pure clutter. */}
                      {items.length > 0 && collapsed && (
                        <div className="pw-line-pills">
                          {items.map((entry) => (
                            <span
                              className={`pw-line-pill${entry.quantity <= 0 ? ' is-out' : ''}`}
                              key={`sum-${entry.id}`}
                              dir="rtl"
                            >
                              <span className="pw-line-pill-brand">
                                {entry.brand?.name ?? 'بدون برند'}
                              </span>
                              <span className="pw-line-pill-sep">·</span>
                              <span>
                                خرید{' '}
                                <b className="pw-line-pill-val">
                                  {formatRial(Number(entry.purchasePrice ?? 0))}
                                </b>
                              </span>
                              <span className="pw-line-pill-sep">·</span>
                              <span>
                                فروش{' '}
                                <b className="pw-line-pill-val">
                                  {formatRial(Number(entry.salePrice))}
                                </b>
                              </span>
                              <span className="pw-line-pill-sep">·</span>
                              <span>
                                تعداد{' '}
                                <b
                                  className={`pw-line-pill-qty ${entry.quantity <= 0 ? 'is-zero' : ''}`.trim()}
                                >
                                  {formatPersianNumber(entry.quantity)}
                                </b>
                              </span>
                              <span className="pw-line-pill-sep">·</span>
                              <span className="pw-line-pill-place">
                                {entry.location ? locationChip(entry.location) : 'بدون قفسه'}
                                {entry.basket ? ` · ${basketLabel(entry.basket)}` : ''}
                              </span>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="pw-cell" role="cell" data-label="دسته‌بندی">
                      {/* Fixed two-row badge stack: category always on row 1;
                          vehicle count + SEO score always on row 2 (empty
                          slot when the product has no vehicle link) — the
                          badges never reflow between lines per card. */}
                      <div className="pw-meta-badges">
                        <span className="pw-meta-cat">
                          <PwBadge tone="neutral" icon="folder" title={product.category?.name}>
                            {product.category?.name ?? 'بدون دسته'}
                          </PwBadge>
                        </span>
                        <span className="pw-meta-row2">
                        {product.compatibilities?.length ? (
                          <PwBadge
                            tone="brand"
                            title={product.compatibilities
                              .map((c) => `${c.model.make.name} ${c.model.name}`)
                              .join('، ')}
                          >
                            {formatPersianNumber(product.compatibilities.length)} خودرو
                          </PwBadge>
                        ) : (
                          <span className="pw-meta-empty-slot" aria-hidden="true" />
                        )}
                        {(() => {
                          const sc = calculateProductSeoScore({
                            name: product.name,
                            code: product.code,
                            partNumber: product.partNumber,
                            description: product.description,
                            seoTitle: product.seoTitle,
                            seoDescription: product.seoDescription,
                            seoKeywords: product.seoKeywords,
                            images: product.images,
                            compatibilities: product.compatibilities,
                            inventoryItems: product.inventoryItems,
                          });
                          return (
                            <PwBadge
                              tone={sc.score >= 75 ? 'ok' : sc.score >= 45 ? 'warn' : 'danger'}
                              title={`امتیاز سئو: ${sc.score} از ۱۰۰ (${sc.grade})`}
                            >
                              امتیاز سئو {formatPersianNumber(sc.score)}
                            </PwBadge>
                          );
                        })()}
                        </span>
                      </div>
                    </div>

                    <div className="pw-cell pw-cell-center" role="cell" data-label="نمایش در سایت">
                      <PwSwitch
                        checked={product.status === 'active'}
                        labelOn="فعال در سایت"
                        labelOff="پنهان از سایت"
                        ariaLabel={`نمایش ${product.name} در سایت`}
                        onChange={async () => {
                          try {
                            await api(`/products/${product.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({
                                status: product.status === 'active' ? 'hidden' : 'active',
                              }),
                            });
                            setMessage(
                              product.status === 'active'
                                ? 'نمایش محصول در سایت غیرفعال شد.'
                                : 'نمایش محصول در سایت فعال شد.',
                            );
                            await load();
                          } catch (error) {
                            setMessage((error as Error).message);
                          }
                        }}
                      />
                    </div>

                    <div className="pw-stock-cell" role="cell" data-label="موجودی کل">
                      <strong className={`pw-stock-num ${stock === 0 ? 'is-out' : ''}`.trim()}>
                        {formatPersianNumber(stock)}
                      </strong>
                      <PwBadge tone={stockBadge.tone} dot>
                        {stockBadge.label}
                      </PwBadge>
                    </div>

                    <div className="pw-actions-cell" role="cell" data-label="عملیات">
                      {/* Fixed two-group layout (styles.css): primary actions
                          on the first row, secondary + icon actions on the
                          second — every button keeps the same slot on every
                          card instead of wrapping wherever widths land. */}
                      <div className="pw-actions-group pw-actions-group--primary">
                        <PwButton
                          variant="secondary"
                          size="xs"
                          icon="edit"
                          onClick={() => openEditor(product.id)}
                        >
                          ویرایش
                        </PwButton>
                        {items.length > 0 && (
                          <PwButton
                            variant="secondary"
                            size="xs"
                            icon="clipboard"
                            aria-label="کارت قلم"
                            title={
                              items.length > 1
                                ? 'کارت قلم — برای قلم‌های دیگر، روی همان ردیف در جدول قلم‌ها کلیک کنید'
                                : 'کارت قلم — تاریخچه، ورود کالا، انتقال قفسه'
                            }
                            onClick={() => openLineCard(product, items[0])}
                          >
                            کارت قلم
                          </PwButton>
                        )}
                      </div>
                      <div className="pw-actions-group">
                        <PwButton
                          variant="secondary"
                          size="xs"
                          icon="barcode"
                          title="ساخت برچسب برای این محصول"
                          onClick={() => {
                            window.location.hash = hashForPage('labels', { product: product.id });
                          }}
                        >
                          برچسب
                        </PwButton>
                        {canManageCatalog && (
                          <PwButton
                            variant="secondary"
                            size="xs"
                            icon="send"
                            aria-label="انتشار در کانال"
                            title="انتشار آگهی این محصول در کانال‌های تلگرام و بله"
                            onClick={() => void publishToChannels(product)}
                          >
                            انتشار
                          </PwButton>
                        )}
                        <a
                          className="pw-icon-btn pw-icon-btn--xs"
                          href={`${publicSiteUrl}/product/${encodeURIComponent(product.slug)}`}
                          target="_blank"
                          rel="noreferrer"
                          aria-label="مشاهده در سایت عمومی"
                          title="مشاهده در سایت عمومی"
                        >
                          <PwIcon name="eye" size={13} />
                        </a>
                        {canManageCatalog && (
                          <PwIconButton
                            icon="trash"
                            label={`حذف ${product.name}`}
                            tone="danger"
                            size="xs"
                            onClick={async () => {
                              if (!window.confirm('محصول حذف نرم شود؟ از سایت پنهان می‌شود.'))
                                return;
                              try {
                                await api(`/products/${product.id}`, { method: 'DELETE' });
                                setMessage('محصول حذف نرم شد.');
                                await load();
                              } catch (error) {
                                setMessage((error as Error).message);
                              }
                            }}
                          />
                        )}
                      </div>
                    </div>
                  </div>

                  {!collapsed && (
                    <div
                      className="pw-subtable"
                      role="table"
                      aria-label={`قلم‌های انبارِ ${product.name}`}
                    >
                      {items.length ? (
                        <>
                          <div className="pw-subhead" role="row">
                            <span role="columnheader">
                              <span className="sr-only">انتخاب</span>
                            </span>
                            <span role="columnheader">برند و بارکد</span>
                            <span role="columnheader">قیمت خرید</span>
                            <span role="columnheader">قیمت فروش</span>
                            <span role="columnheader">موجودی</span>
                            <span role="columnheader">محل نگهداری (قفسه و سبد)</span>
                            <span role="columnheader">عملیات قلم</span>
                          </div>
                          {items.map((entry) => {
                            const buy = Number(entry.purchasePrice ?? 0);
                            const sale = Number(entry.salePrice ?? 0);
                            const marginPct =
                              buy > 0 && sale > buy ? Math.round(((sale - buy) / buy) * 100) : null;
                            const isLineSelected = selectedItemIds.has(entry.id);
                            return (
                              <div
                                className={`pw-subrow${isLineSelected ? ' is-selected' : ''}`}
                                role="row"
                                key={entry.id}
                                onClick={() => openLineCard(product, entry)}
                              >
                                <div
                                  className="pw-cell pw-cell-center"
                                  role="cell"
                                  onClick={(event) => event.stopPropagation()}
                                >
                                  <input
                                    type="checkbox"
                                    className="pw-check"
                                    checked={isLineSelected}
                                    onChange={() => toggleSelectItem(product.id, entry.id)}
                                    aria-label={`انتخاب قلم ${entry.brand?.name ?? 'بدون برند'} ${product.name}`}
                                  />
                                </div>
                                <div className="pw-subrow-brand" role="cell" data-label="برند و بارکد">
                                  <b>{entry.brand?.name ?? 'بدون برند'}</b>
                                  {entry.barcode ? (
                                    <code>{entry.barcode}</code>
                                  ) : (
                                    <small className="pw-place-none">بدون بارکد</small>
                                  )}
                                  {/* Fixed third slot: supplier badge row is
                                      always rendered (empty when the line has
                                      no supplier) so subrow heights align. */}
                                  <div className="pw-brand-supplier">
                                    {entry.supplier?.name ? (
                                      <PwBadge tone="neutral">{entry.supplier.name}</PwBadge>
                                    ) : (
                                      <span aria-hidden="true">&nbsp;</span>
                                    )}
                                  </div>
                                </div>
                                <div className="pw-price-cell" role="cell" data-label="قیمت خرید">
                                  <strong>{formatRial(buy)}</strong>
                                  <small>خرید</small>
                                </div>
                                <div className="pw-price-cell" role="cell" data-label="قیمت فروش">
                                  <strong className="is-sale">{formatRial(sale)}</strong>
                                  <small>
                                    {marginPct != null
                                      ? `حاشیه سود ${formatPersianNumber(marginPct)}٪`
                                      : 'فروش'}
                                  </small>
                                  {/* Always-rendered date line (blank when the
                                      line has no price stamp yet) keeps every
                                      sale-price cell the same height. */}
                                  <small className="pw-price-date-line">
                                    {entry.priceUpdatedAt
                                      ? `قیمت فروش از ${formatJalaliDate(entry.priceUpdatedAt)}`
                                      : '\u00A0'}
                                  </small>
                                </div>
                                <div
                                  className="pw-qty-cell"
                                  role="cell"
                                  data-label="موجودی"
                                  onClick={(event) => event.stopPropagation()}
                                >
                                  <StockStepper
                                    itemId={entry.id}
                                    quantity={entry.quantity}
                                    onMessage={setMessage}
                                    onSaved={() => void load()}
                                  />
                                  {/* Fixed-width low-stock badge slot: rendered
                                      on every line (invisible when healthy) so
                                      the stepper never shifts position. */}
                                  <span
                                    className="pw-qty-minslot"
                                    aria-hidden={
                                      !(
                                        entry.quantity > 0 &&
                                        entry.minStock != null &&
                                        entry.quantity <= entry.minStock
                                      )
                                    }
                                  >
                                    {entry.quantity > 0 &&
                                    entry.minStock != null &&
                                    entry.quantity <= entry.minStock ? (
                                      <PwBadge tone="warn">
                                        حداقل {formatPersianNumber(entry.minStock)}
                                      </PwBadge>
                                    ) : null}
                                  </span>
                                </div>
                                <div className="pw-place-cell" role="cell" data-label="محل نگهداری">
                                  {entry.location ? (
                                    <PwBadge
                                      tone="neutral"
                                      icon="box"
                                      title={locationLabel(entry.location)}
                                    >
                                      {locationChip(entry.location)}
                                    </PwBadge>
                                  ) : (
                                    <span className="pw-place-none">بدون قفسه</span>
                                  )}
                                  {/* Fixed basket slot: location stays pinned
                                      to the right; the basket badge occupies
                                      its own always-rendered slot. */}
                                  <span className="pw-place-basket">
                                    {entry.basket ? (
                                      <PwBadge tone="brand" icon="basket">
                                        {basketLabel(entry.basket)}
                                      </PwBadge>
                                    ) : null}
                                  </span>
                                </div>
                                <div
                                  className="pw-sub-actions"
                                  role="cell"
                                  onClick={(event) => event.stopPropagation()}
                                >
                                  <PwButton
                                    variant="secondary"
                                    size="xs"
                                    icon="clipboard"
                                    aria-label={`کارت قلم ${entry.brand?.name ?? 'بدون برند'}`}
                                    onClick={() => openLineCard(product, entry)}
                                  >
                                    جزئیات قلم
                                  </PwButton>
                                </div>
                              </div>
                            );
                          })}
                        </>
                      ) : (
                        <p className="pw-sub-empty">
                          برای این محصول قلم انباری ثبت نشده — از دکمهٔ «ویرایش»، بخش «اقلام انبار و
                          قیمت» را تکمیل کنید.
                        </p>
                      )}
                    </div>
                  )}
                </article>
              );
            })}

            {!visible.length && (
              <div className="pw-empty">
                <span className="pw-empty-icon">
                  <PwIcon name="search" size={22} />
                </span>
                <strong>محصولی با این فیلتر یافت نشد</strong>
                <p>عبارت جست‌وجو یا فیلترهای انتخاب‌شده را تغییر دهید.</p>
                {hasActiveFilters && (
                  <PwButton
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setFilter('');
                      setCategoryFilter('');
                      setBrandFilter('');
                      setVehicleFilter('');
                      setStatusFilter('');
                      setLowOnly(false);
                    }}
                  >
                    پاک کردن فیلترها
                  </PwButton>
                )}
              </div>
            )}
          </div>
        </>
      )}

      <BulkPriceModal
        open={bulkPriceOpen}
        onClose={() => setBulkPriceOpen(false)}
        onApplied={(summary) => {
          setMessage(summary);
          clearSelection();
          void load();
        }}
        categories={categories}
        brands={brands}
        suppliers={suppliers}
        selectedProductIds={[...selectedProductIds]}
        selectedItemIds={[...selectedItemIds]}
        filteredProductIds={visible.map((p) => p.id)}
        totalProductCount={products.length}
        activePageFilters={{
          search: filter,
          categoryId: categories.find((c) => c.name === categoryFilter)?.id ?? '',
          brandId: brands.find((b) => b.name === brandFilter)?.id ?? '',
          lowStockOnly: lowOnly,
          status: statusFilter || 'all',
        }}
      />

      {excelModalOpen && (
        <InventoryExcelModal
          onClose={() => setExcelModalOpen(false)}
          onApplied={() => {
            setMessage('تغییرات فایل اکسل با موفقیت اعمال و موجودی به‌روزرسانی شد.');
            void load();
          }}
          currentFilterQuery={filter}
          currentBrandId={brands.find((b) => b.name === brandFilter)?.id}
        />
      )}

      {reorderModalOpen && (
        <ReorderSuggestionsPanel
          asModal
          sourceEndpoint="/inventory/reorder-suggestions"
          onClose={() => setReorderModalOpen(false)}
        />
      )}

      <InventoryItemSheet
        item={sheetItem}
        suppliers={suppliers}
        locations={locations}
        onClose={() => setSheetItem(null)}
        onMessage={setMessage}
        onChanged={() => void load()}
      />

      {createOpen && (
        <ProductCreateModal
          open
          onClose={() => setCreateOpen(false)}
          onCreated={(msg) => {
            setMessage(msg);
            setCreateOpen(false);
            void load();
          }}
          onOptionsChanged={reloadOptions}
          categories={categories}
          brands={brands}
          locations={locations}
          vehicles={vehicles}
          suppliers={suppliers}
        />
      )}

      {draft && (
        <ProductEditor
          key={draft.partial ? `${draft.id}|partial` : draft.id}
          product={draft}
          tab={tab}
          setTab={setTab}
          onClose={() => setDraft(null)}
          onMessage={setMessage}
          onRefresh={() => void refresh(draft.id)}
          categories={categories}
          brands={brands}
          suppliers={suppliers}
          locations={locations}
          vehicles={vehicles}
        />
      )}
    </section>
  );
}

function paramsFromHash(hash: string): Record<string, string> {
  const query = hash.split('?')[1] ?? '';
  return Object.fromEntries(new URLSearchParams(query));
}

type EditorProps = {
  product: ProductDetail;
  tab: Tab;
  setTab: (tab: Tab) => void;
  onClose: () => void;
  onMessage: (text: string) => void;
  onRefresh: () => void;
  categories: Category[];
  brands: Brand[];
  suppliers: Supplier[];
  locations: Location[];
  vehicles: VehicleMake[];
};

function ProductEditor({
  product,
  tab,
  setTab,
  onClose,
  onMessage,
  onRefresh,
  categories,
  brands,
  suppliers,
  locations: initialLocations,
  vehicles,
}: EditorProps) {
  const [locations, setLocations] = useState<Location[]>(initialLocations);
  useEffect(() => {
    setLocations(initialLocations);
  }, [initialLocations]);
  useEffect(() => {
    if (initialLocations.length === 0) {
      void api<{ data: Location[] }>('/locations')
        .then((result) =>
          setLocations(
            [...result.data].sort(
              (a, b) =>
                Number(b.type === 'warehouse') - Number(a.type === 'warehouse') ||
                a.code.localeCompare(b.code, 'en', { numeric: true }),
            ),
          ),
        )
        .catch(() => undefined);
    }
  }, [initialLocations.length]);
  const [basic, setBasic] = useState({
    name: product.name,
    categoryId: product.category?.id ?? '',
    description: product.description ?? '',
    partNumber: product.partNumber ?? '',
    status: product.status,
    priceDisplay: product.priceDisplay ?? 'inherit',
    seoTitle: product.seoTitle ?? '',
    seoDescription: product.seoDescription ?? '',
    seoKeywords: (product.seoKeywords ?? []).join('، '),
  });
  const [aparatId, setAparatId] = useState(product.aparatVideoId ?? '');
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [mediaPickerOpen, setMediaPickerOpen] = useState(false);
  const [compat, setCompat] = useState<Array<{ modelId: string; trimId: string }>>(
    (product.compatibilities ?? []).map((entry) => ({
      modelId: entry.model.id,
      trimId: entry.trim?.id ?? '',
    })),
  );
  const [pickModel, setPickModel] = useState('');
  const [pickTrim, setPickTrim] = useState('');
  const [item, setItem] = useState({
    brandId: '',
    supplierId: product.supplierId ?? product.supplier?.id ?? '',
    barcode: createEan13(String(Date.now()).slice(-9)),
    salePrice: '',
    purchasePrice: '',
    minStock: '',
    locationId: '',
    basketId: '',
    initialQuantity: '',
  });
  /** Inline edits for existing inventory items (price/minStock/shelf). */
  const [itemEdits, setItemEdits] = useState<
    Record<
      string,
      {
        salePrice: string;
        purchasePrice: string;
        minStock: string;
        supplierId: string;
        locationId: string;
        basketId: string;
      }
    >
  >({});
  const [busy, setBusy] = useState(false);
  /** Notices must render INSIDE the modal: the page-level message strip sits
   *  behind the backdrop and is invisible while the editor is open. */
  const [notice, setNotice] = useState('');
  const notify = (text: string) => {
    setNotice(text);
    onMessage(text);
  };

  const models = useMemo(
    () => vehicles.flatMap((make) => make.models.map((model) => ({ ...model, make: make.name }))),
    [vehicles],
  );
  const trims = useMemo(
    () =>
      vehicles.flatMap((make) => make.models).find((model) => model.id === pickModel)?.trims ?? [],
    [vehicles, pickModel],
  );
  // Placement tree in the editor: every location that is not a basket is a
  // shelf, and a basket may only be picked for the shelf it belongs to.
  const shelves = useMemo(
    () => locations.filter((location) => location.type !== 'basket'),
    [locations],
  );
  const baskets = useMemo(
    () => locations.filter((location) => location.type === 'basket'),
    [locations],
  );
  const basketsOf = (shelfId: string) =>
    baskets.filter((basket) => (basket.parentId ?? null) === (shelfId || null));

  // Saves report success so the header save button can close the editor
  // only when the change actually landed (failures keep it open + noticed).
  const patch = async (payload: Record<string, unknown>, success: string) => {
    setBusy(true);
    try {
      await api(`/products/${product.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
      notify(success);
      onRefresh();
      return true;
    } catch (error) {
      notify((error as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveBasic = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!basic.name.trim() || !basic.categoryId) {
      notify('نام محصول و دسته‌بندی الزامی است.');
      return false;
    }
    return patch(
      {
        name: basic.name,
        categoryId: basic.categoryId,
        description: basic.description || null,
        partNumber: basic.partNumber || null,
        status: basic.status,
        priceDisplay: basic.priceDisplay,
        seoTitle: basic.seoTitle || null,
        seoDescription: basic.seoDescription || null,
      },
      'مشخصات و سئو ذخیره شد',
    );
  };

  const reorderImages = async (imageIds: string[]) => {
    try {
      await api(`/media/products/${product.id}/reorder`, {
        method: 'PATCH',
        body: JSON.stringify({ imageIds }),
      });
      notify('ترتیب تصاویر ذخیره شد');
      onRefresh();
    } catch (error) {
      notify((error as Error).message);
    }
  };

  const upload = async () => {
    if (!mediaFile) {
      notify('ابتدا یک فایل انتخاب کنید');
      return false;
    }
    setBusy(true);
    try {
      const data = new FormData();
      data.append('file', mediaFile);
      await api(`/media/products/${product.id}/upload`, { method: 'POST', body: data });
      setMediaFile(null);
      notify('تصویر آپلود شد');
      onRefresh();
      return true;
    } catch (error) {
      notify((error as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveCompat = async () => {
    setBusy(true);
    try {
      await api(`/products/${product.id}/compat`, {
        method: 'PUT',
        body: JSON.stringify({
          vehicles: compat.map((entry) => ({
            modelId: entry.modelId,
            trimId: entry.trimId || null,
          })),
        }),
      });
      notify('سازگاری خودرو ذخیره شد');
      onRefresh();
      return true;
    } catch (error) {
      notify((error as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const createItem = async () => {
    if (!item.brandId) {
      notify('برند قلم را انتخاب کنید');
      return false;
    }
    setBusy(true);
    try {
      await api('/inventory/items', {
        method: 'POST',
        body: JSON.stringify({
          productId: product.id,
          brandId: item.brandId,
          supplierId: item.supplierId || undefined,
          barcode: item.barcode,
          salePrice: Number(item.salePrice) || 0,
          purchasePrice: Number(item.purchasePrice) || 0,
          minStock: item.minStock ? Number(item.minStock) : undefined,
          locationId: item.locationId || undefined,
          basketId: item.basketId || undefined,
          initialQuantity: item.initialQuantity ? Number(item.initialQuantity) : 0,
        }),
      });
      notify('قلم برند با بارکد ثبت شد');
      setItem({
        ...item,
        brandId: '',
        barcode: createEan13(String(Date.now()).slice(-9)),
        salePrice: '',
        purchasePrice: '',
        initialQuantity: '',
      });
      onRefresh();
      return true;
    } catch (error) {
      notify((error as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveItemEdit = async (itemId: string) => {
    const edit = itemEdits[itemId];
    if (!edit) return true;
    setBusy(true);
    try {
      await api(`/inventory/items/${itemId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          salePrice: Number(edit.salePrice) || 0,
          purchasePrice: Number(edit.purchasePrice) || 0,
          minStock: edit.minStock === '' ? null : Number(edit.minStock),
          supplierId: edit.supplierId || null,
          locationId: edit.locationId || null,
          basketId: edit.basketId || null,
        }),
      });
      setItemEdits((current) => {
        const next = { ...current };
        delete next[itemId];
        return next;
      });
      notify('قلم انبار ذخیره شد');
      onRefresh();
      return true;
    } catch (error) {
      notify((error as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const itemEditFor = (entry: NonNullable<ProductDetail['inventoryItems']>[number]) =>
    itemEdits[entry.id] ?? {
      salePrice: String(entry.salePrice),
      purchasePrice: String(entry.purchasePrice),
      minStock: entry.minStock == null ? '' : String(entry.minStock),
      supplierId: entry.supplierId ?? entry.supplier?.id ?? '',
      locationId: entry.location?.id ?? '',
      basketId: entry.basket?.id ?? '',
    };
  const setItemEdit = (
    entry: NonNullable<ProductDetail['inventoryItems']>[number],
    changes: Partial<{
      salePrice: string;
      purchasePrice: string;
      minStock: string;
      supplierId: string;
      locationId: string;
      basketId: string;
    }>,
  ) =>
    setItemEdits((current) => ({
      ...current,
      [entry.id]: { ...itemEditFor(entry), ...changes },
    }));

  // The header save: each tab maps to its own save action, so the button
  // never scrolls away while the operator switches tabs.
  const saveActiveTab = async (): Promise<boolean> => {
    if (tab === 'basic') return saveBasic();
    if (tab === 'images') return upload();
    if (tab === 'aparat')
      return patch(
        { aparatVideoId: aparatId || null },
        aparatId ? 'ویدیوی آپارات ذخیره شد' : 'ویدیوی آپارات حذف شد',
      );
    if (tab === 'vehicles') return saveCompat();
    return saveItemsTab();
  };
  /** Header save-and-close: the editor only closes when the active tab's
   *  save succeeded — a failure keeps it open with the error notice. */
  const saveAndClose = async () => {
    if (await saveActiveTab()) onClose();
  };
  /** The items-tab footer button saves everything on the tab: pending row
   *  edits first, then the new-item form when a brand was selected. */
  const saveItemsTab = async () => {
    const dirtyIds = Object.keys(itemEdits);
    let saved = true;
    for (const itemId of dirtyIds) saved = (await saveItemEdit(itemId)) && saved;
    if (item.brandId) saved = (await createItem()) && saved;
    if (!dirtyIds.length && !item.brandId) {
      notify('تغییری برای ذخیره نیست؛ برای افزودن قلم، برند را انتخاب کنید.');
      return false;
    }
    return saved;
  };
  const footerLabel: Record<Tab, string> = {
    basic: 'ذخیرهٔ پایه و سئو',
    images: 'بارگذاری تصویر انتخاب‌شده',
    aparat: 'ذخیرهٔ ویدیو',
    vehicles: 'ذخیرهٔ سازگاری',
    items: 'ذخیرهٔ تغییرات اقلام',
  };

  return (
    <div className="modal-backdrop pw-modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="editor"
        role="dialog"
        aria-modal="true"
        aria-label={`ویرایش ${product.name}`}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="editor-head">
          <h2>
            {product.name} <code dir="ltr">{product.code}</code>
          </h2>
          <div className="editor-head-actions">
            <PwButton
              variant="primary"
              size="sm"
              icon="check"
              className="editor-save"
              disabled={busy}
              title={footerLabel[tab]}
              onClick={() => void saveAndClose()}
            >
              {busy ? 'در حال ذخیره…' : 'ذخیره'}
            </PwButton>
            <PwIconButton icon="x" label="بستن" onClick={onClose} />
          </div>
        </div>
        {notice && (
          <div className="notice modal-notice" role="status">
            {notice}
            <button
              type="button"
              className="search-clear"
              aria-label="بستن پیام"
              onClick={() => setNotice('')}
            >
              <PwIcon name="x" size={14} />
            </button>
          </div>
        )}
        <div className="tabs" role="tablist">
          {tabs.map((entry) => (
            <button
              key={entry.id}
              role="tab"
              aria-selected={tab === entry.id}
              className={tab === entry.id ? 'tab active' : 'tab'}
              onClick={() => setTab(entry.id)}
            >
              {entry.label}
            </button>
          ))}
        </div>

        <div className="editor-body">
          {product.partial && (
            <div className="notice">در حال دریافت کامل اطلاعات محصول…</div>
          )}
          {tab === 'basic' && (
            <form
              className="product-form"
              onSubmit={(event) => {
                event.preventDefault();
                void saveAndClose();
              }}
            >
              <label>
                نام
                <input
                  required
                  value={basic.name}
                  onChange={(event) => setBasic({ ...basic, name: event.target.value })}
                />
              </label>
              <label>
                دسته‌بندی
                <select
                  required
                  value={basic.categoryId}
                  onChange={(event) => setBasic({ ...basic, categoryId: event.target.value })}
                >
                  <option value="">انتخاب</option>
                  {categories.map((category) => (
                    <option value={category.id} key={category.id}>
                      {category.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                شماره فنی
                <input
                  dir="ltr"
                  value={basic.partNumber}
                  onChange={(event) => setBasic({ ...basic, partNumber: event.target.value })}
                />
              </label>
              <label>
                وضعیت
                <select
                  value={basic.status}
                  onChange={(event) => setBasic({ ...basic, status: event.target.value })}
                >
                  <option value="active">فعال</option>
                  <option value="hidden">مخفی</option>
                </select>
              </label>
              <label>
                نمایش قیمت در سایت
                <select
                  value={basic.priceDisplay}
                  onChange={(event) => setBasic({ ...basic, priceDisplay: event.target.value })}
                >
                  <option value="inherit">مطابق تنظیم سایت</option>
                  <option value="show">همیشه نمایش بده</option>
                  <option value="hide">همیشه پنهان (استعلام)</option>
                </select>
              </label>
              <label>
                توضیحات
                <textarea
                  rows={4}
                  value={basic.description}
                  onChange={(event) => setBasic({ ...basic, description: event.target.value })}
                  placeholder="توضیحات محصول را وارد کنید"
                />
              </label>
              <label>
                عنوان سئو
                <input
                  value={basic.seoTitle}
                  onChange={(event) => setBasic({ ...basic, seoTitle: event.target.value })}
                  placeholder="خالی = تولید خودکار"
                />
              </label>
              <label>
                توضیح سئو
                <input
                  value={basic.seoDescription}
                  onChange={(event) => setBasic({ ...basic, seoDescription: event.target.value })}
                  placeholder="خالی = تولید خودکار"
                />
              </label>
              <label>
                کلیدواژه‌ها
                <input
                  value={basic.seoKeywords}
                  readOnly
                  title="کلیدواژه‌ها خودکار از نام محصول و خودروهای سازگار ساخته می‌شوند"
                  placeholder="پس از ذخیره خودکار تولید می‌شود"
                />
                <small className="field-hint">
                  تک‌واژه‌ها و ترکیب‌های دوکلمه‌ای، سه‌کلمه‌ای و بیشتر به‌صورت خودکار ساخته می‌شوند.
                </small>
              </label>
              {(() => {
                const liveSeo = calculateProductSeoScore({
                  name: basic.name || product.name,
                  code: product.code,
                  partNumber: product.partNumber,
                  description: basic.description,
                  seoTitle: basic.seoTitle,
                  seoDescription: basic.seoDescription,
                  seoKeywords: basic.seoKeywords.split('،').map((k) => k.trim()).filter(Boolean),
                  images: product.images,
                  compatibilities: product.compatibilities,
                  inventoryItems: product.inventoryItems,
                });
                return (
                  <div className="span-2" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '10px 12px', borderRadius: 10, background: 'var(--surface-2, #f8fafc)', border: '1px solid var(--border, #e2e8f0)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <PwBadge tone={liveSeo.score >= 75 ? 'ok' : liveSeo.score >= 45 ? 'warn' : 'danger'}>
                        امتیاز سئو: {formatPersianNumber(liveSeo.score)} از ۱۰۰ ({liveSeo.grade})
                      </PwBadge>
                      <small className="muted">
                        {liveSeo.missing.slice(0, 2).join(' · ') || 'ساختار سئوی این محصول کامل است.'}
                      </small>
                    </div>
                    <PwButton
                      variant="secondary"
                      size="sm"
                      icon="sparkles"
                      onClick={async () => {
                        try {
                          const res = await api<{ data: { seoTitle: string; seoDescription: string; description: string; seoKeywords: string[]; source: string } }>(`/ai-copilot/seo/generate/${product.id}`, {
                            method: 'POST',
                            body: JSON.stringify({ useAi: true, apply: false }),
                          });
                          setBasic((cur) => ({
                            ...cur,
                            description: res.data.description || cur.description,
                            seoTitle: res.data.seoTitle || cur.seoTitle,
                            seoDescription: res.data.seoDescription || cur.seoDescription,
                            seoKeywords: res.data.seoKeywords.join('، '),
                          }));
                          notify(`متا و توضیحات هوشمند (${res.data.source === 'ai' ? 'هوش مصنوعی' : 'موتور هوشمند'}) آماده شد؛ پس از بررسی ذخیره کنید.`);
                        } catch (err) {
                          notify((err as Error).message);
                        }
                      }}
                    >
                      تولید هوشمند سئو (یک‌کلیک)
                    </PwButton>
                  </div>
                );
              })()}
            </form>
          )}

          {tab === 'images' && (
            <div>
              <p className="media-reorder-hint">
                برای تغییر ترتیب، تصویر را بگیرید و روی تصویر مقصد رها کنید. تصویر اصلی در سایت و
                پیش‌نمایش لینک نمایش داده می‌شود.
              </p>
              <div className="image-grid">
                {(product.images ?? []).map((image) => (
                  <div
                    className="image-item"
                    key={image.id}
                    draggable
                    onDragStart={(event) => event.dataTransfer.setData('text/plain', image.id)}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => {
                      event.preventDefault();
                      const draggedId = event.dataTransfer.getData('text/plain');
                      const current = [...(product.images ?? [])];
                      const from = current.findIndex((entry) => entry.id === draggedId);
                      const to = current.findIndex((entry) => entry.id === image.id);
                      if (from < 0 || to < 0 || from === to) return;
                      const [moved] = current.splice(from, 1);
                      current.splice(to, 0, moved);
                      void reorderImages(current.map((entry) => entry.id));
                    }}
                  >
                    <MediaImage src={image.path} alt={image.alt ?? product.name} />
                    <small>{image.isPrimary ? 'تصویر اصلی' : (image.alt ?? 'بدون Alt')}</small>
                    <button
                      onClick={() =>
                        void api(`/media/products/${product.id}/${image.id}/primary`, {
                          method: 'PATCH',
                        }).then(() => {
                          notify('تصویر اصلی تغییر کرد');
                          onRefresh();
                        })
                      }
                    >
                      اصلی
                    </button>
                    <button
                      className="danger"
                      onClick={() =>
                        void api(`/media/products/${product.id}/${image.id}`, {
                          method: 'DELETE',
                        }).then(() => {
                          notify('تصویر حذف شد');
                          onRefresh();
                        })
                      }
                    >
                      حذف
                    </button>
                  </div>
                ))}
                {!(product.images ?? []).length && (
                  <p className="muted">هنوز تصویری بارگذاری نشده است.</p>
                )}
              </div>
              <div className="editor-actions">
                <input
                  type="file"
                  accept="image/*"
                  onChange={(event) => setMediaFile(event.target.files?.[0] ?? null)}
                />
                <input
                  dir="ltr"
                  value={mediaUrl}
                  onChange={(event) => setMediaUrl(event.target.value)}
                  placeholder="https://…"
                />
                <button
                  disabled={busy}
                  onClick={async () => {
                    if (!mediaUrl) return notify('نشانی تصویر را وارد کنید');
                    try {
                      await api(`/media/products/${product.id}/url`, {
                        method: 'POST',
                        body: JSON.stringify({ url: mediaUrl, alt: product.name }),
                      });
                      setMediaUrl('');
                      notify('تصویر از نشانی افزوده شد');
                      onRefresh();
                    } catch (error) {
                      notify((error as Error).message);
                    }
                  }}
                >
                  افزودن از نشانی
                </button>
                <button
                  type="button"
                  className="outline"
                  disabled={busy}
                  onClick={() => setMediaPickerOpen(true)}
                >
                  انتخاب از رسانه‌های موجود
                </button>
              </div>
              <p className="muted">
                تصاویر با همان نشانی در سایت و فاکتور استفاده می‌شوند؛ Alt خالی برای دسترسی‌پذیری و
                سئو توصیه نمی‌شود.
              </p>
              <MediaPicker
                open={mediaPickerOpen}
                title={`انتخاب تصویر برای ${product.name}`}
                onClose={() => setMediaPickerOpen(false)}
                onSelect={async (item: PickerItem) => {
                  if (item.kind === 'site') return notify('رسانه‌های سایت به محصول متصل نمی‌شوند.');
                  try {
                    await api(`/media/products/${product.id}/select`, {
                      method: 'POST',
                      body: JSON.stringify({ imageId: item.id, alt: item.alt ?? product.name }),
                    });
                    notify('تصویر از کتابخانه افزوده شد');
                    onRefresh();
                  } catch (error) {
                    notify((error as Error).message);
                  }
                }}
              />
            </div>
          )}

          {tab === 'aparat' && (
            <div className="form-grid">
              <label>
                شناسهٔ ویدیوی آپارات
                <input
                  dir="ltr"
                  value={aparatId}
                  onChange={(event) => setAparatId(event.target.value)}
                  placeholder="مثلاً a1b2c3d4"
                />
              </label>
              {aparatId && (
                <iframe
                  title="پیش‌نمایش ویدیو"
                  className="aparat-frame"
                  src={aparatEmbed(aparatId)}
                  allowFullScreen
                />
              )}
              <p className="muted">
                فقط شناسهٔ ویدیو ذخیره می‌شود؛ پخش در سایت عمومی با iframe همان شناسه انجام می‌شود و
                فایلی آپلود نمی‌گردد.
              </p>
            </div>
          )}

          {tab === 'vehicles' && (
            <div>
              <div className="invoice-product-picker">
                <select
                  aria-label="مدل خودرو"
                  value={pickModel}
                  onChange={(event) => {
                    setPickModel(event.target.value);
                    setPickTrim('');
                  }}
                >
                  <option value="">انتخاب مدل</option>
                  {models.map((model) => (
                    <option value={model.id} key={model.id}>
                      {model.make} — {model.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="تیپ خودرو"
                  value={pickTrim}
                  onChange={(event) => setPickTrim(event.target.value)}
                >
                  <option value="">همهٔ تیپ‌ها</option>
                  {trims.map((trim) => (
                    <option value={trim.id} key={trim.id}>
                      {trim.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!pickModel}
                  onClick={() =>
                    setCompat((current) =>
                      current.some(
                        (entry) => entry.modelId === pickModel && entry.trimId === pickTrim,
                      )
                        ? current
                        : [...current, { modelId: pickModel, trimId: pickTrim }],
                    )
                  }
                >
                  افزودن
                </button>
              </div>
              <div className="invoice-lines">
                {compat.length ? (
                  compat.map((entry, index) => (
                    <div className="invoice-line" key={`${entry.modelId}-${entry.trimId}-${index}`}>
                      <span>
                        <b>
                          {models.find((model) => model.id === entry.modelId)?.make}{' '}
                          {models.find((model) => model.id === entry.modelId)?.name}
                        </b>
                        <small>
                          {vehicles
                            .flatMap((make) => make.models)
                            .find((model) => model.id === entry.modelId)
                            ?.trims.find((trim) => trim.id === entry.trimId)?.name ?? 'همهٔ تیپ‌ها'}
                        </small>
                      </span>
                      <button
                        type="button"
                        aria-label="حذف سازگاری"
                        onClick={() =>
                          setCompat((current) => current.filter((_, i) => i !== index))
                        }
                      >
                        ×
                      </button>
                    </div>
                  ))
                ) : (
                  <p className="muted">
                    هیچ خودرویی ثبت نشده؛ این محصول در فیلتر خودروهای سایت نمایش داده نمی‌شود.
                  </p>
                )}
              </div>
            </div>
          )}

          {tab === 'items' && (
            <div>
              <h3 className="list-subhead">قلم‌های ثبت‌شدهٔ این محصول</h3>
              <div className="item-edit-list">
                {(product.inventoryItems ?? []).map((entry) => {
                  const edit = itemEditFor(entry);
                  const dirty = Boolean(itemEdits[entry.id]);
                  return (
                    <div className="item-edit-row" key={entry.id}>
                      <div className="ier-head">
                        <b>{entry.brand?.name ?? 'بدون برند'}</b>
                        <code dir="ltr">{entry.barcode}</code>
                        <StockStepper
                          itemId={entry.id}
                          quantity={entry.quantity}
                          onMessage={notify}
                          onSaved={onRefresh}
                        />
                      </div>
                      <div className="ier-fields">
                        <label>
                          قیمت فروش
                          <FaNumberInput
                            value={edit.salePrice}
                            onChange={(plain) => setItemEdit(entry, { salePrice: plain })}
                          />
                          {entry.priceUpdatedAt && (
                            <small className="ier-price-date">
                              قیمت فعلی از {formatJalaliDate(entry.priceUpdatedAt)}
                            </small>
                          )}
                        </label>
                        <label>
                          قیمت خرید
                          <FaNumberInput
                            value={edit.purchasePrice}
                            onChange={(plain) => setItemEdit(entry, { purchasePrice: plain })}
                          />
                        </label>
                        <label>
                          آستانهٔ هشدار
                          <FaNumberInput
                            group={false}
                            value={edit.minStock}
                            onChange={(plain) => setItemEdit(entry, { minStock: plain })}
                          />
                        </label>
                        <label>
                          تأمین‌کننده
                          <select
                            value={edit.supplierId}
                            onChange={(event) =>
                              setItemEdit(entry, { supplierId: event.target.value })
                            }
                          >
                            <option value="">بدون تأمین‌کننده</option>
                            {suppliers.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          قفسه
                          <select
                            value={edit.locationId}
                            onChange={(event) =>
                              setItemEdit(entry, {
                                locationId: event.target.value,
                                basketId: '',
                              })
                            }
                          >
                            <option value="">بدون قفسه</option>
                            {shelves.length ? (
                              shelves.map((location) => (
                                <option value={location.id} key={location.id}>
                                  {locationLabel(location)}
                                </option>
                              ))
                            ) : (
                              <option disabled>در حال بارگذاری قفسه‌ها...</option>
                            )}
                          </select>
                          {!shelves.length && (
                            <small className="muted">
                              قفسه‌ای یافت نشد — از تب انبار → قفسه‌ها و سبدها، قفسه بسازید
                            </small>
                          )}
                        </label>
                        <label>
                          سبد (اختیاری)
                          <select
                            value={edit.basketId}
                            disabled={!edit.locationId}
                            onChange={(event) =>
                              setItemEdit(entry, { basketId: event.target.value })
                            }
                          >
                            <option value="">بدون سبد (روی قفسه)</option>
                            {basketsOf(edit.locationId).map((basket) => (
                              <option value={basket.id} key={basket.id}>
                                {basketLabel(basket)}
                              </option>
                            ))}
                          </select>
                          {edit.locationId && basketsOf(edit.locationId).length === 0 && (
                            <small className="muted">
                              این قفسه سبدی ندارد — از تب انبار → قفسه‌ها و سبدها اضافه کنید
                            </small>
                          )}
                        </label>
                        <button
                          className={dirty ? 'button-primary' : 'outline'}
                          disabled={busy}
                          onClick={() => void saveItemEdit(entry.id)}
                        >
                          {dirty ? 'ذخیره' : 'بدون تغییر'}
                        </button>
                      </div>
                    </div>
                  );
                })}
                {!(product.inventoryItems ?? []).length && (
                  <p className="muted">هنوز قلمی برای این محصول ثبت نشده است.</p>
                )}
              </div>

              <h3 className="list-subhead">افزودن قلم جدید (برند/بارکد)</h3>
              <div className="form-grid">
                <label>
                  برند
                  <select
                    value={item.brandId}
                    onChange={(event) => setItem({ ...item, brandId: event.target.value })}
                  >
                    <option value="">انتخاب برند</option>
                    {brands.map((brand) => (
                      <option value={brand.id} key={brand.id}>
                        {brand.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  تأمین‌کننده
                  <select
                    value={item.supplierId}
                    onChange={(event) => setItem({ ...item, supplierId: event.target.value })}
                  >
                    <option value="">انتخاب تأمین‌کننده (اختیاری)</option>
                    {suppliers.map((s) => (
                      <option value={s.id} key={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  بارکد EAN-13
                  <input
                    dir="ltr"
                    value={item.barcode}
                    onChange={(event) => setItem({ ...item, barcode: event.target.value })}
                  />
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setItem({
                      ...item,
                      barcode: createEan13(
                        `${Date.now()}${Math.floor(Math.random() * 1000)}`.slice(-9),
                      ),
                    })
                  }
                >
                  تولید بارکد
                </button>
                <label>
                  قیمت فروش (ریال)
                  <FaNumberInput
                    value={item.salePrice}
                    onChange={(plain) => setItem({ ...item, salePrice: plain })}
                  />
                </label>
                <label>
                  قیمت خرید (ریال)
                  <FaNumberInput
                    value={item.purchasePrice}
                    onChange={(plain) => setItem({ ...item, purchasePrice: plain })}
                  />
                </label>
                <label>
                  آستانهٔ هشدار
                  <FaNumberInput
                    group={false}
                    value={item.minStock}
                    onChange={(plain) => setItem({ ...item, minStock: plain })}
                  />
                </label>
                <label>
                  قفسه
                  <select
                    value={item.locationId}
                    onChange={(event) =>
                      setItem({ ...item, locationId: event.target.value, basketId: '' })
                    }
                  >
                    <option value="">بدون قفسه</option>
                    {shelves.length ? (
                      shelves.map((location) => (
                        <option value={location.id} key={location.id}>
                          {locationLabel(location)}
                        </option>
                      ))
                    ) : (
                      <option disabled>در حال بارگذاری قفسه‌ها...</option>
                    )}
                  </select>
                  {!shelves.length && (
                    <small className="muted">
                      قفسه‌ای یافت نشد — از تب انبار → قفسه‌ها و سبدها، قفسه بسازید
                    </small>
                  )}
                </label>
                <label>
                  سبد (اختیاری)
                  <select
                    value={item.basketId}
                    disabled={!item.locationId}
                    onChange={(event) => setItem({ ...item, basketId: event.target.value })}
                  >
                    <option value="">بدون سبد (روی قفسه)</option>
                    {basketsOf(item.locationId).map((basket) => (
                      <option value={basket.id} key={basket.id}>
                        {basketLabel(basket)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  موجودی اولیه
                  <FaNumberInput
                    group={false}
                    value={item.initialQuantity}
                    onChange={(plain) => setItem({ ...item, initialQuantity: plain })}
                  />
                </label>
              </div>
              <p className="muted">
                قیمت خرید هرگز در سایت عمومی یا فاکتور مشتری نمایش داده نمی‌شود.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
