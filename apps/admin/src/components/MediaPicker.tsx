import { useEffect, useMemo, useState } from 'react';
import { formatPersianNumber } from '@salimvand/shared';
import { api } from '../lib/api';
import { MediaImage } from './MediaImage';
import { PwBadge, PwButton, PwIcon } from './products-ui';
import '../media-workspace.css';

export type PickerItem = {
  id: string;
  path: string;
  alt?: string | null;
  isPrimary?: boolean;
  kind?: 'product' | 'site';
  label?: string;
  product?: { id: string; name: string } | null;
};

/**
 * Modal media library used wherever an operator picks an existing file
 * instead of uploading a new one: the store logo / favicon in settings and
 * attaching images to products. Lists every server media item (product
 * images + site assets) exactly like the media page.
 */
export function MediaPicker({
  open,
  title,
  onClose,
  onSelect,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  onSelect: (item: PickerItem) => void;
}) {
  const [items, setItems] = useState<PickerItem[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [filterKind, setFilterKind] = useState<'all' | 'product' | 'site'>('all');

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setError('');
    setQuery('');
    setFilterKind('all');
    api<{ data: PickerItem[] }>('/media')
      .then((result) => setItems(result.data))
      .catch((cause: Error) => setError(cause.message))
      .finally(() => setLoading(false));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const filtered = useMemo(() => {
    const value = query.trim().toLocaleLowerCase('fa');
    return items.filter((item) => {
      const isSite = item.kind === 'site' || !item.product;
      if (filterKind === 'product' && isSite) return false;
      if (filterKind === 'site' && !isSite) return false;
      if (!value) return true;
      return `${item.product?.name ?? ''} ${item.label ?? ''} ${item.alt ?? ''} ${item.path}`
        .toLocaleLowerCase('fa')
        .includes(value);
    });
  }, [items, query, filterKind]);

  if (!open) return null;
  return (
    <div
      className="picker-overlay mws-picker-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="picker-modal mws-picker-modal">
        <header>
          <b>{title}</b>
          <button
            type="button"
            className="picker-close mws-picker-close"
            onClick={onClose}
            aria-label="بستن"
          >
            <PwIcon name="x" size={15} />
          </button>
        </header>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <label className="picker-search mws-picker-search" style={{ flex: '1 1 240px' }}>
            <PwIcon name="search" size={15} />
            <input
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="جست‌وجو در رسانه‌ها…"
            />
          </label>
          <div style={{ display: 'inline-flex', gap: 6 }}>
            <PwButton
              size="sm"
              variant={filterKind === 'all' ? 'primary' : 'secondary'}
              onClick={() => setFilterKind('all')}
            >
              همه
            </PwButton>
            <PwButton
              size="sm"
              variant={filterKind === 'product' ? 'primary' : 'secondary'}
              onClick={() => setFilterKind('product')}
            >
              محصولات
            </PwButton>
            <PwButton
              size="sm"
              variant={filterKind === 'site' ? 'primary' : 'secondary'}
              onClick={() => setFilterKind('site')}
            >
              سایت
            </PwButton>
          </div>
        </div>

        {error && <p className="picker-empty mws-picker-error">{error}</p>}
        {loading ? (
          <div className="picker-grid">
            <div className="skeleton-block" />
            <div className="skeleton-block" />
            <div className="skeleton-block" />
          </div>
        ) : filtered.length ? (
          <div className="picker-grid">
            {filtered.map((item) => (
              <button
                type="button"
                key={item.id}
                className="picker-item mws-picker-item"
                onClick={() => {
                  onSelect(item);
                  onClose();
                }}
                title={item.alt ?? item.product?.name ?? item.label ?? item.path}
              >
                <MediaImage src={item.path} alt={item.alt ?? item.label ?? 'رسانه'} />
                <span>{item.product?.name ?? item.label ?? 'رسانهٔ سایت'}</span>
                {item.isPrimary && !item.kind && <small>تصویر اصلی</small>}
                {item.kind === 'site' && <small>رسانهٔ سایت</small>}
              </button>
            ))}
          </div>
        ) : (
          <p className="picker-empty">
            {items.length
              ? 'رسانه‌ای با این جست‌وجو پیدا نشد.'
              : 'هنوز رسانه‌ای بارگذاری نشده است — ابتدا از صفحهٔ «رسانه‌ها» فایل اضافه کنید.'}
          </p>
        )}

        <footer>
          <PwBadge tone="neutral">{formatPersianNumber(filtered.length)} فایل قابل انتخاب</PwBadge>
          <PwButton variant="secondary" size="sm" onClick={onClose}>
            انصراف
          </PwButton>
        </footer>
      </div>
    </div>
  );
}
