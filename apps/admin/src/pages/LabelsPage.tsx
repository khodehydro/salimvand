import { useEffect, useMemo, useRef, useState } from 'react';
import '../products-workspace.css';
import '../labels-workspace.css';
import { productMatchesSearch, tokenizeSearchQuery } from '@salimvand/shared';
import { api } from '../lib/api';
import { paramsFromHash } from '../lib/admin-route';
import { FaNumberInput } from '../components/FaNumberInput';
import {
  PwBadge,
  PwButton,
  PwIcon,
  PwIconButton,
  PwKpiCard,
  PwModalBackdrop,
  PwSwitch,
  type PwIconName,
} from '../components/products-ui';
import {
  LABEL_CSS,
  STORE_SITE,
  a4CapacityForSize,
  barcodeTypes,
  buildSheetHTML,
  ean13FromSku,
  formatBarcodeDigits,
  isBarcodeValid,
  labelSizeMeta,
  labelSizes,
  labelStyles,
  persianDigits,
  renderLabelHTML,
  renderShelfLabelHTML,
  type BarcodeType,
  type LabelOptions,
  type LabelSize,
  type LabelStyle,
  type ShelfLabelOptions,
} from '../lib/labels';

type LabelItem = {
  id: string;
  productId: string;
  barcode: string;
  name: string;
  sku: string;
  brand: string;
  category: string;
  vehicles: string;
  quantity: number;
};

/** Token search in any word order — the server already tokenizes the
 * labelItems query; this client filter mirrors it instead of undoing
 * shuffled-word matches with a phrase `includes`. */
const labelItemMatches = (item: LabelItem, tokens: string[]) =>
  productMatchesSearch(tokens, {
    name: item.name,
    code: item.sku,
    categoryName: item.category,
    brandNames: [item.brand],
    barcodes: [item.barcode],
    vehicleNames: [item.vehicles],
  });

/** mm → CSS reference pixels (1mm = 96/25.4px) for the zoom preview box sizing. */
const MM_PX = 96 / 25.4;

const ZOOMS = [1, 2, 3] as const;
const QUICK_COUNTS = [1, 6, 12, 18, 24] as const;

const STYLE_HINTS: Record<LabelStyle, string> = {
  brand: 'رنگی با سربرگ سرمه‌ای و نشان برند فروشگاه',
  mono: 'سیاه و سفید — مناسب چاپگرهای لیبل‌زن حرارتی',
  navy: 'زمینه سرمه‌ای یکپارچه با کادر سفید برای بارکد',
};

/** Three tabs on the labels page: barcoded product labels, shelf labels and
 * basket labels — the two placement tabs print from the locations tree
 * created in «محصولات و انبار»; each basket gets exactly one label, like shelves. */
const labelTabs: ReadonlyArray<{
  id: 'products' | 'shelves' | 'baskets';
  label: string;
  hint: string;
  icon: PwIconName;
}> = [
  {
    id: 'products',
    label: 'برچسب محصولات',
    hint: 'بارکد قابل اسکن برای کالاهای انبار',
    icon: 'barcode',
  },
  {
    id: 'shelves',
    label: 'برچسب قفسه‌ها',
    hint: 'نام و کد هر قفسه از درخت انبار',
    icon: 'warehouse',
  },
  {
    id: 'baskets',
    label: 'برچسب سبدها',
    hint: 'یک برچسب برای هر سبد در انبار',
    icon: 'basket',
  },
];
type LabelTab = (typeof labelTabs)[number]['id'];

/** Raw location node from GET /locations — a three-level tree (warehouses
 * hold shelves, shelves hold baskets); legacy flat locations appear as
 * shelves without a warehouse. */
type LocationNode = {
  id: string;
  name: string;
  code: string;
  type: string;
  parentId?: string | null;
  parent?: { id: string; name: string } | null;
  children?: LocationNode[];
  _count?: { items: number; basketItems?: number };
};

/** A labelable location: a قفسه (flattened with its owning warehouse) or a
 * سبد (flattened with its owning shelf). */
type ShelfRow = { id: string; name: string; code: string; warehouse: string; items: number };

