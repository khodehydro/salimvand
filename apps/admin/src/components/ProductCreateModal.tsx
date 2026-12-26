import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createEan13, extractAparatVideoId, formatPersianNumber } from '@salimvand/shared';
import { FaNumberInput } from './FaNumberInput';
import { basketLabel, locationLabel } from '../lib/location-label';
import { api } from '../lib/api';
import { MediaPicker, type PickerItem } from './MediaPicker';
import { PwIcon, PwIconButton } from './products-ui';
import '../product-create-workspace.css';

/**
 * Unified product registration window: catalog entry, inventory item,
 * vehicle compatibility and the optional Aparat video are filled in one
 * place and saved once — registering a product in the warehouse IS
 * registering it in the catalog IS publishing it to the website.
 *
 * Every list the form depends on (category, supplier, brand, shelf, basket,
 * vehicle make/model/trim) can be extended from the same window: the «+»
 * next to the field opens a small inline form, the new record is saved,
 * selected at once, and the parent page is asked to reload its lists.
 */
type Option = { id: string; name: string };
type Location = {
  id: string;
  name: string;
  code: string;
  type: string;
  parentId?: string | null;
  parent?: { name: string } | null;
};
type VehicleMake = {
  id: string;
  name: string;
  models: Array<{ id: string; name: string; trims: Array<{ id: string; name: string }> }>;
};

const emptyBasic = {
  name: '',
  categoryId: '',
  supplierId: '',
  description: '',
  partNumber: '',
  status: 'active',
  priceDisplay: 'inherit',
  seoTitle: '',
  seoDescription: '',
  seoKeywords: '',
};
const emptyItem = {
  brandId: '',
  barcode: '',
  supplierId: '',
  salePrice: '',
  purchasePrice: '',
  minStock: '',
  locationId: '',
  basketId: '',
  initialQuantity: '',
};

/** A stock line is worth sending when ANY of its fields was touched. */
function lineHasContent(entry: typeof emptyItem): boolean {
  return Boolean(
    entry.brandId ||
      entry.supplierId ||
      entry.locationId ||
      entry.basketId ||
      entry.barcode.trim() ||
      Number(entry.purchasePrice) > 0 ||
      Number(entry.salePrice) > 0 ||
      Number(entry.minStock) > 0 ||
      Number(entry.initialQuantity) > 0,
  );
}

/** Lists from the parent win; records created here (not yet reloaded) are kept. */
function mergeById<T extends { id: string }>(incoming: T[], current: T[]): T[] {
  return [...incoming, ...current.filter((entry) => !incoming.some((item) => item.id === entry.id))];
}

/** Short default codes for quick-created records; the operator may edit them. */
const randomCode = (prefix: string) =>
  `${prefix}${Math.floor(100 + Math.random() * 900)}`;

const PRICE_DISPLAY_LABEL: Record<string, string> = {
  inherit: 'مطابق تنظیم سایت',
  show: 'نمایش قیمت',
  hide: 'استعلام قیمت',
};

type QuickField = {
  key: string;
  label: string;
  placeholder?: string;
  required?: boolean;
  dir?: 'ltr' | 'rtl';
  defaultValue?: string;
  pattern?: string;
  title?: string;
};

function Section({
  step,
  title,
  hint,
  optional = false,
  children,
}: {
  step: number;
  title: string;
  hint?: string;
  optional?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="pcw-section">
      <header className="pcw-section-head">
        <span className="pcw-step">{formatPersianNumber(step)}</span>
        <div className="pcw-section-titles">
          <h3>
            <span>{title}</span>
            {optional && <span className="pcw-badge">اختیاری</span>}
          </h3>
          {hint && <p>{hint}</p>}
        </div>
      </header>
      <div className="pcw-section-body">{children}</div>
    </section>
  );
}

/** «+» next to a list: opens or closes the inline form for that list. */
function QuickToggle({
  label,
  open,
  disabled = false,
  onToggle,
}: {
  label: string;
  open: boolean;
  disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className={`pcw-quick-btn ${open ? 'is-open' : ''}`}
      aria-label={label}
      title={label}
      aria-expanded={open}
      disabled={disabled}
      onClick={onToggle}
    >
      <PwIcon name={open ? 'x' : 'plus'} size={14} />
    </button>
  );
}

/** Inline form for a simple record (category, supplier, brand, shelf, basket). */
function QuickCreate({
  title,
  fields,
  submitLabel,
  busy,
  error,
  onSubmit,
  onCancel,
}: {
  title: string;
  fields: QuickField[];
  submitLabel: string;
  busy: boolean;
  error: string;
  onSubmit: (values: Record<string, string>) => void;
  onCancel: () => void;
}) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.map((field) => [field.key, field.defaultValue ?? ''])),
  );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit(values);
  };
  return (
    <form className="pcw-quick" onSubmit={submit} aria-label={title}>
      <div className="pcw-quick-head">
        <PwIcon name="plus" size={13} />
        <b>{title}</b>
      </div>
      <div className="pcw-quick-fields">
        {fields.map((field) => (
          <label className="pcw-field" key={field.key}>
            <span>
              {field.label}
              {field.required ? ' *' : ''}
            </span>
            <input
              dir={field.dir ?? 'rtl'}
              value={values[field.key] ?? ''}
              placeholder={field.placeholder}
              required={field.required}
              pattern={field.pattern}
              title={field.title}
              onChange={(event) =>
                setValues((current) => ({ ...current, [field.key]: event.target.value }))
              }
            />
          </label>
        ))}
      </div>
      {error && (
        <p className="pcw-quick-error" role="alert">
          {error}
        </p>
      )}
      <div className="pcw-quick-actions">
        <button type="button" className="pcw-btn pcw-btn--ghost" disabled={busy} onClick={onCancel}>
          انصراف
        </button>
        <button type="submit" className="pcw-btn pcw-btn--primary" disabled={busy}>
          <PwIcon name="check" size={13} />
          <span>{busy ? 'در حال ثبت…' : submitLabel}</span>
        </button>
      </div>
    </form>
  );
}

