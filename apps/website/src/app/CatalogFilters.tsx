'use client';

import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { UiIcon } from './UiIcon';

type Filter = { id: string; name: string; slug?: string };
type Vehicle = {
  id: string;
  name: string;
  models: Array<{ id: string; name: string; trims?: Array<{ id: string; name: string }> }>;
};

/**
 * Catalog filter form with auto-apply: choosing a select option or ticking
 * «فقط موجود» navigates immediately — no «اعمال فیلتر» button. The free-text
 * search submits on Enter. Navigation goes through the Next.js router with
 * `scroll: false` so the visitor's scroll position is preserved instead of
 * jumping to the top of the page.
 *
 * Public visitors get search + مدل خودرو + دسته‌بندی + فقط موجود. The make
 * («برند خودرو») and trim («تیپ / موتور») selects are deliberately NOT shown
 * to regular users (they stay available in the admin panel); old links that
 * still carry vehicleMakeId/vehicleTrimId keep working — the params scope
 * the model list and filter results, and «پاک کردن فیلترها» clears them.
 *
 * Inputs are CONTROLLED and this form is mounted exactly once (the page no
 * longer remounts it per query via `key`). Remounting a sticky form on
 * every search/filter navigation left the previous bar painted alongside
 * the new one — the duplicated search box bug. Controlled values update
 * in place from the URL params instead; the free-text box keeps local
 * state so typing is never fought by the prop, and re-syncs whenever the
 * navigated query actually changes (submit, clear, back/forward).
 */
export function CatalogFilters({
  filters,
  params,
}: {
  filters: { categories: Filter[]; vehicles: Vehicle[] };
  params: Record<string, string | undefined>;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);

  const makeId = params.vehicleMakeId ?? '';
  const modelId = params.vehicleModelId ?? '';
  const scopedMakes = makeId
    ? filters.vehicles.filter((make) => make.id === makeId)
    : filters.vehicles;

  // Free-text state: mirror typing locally, adopt the navigated query when
  // the prop changes (render-phase adjustment, React's documented pattern
  // for syncing state with a changing prop without an effect).
  const [queryText, setQueryText] = useState(params.q ?? '');
  const [prevParamQ, setPrevParamQ] = useState(params.q);
  if (prevParamQ !== params.q) {
    setPrevParamQ(params.q);
    setQueryText(params.q ?? '');
  }

  const apply = () => {
    const form = formRef.current;
    if (!form) return;
    const query = new URLSearchParams();
    for (const [key, value] of new FormData(form).entries()) {
      const text = String(value).trim();
      if (text) query.set(key, text);
    }
    router.push(query.toString() ? `/?${query.toString()}` : '/', { scroll: false });
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    apply();
  };

  return (
    <form ref={formRef} className="catalog-filters" onSubmit={onSubmit}>
      {/* Multi-model filter arriving from a vehicle story logo: carried as a
          hidden field so search/category changes keep it (apply() rebuilds
          the URL from FormData). The single-model selects above still work
          alongside it — the API unions both. */}
      {params.vehicleModelIds && (
        <input type="hidden" name="vehicleModelIds" value={params.vehicleModelIds} />
      )}
      <label className="search-field">
        <span><UiIcon name="search" size={17} /></span>
        <input
          name="q"
          value={queryText}
          onChange={(event) => setQueryText(event.target.value)}
          placeholder="نام قطعه یا شماره فنی..."
        />
      </label>
      {/* Hidden on phones via CSS (.filter-vehicle) to keep the filter bar
          a single tidy row — display:none only; the select and its options
          stay in the DOM for SEO. */}
      <select name="vehicleModelId" className="filter-vehicle" value={modelId} onChange={apply}>
        <option value="">مدل خودرو</option>
        {scopedMakes.flatMap((make) =>
          make.models.map((model) => (
            <option key={model.id} value={model.id}>
              {make.name} · {model.name}
            </option>
          )),
        )}
      </select>
      <select name="categoryId" value={params.categoryId ?? ''} onChange={apply}>
        <option value="">دسته‌بندی</option>
        {filters.categories.map((item) => (
          <option key={item.id} value={item.id}>
            {item.name}
          </option>
        ))}
      </select>
      <label className="check-field">
        <input
          type="checkbox"
          name="inStock"
          value="true"
          checked={params.inStock === 'true'}
          onChange={apply}
        />{' '}
        فقط موجود
      </label>
      {(() => {
        const active = [
          params.q,
          params.brandId,
          params.vehicleMakeId,
          params.vehicleModelId,
          params.vehicleModelIds,
          params.vehicleTrimId,
          params.categoryId,
          params.inStock,
        ].some(Boolean);
        if (!active) return null;
        return (
          <button
            type="button"
            className="clear-filter"
            aria-label="پاک کردن فیلترها"
            onClick={() => router.push('/', { scroll: false })}
          >
            <UiIcon name="x" size={14} />{' '}
            <span className="clear-filter-label">پاک کردن فیلترها</span>
          </button>
        );
      })()}
    </form>
  );
}
