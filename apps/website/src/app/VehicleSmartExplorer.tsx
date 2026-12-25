'use client';

import { UiIcon } from './UiIcon';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import {
  POPULAR_IRANIAN_VEHICLE_SHORTCUTS,
  formatPersianNumber,
  normalizeVehicleKey,
  toAsciiDigits,
  toPersianDigits,
  vehicleMakeHref,
  vehicleTrimHref,
} from '@salimvand/shared';
import { ProductCard, type CardContact, type CardProduct } from './ProductCard';
import {
  buildExplorerQueryString,
  type ExplorerProduct,
  type VehicleExplorerData,
  type VehicleExplorerQuery,
  type VehicleTreeMake,
  type VehicleTreeModel,
  type VehicleTreeTrim,
} from './vehicle-explorer-data';

export type VehicleSmartExplorerProps = {
  initialData: VehicleExplorerData;
  contact?: CardContact;
  mode?: 'hub' | 'vehicle';
  initialQuery?: VehicleExplorerQuery;
  headingLevel?: 'h2' | 'h3';
  storeName?: string;
  hideEmptyCatalogBox?: boolean;
};

function isPlainLeftClick(event: MouseEvent<HTMLAnchorElement>): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

function explorerToCardProduct(product: ExplorerProduct): CardProduct {
  return {
    ...product,
    badge: product.reasonLabel ?? (product.isBestSeller ? 'پرفروش فروشگاه' : null),
    badgeTone: product.isBestSeller ? 'best' : product.isHighConsumption ? 'hot' : 'default',
    trimMatch: product.trimMatch ?? null,
  };
}