/** Inline form for a vehicle: pick or create the make, then the model, optional trim. */
function QuickVehicle({
  makes,
  busy,
  error,
  onSubmit,
  onCancel,
}: {
  makes: VehicleMake[];
  busy: boolean;
  error: string;
  onSubmit: (values: { makeId: string; newMake: string; model: string; trim: string }) => void;
  onCancel: () => void;
}) {
  const [makeId, setMakeId] = useState(makes[0]?.id ?? '__new__');
  const [newMake, setNewMake] = useState('');
  const [model, setModel] = useState('');
  const [trim, setTrim] = useState('');
  return (
    <form
      className="pcw-quick"
      aria-label="افزودن خودرو"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit({ makeId, newMake, model, trim });
      }}
    >
      <div className="pcw-quick-head">
        <PwIcon name="plus" size={13} />
        <b>افزودن خودرو به فهرست سازگاری</b>
      </div>
      <div className="pcw-quick-fields">
        <label className="pcw-field">
          <span>برند خودرو</span>
          <select value={makeId} onChange={(event) => setMakeId(event.target.value)}>
            {makes.map((make) => (
              <option value={make.id} key={make.id}>
                {make.name}
              </option>
            ))}
            <option value="__new__">برند جدید…</option>
          </select>
        </label>
        {makeId === '__new__' && (
          <label className="pcw-field">
            <span>نام برند جدید *</span>
            <input value={newMake} required onChange={(event) => setNewMake(event.target.value)} placeholder="مثلاً ایران خودرو" />
          </label>
        )}
        <label className="pcw-field">
          <span>مدل *</span>
          <input value={model} required onChange={(event) => setModel(event.target.value)} placeholder="مثلاً ۲۰۶" />
        </label>
        <label className="pcw-field">
          <span>تیپ (اختیاری)</span>
          <input value={trim} onChange={(event) => setTrim(event.target.value)} placeholder="خالی = همهٔ تیپ‌ها" />
        </label>
      </div>
      {error && (
        <p className="pcw-quick-error" role="alert">
          {error}
        </p>
      )}
      <div className="pcw-quick-actions">
        <button type="button" className="pcw-btn pcw-btn--ghost" disabled={busy} onClick={onCancel}>
          انصراف
        </button>
        <button type="submit" className="pcw-btn pcw-btn--primary" disabled={busy}>
          <PwIcon name="check" size={13} />
          <span>{busy ? 'در حال ثبت…' : 'ثبت و افزودن به سازگاری'}</span>
        </button>
      </div>
    </form>
  );
}

function Check({ ok, label, optional = false }: { ok: boolean; label: string; optional?: boolean }) {
  const state = ok ? 'is-ok' : optional ? 'is-muted' : 'is-todo';
  return (
    <li className={`pcw-check ${state}`}>
      <span className="pcw-check-dot" aria-hidden="true">
        <PwIcon name={ok ? 'check' : optional ? 'minus' : 'alert'} size={12} />
      </span>
      <span>{label}</span>
    </li>
  );
}

/** Which inline form is open: one at a time, keyed by list and stock line. */
type QuickKey =
  | 'category'
  | 'supplier'
  | 'vehicle'
  | `brand-${number}`
  | `shelf-${number}`
  | `basket-${number}`;