export function LabelsPage() {
  const [tab, setTab] = useState<LabelTab>('products');
  const [items, setItems] = useState<LabelItem[]>([]);
  const [message, setMessage] = useState('');
  const [messageTone, setMessageTone] = useState<'danger' | 'warn' | 'ok'>('danger');
  const [loading, setLoading] = useState(true);

  /** Site identity from settings: logo + store name go on every label. */
  const [logoUrl, setLogoUrl] = useState('');
  const [storeName, setStoreName] = useState('');
  const [labelHeader, setLabelHeader] = useState(
    () => localStorage.getItem('salimvand.labelHeader') || 'فروشگاه سلیم وند',
  );
  const [labelFooter, setLabelFooter] = useState(
    () => localStorage.getItem('salimvand.labelFooter') || 'اصالت کالا',
  );

  // Product label state
  const [filter, setFilter] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [code, setCode] = useState('');
  const [category, setCategory] = useState('');
  const [cars, setCars] = useState('');
  const [size, setSize] = useState<LabelSize>('40x60');
  const [style, setStyle] = useState<LabelStyle>('brand');
  const [barcodeType, setBarcodeType] = useState<BarcodeType>('ean13');
  const [zoom, setZoom] = useState<number>(2);
  const [showSku, setShowSku] = useState(true);
  const [showMeta, setShowMeta] = useState(false);
  const [showFoot, setShowFoot] = useState(true);
  const [count, setCount] = useState('18');

  // Shelf & basket label state
  const [shelves, setShelves] = useState<ShelfRow[]>([]);
  const [baskets, setBaskets] = useState<ShelfRow[]>([]);
  const [shelfFilter, setShelfFilter] = useState('');
  const [selectedShelfId, setSelectedShelfId] = useState('');
  const [shelfName, setShelfName] = useState('');
  const [shelfWarehouse, setShelfWarehouse] = useState('');
  const [shelfSize, setShelfSize] = useState<LabelSize>('50x30');
  const [shelfStyle, setShelfStyle] = useState<LabelStyle>('brand');
  /** Batch selection for «یک برچسب برای هر قفسه/سبد» — starts with every row. */
  const [picked, setPicked] = useState<Set<string>>(new Set());

  // Modals
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [sheetPreviewOpen, setSheetPreviewOpen] = useState(false);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  // Keeps the hashchange listener fresh without re-subscribing per keystroke.
  const itemsRef = useRef<LabelItem[]>([]);
  const typeRef = useRef<BarcodeType>('ean13');
  itemsRef.current = items;
  typeRef.current = barcodeType;

  const showError = (text: string, tone: 'danger' | 'warn' | 'ok' = 'danger') => {
    setMessage(text);
    setMessageTone(tone);
  };

  /** Fills every editable field from an inventory row — the one-click start. */
  const loadItem = (item: LabelItem, type: BarcodeType) => {
    setSelectedId(item.id);
    setName(item.name);
    setSku(item.sku);
    setCategory(item.category);
    setCars(item.vehicles);
    // EAN-13 prefers the real, scannable barcode of the inventory item;
    // Code 128 encodes the internal product code exactly.
    setCode(type === 'ean13' ? item.barcode || ean13FromSku(item.sku) : item.sku);
  };

  /** Fills the shelf/basket label fields from a location row. */
  const loadShelf = (row: ShelfRow) => {
    setSelectedShelfId(row.id);
    setShelfName(row.name);
    setShelfWarehouse(row.warehouse);
  };

  useEffect(() => {
    let active = true;
    setLoading(true);

    // Site logo and store name (from تنظیمات) replace the «س» mark and the
    // hard-coded store name on the label header.
    void api<{ data: Record<string, { name?: string; logoUrl?: string }> }>('/settings')
      .then((result) => {
        if (!active) return;
        const profile = result.data['store.profile'];
        if (profile?.logoUrl) setLogoUrl(profile.logoUrl);
        if (profile?.name) setStoreName(profile.name);
      })
      .catch(() => undefined);

    void api<{ data: LabelItem[] }>('/inventory/labels')
      .then((result) => {
        if (!active) return;
        setItems(result.data);
        // Deep links: #/labels?item=<inventoryItemId> from the inventory
        // rows, or #/labels?product=<productId> from the products list.
        const params = paramsFromHash(window.location.hash);
        const initial =
          result.data.find((item) => item.id === params.item) ??
          result.data.find((item) => item.productId === params.product) ??
          result.data[0];
        if (initial) loadItem(initial, 'ean13');
      })
      .catch((error: Error) => {
        if (active) showError(error.message, 'danger');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    // Shelf labels read the same locations tree as «محصولات و انبار»: warehouses
    // group their shelves; every non-warehouse location becomes a labelable
    // shelf row carrying its warehouse name for the label chip.
    void api<{ data: LocationNode[] }>('/locations')
      .then((result) => {
        if (!active) return;
        const shelfRows: ShelfRow[] = [];
        const basketRows: ShelfRow[] = [];
        // The API returns every location BOTH nested (warehouse → shelf →
        // basket) and flat at the top level — deduplicate so batch print
        // never produces duplicate labels.
        const seen = new Set<string>();
        const walk = (
          nodes: LocationNode[],
          warehouse: string,
          shelf: string,
          nested: boolean,
        ) => {
          for (const node of nodes) {
            if (seen.has(node.id)) continue;
            seen.add(node.id);
            if (node.type === 'warehouse') {
              walk(node.children ?? [], node.name, shelf, true);
              continue;
            }
            if (node.type === 'basket') {
              basketRows.push({
                id: node.id,
                name: node.name,
                code: node.code,
                warehouse: shelf ? `قفسه ${shelf}` : '',
                items: node._count?.basketItems ?? 0,
              });
              continue;
            }
            shelfRows.push({
              id: node.id,
              name: node.name,
              code: node.code,
              warehouse,
              items: node._count?.items ?? 0,
            });
            walk(node.children ?? [], warehouse, node.name, true);
          }
        };
        walk(result.data, '', '', false);
        // Real warehouses first, legacy warehouse-less shelves last; numeric
        // sort keeps codes in natural order (۱.۱ … ۲.۷ … ۱۰.۱ … ۲۰.۷).
        const byPlacement = (a: ShelfRow, b: ShelfRow) =>
          Number(Boolean(b.warehouse)) - Number(Boolean(a.warehouse)) ||
          a.warehouse.localeCompare(b.warehouse, 'fa') ||
          a.code.localeCompare(b.code, 'en', { numeric: true });
        shelfRows.sort(byPlacement);
        basketRows.sort(byPlacement);
        setShelves(shelfRows);
        setBaskets(basketRows);
        setPicked(new Set(shelfRows.map((row) => row.id)));
        if (shelfRows[0]) loadShelf(shelfRows[0]);
      })
      .catch(() => undefined);

    const onHash = () => {
      const params = paramsFromHash(window.location.hash);
      const found =
        itemsRef.current.find((item) => item.id === params.item) ??
        itemsRef.current.find((item) => item.productId === params.product);
      if (found) loadItem(found, typeRef.current);
    };
    window.addEventListener('hashchange', onHash);
    return () => {
      active = false;
      window.removeEventListener('hashchange', onHash);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Which level of the placement tree the active tab prints. */
  const placementKind: 'shelf' | 'basket' = tab === 'baskets' ? 'basket' : 'shelf';
  const placementTab = tab !== 'products';

  /** Moving between the shelf and basket tabs follows the chosen level. */
  useEffect(() => {
    if (!placementTab) return;
    const rows = placementKind === 'basket' ? baskets : shelves;
    setPicked(new Set(rows.map((row) => row.id)));
    setShelfFilter('');
    if (rows[0]) loadShelf(rows[0]);
    else {
      setSelectedShelfId('');
      setShelfName('');
      setShelfWarehouse('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, shelves, baskets]);

  const filtered = useMemo(() => {
    const tokens = tokenizeSearchQuery(filter);
    if (!tokens.length) return items;
    return items.filter((item) => labelItemMatches(item, tokens));
  }, [items, filter]);

  const pickerFiltered = useMemo(() => {
    const tokens = tokenizeSearchQuery(pickerQuery);
    if (!tokens.length) return items;
    return items.filter((item) => labelItemMatches(item, tokens));
  }, [items, pickerQuery]);

  const options: LabelOptions = useMemo(
    () => ({
      name,
      sku,
      code,
      category,
      cars,
      size,
      style,
      type: barcodeType,
      showSku,
      showMeta,
      showFoot,
      storeName: labelHeader || storeName || undefined,
      footerText: labelFooter || undefined,
      logoUrl: logoUrl || undefined,
    }),
    [
      name,
      sku,
      code,
      category,
      cars,
      size,
      style,
      barcodeType,
      showSku,
      showMeta,
      showFoot,
      labelHeader,
      storeName,
      labelFooter,
      logoUrl,
    ],
  );

  const currentHTML = useMemo(() => renderLabelHTML(options), [options]);
  const selected = items.find((item) => item.id === selectedId);
  const barcodeValid = isBarcodeValid(code, barcodeType, sku);
  const barcodeFormatted = formatBarcodeDigits(code, barcodeType, sku);

  const printCount = Math.max(1, Math.min(200, Number(count) || 1));
  const capacity = a4CapacityForSize(size);
  const a4Pages = Math.max(1, Math.ceil(printCount / capacity.perPage));

  const triggerPrintHTML = (html: string) => {
    const frame = iframeRef.current;
    if (!frame) return;
    frame.srcdoc = html;
  };

  const printSheet = () => {
    const sheet = buildSheetHTML(Array.from({ length: printCount }, () => currentHTML));
    triggerPrintHTML(sheet);
  };

  /* ——— تب‌های برچسب قفسه‌ها و سبدها ——— */
  const placementRows = placementKind === 'basket' ? baskets : shelves;
  const filteredShelves = useMemo(() => {
    const query = shelfFilter.trim().toLocaleLowerCase('fa');
    if (!query) return placementRows;
    return placementRows.filter(
      (row) =>
        row.name.toLocaleLowerCase('fa').includes(query) ||
        row.code.toLocaleLowerCase('en').includes(query) ||
        row.warehouse.toLocaleLowerCase('fa').includes(query),
    );
  }, [placementRows, shelfFilter]);

  /** Grouped by warehouse (shelves) or by shelf (baskets). */
  const shelfGroups = useMemo(() => {
    const map = new Map<string, ShelfRow[]>();
    for (const row of filteredShelves) {
      const key =
        row.warehouse || (placementKind === 'basket' ? 'سبدهای بدون قفسه' : 'قفسه‌های بدون انبار');
      const list = map.get(key);
      if (list) list.push(row);
      else map.set(key, [row]);
    }
    return [...map.entries()];
  }, [filteredShelves, placementKind]);

  const selectedShelf = placementRows.find((row) => row.id === selectedShelfId);
  const shelfOptions: ShelfLabelOptions = useMemo(
    () => ({
      name: shelfName,
      warehouse: shelfWarehouse,
      size: shelfSize,
      style: shelfStyle,
      storeName: labelHeader || storeName || undefined,
      logoUrl: logoUrl || undefined,
    }),
    [shelfName, shelfWarehouse, shelfSize, shelfStyle, labelHeader, storeName, logoUrl],
  );
  const currentShelfHTML = useMemo(() => renderShelfLabelHTML(shelfOptions), [shelfOptions]);

  const pickedShelves = useMemo(
    () => placementRows.filter((row) => picked.has(row.id)),
    [placementRows, picked],
  );

  const buildShelfBatchHTMLList = () =>
    pickedShelves.map((row) =>
      renderShelfLabelHTML({
        ...shelfOptions,
        name: row.name,
        warehouse: row.warehouse,
      }),
    );

  const printShelfBatch = () => {
    if (!pickedShelves.length) return;
    triggerPrintHTML(buildSheetHTML(buildShelfBatchHTMLList()));
  };

  const printSingleShelf = () => {
    if (!shelfName.trim()) return;
    triggerPrintHTML(buildSheetHTML([currentShelfHTML]));
  };

  const togglePicked = (id: string) =>
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const updateHeader = (value: string) => {
    setLabelHeader(value);
    localStorage.setItem('salimvand.labelHeader', value);
  };

  const updateFooter = (value: string) => {
    setLabelFooter(value);
    localStorage.setItem('salimvand.labelFooter', value);
  };

  const resetHeaderFooter = () => {
    updateHeader(storeName || 'فروشگاه سلیم وند');
    updateFooter('اصالت کالا');
  };

  const sizeHint = labelSizes.find((entry) => entry.id === size)?.hint ?? '';
  const sizeMeta = labelSizeMeta[size];
  const styleLabel = labelStyles.find((entry) => entry.id === style)?.label ?? style;
  const shelfSizeMeta = labelSizeMeta[shelfSize];
  const shelfStyleLabel = labelStyles.find((entry) => entry.id === shelfStyle)?.label ?? shelfStyle;

  const activeSheetCount = placementTab ? Math.max(1, pickedShelves.length) : printCount;
  const activeSheetSize = placementTab ? shelfSize : size;
  const activeSheetCap = a4CapacityForSize(activeSheetSize);
  const activeSheetPages = Math.max(1, Math.ceil(activeSheetCount / activeSheetCap.perPage));

  const previewSheetLabels = useMemo(() => {
    if (placementTab) {
      return pickedShelves.length ? buildShelfBatchHTMLList() : [currentShelfHTML];
    }
    return Array.from({ length: Math.min(printCount, activeSheetCap.perPage) }, () => currentHTML);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    placementTab,
    pickedShelves,
    currentShelfHTML,
    printCount,
    activeSheetCap.perPage,
    currentHTML,
    shelfOptions,
  ]);

  return (
    <section className="labels-page labels-workspace">
      {/* استایل تک‌منبع برچسب‌ها و iframe مخفی برای چاپ دقیق A4 */}
      <style>{LABEL_CSS}</style>
      <iframe
        ref={iframeRef}
        title="برگهٔ چاپ برچسب"
        className="lbl-print-frame"
        aria-hidden="true"
        tabIndex={-1}
      />

      {/* 1) Unified Workspace Header — identical visual language to «محصولات و انبار» & «فروش و فاکتورها» */}
      <header className="pw-header">
        <div className="pw-header-title">
          <span className={`pw-header-emblem ${logoUrl ? 'has-logo' : ''}`.trim()}>
            {logoUrl ? (
              <img src={logoUrl} alt={storeName || 'فروشگاه سلیم‌وند'} />
            ) : (
              <PwIcon name="barcode" size={20} />
            )}
          </span>
          <div className="pw-header-text">
            <h1>برچسب محصولات</h1>
            <div className="pw-header-sub">
              <span>
                {placementTab
                  ? placementKind === 'basket'
                    ? 'طراحی، پیش‌نمایش و چاپ برچسب سبدها از درخت انبار'
                    : 'طراحی، پیش‌نمایش و چاپ برچسب قفسه‌ها از درخت انبار'
                  : 'طراحی، پیش‌نمایش زنده و چاپ برچسب بارکددار کالاهای انبار'}
              </span>
              <span className="pw-header-dot">·</span>
              <span>
                <b>{persianDigits(items.length)}</b> کالا · <b>{persianDigits(shelves.length)}</b>{' '}
                قفسه · <b>{persianDigits(baskets.length)}</b> سبد
              </span>
            </div>
          </div>
        </div>

        <div className="pw-header-actions">
          <PwButton
            variant="secondary"
            size="md"
            icon="eye"
            disabled={placementTab && !pickedShelves.length}
            onClick={() => setSheetPreviewOpen(true)}
          >
            پیش‌نمایش A4
          </PwButton>
          {placementTab ? (
            <PwButton
              variant="primary"
              size="md"
              icon="printer"
              disabled={!pickedShelves.length}
              onClick={printShelfBatch}
            >
              چاپ و PDF ({persianDigits(pickedShelves.length)}{' '}
              {placementKind === 'basket' ? 'سبد' : 'قفسه'})
            </PwButton>
          ) : (
            <PwButton variant="primary" size="md" icon="printer" onClick={printSheet}>
              چاپ برگهٔ A4 ({persianDigits(printCount)} برچسب)
            </PwButton>
          )}
        </div>
      </header>

      {/* 2) Unified Tab Navigation Bar — identical to «محصولات و انبار» & «فروش و فاکتورها» */}
      <div className="pw-nav-bar">
        <div className="pw-nav-tabs" role="tablist" aria-label="بخش‌های برچسب">
          {labelTabs.map((entry) => {
            const countForTab =
              entry.id === 'products'
                ? items.length
                : entry.id === 'shelves'
                  ? shelves.length
                  : baskets.length;
            return (
              <button
                key={entry.id}
                type="button"
                role="tab"
                aria-selected={tab === entry.id}
                title={entry.hint}
                className={`pw-nav-tab ${tab === entry.id ? 'is-active' : ''}`.trim()}
                onClick={() => setTab(entry.id)}
              >
                <PwIcon name={entry.icon} size={15} />
                <span>{entry.label}</span>
                <span className="pw-nav-count">{persianDigits(countForTab)}</span>
              </button>
            );
          })}
        </div>

        <div className="pw-nav-meta">
          {placementTab ? (
            <span>
              در حال طراحی:{' '}
              <b>{shelfName || (placementKind === 'basket' ? 'سبد' : 'قفسه')}</b> ·{' '}
              <b>{shelfSizeMeta.w}×{shelfSizeMeta.h}</b> میلی‌متر · <b>{shelfStyleLabel}</b>
            </span>
          ) : (
            <span>
              کالای فعال: <b>{name || 'انتخاب نشده'}</b> ·{' '}
              <b>
                {sizeMeta.w}×{sizeMeta.h}
              </b>{' '}
              میلی‌متر · <b>{styleLabel}</b>
            </span>
          )}
        </div>
      </div>

      {message && (
        <div className={`notice is-${messageTone}`} role="status">
          <span className="pw-notice-body">
            <PwIcon name={messageTone === 'ok' ? 'check-circle' : 'alert'} size={16} />
            <span>{message}</span>
          </span>
          <PwIconButton icon="x" label="بستن پیام" size="xs" onClick={() => setMessage('')} />
        </div>
      )}

      {/* 3) Unified KPI Summary Strip — identical rhythm to «محصولات و انبار» & «فروش و فاکتورها» */}
      <div className="pw-kpis">
        {placementTab ? (
          <>
            <PwKpiCard
              icon={placementKind === 'basket' ? 'basket' : 'warehouse'}
              tone="brand"
              label={placementKind === 'basket' ? 'کل سبدهای انبار' : 'کل قفسه‌های انبار'}
              value={`${persianDigits(placementRows.length)} ${placementKind === 'basket' ? 'سبد' : 'قفسه'}`}
              hint="برگرفته از درخت انبار و موجودی"
            />
            <PwKpiCard
              icon="check-circle"
              tone={pickedShelves.length > 0 ? 'ok' : 'neutral'}
              label="انتخاب‌شده برای چاپ گروهی"
              value={`${persianDigits(pickedShelves.length)} از ${persianDigits(placementRows.length)}`}
              hint="هر محل دقیقاً یک برچسب (بدون تکرار)"
            />
            <PwKpiCard
              icon="sliders"
              tone="brand"
              label="اندازه و سبک فعال"
              value={`${shelfSizeMeta.w}×${shelfSizeMeta.h}`}
              hint={`${shelfStyleLabel} · ${shelfSizeMeta.hint}`}
            />
            <PwKpiCard
              icon="price-tag"
              tone="neutral"
              label={placementKind === 'basket' ? 'برچسب سبد فعال' : 'برچسب قفسه فعال'}
              value={shelfName || '—'}
              hint={
                selectedShelf
                  ? `${selectedShelf.warehouse || 'بدون گروه'} · ${persianDigits(selectedShelf.items)} کالا`
                  : 'قابل ویرایش و چاپ تکی یا گروهی'
              }
            />
          </>
        ) : (
          <>
            <PwKpiCard
              icon="package"
              tone="brand"
              label="کالاهای قابل برچسب‌گذاری"
              value={`${persianDigits(items.length)} کالا`}
              hint={loading ? 'در حال بارگذاری موجودی…' : 'آماده انتخاب از موجودی انبار'}
            />
            <PwKpiCard
              icon="sliders"
              tone="ok"
              label="اندازه و سبک فعال"
              value={`${sizeMeta.w}×${sizeMeta.h}`}
              hint={`${styleLabel} · ${sizeMeta.hint}`}
            />
            <PwKpiCard
              icon="barcode"
              tone={barcodeValid ? 'brand' : 'danger'}
              alert={!barcodeValid}
              label="وضعیت بارکد"
              value={barcodeType === 'ean13' ? 'EAN-13' : 'Code 128'}
              hint={
                barcodeValid
                  ? barcodeFormatted || 'آماده اسکن و چاپ'
                  : 'نامعتبر — شمارهٔ بارکد را بررسی کنید'
              }
            />
            <PwKpiCard
              icon="printer"
              tone="neutral"
              label="خروجی برگهٔ A4"
              value={`${persianDigits(printCount)} برچسب`}
              hint={`حدود ${persianDigits(capacity.perPage)} عدد در هر برگه (${persianDigits(a4Pages)} صفحه)`}
            />
          </>
        )}
      </div>

      {/* 4) Main Studio Workspace */}
      {!placementTab ? (
        <div className="lbl-studio-grid">
          {/* ستون تنظیمات (راست در RTL) — بدون تگ aside تا استایل سایدبار پنل تداخل نکند */}
          <div className="lbl-controls">
            {/* کارت ۱: انتخاب کالا و مشخصات */}
            <article className="lbl-card">
              <div className="lbl-card-head">
                <div className="lbl-card-head-title">
                  <span className="lbl-card-head-icon">
                    <PwIcon name="package" size={16} />
                  </span>
                  <div className="lbl-card-head-text">
                    <h2>انتخاب کالا و مشخصات برچسب</h2>
                    <small>بارگذاری خودکار از انبار یا ویرایش دستی</small>
                  </div>
                </div>
                <div className="lbl-card-head-actions">
                  <PwButton
                    variant="secondary"
                    size="xs"
                    icon="search"
                    onClick={() => {
                      setPickerQuery(filter);
                      setPickerOpen(true);
                    }}
                  >
                    فهرست انبار
                  </PwButton>
                </div>
              </div>

              <div className="lbl-card-body">
                <div className="lbl-field">
                  <label htmlFor="lbl-product-search">جست‌وجو در انبار</label>
                  <div className="lbl-search-wrap">
                    <PwIcon name="search" size={15} />
                    <input
                      id="lbl-product-search"
                      className="lbl-input"
                      placeholder="نام کالا، برند، کد یا بارکد…"
                      value={filter}
                      onChange={(event) => setFilter(event.target.value)}
                    />
                    {filter && (
                      <button
                        type="button"
                        className="lbl-search-clear"
                        aria-label="پاک کردن جست‌وجو"
                        onClick={() => setFilter('')}
                      >
                        <PwIcon name="x" size={13} />
                      </button>
                    )}
                  </div>
                  <select
                    aria-label="انتخاب محصول از انبار"
                    className="lbl-select"
                    value={selectedId}
                    onChange={(event) => {
                      const item = items.find((row) => row.id === event.target.value);
                      if (item) loadItem(item, barcodeType);
                    }}
                  >
                    {filtered.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name} — {item.sku}
                      </option>
                    ))}
                    {!filtered.length && <option value="">موردی پیدا نشد</option>}
                  </select>
                  {selected && (
                    <div className="lbl-selected-meta">
                      <PwBadge tone="brand">{selected.brand || 'بدون برند'}</PwBadge>
                      <PwBadge tone={selected.quantity > 0 ? 'ok' : 'danger'}>
                        موجودی {persianDigits(selected.quantity)} عدد
                      </PwBadge>
                      {selected.category && <PwBadge tone="neutral">{selected.category}</PwBadge>}
                    </div>
                  )}
                </div>

                <hr className="lbl-divider" />

                <div className="lbl-field">
                  <label htmlFor="lbl-product-name">نام محصول روی برچسب</label>
                  <input
                    id="lbl-product-name"
                    className="lbl-input"
                    value={name}
                    placeholder="مثلاً لنت ترمز جلو پژو ۲۰۶"
                    onChange={(event) => setName(event.target.value)}
                  />
                </div>

                <div className="lbl-grid-2">
                  <div className="lbl-field">
                    <label htmlFor="lbl-product-sku">کد محصول (SKU)</label>
                    <input
                      id="lbl-product-sku"
                      dir="ltr"
                      className="lbl-input is-ltr"
                      value={sku}
                      placeholder="BRK-001"
                      onChange={(event) => {
                        setSku(event.target.value);
                        if (barcodeType === 'code128') setCode(event.target.value);
                      }}
                    />
                  </div>
                  <div className="lbl-field">
                    <div className="lbl-field-top">
                      <label htmlFor="lbl-product-code">شمارهٔ بارکد</label>
                      {barcodeType === 'ean13' && sku.trim() && (
                        <button
                          type="button"
                          className="lbl-inline-btn"
                          onClick={() => setCode(selected?.barcode || ean13FromSku(sku))}
                        >
                          <PwIcon name="refresh" size={11} />
                          <span>تولید خودکار</span>
                        </button>
                      )}
                    </div>
                    <input
                      id="lbl-product-code"
                      dir="ltr"
                      className="lbl-input is-ltr"
                      value={code}
                      placeholder={barcodeType === 'ean13' ? '6261234567890' : 'BRK-001'}
                      onChange={(event) => setCode(event.target.value)}
                    />
                  </div>
                </div>

                <div className={`lbl-bc-status ${barcodeValid ? 'is-ok' : 'is-error'}`} role="status">
                  <PwIcon name={barcodeValid ? 'check-circle' : 'alert'} size={14} />
                  <span>
                    {barcodeValid
                      ? barcodeType === 'ean13'
                        ? `بارکد EAN-13 معتبر${barcodeFormatted ? ` (${barcodeFormatted})` : ''}`
                        : 'بارکد Code 128 معتبر و قابل اسکن'
                      : barcodeType === 'ean13'
                        ? 'بارکد EAN-13 نامعتبر است — دست‌کم ۱۲ رقم انگلیسی وارد کنید یا «تولید خودکار» بزنید.'
                        : 'برای Code 128 یک کد یا شناسه وارد کنید.'}
                  </span>
                </div>

                <div className="lbl-grid-2">
                  <div className="lbl-field">
                    <label htmlFor="lbl-product-cat">دسته‌بندی</label>
                    <input
                      id="lbl-product-cat"
                      className="lbl-input"
                      value={category}
                      placeholder="ترمز، موتور…"
                      onChange={(event) => setCategory(event.target.value)}
                    />
                  </div>
                  <div className="lbl-field">
                    <label htmlFor="lbl-product-cars">خودروهای سازگار</label>
                    <input
                      id="lbl-product-cars"
                      className="lbl-input"
                      value={cars}
                      placeholder="۲۰۶، پژو پارس…"
                      onChange={(event) => setCars(event.target.value)}
                    />
                  </div>
                </div>
              </div>
            </article>

            {/* کارت ۲: قالب، اندازه، سبک چاپ و نوع بارکد */}
            <article className="lbl-card">
              <div className="lbl-card-head">
                <div className="lbl-card-head-title">
                  <span className="lbl-card-head-icon">
                    <PwIcon name="sliders" size={16} />
                  </span>
                  <div className="lbl-card-head-text">
                    <h2>قالب، اندازه و سبک چاپ</h2>
                    <small>هماهنگ با رول لیبل یا برگهٔ A4</small>
                  </div>
                </div>
              </div>

              <div className="lbl-card-body">
                <div className="lbl-field">
                  <span className="lbl-field-label">اندازهٔ برچسب (میلی‌متر)</span>
                  <div className="lbl-size-grid" role="radiogroup" aria-label="اندازهٔ برچسب">
                    {labelSizes.map((entry) => {
                      const meta = labelSizeMeta[entry.id];
                      const active = size === entry.id;
                      return (
                        <button
                          key={entry.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          className={`lbl-size-btn ${active ? 'is-active' : ''}`.trim()}
                          title={entry.hint}
                          onClick={() => setSize(entry.id)}
                        >
                          <span className="lbl-size-btn-main">
                            <strong>{entry.label}</strong>
                            <small>{meta.hint}</small>
                          </span>
                          <span className="lbl-size-badge">{meta.badge}</span>
                        </button>
                      );
                    })}
                  </div>
                  <small className="lbl-hint">{sizeHint}</small>
                </div>

                <div className="lbl-field">
                  <span className="lbl-field-label">سبک چاپ</span>
                  <div className="lbl-style-seg" role="radiogroup" aria-label="سبک چاپ برچسب">
                    {labelStyles.map((entry) => {
                      const active = style === entry.id;
                      return (
                        <button
                          key={entry.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          className={`lbl-style-btn ${active ? 'is-active' : ''}`.trim()}
                          title={STYLE_HINTS[entry.id]}
                          onClick={() => setStyle(entry.id)}
                        >
                          <i className={`lbl-swatch-dot is-${entry.id}`} aria-hidden="true" />
                          <span>
                            {entry.id === 'brand'
                              ? 'برند'
                              : entry.id === 'mono'
                                ? 'تک‌رنگ'
                                : 'ناوی'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <small className="lbl-hint">{STYLE_HINTS[style]}</small>
                </div>

                <div className="lbl-field">
                  <span className="lbl-field-label">استاندارد بارکد</span>
                  <div className="lbl-bc-seg" role="radiogroup" aria-label="نوع بارکد">
                    {barcodeTypes.map((entry) => (
                      <button
                        key={entry.id}
                        type="button"
                        role="radio"
                        aria-checked={barcodeType === entry.id}
                        className={barcodeType === entry.id ? 'is-active' : ''}
                        onClick={() => {
                          setBarcodeType(entry.id);
                          setCode(
                            entry.id === 'ean13'
                              ? selected?.barcode || ean13FromSku(sku)
                              : sku,
                          );
                        }}
                      >
                        {entry.label}
                      </button>
                    ))}
                  </div>
                  <small className="lbl-hint">
                    {barcodeType === 'ean13'
                      ? 'EAN-13 با رقم کنترلی خودکار؛ به‌طور پیش‌فرض همان بارکد واقعی کالا.'
                      : 'Code 128 مستقیماً همین کد داخلی را کدگذاری می‌کند.'}
                  </small>
                </div>
              </div>
            </article>

            {/* کارت ۳: سربرگ، نمایش و چاپ A4 */}
            <article className="lbl-card">
              <div className="lbl-card-head">
                <div className="lbl-card-head-title">
                  <span className="lbl-card-head-icon">
                    <PwIcon name="printer" size={16} />
                  </span>
                  <div className="lbl-card-head-text">
                    <h2>متن برچسب، نمایش و چاپ A4</h2>
                    <small>ذخیرهٔ خودکار سربرگ و پانویس در مرورگر</small>
                  </div>
                </div>
                <div className="lbl-card-head-actions">
                  <PwButton variant="ghost" size="xs" icon="refresh" onClick={resetHeaderFooter}>
                    پیش‌فرض
                  </PwButton>
                </div>
              </div>

              <div className="lbl-card-body">
                <div className="lbl-grid-2">
                  <div className="lbl-field">
                    <label htmlFor="lbl-header-in">عنوان سربرگ</label>
                    <input
                      id="lbl-header-in"
                      className="lbl-input"
                      value={labelHeader}
                      placeholder={storeName || 'فروشگاه سلیم وند'}
                      onChange={(e) => updateHeader(e.target.value)}
                    />
                  </div>
                  <div className="lbl-field">
                    <label htmlFor="lbl-footer-in">متن پانویس</label>
                    <input
                      id="lbl-footer-in"
                      className="lbl-input"
                      value={labelFooter}
                      placeholder="اصالت کالا"
                      onChange={(e) => updateFooter(e.target.value)}
                    />
                  </div>
                </div>

                <div className="lbl-toggles">
                  <PwSwitch
                    checked={showSku}
                    onChange={() => setShowSku((v) => !v)}
                    labelOn="کد محصول روشن"
                    labelOff="کد محصول خاموش"
                    ariaLabel="نمایش کد محصول (SKU)"
                  />
                  <PwSwitch
                    checked={showMeta}
                    onChange={() => setShowMeta((v) => !v)}
                    labelOn="دسته و خودرو روشن"
                    labelOff="دسته و خودرو خاموش"
                    ariaLabel="نمایش دسته و خودروی سازگار"
                  />
                  <PwSwitch
                    checked={showFoot}
                    onChange={() => setShowFoot((v) => !v)}
                    labelOn="پانویس روشن"
                    labelOff="پانویس خاموش"
                    ariaLabel="نمایش پانویس (گارانتی)"
                  />
                </div>

                <hr className="lbl-divider" />

                <div className="lbl-field">
                  <label htmlFor="lbl-print-count">تعداد در برگهٔ چاپ A4</label>
                  <div className="lbl-grid-2">
                    <FaNumberInput
                      id="lbl-print-count"
                      className="lbl-num-in"
                      group={false}
                      value={count}
                      onChange={(plain) => setCount(plain)}
                    />
                    <div className="lbl-count-presets" aria-label="تعدادهای پیشنهادی">
                      {QUICK_COUNTS.map((num) => (
                        <button
                          key={num}
                          type="button"
                          className={`lbl-count-pill ${printCount === num ? 'is-active' : ''}`.trim()}
                          onClick={() => setCount(String(num))}
                        >
                          {persianDigits(num)}
                        </button>
                      ))}
                    </div>
                  </div>
                  <small className="lbl-hint">
                    هر برگهٔ A4 با حاشیهٔ ۸ میلی‌متر حدود{' '}
                    <b>{persianDigits(capacity.perPage)} برچسب</b> ({persianDigits(a4Pages)}{' '}
                    صفحه برای {persianDigits(printCount)} عدد) جا می‌گیرد. هنگام چاپ مقیاس را روی
                    ۱۰۰٪ بگذارید.
                  </small>
                </div>

                <div className="lbl-print-actions">
                  <PwButton variant="primary" size="md" icon="printer" onClick={printSheet}>
                    چاپ برگهٔ A4 ({persianDigits(printCount)} برچسب)
                  </PwButton>
                </div>
              </div>
            </article>
          </div>

          {/* ستون پیش‌نمایش (چپ در RTL) — بدون تگ main تودرتو */}
          <div className="lbl-preview-col">
            {/* پیش‌نمایش زنده */}
            <article className="lbl-card">
              <div className="lbl-card-head">
                <div className="lbl-card-head-title">
                  <span className="lbl-card-head-icon">
                    <PwIcon name="eye" size={16} />
                  </span>
                  <div className="lbl-card-head-text">
                    <h2>پیش‌نمایش زنده</h2>
                    <small>دقیقاً همان چیزی که روی کاغذ چاپ می‌شود</small>
                  </div>
                </div>
                <div className="lbl-card-head-actions">
                  <div className="pw-seg pw-seg--sm" role="group" aria-label="بزرگ‌نمایی پیش‌نمایش">
                    {ZOOMS.map((factor) => (
                      <button
                        key={factor}
                        type="button"
                        className={`pw-seg-btn ${zoom === factor ? 'is-active' : ''}`.trim()}
                        onClick={() => setZoom(factor)}
                      >
                        {persianDigits(factor)}×
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="lbl-card-body">
                <div className="lbl-stage">
                  <div className="lbl-paper-wrap">
                    <div
                      className="lbl-zoombox"
                      style={{
                        width: `${sizeMeta.w * MM_PX * zoom}px`,
                        height: `${sizeMeta.h * MM_PX * zoom}px`,
                      }}
                    >
                      <div
                        className="lbl-zoom"
                        style={{ transform: `scale(${zoom})` }}
                        dangerouslySetInnerHTML={{ __html: currentHTML }}
                      />
                    </div>
                  </div>
                </div>

                <div className="lbl-stage-meta">
                  <div className="lbl-stage-spec">
                    <PwBadge tone="brand">
                      {sizeMeta.w}×{sizeMeta.h} میلی‌متر
                    </PwBadge>
                    <PwBadge tone="neutral">بزرگ‌نمایی {persianDigits(zoom)}×</PwBadge>
                    <PwBadge tone={barcodeValid ? 'ok' : 'danger'}>
                      {barcodeType === 'ean13' ? 'EAN-13' : 'Code 128'}
                    </PwBadge>
                    <PwBadge tone="neutral">{styleLabel}</PwBadge>
                  </div>
                  <div className="lbl-barcode-readout" title="محتوای بارکد">
                    {barcodeFormatted || 'بارکد نامعتبر'}
                  </div>
                </div>
              </div>
            </article>

            {/* مقایسهٔ همهٔ اندازه‌ها در مقیاس واقعی ۱:۱ */}
            <article className="lbl-card">
              <div className="lbl-card-head">
                <div className="lbl-card-head-title">
                  <span className="lbl-card-head-icon">
                    <PwIcon name="layers" size={16} />
                  </span>
                  <div className="lbl-card-head-text">
                    <h2>همهٔ اندازه‌ها در مقیاس واقعی (۱:۱)</h2>
                    <small>۵۰×۳۰ · ۶۰×۴۰ · ۴۰×۶۰ · ۳۸×۲۲ میلی‌متر — برای انتخاب کلیک کنید</small>
                  </div>
                </div>
              </div>
              <div className="lbl-card-body">
                <div className="lbl-variant-grid">
                  {labelSizes.map((entry) => {
                    const active = size === entry.id;
                    const meta = labelSizeMeta[entry.id];
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        className={`lbl-variant-card ${active ? 'is-active' : ''}`.trim()}
                        onClick={() => setSize(entry.id)}
                      >
                        <div className="lbl-variant-stage">
                          <div
                            className="lbl-variant-paper"
                            dangerouslySetInnerHTML={{
                              __html: renderLabelHTML({ ...options, size: entry.id }),
                            }}
                          />
                        </div>
                        <div className="lbl-variant-foot">
                          <span>{entry.label} میلی‌متر</span>
                          {active ? (
                            <PwBadge tone="ok" icon="check">
                              فعال
                            </PwBadge>
                          ) : (
                            <span className="lbl-size-badge">{meta.badge}</span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </article>

            {/* مقایسهٔ سه سبک چاپ */}
            <article className="lbl-card">
              <div className="lbl-card-head">
                <div className="lbl-card-head-title">
                  <span className="lbl-card-head-icon">
                    <PwIcon name="sparkles" size={16} />
                  </span>
                  <div className="lbl-card-head-text">
                    <h2>مقایسهٔ سه سبک چاپ</h2>
                    <small>برند · تک‌رنگ (حرارتی) · ناوی — برای انتخاب کلیک کنید</small>
                  </div>
                </div>
              </div>
              <div className="lbl-card-body">
                <div className="lbl-style-grid">
                  {labelStyles.map((entry) => {
                    const active = style === entry.id;
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        className={`lbl-variant-card ${active ? 'is-active' : ''}`.trim()}
                        onClick={() => setStyle(entry.id)}
                      >
                        <div className="lbl-variant-stage">
                          <div
                            className="lbl-variant-paper"
                            dangerouslySetInnerHTML={{
                              __html: renderLabelHTML({ ...options, style: entry.id }),
                            }}
                          />
                        </div>
                        <div className="lbl-variant-foot">
                          <span>{entry.label}</span>
                          {active && (
                            <PwBadge tone="ok" icon="check">
                              فعال
                            </PwBadge>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </article>

            <div className="lbl-info-strip">
              <PwIcon name="info" size={16} />
              <div>
                بارکد به‌صورت <b>SVG برداری</b> رسم می‌شود تا در چاپ لبه‌ها کاملاً تیز بمانند؛ در
                سبک «ناوی» بارکد روی کادر سفید می‌ماند تا اسکن‌پذیر بماند. نشانی{' '}
                <b dir="ltr">{STORE_SITE}</b> روی همهٔ برچسب‌ها درج می‌شود.
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="lbl-studio-grid">
          {/* ستون تنظیمات قفسه / سبد (راست در RTL) */}
          <div className="lbl-controls">
            {/* کارت ۱: انتخاب و مشخصات قفسه یا سبد */}
            <article className="lbl-card">
              <div className="lbl-card-head">
                <div className="lbl-card-head-title">
                  <span className="lbl-card-head-icon">
                    <PwIcon name={placementKind === 'basket' ? 'basket' : 'warehouse'} size={16} />
                  </span>
                  <div className="lbl-card-head-text">
                    <h2>
                      {placementKind === 'basket'
                        ? 'انتخاب سبد و مشخصات برچسب'
                        : 'انتخاب قفسه و مشخصات برچسب'}
                    </h2>
                    <small>برگرفته از درخت انبار و موجودی</small>
                  </div>
                </div>
              </div>

              <div className="lbl-card-body">
                <div className="lbl-field">
                  <label htmlFor="lbl-shelf-search">
                    {placementKind === 'basket' ? 'جست‌وجوی سبد' : 'جست‌وجوی قفسه'}
                  </label>
                  <div className="lbl-search-wrap">
                    <PwIcon name="search" size={15} />
                    <input
                      id="lbl-shelf-search"
                      className="lbl-input"
                      placeholder="جست‌وجوی نام، کد یا انبار…"
                      value={shelfFilter}
                      onChange={(event) => setShelfFilter(event.target.value)}
                    />
                    {shelfFilter && (
                      <button
                        type="button"
                        className="lbl-search-clear"
                        aria-label="پاک کردن جست‌وجو"
                        onClick={() => setShelfFilter('')}
                      >
                        <PwIcon name="x" size={13} />
                      </button>
                    )}
                  </div>
                  <select
                    aria-label={
                      placementKind === 'basket' ? 'انتخاب سبد از انبار' : 'انتخاب قفسه از انبار'
                    }
                    className="lbl-select"
                    value={selectedShelfId}
                    onChange={(event) => {
                      const row = placementRows.find((entry) => entry.id === event.target.value);
                      if (row) loadShelf(row);
                    }}
                  >
                    {shelfGroups.map(([warehouse, rows]) => (
                      <optgroup key={warehouse} label={warehouse}>
                        {rows.map((row) => (
                          <option key={row.id} value={row.id}>
                            {row.name} — {row.code}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                    {!placementRows.length && (
                      <option value="">
                        {placementKind === 'basket' ? 'سبدی ثبت نشده است' : 'قفسه‌ای ثبت نشده است'}
                      </option>
                    )}
                  </select>
                  {selectedShelf && (
                    <div className="lbl-selected-meta">
                      <PwBadge tone="brand">
                        {selectedShelf.warehouse ||
                          (placementKind === 'basket' ? 'بدون قفسه' : 'بدون انبار')}
                      </PwBadge>
                      <PwBadge tone="neutral">
                        {persianDigits(selectedShelf.items)} کالا{' '}
                        {placementKind === 'basket' ? 'در این سبد' : 'روی این قفسه'}
                      </PwBadge>
                      <PwBadge tone="neutral">{selectedShelf.code}</PwBadge>
                    </div>
                  )}
                </div>

                <hr className="lbl-divider" />

                <div className="lbl-grid-2">
                  <div className="lbl-field">
                    <label htmlFor="lbl-shelf-name">
                      {placementKind === 'basket' ? 'نام سبد' : 'نام قفسه'}
                    </label>
                    <input
                      id="lbl-shelf-name"
                      className="lbl-input"
                      value={shelfName}
                      onChange={(event) => setShelfName(event.target.value)}
                    />
                  </div>
                  <div className="lbl-field">
                    <label htmlFor="lbl-shelf-wh">
                      {placementKind === 'basket' ? 'قفسهٔ سبد' : 'انبار / گروه'}
                    </label>
                    <input
                      id="lbl-shelf-wh"
                      className="lbl-input"
                      value={shelfWarehouse}
                      onChange={(event) => setShelfWarehouse(event.target.value)}
                    />
                  </div>
                </div>
              </div>
            </article>

            {/* کارت ۲: قالب، اندازه و سبک چاپ */}
            <article className="lbl-card">
              <div className="lbl-card-head">
                <div className="lbl-card-head-title">
                  <span className="lbl-card-head-icon">
                    <PwIcon name="sliders" size={16} />
                  </span>
                  <div className="lbl-card-head-text">
                    <h2>اندازه و سبک چاپ</h2>
                    <small>فونت درشت و خوانا برای نصب روی قفسه و سبد</small>
                  </div>
                </div>
              </div>

              <div className="lbl-card-body">
                <div className="lbl-field">
                  <span className="lbl-field-label">اندازهٔ برچسب (میلی‌متر)</span>
                  <div className="lbl-size-grid" role="radiogroup" aria-label="اندازهٔ برچسب قفسه">
                    {labelSizes.map((entry) => {
                      const meta = labelSizeMeta[entry.id];
                      const active = shelfSize === entry.id;
                      return (
                        <button
                          key={entry.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          className={`lbl-size-btn ${active ? 'is-active' : ''}`.trim()}
                          title={entry.hint}
                          onClick={() => setShelfSize(entry.id)}
                        >
                          <span className="lbl-size-btn-main">
                            <strong>{entry.label}</strong>
                            <small>{meta.hint}</small>
                          </span>
                          <span className="lbl-size-badge">{meta.badge}</span>
                        </button>
                      );
                    })}
                  </div>
                  <small className="lbl-hint">
                    {labelSizes.find((entry) => entry.id === shelfSize)?.hint ?? ''}
                  </small>
                </div>

                <div className="lbl-field">
                  <span className="lbl-field-label">سبک چاپ</span>
                  <div className="lbl-style-seg" role="radiogroup" aria-label="سبک چاپ قفسه">
                    {labelStyles.map((entry) => {
                      const active = shelfStyle === entry.id;
                      return (
                        <button
                          key={entry.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          className={`lbl-style-btn ${active ? 'is-active' : ''}`.trim()}
                          title={STYLE_HINTS[entry.id]}
                          onClick={() => setShelfStyle(entry.id)}
                        >
                          <i className={`lbl-swatch-dot is-${entry.id}`} aria-hidden="true" />
                          <span>
                            {entry.id === 'brand'
                              ? 'برند'
                              : entry.id === 'mono'
                                ? 'تک‌رنگ'
                                : 'ناوی'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </article>

            {/* کارت ۳: خروجی کلی — یک برچسب برای هر قفسه یا سبد */}
            <article className="lbl-card">
              <div className="lbl-card-head">
                <div className="lbl-card-head-title">
                  <span className="lbl-card-head-icon">
                    <PwIcon name="printer" size={16} />
                  </span>
                  <div className="lbl-card-head-text">
                    <h2>
                      خروجی کلی — یک برچسب برای هر{' '}
                      {placementKind === 'basket' ? 'سبد' : 'قفسه'}
                    </h2>
                    <small>انتخاب موارد دلخواه بدون نسخهٔ تکراری</small>
                  </div>
                </div>
              </div>

              <div className="lbl-card-body">
                <div className="lbl-pick-head">
                  <PwButton
                    variant="secondary"
                    size="xs"
                    onClick={() => setPicked(new Set(placementRows.map((row) => row.id)))}
                  >
                    انتخاب همه
                  </PwButton>
                  <PwButton variant="ghost" size="xs" onClick={() => setPicked(new Set())}>
                    پاک کردن
                  </PwButton>
                  <span className="lbl-pick-count">
                    {persianDigits(pickedShelves.length)} از {persianDigits(placementRows.length)}
                  </span>
                </div>

                <div className="lbl-pick-list">
                  {shelfGroups.map(([warehouse, rows]) => (
                    <div key={warehouse}>
                      <small className="lbl-pick-group">{warehouse}</small>
                      {rows.map((row) => (
                        <div
                          key={row.id}
                          className={`lbl-pick-row ${selectedShelfId === row.id ? 'is-current' : ''}`.trim()}
                        >
                          <label className="lbl-pick-check">
                            <input
                              type="checkbox"
                              checked={picked.has(row.id)}
                              onChange={() => togglePicked(row.id)}
                              aria-label={`انتخاب ${row.name} برای چاپ گروهی`}
                            />
                          </label>
                          <button
                            type="button"
                            className="lbl-pick-preview-btn"
                            title="نمایش در پیش‌نمایش زنده"
                            onClick={() => loadShelf(row)}
                          >
                            <span>{row.name}</span>
                          </button>
                          <b dir="ltr" className="lbl-pick-code">
                            {row.code}
                          </b>
                        </div>
                      ))}
                    </div>
                  ))}
                  {!placementRows.length && (
                    <small className="lbl-hint">
                      هنوز {placementKind === 'basket' ? 'سبدی' : 'قفسه‌ای'} ثبت نشده؛ از «محصولات و
                      انبار ← ساختار انبار» اضافه کنید.
                    </small>
                  )}
                </div>

                <small className="lbl-hint">
                  هر {placementKind === 'basket' ? 'سبد' : 'قفسه'} فقط یک برچسب می‌گیرد؛ روی نام
                  هر مورد کلیک کنید تا در پیش‌نمایش زنده نمایش داده شود.
                </small>

                <div className="lbl-print-actions">
                  <PwButton
                    variant="primary"
                    size="md"
                    icon="printer"
                    disabled={!pickedShelves.length}
                    onClick={printShelfBatch}
                  >
                    چاپ و خروجی PDF {placementKind === 'basket' ? 'سبدها' : 'قفسه‌ها'} (
                    {persianDigits(pickedShelves.length)} برچسب)
                  </PwButton>
                  <PwButton
                    variant="secondary"
                    size="md"
                    icon="barcode"
                    disabled={!shelfName.trim()}
                    onClick={printSingleShelf}
                  >
                    چاپ همین برچسب تکی
                  </PwButton>
                </div>
              </div>
            </article>
          </div>

          {/* ستون پیش‌نمایش قفسه / سبد (چپ در RTL) */}
          <div className="lbl-preview-col">
            <article className="lbl-card">
              <div className="lbl-card-head">
                <div className="lbl-card-head-title">
                  <span className="lbl-card-head-icon">
                    <PwIcon name="eye" size={16} />
                  </span>
                  <div className="lbl-card-head-text">
                    <h2>پیش‌نمایش زنده</h2>
                    <small>نام درشت و خوانا برای نصب روی قفسه یا سبد</small>
                  </div>
                </div>
                <div className="lbl-card-head-actions">
                  <div className="pw-seg pw-seg--sm" role="group" aria-label="بزرگ‌نمایی پیش‌نمایش">
                    {ZOOMS.map((factor) => (
                      <button
                        key={factor}
                        type="button"
                        className={`pw-seg-btn ${zoom === factor ? 'is-active' : ''}`.trim()}
                        onClick={() => setZoom(factor)}
                      >
                        {persianDigits(factor)}×
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="lbl-card-body">
                <div className="lbl-stage">
                  <div className="lbl-paper-wrap">
                    <div
                      className="lbl-zoombox"
                      style={{
                        width: `${shelfSizeMeta.w * MM_PX * zoom}px`,
                        height: `${shelfSizeMeta.h * MM_PX * zoom}px`,
                      }}
                    >
                      <div
                        className="lbl-zoom"
                        style={{ transform: `scale(${zoom})` }}
                        dangerouslySetInnerHTML={{ __html: currentShelfHTML }}
                      />
                    </div>
                  </div>
                </div>

                <div className="lbl-stage-meta">
                  <div className="lbl-stage-spec">
                    <PwBadge tone="brand">
                      {shelfSizeMeta.w}×{shelfSizeMeta.h} میلی‌متر
                    </PwBadge>
                    <PwBadge tone="neutral">بزرگ‌نمایی {persianDigits(zoom)}×</PwBadge>
                    <PwBadge tone="neutral">{shelfStyleLabel}</PwBadge>
                  </div>
                  {selectedShelf && (
                    <div className="lbl-barcode-readout" title="کد محل در انبار">
                      {selectedShelf.code}
                    </div>
                  )}
                </div>
              </div>
            </article>

            <article className="lbl-card">
              <div className="lbl-card-head">
                <div className="lbl-card-head-title">
                  <span className="lbl-card-head-icon">
                    <PwIcon name="layers" size={16} />
                  </span>
                  <div className="lbl-card-head-text">
                    <h2>همهٔ اندازه‌ها در مقیاس واقعی (۱:۱)</h2>
                    <small>۵۰×۳۰ · ۶۰×۴۰ · ۴۰×۶۰ · ۳۸×۲۲ میلی‌متر — برای انتخاب کلیک کنید</small>
                  </div>
                </div>
              </div>
              <div className="lbl-card-body">
                <div className="lbl-variant-grid">
                  {labelSizes.map((entry) => {
                    const active = shelfSize === entry.id;
                    const meta = labelSizeMeta[entry.id];
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        className={`lbl-variant-card ${active ? 'is-active' : ''}`.trim()}
                        onClick={() => setShelfSize(entry.id)}
                      >
                        <div className="lbl-variant-stage">
                          <div
                            className="lbl-variant-paper"
                            dangerouslySetInnerHTML={{
                              __html: renderShelfLabelHTML({ ...shelfOptions, size: entry.id }),
                            }}
                          />
                        </div>
                        <div className="lbl-variant-foot">
                          <span>{entry.label} میلی‌متر</span>
                          {active ? (
                            <PwBadge tone="ok" icon="check">
                              فعال
                            </PwBadge>
                          ) : (
                            <span className="lbl-size-badge">{meta.badge}</span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </article>

            <article className="lbl-card">
              <div className="lbl-card-head">
                <div className="lbl-card-head-title">
                  <span className="lbl-card-head-icon">
                    <PwIcon name="sparkles" size={16} />
                  </span>
                  <div className="lbl-card-head-text">
                    <h2>مقایسهٔ سه سبک چاپ</h2>
                    <small>برند · تک‌رنگ (حرارتی) · ناوی — برای انتخاب کلیک کنید</small>
                  </div>
                </div>
              </div>
              <div className="lbl-card-body">
                <div className="lbl-style-grid">
                  {labelStyles.map((entry) => {
                    const active = shelfStyle === entry.id;
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        className={`lbl-variant-card ${active ? 'is-active' : ''}`.trim()}
                        onClick={() => setShelfStyle(entry.id)}
                      >
                        <div className="lbl-variant-stage">
                          <div
                            className="lbl-variant-paper"
                            dangerouslySetInnerHTML={{
                              __html: renderShelfLabelHTML({ ...shelfOptions, style: entry.id }),
                            }}
                          />
                        </div>
                        <div className="lbl-variant-foot">
                          <span>{entry.label}</span>
                          {active && (
                            <PwBadge tone="ok" icon="check">
                              فعال
                            </PwBadge>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </article>

            <div className="lbl-info-strip">
              <PwIcon name="info" size={16} />
              <div>
                برچسب قفسه و سبد از همان درختی ساخته می‌شود که در «محصولات و انبار ← ساختار انبار»
                تعریف کرده‌اید — نام درشت و خوانا با چیپ محل والد. نشانی <b dir="ltr">{STORE_SITE}</b>{' '}
                روی همهٔ برچسب‌ها درج می‌شود.
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 5) Searchable Inventory Product Picker Modal */}
      {pickerOpen && (
        <PwModalBackdrop onClose={() => setPickerOpen(false)}>
          <div
            className="lbl-modal"
            role="dialog"
            aria-modal="true"
            aria-label="انتخاب کالا از انبار"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="lbl-modal-head">
              <div className="lbl-modal-head-main">
                <span className="lbl-card-head-icon">
                  <PwIcon name="package" size={16} />
                </span>
                <div>
                  <h2>انتخاب کالا از انبار</h2>
                  <p>روی هر کالا کلیک کنید تا اطلاعات و بارکد آن در استودیو بارگذاری شود</p>
                </div>
              </div>
              <PwIconButton icon="x" label="بستن" onClick={() => setPickerOpen(false)} />
            </div>

            <div className="lbl-modal-body">
              <div className="lbl-search-wrap">
                <PwIcon name="search" size={15} />
                <input
                  autoFocus
                  className="lbl-input"
                  placeholder="جست‌وجوی نام محصول، برند، SKU یا بارکد…"
                  value={pickerQuery}
                  onChange={(e) => setPickerQuery(e.target.value)}
                />
                {pickerQuery && (
                  <button
                    type="button"
                    className="lbl-search-clear"
                    aria-label="پاک کردن جست‌وجو"
                    onClick={() => setPickerQuery('')}
                  >
                    <PwIcon name="x" size={13} />
                  </button>
                )}
              </div>

              <div className="lbl-picker-list">
                {pickerFiltered.map((item) => {
                  const active = item.id === selectedId;
                  const validBc = isBarcodeValid(item.barcode, 'ean13', item.sku);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`lbl-picker-row ${active ? 'is-selected' : ''}`.trim()}
                      onClick={() => {
                        loadItem(item, barcodeType);
                        setPickerOpen(false);
                      }}
                    >
                      <span className="lbl-picker-name">
                        <strong>{item.name}</strong>
                        <small>
                          {item.brand || 'بدون برند'} · {item.category || 'بدون دسته'}
                        </small>
                      </span>
                      <span className="lbl-picker-code">{item.sku}</span>
                      <span>
                        {item.barcode ? (
                          <PwBadge tone={validBc ? 'ok' : 'warn'}>
                            {validBc ? item.barcode : 'بارکد نامعتبر'}
                          </PwBadge>
                        ) : (
                          <PwBadge tone="neutral">تولید از SKU</PwBadge>
                        )}
                      </span>
                      <PwBadge tone={item.quantity > 0 ? 'brand' : 'danger'}>
                        {persianDigits(item.quantity)} عدد
                      </PwBadge>
                    </button>
                  );
                })}
                {!pickerFiltered.length && (
                  <div className="lbl-empty-box">کالایی مطابق عبارت جست‌وجو پیدا نشد.</div>
                )}
              </div>
            </div>

            <div className="lbl-modal-foot">
              <span className="lbl-hint">
                نمایش {persianDigits(pickerFiltered.length)} از {persianDigits(items.length)} کالا
              </span>
              <PwButton variant="secondary" size="sm" onClick={() => setPickerOpen(false)}>
                بستن
              </PwButton>
            </div>
          </div>
        </PwModalBackdrop>
      )}

      {/* 6) A4 Print Sheet Preview Modal */}
      {sheetPreviewOpen && (
        <PwModalBackdrop onClose={() => setSheetPreviewOpen(false)}>
          <div
            className="lbl-modal lbl-modal--wide"
            role="dialog"
            aria-modal="true"
            aria-label="پیش‌نمایش برگهٔ A4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="lbl-modal-head">
              <div className="lbl-modal-head-main">
                <span className="lbl-card-head-icon">
                  <PwIcon name="printer" size={16} />
                </span>
                <div>
                  <h2>پیش‌نمایش برگهٔ چاپ A4</h2>
                  <p>
                    {persianDigits(activeSheetCount)} برچسب ({labelSizeMeta[activeSheetSize].w}×
                    {labelSizeMeta[activeSheetSize].h} میلی‌متر) ·{' '}
                    {persianDigits(activeSheetPages)} صفحه A4
                  </p>
                </div>
              </div>
              <PwIconButton icon="x" label="بستن" onClick={() => setSheetPreviewOpen(false)} />
            </div>

            <div className="lbl-modal-body">
              {!placementTab && !barcodeValid && (
                <div className="notice is-warn" role="status">
                  <span className="pw-notice-body">
                    <PwIcon name="alert" size={15} />
                    <span>
                      بارکد فعلی نامعتبر است و روی برچسب چاپ نخواهد شد؛ پیش از چاپ شمارهٔ بارکد را
                      اصلاح کنید.
                    </span>
                  </span>
                </div>
              )}

              <div className="lbl-a4-scroll">
                <div className="lbl-a4-paper" aria-label="شمای برگهٔ A4">
                  {previewSheetLabels.map((html, idx) => (
                    <div
                      key={idx}
                      className="lbl-a4-item"
                      dangerouslySetInnerHTML={{ __html: html }}
                    />
                  ))}
                </div>
                <p className="lbl-a4-note">
                  چیدمان واقعی روی کاغذ A4 (۲۱۰×۲۹۷ میلی‌متر، حاشیهٔ ۸ میلی‌متر و فاصلهٔ ۲
                  میلی‌متر) است. تعداد{' '}
                  <b>{persianDigits(Math.min(previewSheetLabels.length, activeSheetCount))}</b>{' '}
                  برچسب اول اینجا نمایش داده شده است. برای ذخیرهٔ PDF در پنجرهٔ چاپ مرورگر گزینهٔ
                  Save as PDF و مقیاس ۱۰۰٪ را انتخاب کنید.
                </p>
              </div>
            </div>

            <div className="lbl-modal-foot">
              <PwButton variant="secondary" size="md" onClick={() => setSheetPreviewOpen(false)}>
                بستن
              </PwButton>
              <PwButton
                variant="primary"
                size="md"
                icon="printer"
                onClick={() => {
                  setSheetPreviewOpen(false);
                  if (placementTab) printShelfBatch();
                  else printSheet();
                }}
              >
                چاپ / ذخیرهٔ PDF ({persianDigits(activeSheetCount)} برچسب)
              </PwButton>
            </div>
          </div>
        </PwModalBackdrop>
      )}
    </section>
  );
}