export function VehicleSmartExplorer({
  initialData,
  contact,
  mode = 'hub',
  initialQuery,
  headingLevel = 'h2',
  storeName = 'فروشگاه سلیم وند',
  hideEmptyCatalogBox = false,
}: VehicleSmartExplorerProps) {
  const [data, setData] = useState<VehicleExplorerData>(initialData);
  const [makeId, setMakeId] = useState<string>(initialData.selection.make?.id ?? '');
  const [modelId, setModelId] = useState<string>(initialData.selection.model?.id ?? '');
  const [trimId, setTrimId] = useState<string>(initialData.selection.trim?.id ?? '');
  const [year, setYear] = useState<string>(
    initialData.selection.year ? String(initialData.selection.year) : '',
  );
  const [searchInput, setSearchInput] = useState<string>(initialQuery?.q ?? '');
  const [activeQ, setActiveQ] = useState<string>(initialQuery?.q ?? '');
  const [categorySlug, setCategorySlug] = useState<string>(initialQuery?.categorySlug ?? '');
  const [brandId, setBrandId] = useState<string>(initialQuery?.brandId ?? '');
  const [inStockOnly, setInStockOnly] = useState<boolean>(Boolean(initialQuery?.inStock));
  const [page, setPage] = useState<number>(initialData.meta.page || 1);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorNotice, setErrorNotice] = useState<string>('');

  const abortRef = useRef<AbortController | null>(null);
  const isFirstRender = useRef<boolean>(true);

  const fetchExplorer = useCallback(async (query: VehicleExplorerQuery) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setErrorNotice('');
    try {
      const qs = buildExplorerQueryString(query);
      const response = await fetch(`/catalog/vehicles/explorer${qs ? `?${qs}` : ''}`, {
        signal: controller.signal,
      });
      if (!response.ok) throw new Error('failed');
      const body = (await response.json()) as { ok?: boolean; data?: VehicleExplorerData };
      if (!body?.data || !Array.isArray(body.data.tree)) throw new Error('invalid');
      setData(body.data);
      setMakeId(body.data.selection.make?.id ?? '');
      setModelId(body.data.selection.model?.id ?? '');
      setTrimId(body.data.selection.trim?.id ?? '');
    } catch (err) {
      if ((err as { name?: string })?.name !== 'AbortError') {
        setErrorNotice('به‌روزرسانی فیلترها موقتاً ممکن نشد؛ لطفاً دوباره تلاش کنید.');
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  // Sync if server-rendered initialData changes on route navigation
  useEffect(() => {
    setData(initialData);
    setMakeId(initialData.selection.make?.id ?? '');
    setModelId(initialData.selection.model?.id ?? '');
    setTrimId(initialData.selection.trim?.id ?? '');
    setYear(initialData.selection.year ? String(initialData.selection.year) : '');
    setPage(initialData.meta.page || 1);
    isFirstRender.current = true;
  }, [initialData]);

  const runFetch = useCallback(
    (overrides: Partial<VehicleExplorerQuery> = {}) => {
      const nextMakeId = overrides.makeId !== undefined ? overrides.makeId : makeId;
      const nextModelId = overrides.modelId !== undefined ? overrides.modelId : modelId;
      const nextTrimId = overrides.trimId !== undefined ? overrides.trimId : trimId;
      const nextYear = overrides.year !== undefined ? overrides.year : year;
      const nextQ = overrides.q !== undefined ? overrides.q : activeQ;
      const nextCategory =
        overrides.categorySlug !== undefined ? overrides.categorySlug : categorySlug;
      const nextBrand = overrides.brandId !== undefined ? overrides.brandId : brandId;
      const nextInStock = overrides.inStock !== undefined ? overrides.inStock : inStockOnly;
      const nextPage = overrides.page !== undefined ? overrides.page : 1;

      const query: VehicleExplorerQuery = {
        ...(nextMakeId ? { makeId: nextMakeId } : {}),
        ...(nextModelId ? { modelId: nextModelId } : {}),
        ...(nextTrimId ? { trimId: nextTrimId } : {}),
        ...(nextYear ? { year: nextYear } : {}),
        ...(nextQ ? { q: nextQ } : {}),
        ...(nextCategory ? { categorySlug: nextCategory } : {}),
        ...(nextBrand ? { brandId: nextBrand } : {}),
        ...(nextInStock ? { inStock: true } : {}),
        ...(nextPage > 1 ? { page: nextPage } : {}),
        pageSize: 24,
        popularLimit: 8,
      };
      void fetchExplorer(query);
    },
    [makeId, modelId, trimId, year, activeQ, categorySlug, brandId, inStockOnly, fetchExplorer],
  );

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
  }, []);

  // Active tree lookup
  const selectedMakeObj: VehicleTreeMake | null = useMemo(
    () => data.tree.find((m) => m.id === makeId) ?? null,
    [data.tree, makeId],
  );

  const visibleModels: Array<{ make: VehicleTreeMake; model: VehicleTreeModel }> = useMemo(() => {
    if (selectedMakeObj) {
      return selectedMakeObj.models.map((model) => ({ make: selectedMakeObj, model }));
    }
    return data.tree.flatMap((make) => make.models.map((model) => ({ make, model })));
  }, [data.tree, selectedMakeObj]);

  const selectedModelObj: VehicleTreeModel | null = useMemo(() => {
    if (!modelId) return null;
    return visibleModels.find((entry) => entry.model.id === modelId)?.model ?? null;
  }, [visibleModels, modelId]);

  const availableTrims: VehicleTreeTrim[] = useMemo(() => {
    if (!selectedModelObj) return [];
    return selectedModelObj.trims;
  }, [selectedModelObj]);

  const availableYears: number[] = useMemo(() => {
    if (!selectedModelObj) return [];
    return selectedModelObj.years;
  }, [selectedModelObj]);

  // Handlers
  const handleSelectMake = (nextMakeId: string) => {
    setMakeId(nextMakeId);
    setModelId('');
    setTrimId('');
    setYear('');
    setCategorySlug('');
    setBrandId('');
    setPage(1);
    runFetch({
      makeId: nextMakeId,
      modelId: '',
      trimId: '',
      year: '',
      categorySlug: '',
      brandId: '',
      page: 1,
    });
  };

  const handleSelectModel = (make: VehicleTreeMake, model: VehicleTreeModel) => {
    setMakeId(make.id);
    setModelId(model.id);
    setTrimId('');
    setYear('');
    setCategorySlug('');
    setBrandId('');
    setPage(1);
    runFetch({
      makeId: make.id,
      modelId: model.id,
      trimId: '',
      year: '',
      categorySlug: '',
      brandId: '',
      page: 1,
    });
  };

  const handleSelectTrim = (trim: VehicleTreeTrim | null) => {
    const nextTrimId = trim?.id ?? '';
    setTrimId(nextTrimId);
    setCategorySlug('');
    setBrandId('');
    setPage(1);
    runFetch({
      makeId,
      modelId,
      trimId: nextTrimId,
      year,
      categorySlug: '',
      brandId: '',
      page: 1,
    });
  };

  const handleSelectYear = (nextYear: string) => {
    const clean = toAsciiDigits(nextYear).trim();
    setYear(clean);
    setPage(1);
    runFetch({ year: clean, page: 1 });
  };

  const handleShortcutClick = (shortcut: (typeof POPULAR_IRANIAN_VEHICLE_SHORTCUTS)[number]) => {
    const normModel = normalizeVehicleKey(shortcut.modelHint);
    const normTrim = normalizeVehicleKey(shortcut.trimHint ?? '');
    let matchedMake: VehicleTreeMake | null = null;
    let matchedModel: VehicleTreeModel | null = null;
    let matchedTrim: VehicleTreeTrim | null = null;

    for (const mk of data.tree) {
      for (const mdl of mk.models) {
        const mkKey = normalizeVehicleKey(mk.name);
        const mdlKey = normalizeVehicleKey(mdl.name);
        if (mdlKey === normModel || mdlKey.startsWith(`${normModel} `) || normModel.startsWith(mdlKey)) {
          matchedMake = mk;
          matchedModel = mdl;
          if (normTrim) {
            matchedTrim =
              mdl.trims.find((t) => normalizeVehicleKey(t.name) === normTrim) ??
              mdl.trims.find((t) => normalizeVehicleKey(t.name).includes(normTrim)) ??
              null;
          }
          break;
        }
        if (
          normModel === 'پراید' &&
          mdlKey.startsWith('پراید')
        ) {
          matchedMake = mk;
          matchedModel = mdl;
        }
      }
      if (matchedModel) break;
    }
    void matchedMake;

    setSearchInput('');
    setActiveQ('');
    setCategorySlug('');
    setBrandId('');
    setYear('');
    setPage(1);

    if (matchedModel) {
      setMakeId(matchedMake?.id ?? '');
      setModelId(matchedModel.id);
      setTrimId(matchedTrim?.id ?? '');
      runFetch({
        makeId: matchedMake?.id ?? '',
        modelId: matchedModel.id,
        trimId: matchedTrim?.id ?? '',
        year: '',
        q: '',
        categorySlug: '',
        brandId: '',
        page: 1,
      });
    } else {
      setMakeId('');
      setModelId('');
      setTrimId('');
      setActiveQ(shortcut.label);
      setSearchInput(shortcut.label);
      runFetch({
        makeId: '',
        modelId: '',
        trimId: '',
        year: '',
        q: shortcut.label,
        categorySlug: '',
        brandId: '',
        page: 1,
      });
    }
  };

  const handleSearchSubmit = (event: FormEvent) => {
    event.preventDefault();
    const clean = searchInput.trim();
    setActiveQ(clean);
    setCategorySlug('');
    setBrandId('');
    setPage(1);
    runFetch({ q: clean, categorySlug: '', brandId: '', page: 1 });
  };

  const handleResetAll = () => {
    setMakeId('');
    setModelId('');
    setTrimId('');
    setYear('');
    setSearchInput('');
    setActiveQ('');
    setCategorySlug('');
    setBrandId('');
    setInStockOnly(false);
    setPage(1);
    runFetch({
      makeId: '',
      modelId: '',
      trimId: '',
      year: '',
      q: '',
      categorySlug: '',
      brandId: '',
      inStock: false,
      page: 1,
    });
  };

  const handleCategoryClick = (slug: string) => {
    const next = categorySlug === slug ? '' : slug;
    setCategorySlug(next);
    setPage(1);
    runFetch({ categorySlug: next, page: 1 });
  };

  const handleBrandChange = (nextBrandId: string) => {
    setBrandId(nextBrandId);
    setPage(1);
    runFetch({ brandId: nextBrandId, page: 1 });
  };

  const handleInStockToggle = () => {
    const next = !inStockOnly;
    setInStockOnly(next);
    setPage(1);
    runFetch({ inStock: next, page: 1 });
  };

  const handlePageChange = (nextPage: number) => {
    setPage(nextPage);
    runFetch({ page: nextPage });
  };

  const MainHeading = headingLevel;
  const popularHeadingTag = mode === 'vehicle' ? 'h2' : 'h2';
  const showPopularSection =
    data.popularAndBestSellers.length > 0 &&
    (data.selection.hasVehicleScope || data.selection.label.length > 0);

  const quickYears = availableYears.slice(0, 8);
  const hasAnyFilter = Boolean(
    makeId || modelId || trimId || year || activeQ || categorySlug || brandId || inStockOnly,
  );

  return (
    <section
      className={`vexp-root ${mode === 'vehicle' ? 'is-vehicle-page' : 'is-hub-page'}`}
      aria-label="انتخابگر هوشمند لوازم یدکی خودرو"
    >
      {/* Quick Iranian car shortcuts — crawlable links + instant interactive selection */}
      <div className="vexp-shortcuts-bar">
        <span className="vexp-shortcuts-label">انتخاب سریع خودروهای پرتقاضا:</span>
        <div className="vexp-shortcuts-list" role="list">
          {POPULAR_IRANIAN_VEHICLE_SHORTCUTS.map((shortcut) => {
            const normModel = normalizeVehicleKey(shortcut.modelHint);
            const normTrim = normalizeVehicleKey(shortcut.trimHint ?? '');
            let href = shortcut.directHref ?? `/vehicles?q=${encodeURIComponent(shortcut.label)}`;
            for (const mk of data.tree) {
              for (const mdl of mk.models) {
                if (
                  normalizeVehicleKey(mdl.name) === normModel ||
                  normalizeVehicleKey(mdl.name).startsWith(`${normModel} `)
                ) {
                  if (normTrim) {
                    const matchedTrim = mdl.trims.find(
                      (t) =>
                        normalizeVehicleKey(t.name) === normTrim ||
                        normalizeVehicleKey(t.name).includes(normTrim),
                    );
                    href =
                      matchedTrim?.href ??
                      vehicleTrimHref(mk.name, mdl.name, shortcut.trimHint ?? '');
                  } else {
                    href = mdl.href;
                  }
                  break;
                }
              }
            }
            const active =
              (data.selection.model &&
                normalizeVehicleKey(data.selection.model.name).includes(normModel) &&
                (!normTrim ||
                  (data.selection.trim &&
                    normalizeVehicleKey(data.selection.trim.name).includes(normTrim)))) ||
              (activeQ && normalizeVehicleKey(activeQ) === normalizeVehicleKey(shortcut.label));

            return (
              <a
                key={shortcut.id}
                href={href}
                className={`vexp-shortcut-chip ${active ? 'is-active' : ''}`}
                onClick={(e) => {
                  if (!isPlainLeftClick(e)) return;
                  e.preventDefault();
                  handleShortcutClick(shortcut);
                }}
              >
                {shortcut.label}
              </a>
            );
          })}
        </div>
      </div>

      {/* Smart Search + 4-Step Cascading Selector Card */}
      <div className="vexp-selector-card">
        <div className="vexp-selector-header">
          <div>
            <span className="eyebrow">انتخابگر هوشمند لوازم یدکی هر خودرو</span>
            <MainHeading className="vexp-selector-title">
              سازنده، مدل، تیپ و سال ساخت خودرو را انتخاب کنید
            </MainHeading>
          </div>
          <form className="vexp-search-form" onSubmit={handleSearchSubmit} role="search">
            <input
              type="search"
              className="vexp-search-input"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder='مثلاً «پژو ۲۰۶ تیپ ۵»، «پراید» یا «لنت ۲۰۶»'
              aria-label="جست‌وجوی خودرو یا قطعه"
            />
            <button type="submit" className="button button-primary vexp-search-btn">
              جست‌وجو
            </button>
          </form>
        </div>

        {/* 4-Step Smart Selector Grid */}
        <div className="vexp-steps-grid">
          {/* Step 1: Make */}
          <div className="vexp-step-box">
            <div className="vexp-step-head">
              <span className="vexp-step-num">۱</span>
              <span className="vexp-step-label">سازنده خودرو</span>
            </div>
            <div className="vexp-pill-group">
              <button
                type="button"
                className={`vexp-select-pill ${!makeId ? 'is-active' : ''}`}
                onClick={() => handleSelectMake('')}
              >
                همه سازندگان
              </button>
              {data.tree.map((make) => {
                const isActive = make.id === makeId;
                return (
                  <a
                    key={make.id}
                    href={make.href || vehicleMakeHref(make.name)}
                    className={`vexp-select-pill ${isActive ? 'is-active' : ''}`}
                    onClick={(e) => {
                      if (!isPlainLeftClick(e)) return;
                      e.preventDefault();
                      handleSelectMake(make.id);
                    }}
                  >
                    <span>{make.name}</span>
                    {make.productCount > 0 && (
                      <small className="vexp-pill-count">{formatPersianNumber(make.productCount)}</small>
                    )}
                  </a>
                );
              })}
            </div>
          </div>

          {/* Step 2: Model */}
          <div className="vexp-step-box">
            <div className="vexp-step-head">
              <span className="vexp-step-num">۲</span>
              <span className="vexp-step-label">مدل خودرو</span>
            </div>
            <div className="vexp-pill-group">
              {visibleModels.length === 0 ? (
                <span className="vexp-step-empty">مدلی ثبت نشده است</span>
              ) : (
                visibleModels.map(({ make, model }) => {
                  const isActive = model.id === modelId;
                  return (
                    <a
                      key={model.id}
                      href={model.href}
                      className={`vexp-select-pill ${isActive ? 'is-active' : ''}`}
                      onClick={(e) => {
                        if (!isPlainLeftClick(e)) return;
                        e.preventDefault();
                        handleSelectModel(make, model);
                      }}
                    >
                      <span>{model.name}</span>
                      {model.productCount > 0 && (
                        <small className="vexp-pill-count">
                          {formatPersianNumber(model.productCount)}
                        </small>
                      )}
                    </a>
                  );
                })
              )}
            </div>
          </div>

          {/* Step 3: Trim / Tip */}
          <div className="vexp-step-box">
            <div className="vexp-step-head">
              <span className="vexp-step-num">۳</span>
              <span className="vexp-step-label">تیپ خودرو</span>
            </div>
            <div className="vexp-pill-group">
              {!selectedModelObj ? (
                <span className="vexp-step-empty">ابتدا مدل خودرو را انتخاب کنید</span>
              ) : availableTrims.length === 0 ? (
                <span className="vexp-step-empty">تمام تیپ‌های این مدل (بدون تفکیک تیپ)</span>
              ) : (
                <>
                  <button
                    type="button"
                    className={`vexp-select-pill ${!trimId ? 'is-active' : ''}`}
                    onClick={() => handleSelectTrim(null)}
                  >
                    همهٔ تیپ‌ها
                  </button>
                  {availableTrims.map((trim) => {
                    const isActive = trim.id === trimId;
                    return (
                      <a
                        key={trim.id}
                        href={trim.href}
                        className={`vexp-select-pill ${isActive ? 'is-active' : ''}`}
                        onClick={(e) => {
                          if (!isPlainLeftClick(e)) return;
                          e.preventDefault();
                          handleSelectTrim(trim);
                        }}
                      >
                        <span>{trim.name}</span>
                        {trim.productCount > 0 && (
                          <small className="vexp-pill-count">
                            {formatPersianNumber(trim.productCount)}
                          </small>
                        )}
                      </a>
                    );
                  })}
                </>
              )}
            </div>
          </div>

          {/* Step 4: Jalali Production Year */}
          <div className="vexp-step-box">
            <div className="vexp-step-head">
              <span className="vexp-step-num">۴</span>
              <span className="vexp-step-label">سال ساخت (شمسی)</span>
            </div>
            {!selectedModelObj ? (
              <span className="vexp-step-empty">پس از انتخاب مدل، سال ساخت را مشخص کنید</span>
            ) : (
              <div className="vexp-year-picker">
                {selectedModelObj.productionFrom && selectedModelObj.productionTo && (
                  <p className="vexp-year-range">
                    بازهٔ تولید: {toPersianDigits(String(selectedModelObj.productionFrom))} تا{' '}
                    {toPersianDigits(String(selectedModelObj.productionTo))}
                  </p>
                )}
                <div className="vexp-pill-group">
                  <button
                    type="button"
                    className={`vexp-select-pill is-sm ${!year ? 'is-active' : ''}`}
                    onClick={() => handleSelectYear('')}
                  >
                    همه سال‌ها
                  </button>
                  {quickYears.map((yr) => {
                    const yrStr = String(yr);
                    return (
                      <button
                        key={yr}
                        type="button"
                        className={`vexp-select-pill is-sm ${year === yrStr ? 'is-active' : ''}`}
                        onClick={() => handleSelectYear(yrStr)}
                      >
                        {toPersianDigits(yrStr)}
                      </button>
                    );
                  })}
                </div>
                {availableYears.length > 0 && (
                  <select
                    className="vexp-year-select"
                    aria-label="انتخاب سال ساخت شمسی"
                    value={year}
                    onChange={(e) => handleSelectYear(e.target.value)}
                  >
                    <option value="">همهٔ سال‌های ساخت</option>
                    {availableYears.map((yr) => (
                      <option key={yr} value={String(yr)}>
                        مدل {toPersianDigits(String(yr))}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Active Selection Summary + Direct SEO Page Link + Reset */}
        <div className="vexp-summary-bar" aria-live="polite">
          <div className="vexp-summary-info">
            <strong>{data.selection.label}</strong>
            <span className="vexp-summary-count">
              {formatPersianNumber(data.meta.total)} قطعه
            </span>
            {data.selection.yearInProductionRange === true && (
              <span className="vexp-year-ok"><UiIcon name="check" size={13} /> در بازهٔ تولید این خودرو</span>
            )}
            {loading && <span className="vexp-loading-pill">در حال به‌روزرسانی…</span>}
          </div>
          <div className="vexp-summary-actions">
            {data.selection.hasVehicleScope && data.selection.href !== '/vehicles' && (
              <a className="vexp-seo-link" href={data.selection.href}>
                <UiIcon name="arrow-left" size={14} /> صفحهٔ اختصاصی {data.selection.label}
              </a>
            )}
            {hasAnyFilter && (
              <button type="button" className="vexp-reset-btn" onClick={handleResetAll}>
                پاک کردن فیلترها
              </button>
            )}
          </div>
        </div>

        {data.selection.yearInProductionRange === false && data.selection.year && (
          <p className="vexp-year-warning" role="status">
            سال انتخاب‌شده ({toPersianDigits(String(data.selection.year))}) خارج از بازهٔ تولید ثبت‌شدهٔ
            این خودرو است؛ قطعات عمومی و سازگار مدل نمایش داده شده‌اند.
          </p>
        )}
        {errorNotice && (
          <p className="vexp-error-note" role="alert">
            {errorNotice}
          </p>
        )}
      </div>

      {/* Sibling Trims Quick Switcher (great for UX & deep SEO linking) */}
      {data.siblingTrims.length > 0 && (
        <nav className="vexp-sibling-trims" aria-label="انتخاب تیپ‌های دیگر همین خودرو">
          <span className="vexp-sibling-label">تیپ‌های {data.selection.model?.name ?? 'این خودرو'}:</span>
          <div className="vexp-sibling-list">
            {data.selection.model && (
              <a
                href={`/vehicle/${encodeURIComponent(data.selection.model.slug)}`}
                className={`vexp-select-pill is-sm ${!data.selection.trim ? 'is-active' : ''}`}
                onClick={(e) => {
                  if (!isPlainLeftClick(e)) return;
                  e.preventDefault();
                  handleSelectTrim(null);
                }}
              >
                همهٔ تیپ‌ها
              </a>
            )}
            {data.siblingTrims.map((trim) => (
              <a
                key={trim.id}
                href={trim.href}
                className={`vexp-select-pill is-sm ${trim.isSelected || trim.id === trimId ? 'is-active' : ''}`}
                onClick={(e) => {
                  if (!isPlainLeftClick(e)) return;
                  e.preventDefault();
                  handleSelectTrim(trim);
                }}
              >
                {trim.name}
              </a>
            ))}
          </div>
        </nav>
      )}

      {/* «قطعات پرمصرف و پرفروش این خودرو» — High-consumption & Best-sellers showcase */}
      {showPopularSection && (
        <section className="vexp-popular-section" aria-label="قطعات پرمصرف و پرفروش این خودرو">
          <div className="vexp-section-head">
            <div>
              <span className="eyebrow">پیشنهاد ویژه و پرتقاضای بازار</span>
              {popularHeadingTag === 'h2' ? (
                <h2>
                  {data.selection.hasVehicleScope
                    ? `قطعات پرمصرف و پرفروش ${data.selection.label}`
                    : 'قطعات پرمصرف و پرفروش خودروهای ایرانی'}
                </h2>
              ) : (
                <h3>
                  {data.selection.hasVehicleScope
                    ? `قطعات پرمصرف و پرفروش ${data.selection.label}`
                    : 'قطعات پرمصرف و پرفروش خودروهای ایرانی'}
                </h3>
              )}
              <p>
                قطعاتی که بیشترین گردش فروش و مصرف روزانه را برای این خودرو دارند؛ برای استعلام قیمت
                روز و موجودی فوری با {storeName} در تماس باشید.
              </p>
            </div>
            <span className="vexp-popular-badge">
              <UiIcon name="flame" size={15} /> {formatPersianNumber(data.popularAndBestSellers.length)} قطعهٔ منتخب
            </span>
          </div>
          <div className="vexp-popular-grid">
            {data.popularAndBestSellers.map((product) => (
              <ProductCard
                key={`pop-${product.slug}`}
                product={explorerToCardProduct(product)}
                heading="h3"
                contact={contact}
              />
            ))}
          </div>
        </section>
      )}

      {/* Scoped Category / Brand / In-Stock Filter Bar */}
      <div className="vexp-filter-bar">
        <div className="vexp-cats-row" role="group" aria-label="فیلتر دسته‌بندی قطعات">
          <button
            type="button"
            className={`vexp-filter-chip ${!categorySlug ? 'is-active' : ''}`}
            onClick={() => handleCategoryClick('')}
          >
            همهٔ دسته‌ها
          </button>
          {data.categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              className={`vexp-filter-chip ${categorySlug === cat.slug ? 'is-active' : ''}`}
              onClick={() => handleCategoryClick(cat.slug)}
            >
              <span>{cat.name}</span>
              {cat.productCount > 0 && (
                <small>({formatPersianNumber(cat.productCount)})</small>
              )}
            </button>
          ))}
        </div>

        <div className="vexp-filter-controls">
          {data.brands.length > 0 && (
            <select
              className="vexp-brand-select"
              aria-label="فیلتر برند قطعه"
              value={brandId}
              onChange={(e) => handleBrandChange(e.target.value)}
            >
              <option value="">همهٔ برندها</option>
              {data.brands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                  {b.count > 0 ? ` (${formatPersianNumber(b.count)})` : ''}
                </option>
              ))}
            </select>
          )}
          <label className="vexp-stock-toggle">
            <input
              type="checkbox"
              checked={inStockOnly}
              onChange={handleInStockToggle}
            />
            <span>فقط موجود در انبار</span>
          </label>
        </div>
      </div>

      {/* Main Vehicle Parts Catalog Grid */}
      <div className="vexp-catalog-head">
        <div>
          <h2>{data.selection.heading}</h2>
          <p>
            {formatPersianNumber(data.products.length)} از {formatPersianNumber(data.meta.total)} قطعه
            {data.selection.trim ? ' · شامل قطعات اختصاصی تیپ انتخابی و قطعات سازگار با تمام تیپ‌ها' : ''}
          </p>
        </div>
        {data.selection.trim && (
          <div className="vexp-trim-legend">
            <span className="trim-match-badge is-exact">اختصاصی تیپ</span>
            <span className="trim-match-badge is-all">سازگار با تمام تیپ‌ها</span>
          </div>
        )}
      </div>

      {data.products.length > 0 ? (
        <>
          <div className="vexp-products-grid" aria-busy={loading}>
            {data.products.map((product) => (
              <ProductCard
                key={product.slug}
                product={explorerToCardProduct(product)}
                heading="h3"
                contact={contact}
              />
            ))}
          </div>
          {data.meta.totalPages > 1 && (
            <nav className="vexp-pagination" aria-label="صفحه‌بندی قطعات خودرو">
              <button
                type="button"
                className="button button-outline"
                disabled={page <= 1 || loading}
                onClick={() => handlePageChange(page - 1)}
              >
                صفحهٔ قبلی
              </button>
              <span>
                صفحهٔ {formatPersianNumber(page)} از {formatPersianNumber(data.meta.totalPages)}
              </span>
              <button
                type="button"
                className="button button-outline"
                disabled={page >= data.meta.totalPages || loading}
                onClick={() => handlePageChange(page + 1)}
              >
                صفحهٔ بعدی
              </button>
            </nav>
          )}
        </>
      ) : hideEmptyCatalogBox && !hasAnyFilter ? null : (
        <div className="vexp-empty-box">
          <h3>قطعه‌ای با فیلتر فعلی برای {data.selection.label} ثبت نشده است</h3>
          <p>
            می‌توانید فیلترها را پاک کنید، یکی از خودروهای پیشنهادی زیر را انتخاب کنید یا برای استعلام
            فوری موجودی انبار با {storeName} تماس بگیرید.
          </p>
          <div className="vexp-empty-actions">
            {hasAnyFilter && (
              <button type="button" className="button button-primary" onClick={handleResetAll}>
                نمایش همهٔ قطعات
              </button>
            )}
            {contact?.tel?.startsWith('tel:') && (
              <a className="button button-outline" href={contact.tel}>
                <UiIcon name="phone" size={15} /> تماس برای استعلام موجودی
              </a>
            )}
          </div>
          {data.suggestionsWhenEmpty.sameMakeModels.length > 0 && (
            <div className="vexp-suggestions-block">
              <strong>سایر مدل‌های {data.selection.make?.name}:</strong>
              <div className="vexp-pill-group">
                {data.suggestionsWhenEmpty.sameMakeModels.map((m) => (
                  <a key={m.id} href={m.href} className="vexp-select-pill is-sm">
                    {m.name}
                  </a>
                ))}
              </div>
            </div>
          )}
          {data.suggestionsWhenEmpty.popularVehicles.length > 0 && (
            <div className="vexp-suggestions-block">
              <strong>خودروهای موجود در کاتالوگ:</strong>
              <div className="vexp-pill-group">
                {data.suggestionsWhenEmpty.popularVehicles.slice(0, 8).map((v) => (
                  <a key={v.slug} href={v.href} className="vexp-select-pill is-sm">
                    {v.modelName}
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