export function ProductCreateModal({
  open,
  onClose,
  onCreated,
  onOptionsChanged,
  categories,
  brands,
  locations,
  vehicles,
  suppliers: initialSuppliers,
  inline = false,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (message: string) => void;
  /** Called after a list record is created here, so the parent reloads its lists. */
  onOptionsChanged?: () => void;
  categories: Option[];
  brands: Option[];
  locations: Location[];
  vehicles: VehicleMake[];
  suppliers?: Option[];
  inline?: boolean;
}) {
  const [basic, setBasic] = useState(emptyBasic);
  const [items, setItems] = useState([{ ...emptyItem }]);
  const [suppliers, setSuppliers] = useState<Option[]>(initialSuppliers ?? []);
  const [catList, setCatList] = useState<Option[]>(categories);
  const [brandList, setBrandList] = useState<Option[]>(brands);
  const [locList, setLocList] = useState<Location[]>(locations);
  const [vehicleList, setVehicleList] = useState<VehicleMake[]>(vehicles);
  const [aparat, setAparat] = useState('');
  const [quick, setQuick] = useState<QuickKey | null>(null);
  const [quickBusy, setQuickBusy] = useState(false);
  const [quickError, setQuickError] = useState('');

  useEffect(() => {
    if (initialSuppliers?.length) {
      setSuppliers(initialSuppliers);
    } else {
      api<{ data: Option[] }>('/suppliers')
        .then((res) => setSuppliers(res.data))
        .catch(() => {});
    }
  }, [initialSuppliers]);
  useEffect(() => setCatList((current) => mergeById(categories, current)), [categories]);
  useEffect(() => setBrandList((current) => mergeById(brands, current)), [brands]);
  useEffect(() => setLocList((current) => mergeById(locations, current)), [locations]);
  useEffect(() => setVehicleList((current) => mergeById(vehicles, current)), [vehicles]);

  const updateItem = (index: number, patch: Partial<typeof emptyItem>) =>
    setItems((current) => current.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)));
  const [compat, setCompat] = useState<Array<{ modelId: string; trimId: string }>>([]);
  const [pickModel, setPickModel] = useState('');
  const [pickTrim, setPickTrim] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [imageFiles, setImageFiles] = useState<File[]>([]);
  const [selectedImages, setSelectedImages] = useState<PickerItem[]>([]);
  const imageUrlList = imageUrl
    .split(/[\n,]/)
    .map((value) => value.trim())
    .filter(Boolean);
  const removeImageUrl = (url: string) =>
    setImageUrl(imageUrlList.filter((value) => value !== url).join('\n'));
  const [pickerOpen, setPickerOpen] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const aparatRef = useRef<HTMLInputElement>(null);

  const models = useMemo(
    () => vehicleList.flatMap((make) => make.models.map((model) => ({ ...model, make: make.name }))),
    [vehicleList],
  );
  // Placement: shelves are every non-basket location, and a basket can only
  // be chosen for the shelf that owns it.
  const shelves = useMemo(() => locList.filter((location) => location.type !== 'basket'), [locList]);
  const baskets = useMemo(() => locList.filter((location) => location.type === 'basket'), [locList]);
  const basketsOf = (shelfId: string) =>
    baskets.filter((basket) => (basket.parentId ?? null) === (shelfId || null));
  const trims = useMemo(
    () => vehicleList.flatMap((make) => make.models).find((model) => model.id === pickModel)?.trims ?? [],
    [vehicleList, pickModel],
  );

  // Aparat: the operator may paste a share link, an embed link or a bare id.
  // Only the id is kept; an empty field simply means "no video".
  const aparatTrimmed = aparat.trim();
  const aparatId = extractAparatVideoId(aparatTrimmed);
  const aparatInvalid = aparatTrimmed !== '' && !aparatId;

  // Display-only derivations for the summary aside.
  const validImageUrlList = imageUrlList.filter((url) => /^https:\/\//i.test(url));
  const imageCount = imageFiles.length + selectedImages.length + validImageUrlList.length;
  const filledLines = items.filter(lineHasContent).length;
  const totalQuantity = items.reduce((sum, entry) => sum + (Number(entry.initialQuantity) || 0), 0);
  const categoryName = catList.find((category) => category.id === basic.categoryId)?.name ?? '';

  // Object URLs for local file previews are created once per file list and
  // revoked when the list changes or the modal unmounts.
  const filePreviews = useMemo(
    () => imageFiles.map((file) => ({ file, url: URL.createObjectURL(file) })),
    [imageFiles],
  );
  useEffect(
    () => () => {
      for (const entry of filePreviews) URL.revokeObjectURL(entry.url);
    },
    [filePreviews],
  );

  if (!open) return null;

  const thumb = filePreviews[0]?.url ?? selectedImages[0]?.path ?? validImageUrlList[0] ?? null;

  const reset = () => {
    setBasic(emptyBasic);
    setItems([{ ...emptyItem }]);
    setCompat([]);
    setPickModel('');
    setPickTrim('');
    setError('');
    setImageUrl('');
    setImageFiles([]);
    setSelectedImages([]);
    setPickerOpen(false);
    setAparat('');
    setQuick(null);
  };

  // ── Quick create: one helper runs the save, selects the new record and
  // tells the parent page to reload. Errors stay inside the open form.
  const toggleQuick = (key: QuickKey) => {
    setQuickError('');
    setQuick((current) => (current === key ? null : key));
  };
  const runQuick = async (work: () => Promise<void>) => {
    setQuickBusy(true);
    setQuickError('');
    try {
      await work();
      setQuick(null);
      onOptionsChanged?.();
    } catch (e) {
      setQuickError((e as Error).message);
    } finally {
      setQuickBusy(false);
    }
  };
  const requireName = (value: string, label: string) => {
    if (!value.trim()) throw new Error(`${label} الزامی است.`);
    return value.trim();
  };

  const quickCategory = (values: Record<string, string>) =>
    runQuick(async () => {
      const name = requireName(values.name, 'نام دسته‌بندی');
      const code = values.code.trim().toUpperCase();
      if (!/^[A-Z0-9_-]{2,10}$/.test(code))
        throw new Error('کد دسته باید ۲ تا ۱۰ نویسهٔ لاتین (A-Z و ۰-۹) باشد.');
      const res = await api<{ data: Option }>('/categories', {
        method: 'POST',
        body: JSON.stringify({ name, code }),
      });
      setCatList((current) => [...current, res.data]);
      setBasic((current) => ({ ...current, categoryId: res.data.id }));
    });

  const selectSupplier = (supplierId: string) => {
    setBasic((current) => ({ ...current, supplierId }));
    setItems((current) =>
      current.map((item, idx) => (idx === 0 && !item.supplierId ? { ...item, supplierId } : item)),
    );
  };
  const quickSupplier = (values: Record<string, string>) =>
    runQuick(async () => {
      const name = requireName(values.name, 'نام تأمین‌کننده');
      const mobile = values.mobile.trim();
      const res = await api<{ data: Option }>('/suppliers', {
        method: 'POST',
        body: JSON.stringify({ name, ...(mobile ? { mobile } : {}) }),
      });
      setSuppliers((current) => [...current, res.data]);
      selectSupplier(res.data.id);
    });

  const quickBrand = (index: number, values: Record<string, string>) =>
    runQuick(async () => {
      const name = requireName(values.name, 'نام برند');
      const res = await api<{ data: Option }>('/brands', {
        method: 'POST',
        body: JSON.stringify({ name }),
      });
      setBrandList((current) => [...current, res.data]);
      updateItem(index, { brandId: res.data.id });
    });

  const quickShelf = (index: number, values: Record<string, string>) =>
    runQuick(async () => {
      const name = requireName(values.name, 'نام قفسه');
      const code = requireName(values.code, 'کد قفسه');
      const res = await api<{ data: Location }>('/locations', {
        method: 'POST',
        body: JSON.stringify({ name, code, type: 'shelf' }),
      });
      setLocList((current) => [...current, res.data]);
      updateItem(index, { locationId: res.data.id, basketId: '' });
    });

  const quickBasket = (index: number, values: Record<string, string>) =>
    runQuick(async () => {
      const shelfId = items[index]?.locationId;
      if (!shelfId) throw new Error('ابتدا قفسهٔ این قلم را انتخاب کنید.');
      const code = requireName(values.code, 'کد سبد');
      const name = values.name.trim();
      const res = await api<{ data: Location }>('/locations', {
        method: 'POST',
        body: JSON.stringify({ name: name || `سبد ${code}`, code, type: 'basket', parentId: shelfId }),
      });
      setLocList((current) => [...current, res.data]);
      updateItem(index, { basketId: res.data.id });
    });

  const quickVehicle = (values: { makeId: string; newMake: string; model: string; trim: string }) =>
    runQuick(async () => {
      let makeId = values.makeId;
      if (makeId === '__new__') {
        const makeName = requireName(values.newMake, 'نام برند خودرو');
        const res = await api<{ data: { id: string; name: string } }>('/vehicles/makes', {
          method: 'POST',
          body: JSON.stringify({ name: makeName }),
        });
        makeId = res.data.id;
        setVehicleList((current) => [...current, { id: makeId, name: res.data.name, models: [] }]);
      }
      const modelName = requireName(values.model, 'نام مدل');
      const modelRes = await api<{ data: { id: string; name: string } }>(
        `/vehicles/makes/${makeId}/models`,
        { method: 'POST', body: JSON.stringify({ name: modelName }) },
      );
      const modelId = modelRes.data.id;
      let trimId = '';
      let trimName = '';
      if (values.trim.trim()) {
        const trimRes = await api<{ data: { id: string; name: string } }>(
          `/vehicles/models/${modelId}/trims`,
          { method: 'POST', body: JSON.stringify({ name: values.trim.trim() }) },
        );
        trimId = trimRes.data.id;
        trimName = trimRes.data.name;
      }
      setVehicleList((current) =>
        current.map((make) =>
          make.id === makeId
            ? {
                ...make,
                models: [
                  ...make.models,
                  {
                    id: modelId,
                    name: modelRes.data.name,
                    trims: trimId ? [{ id: trimId, name: trimName }] : [],
                  },
                ],
              }
            : make,
        ),
      );
      // The new vehicle goes straight into the compatibility list.
      setCompat((current) => [...current, { modelId, trimId }]);
      setPickModel('');
      setPickTrim('');
    });

  const submit = async () => {
    setError('');
    if (!basic.name.trim() || !basic.categoryId) {
      setError('نام محصول و دسته‌بندی برای ثبت الزامی است.');
      nameRef.current?.focus();
      nameRef.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
      return;
    }
    if (aparatInvalid) {
      setError('لینک ویدیوی آپارات معتبر نیست. لینک اشتراک (aparat.com/v/…) یا کد embed را وارد کنید.');
      aparatRef.current?.focus();
      aparatRef.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
      return;
    }
    setBusy(true);
    // Which step failed, if any — the error message tells the operator what
    // was already saved so they do not register the product twice.
    let stage = 'محصول و موجودی';
    try {
      // ONE atomic call: the API creates the catalog row and every stock
      // line inside a single transaction. A failure here means NOTHING was saved.
      const payloadItems = items.filter(lineHasContent).map((entry, index) => ({
        brandId: entry.brandId || undefined,
        supplierId: entry.supplierId || basic.supplierId || undefined,
        barcode: entry.barcode.trim() || createEan13(`${Date.now()}${index}`.slice(-9)),
        purchasePrice: Number(entry.purchasePrice) || 0,
        salePrice: Number(entry.salePrice) || 0,
        minStock: Number(entry.minStock) || 0,
        locationId: entry.locationId || undefined,
        basketId: entry.basketId || undefined,
        initialQuantity: Number(entry.initialQuantity) || 0,
      }));
      const created = await api<{ data: { id: string; name: string; code: string } }>('/products', {
        method: 'POST',
        body: JSON.stringify({
          name: basic.name,
          categoryId: basic.categoryId,
          description: basic.description || null,
          partNumber: basic.partNumber || null,
          status: basic.status,
          priceDisplay: basic.priceDisplay,
          aparatVideoId: aparatId || null,
          seoTitle: basic.seoTitle || null,
          seoDescription: basic.seoDescription || null,
          seoKeywords: basic.seoKeywords
            .split(/[،,]/)
            .map((entry) => entry.trim())
            .filter(Boolean),
          ...(payloadItems.length ? { items: payloadItems } : {}),
        }),
      });
      const productId = created.data.id;
      stage = 'تصاویر';
      for (const url of imageUrlList) {
        await api(`/media/products/${productId}/url`, {
          method: 'POST',
          body: JSON.stringify({ url, alt: basic.name }),
        });
      }
      for (const file of imageFiles) {
        const form = new FormData();
        form.append('file', file);
        form.append('alt', basic.name);
        await api(`/media/products/${productId}/upload`, { method: 'POST', body: form });
      }
      for (const image of selectedImages) {
        await api(`/media/products/${productId}/select`, {
          method: 'POST',
          body: JSON.stringify({ imageId: image.id, alt: image.alt ?? basic.name }),
        });
      }
      stage = 'سازگاری خودرو';
      if (compat.length) {
        await api(`/products/${productId}/compat`, {
          method: 'PUT',
          body: JSON.stringify({
            vehicles: compat.map((entry) => ({
              modelId: entry.modelId,
              trimId: entry.trimId || null,
            })),
          }),
        });
      }
      onCreated(
        `محصول «${created.data.name}» ثبت شد${
          filledLines ? ` — ${formatPersianNumber(filledLines)} قلم انبار با تعداد و قیمت` : ''
        } و روی سایت نمایش داده می‌شود.${
          basic.status === 'active'
            ? ' آگهی آن به‌صورت خودکار در کانال‌های تلگرام و بله هم منتشر می‌شود.'
            : ''
        }`,
      );
      reset();
      onClose();
    } catch (e) {
      const base = (e as Error).message;
      setError(
        stage === 'محصول و موجودی'
          ? `ثبت انجام نشد و چیزی ذخیره نشده است: ${base}`
          : `محصول و موجودی ثبت شد اما ثبت ${stage} ناموفق بود: ${base} — محصول را از لیست محصولات ویرایش کنید.`,
      );
    } finally {
      setBusy(false);
    }
  };

  const quickBrandRow = (index: number) => (
    <>
      <div className="pcw-field pcw-s2">
        <span>برند</span>
        <div className="pcw-select-row">
          <select
            aria-label="برند"
            value={items[index].brandId}
            onChange={(event) => updateItem(index, { brandId: event.target.value })}
          >
            <option value="">بدون برند</option>
            {brandList.map((brand) => (
              <option value={brand.id} key={brand.id}>
                {brand.name}
              </option>
            ))}
          </select>
          <QuickToggle
            label="افزودن برند جدید"
            open={quick === `brand-${index}`}
            onToggle={() => toggleQuick(`brand-${index}`)}
          />
        </div>
      </div>
    </>
  );

  const body = (
    <div
      className={inline ? 'pcw pcw--inline' : 'pcw pcw--modal'}
      role="dialog"
      aria-modal={inline ? undefined : true}
      aria-label="ثبت محصول جدید"
      onClick={(event) => event.stopPropagation()}
    >
      <header className="pcw-head">
        <span className="pcw-head-icon" aria-hidden="true">
          <PwIcon name="package" size={18} />
        </span>
        <div className="pcw-head-titles">
          <h2>ثبت محصول جدید</h2>
          <p>کاتالوگ، موجودی، قیمت و ویدیو در یک مرحله ثبت می‌شوند.</p>
        </div>
        <PwIconButton icon="x" label="بستن" onClick={onClose} />
      </header>

      {error && (
        <div className="pcw-alert" role="alert">
          <PwIcon name="alert" size={16} />
          <span>{error}</span>
        </div>
      )}

      <div className="pcw-body">
        <div className="pcw-main">
          <Section step={1} title="اطلاعات اصلی" hint="نام و دسته‌بندی برای ثبت لازم است.">
            <div className="pcw-grid">
              <label className="pcw-field pcw-s4 is-req">
                <span>نام محصول</span>
                <input
                  ref={nameRef}
                  value={basic.name}
                  onChange={(event) => setBasic({ ...basic, name: event.target.value })}
                  placeholder="مثلاً قاب ستون بالای پژو ۲۰۶"
                />
              </label>
              <div className="pcw-field pcw-s2 is-req">
                <span>دسته‌بندی</span>
                <div className="pcw-select-row">
                  <select
                    aria-label="دسته‌بندی"
                    value={basic.categoryId}
                    onChange={(event) => setBasic({ ...basic, categoryId: event.target.value })}
                  >
                    <option value="">انتخاب دسته‌بندی</option>
                    {catList.map((category) => (
                      <option value={category.id} key={category.id}>
                        {category.name}
                      </option>
                    ))}
                  </select>
                  <QuickToggle
                    label="افزودن دسته‌بندی جدید"
                    open={quick === 'category'}
                    onToggle={() => toggleQuick('category')}
                  />
                </div>
              </div>
              <div className="pcw-field pcw-s3">
                <span>تأمین‌کننده</span>
                <div className="pcw-select-row">
                  <select
                    aria-label="تأمین‌کننده"
                    value={basic.supplierId}
                    onChange={(event) => selectSupplier(event.target.value)}
                  >
                    <option value="">بدون تأمین‌کننده</option>
                    {suppliers.map((s) => (
                      <option value={s.id} key={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  <QuickToggle
                    label="افزودن تأمین‌کنندهٔ جدید"
                    open={quick === 'supplier'}
                    onToggle={() => toggleQuick('supplier')}
                  />
                </div>
              </div>
              <label className="pcw-field pcw-s3">
                <span>وضعیت انتشار</span>
                <select
                  value={basic.status}
                  onChange={(event) => setBasic({ ...basic, status: event.target.value })}
                >
                  <option value="active">فعال (روی سایت)</option>
                  <option value="hidden">مخفی</option>
                </select>
              </label>
            </div>
            {quick === 'category' && (
              <QuickCreate
                title="افزودن دسته‌بندی جدید"
                submitLabel="ثبت دسته‌بندی"
                busy={quickBusy}
                error={quickError}
                fields={[
                  { key: 'name', label: 'نام دسته‌بندی', required: true, placeholder: 'مثلاً لنت و ترمز' },
                  {
                    key: 'code',
                    label: 'کد (لاتین)',
                    required: true,
                    dir: 'ltr',
                    defaultValue: randomCode('CAT'),
                    pattern: '[A-Za-z0-9_\\-]{2,10}',
                    title: '۲ تا ۱۰ نویسهٔ لاتین، عدد، _ یا -',
                  },
                ]}
                onSubmit={(values) => void quickCategory(values)}
                onCancel={() => setQuick(null)}
              />
            )}
            {quick === 'supplier' && (
              <QuickCreate
                title="افزودن تأمین‌کنندهٔ جدید"
                submitLabel="ثبت تأمین‌کننده"
                busy={quickBusy}
                error={quickError}
                fields={[
                  { key: 'name', label: 'نام تأمین‌کننده', required: true },
                  {
                    key: 'mobile',
                    label: 'موبایل (اختیاری)',
                    dir: 'ltr',
                    placeholder: '09xxxxxxxxx',
                    pattern: '09[0-9]{9}',
                    title: 'شمارهٔ موبایل ۱۱ رقمی با ۰۹',
                  },
                ]}
                onSubmit={(values) => void quickSupplier(values)}
                onCancel={() => setQuick(null)}
              />
            )}
          </Section>

          <Section
            step={2}
            title="موجودی و قیمت"
            hint="هر قلم می‌تواند برند، قفسه و قیمت جداگانه داشته باشد."
          >
            {items.map((item, index) => (
              <div className="pcw-item" key={index}>
                <div className="pcw-item-head">
                  <span className="pcw-item-title">
                    {items.length > 1 ? `قلم ${formatPersianNumber(index + 1)}` : 'قلم اصلی'}
                    <small>{brandList.find((brand) => brand.id === item.brandId)?.name ?? 'بدون برند'}</small>
                  </span>
                  {items.length > 1 && (
                    <button
                      type="button"
                      className="pcw-link-danger"
                      onClick={() => setItems((current) => current.filter((_, i) => i !== index))}
                    >
                      <PwIcon name="trash" size={13} />
                      <span>حذف قلم</span>
                    </button>
                  )}
                </div>
                <div className="pcw-grid">
                  {quickBrandRow(index)}
                  <label className="pcw-field pcw-s2">
                    <span>تعداد اولیه</span>
                    <FaNumberInput
                      group={false}
                      value={item.initialQuantity}
                      onChange={(plain) => updateItem(index, { initialQuantity: plain })}
                      placeholder="۰"
                    />
                  </label>
                  <label className="pcw-field pcw-s2">
                    <span>قیمت خرید (ریال)</span>
                    <FaNumberInput
                      value={item.purchasePrice}
                      onChange={(plain) => updateItem(index, { purchasePrice: plain })}
                    />
                  </label>
                  <label className="pcw-field pcw-s2">
                    <span>قیمت فروش (ریال)</span>
                    <FaNumberInput
                      value={item.salePrice}
                      onChange={(plain) => updateItem(index, { salePrice: plain })}
                    />
                  </label>
                  <div className="pcw-field pcw-s2">
                    <span>قفسه</span>
                    <div className="pcw-select-row">
                      <select
                        aria-label="قفسه"
                        value={item.locationId}
                        onChange={(event) =>
                          updateItem(index, { locationId: event.target.value, basketId: '' })
                        }
                      >
                        <option value="">بدون قفسه</option>
                        {shelves.map((location) => (
                          <option value={location.id} key={location.id}>
                            {locationLabel(location)}
                          </option>
                        ))}
                      </select>
                      <QuickToggle
                        label="افزودن قفسهٔ جدید"
                        open={quick === `shelf-${index}`}
                        onToggle={() => toggleQuick(`shelf-${index}`)}
                      />
                    </div>
                  </div>
                  <div className="pcw-field pcw-s2">
                    <span>سبد (اختیاری)</span>
                    <div className="pcw-select-row">
                      <select
                        aria-label="سبد"
                        value={item.basketId}
                        disabled={!item.locationId}
                        onChange={(event) => updateItem(index, { basketId: event.target.value })}
                      >
                        <option value="">بدون سبد</option>
                        {basketsOf(item.locationId).map((basket) => (
                          <option value={basket.id} key={basket.id}>
                            {basketLabel(basket)}
                          </option>
                        ))}
                      </select>
                      <QuickToggle
                        label="افزودن سبد جدید"
                        open={quick === `basket-${index}`}
                        disabled={!item.locationId}
                        onToggle={() => toggleQuick(`basket-${index}`)}
                      />
                    </div>
                  </div>
                </div>
                {quick === `brand-${index}` && (
                  <QuickCreate
                    title="افزودن برند جدید"
                    submitLabel="ثبت برند"
                    busy={quickBusy}
                    error={quickError}
                    fields={[{ key: 'name', label: 'نام برند', required: true }]}
                    onSubmit={(values) => void quickBrand(index, values)}
                    onCancel={() => setQuick(null)}
                  />
                )}
                {quick === `shelf-${index}` && (
                  <QuickCreate
                    title="افزودن قفسهٔ جدید"
                    submitLabel="ثبت قفسه"
                    busy={quickBusy}
                    error={quickError}
                    fields={[
                      { key: 'name', label: 'نام قفسه', required: true, placeholder: 'مثلاً قفسهٔ اصلی' },
                      { key: 'code', label: 'کد', required: true, dir: 'ltr', defaultValue: String(locList.length + 1) },
                    ]}
                    onSubmit={(values) => void quickShelf(index, values)}
                    onCancel={() => setQuick(null)}
                  />
                )}
                {quick === `basket-${index}` && (
                  <QuickCreate
                    title={`افزودن سبد به ${items[index].locationId ? 'قفسهٔ انتخاب‌شده' : 'این قلم'}`}
                    submitLabel="ثبت سبد"
                    busy={quickBusy}
                    error={quickError}
                    fields={[
                      { key: 'code', label: 'کد سبد', required: true, dir: 'ltr', defaultValue: `B${baskets.length + 1}` },
                      { key: 'name', label: 'نام (اختیاری)', placeholder: 'مثلاً سبد ۲' },
                    ]}
                    onSubmit={(values) => void quickBasket(index, values)}
                    onCancel={() => setQuick(null)}
                  />
                )}
              </div>
            ))}
            <button
              type="button"
              className="pcw-add"
              onClick={() => setItems((current) => [...current, { ...emptyItem }])}
            >
              <PwIcon name="plus" size={14} />
              <span>افزودن قلم با برند یا قفسهٔ دیگر</span>
            </button>
          </Section>

          <Section
            step={3}
            title="ویدیوی محصول"
            optional
            hint="لینک ویدیوی آپارات را وارد کنید. اگر ثبت شود، دکمهٔ «پخش ویدیو» روی کارت محصول، صفحهٔ محصول و پست‌های تلگرام و بله نمایش داده می‌شود. ویدیو داخل خود سایت پخش می‌شود."
          >
            <div className="pcw-grid">
              <label className={`pcw-field pcw-s6 ${aparatInvalid ? 'is-invalid' : ''}`}>
                <span>لینک یا کد ویدیوی آپارات</span>
                <div className="pcw-input-icon">
                  <PwIcon name="play" size={14} />
                  <input
                    ref={aparatRef}
                    dir="ltr"
                    value={aparat}
                    onChange={(event) => setAparat(event.target.value)}
                    placeholder="https://www.aparat.com/v/xxxxx"
                    aria-invalid={aparatInvalid}
                  />
                </div>
                <small>
                  {aparatInvalid
                    ? 'لینک معتبر نیست. لینک اشتراک آپارات یا کد embed را وارد کنید.'
                    : aparatId
                      ? `شناسه ویدیو: ${aparatId}`
                      : 'خالی بگذارید اگر ویدیویی ندارید.'}
                </small>
              </label>
            </div>
            {aparatId && (
              <div className="pcw-video">
                <iframe
                  title="پیش‌نمایش ویدیو"
                  src={`https://www.aparat.com/video/video/embed/videohash/${encodeURIComponent(aparatId)}/vt/frame`}
                  allowFullScreen
                />
              </div>
            )}
          </Section>

          <Section
            step={4}
            title="تصاویر"
            optional
            hint="از لینک، آپلود یا کتابخانهٔ رسانه انتخاب کنید. تصاویر به‌صورت فشرده ذخیره می‌شوند."
          >
            <div className="pcw-sources">
              <label className="pcw-field">
                <span>لینک تصویر (https)</span>
                <textarea
                  dir="ltr"
                  value={imageUrl}
                  onChange={(event) => {
                    setImageUrl(event.target.value);
                    setImageFiles([]);
                    setSelectedImages([]);
                  }}
                  placeholder="هر لینک در یک خط"
                  rows={2}
                />
              </label>
              <label className="pcw-field">
                <span>آپلود از سیستم</span>
                <input
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(event) => {
                    setImageFiles(Array.from(event.target.files ?? []));
                    setImageUrl('');
                    setSelectedImages([]);
                  }}
                />
              </label>
              <div className="pcw-field">
                <span>کتابخانهٔ رسانه</span>
                <button type="button" className="pcw-btn pcw-btn--ghost" onClick={() => setPickerOpen(true)}>
                  <PwIcon name="image" size={14} />
                  <span>انتخاب از رسانه‌ها</span>
                </button>
              </div>
            </div>
            {imageCount > 0 && (
              <div className="pcw-previews">
                {filePreviews.map((entry) => (
                  <figure className="pcw-preview" key={`${entry.file.name}-${entry.file.lastModified}`}>
                    <img src={entry.url} alt={entry.file.name} />
                    <figcaption>{entry.file.name}</figcaption>
                    <PwIconButton
                      icon="x"
                      label={`حذف ${entry.file.name}`}
                      className="pcw-preview-x"
                      onClick={() =>
                        setImageFiles((current) => current.filter((file) => file !== entry.file))
                      }
                    />
                  </figure>
                ))}
                {selectedImages.map((image) => (
                  <figure className="pcw-preview" key={image.id}>
                    <img src={image.path} alt={image.alt ?? basic.name} />
                    <figcaption>{image.alt ?? 'رسانهٔ انتخاب‌شده'}</figcaption>
                    <PwIconButton
                      icon="x"
                      label="حذف تصویر"
                      className="pcw-preview-x"
                      onClick={() =>
                        setSelectedImages((current) => current.filter((entry) => entry.id !== image.id))
                      }
                    />
                  </figure>
                ))}
                {validImageUrlList.map((url) => (
                  <figure className="pcw-preview" key={url}>
                    <img src={url} alt={basic.name} />
                    <figcaption>تصویر لینک‌شده</figcaption>
                    <PwIconButton icon="x" label="حذف تصویر" className="pcw-preview-x" onClick={() => removeImageUrl(url)} />
                  </figure>
                ))}
              </div>
            )}
          </Section>

          <Section
            step={5}
            title="سازگاری و مدل خودرو"
            optional
            hint="مدل و تیپ‌هایی که این قطعه برای آن‌ها مناسب است. اگر برند یا مدل در فهرست نیست، با «+» همین‌جا بسازید."
          >
            <div className="pcw-picker">
              <div className="pcw-select-row">
                <select
                  aria-label="مدل خودرو"
                  value={pickModel}
                  onChange={(event) => {
                    setPickModel(event.target.value);
                    setPickTrim('');
                  }}
                >
                  <option value="">انتخاب مدل خودرو</option>
                  {models.map((model) => (
                    <option value={model.id} key={model.id}>
                      {model.make} {model.name}
                    </option>
                  ))}
                </select>
                <QuickToggle
                  label="افزودن برند، مدل یا تیپ خودرو"
                  open={quick === 'vehicle'}
                  onToggle={() => toggleQuick('vehicle')}
                />
              </div>
              <select
                aria-label="تیپ خودرو"
                value={pickTrim}
                disabled={!pickModel || !trims.length}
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
                className="pcw-btn pcw-btn--ghost"
                disabled={!pickModel}
                onClick={() => {
                  if (!pickModel) return;
                  const duplicate = compat.some(
                    (entry) => entry.modelId === pickModel && entry.trimId === pickTrim,
                  );
                  if (!duplicate) setCompat((current) => [...current, { modelId: pickModel, trimId: pickTrim }]);
                  setPickTrim('');
                }}
              >
                <PwIcon name="plus" size={14} />
                <span>افزودن</span>
              </button>
            </div>
            {quick === 'vehicle' && (
              <QuickVehicle
                makes={vehicleList}
                busy={quickBusy}
                error={quickError}
                onSubmit={(values) => void quickVehicle(values)}
                onCancel={() => setQuick(null)}
              />
            )}
            {compat.length > 0 && (
              <div className="pcw-chips">
                {compat.map((entry, index) => {
                  const model = models.find((candidate) => candidate.id === entry.modelId);
                  const trim =
                    model?.trims.find((candidate) => candidate.id === entry.trimId)?.name ?? 'همهٔ تیپ‌ها';
                  return (
                    <span className="pcw-chip" key={`${entry.modelId}-${entry.trimId}-${index}`}>
                      <b>
                        {model?.make} {model?.name}
                      </b>
                      <small>{trim}</small>
                      <PwIconButton
                        icon="x"
                        label="حذف خودرو"
                        className="pcw-chip-x"
                        onClick={() => setCompat((current) => current.filter((_, i) => i !== index))}
                      />
                    </span>
                  );
                })}
              </div>
            )}
          </Section>

          <Section step={6} title="جزئیات و سئو" optional hint="اگر خالی بماند، عنوان و توضیح سئو به‌صورت خودکار ساخته می‌شوند.">
            <div className="pcw-grid">
              <label className="pcw-field pcw-s3">
                <span>شمارهٔ فنی</span>
                <input
                  dir="ltr"
                  value={basic.partNumber}
                  onChange={(event) => setBasic({ ...basic, partNumber: event.target.value })}
                  placeholder="Part Number"
                />
              </label>
              <label className="pcw-field pcw-s3">
                <span>نمایش قیمت در سایت</span>
                <select
                  value={basic.priceDisplay}
                  onChange={(event) => setBasic({ ...basic, priceDisplay: event.target.value })}
                >
                  <option value="inherit">{PRICE_DISPLAY_LABEL.inherit}</option>
                  <option value="show">{PRICE_DISPLAY_LABEL.show}</option>
                  <option value="hide">{PRICE_DISPLAY_LABEL.hide}</option>
                </select>
              </label>
              {items.length === 1 && (
                <label className="pcw-field pcw-s3">
                  <span>بارکد (خالی = خودکار)</span>
                  <input
                    dir="ltr"
                    value={items[0].barcode}
                    onChange={(event) => updateItem(0, { barcode: event.target.value })}
                    placeholder="EAN-13"
                  />
                </label>
              )}
              {items.length === 1 && (
                <label className="pcw-field pcw-s3">
                  <span>آستانهٔ هشدار موجودی</span>
                  <FaNumberInput
                    group={false}
                    value={items[0].minStock}
                    onChange={(plain) => updateItem(0, { minStock: plain })}
                    placeholder="مثلاً ۳"
                  />
                </label>
              )}
              <label className="pcw-field pcw-s6">
                <span>توضیحات</span>
                <textarea
                  value={basic.description}
                  onChange={(event) => setBasic({ ...basic, description: event.target.value })}
                  placeholder="توضیح واقعی و کاربردی قطعه"
                  rows={2}
                />
              </label>
              <label className="pcw-field pcw-s2">
                <span>عنوان سئو</span>
                <input
                  value={basic.seoTitle}
                  onChange={(event) => setBasic({ ...basic, seoTitle: event.target.value })}
                  placeholder="خالی = تولید خودکار"
                />
              </label>
              <label className="pcw-field pcw-s2">
                <span>توضیح سئو</span>
                <input
                  value={basic.seoDescription}
                  onChange={(event) => setBasic({ ...basic, seoDescription: event.target.value })}
                  placeholder="خالی = تولید خودکار"
                />
              </label>
              <label className="pcw-field pcw-s2">
                <span>کلیدواژه‌ها</span>
                <input
                  value={basic.seoKeywords}
                  onChange={(event) => setBasic({ ...basic, seoKeywords: event.target.value })}
                  placeholder="لنت، ترمز، پژو ۲۰۶"
                />
              </label>
            </div>
          </Section>
        </div>

        <aside className="pcw-side" aria-label="خلاصهٔ محصول">
          <div className="pcw-card pcw-card--preview">
            <div className="pcw-thumb">
              {thumb ? <img src={thumb} alt="" /> : <PwIcon name="image" size={26} />}
            </div>
            <b className="pcw-preview-name">{basic.name.trim() || 'نام محصول'}</b>
            <span className="pcw-preview-cat">{categoryName || 'بدون دسته‌بندی'}</span>
            <div className="pcw-tags">
              <span className={`pcw-tag ${basic.status === 'active' ? 'is-ok' : ''}`}>
                {basic.status === 'active' ? 'فعال' : 'مخفی'}
              </span>
              <span className="pcw-tag">{PRICE_DISPLAY_LABEL[basic.priceDisplay] ?? ''}</span>
            </div>
          </div>

          <div className="pcw-card">
            <h4>آمادگی ثبت</h4>
            <ul className="pcw-checklist">
              <Check ok={Boolean(basic.name.trim())} label="نام محصول" />
              <Check ok={Boolean(basic.categoryId)} label="دسته‌بندی" />
              <Check ok={filledLines > 0} label="قلم موجودی با قیمت یا تعداد" optional />
              <Check ok={imageCount > 0} label="تصویر محصول" optional />
              <Check ok={Boolean(aparatId)} label="ویدیوی آپارات" optional />
              <Check ok={compat.length > 0} label="خودروی سازگار" optional />
            </ul>
          </div>

          <div className="pcw-card">
            <h4>خلاصه</h4>
            <dl className="pcw-stats">
              <div>
                <dt>اقلام انبار</dt>
                <dd>{formatPersianNumber(filledLines)}</dd>
              </div>
              <div>
                <dt>تعداد اولیه</dt>
                <dd>{formatPersianNumber(totalQuantity)}</dd>
              </div>
              <div>
                <dt>تصاویر</dt>
                <dd>{formatPersianNumber(imageCount)}</dd>
              </div>
              <div>
                <dt>خودروها</dt>
                <dd>{formatPersianNumber(compat.length)}</dd>
              </div>
            </dl>
          </div>

          <p className="pcw-aside-note">
            <PwIcon name="lock" size={13} />
            <span>قیمت خرید فقط داخلی است و در سایت نمایش داده نمی‌شود.</span>
          </p>
        </aside>
      </div>

      <footer className="pcw-foot">
        <span className="pcw-foot-note">
          {busy ? 'در حال ثبت…' : 'با ثبت، محصول و موجودی در یک تراکنش ذخیره می‌شوند.'}
        </span>
        <div className="pcw-foot-actions">
          <button type="button" className="pcw-btn pcw-btn--ghost" disabled={busy} onClick={onClose}>
            انصراف
          </button>
          <button type="button" className="pcw-btn pcw-btn--primary" disabled={busy} onClick={() => void submit()}>
            <PwIcon name="check" size={14} />
            <span>{busy ? 'در حال ثبت…' : 'ثبت محصول'}</span>
          </button>
        </div>
      </footer>
    </div>
  );

  return (
    <>
      {inline ? (
        <div className="pcw-inline-wrap">{body}</div>
      ) : (
        <div className="modal-backdrop pw-modal-backdrop pcw-backdrop" role="presentation" onClick={onClose}>
          {body}
        </div>
      )}
      <MediaPicker
        open={pickerOpen}
        title="انتخاب تصویر محصول از رسانه‌ها"
        onClose={() => setPickerOpen(false)}
        onSelect={(image) => {
          setSelectedImages((current) =>
            current.some((entry) => entry.id === image.id) ? current : [...current, image],
          );
          setImageFiles([]);
          setImageUrl('');
        }}
      />
    </>
  );
}
