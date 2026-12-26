import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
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
 * Layout (pcw-* classes, owned by product-create-workspace.css): a header,
 * a scrollable body with numbered section cards on the main column and a
 * live summary aside on wide screens, and a pinned footer with the save
 * action. The submit is atomic: catalog row + stock lines go in ONE POST
 * /products call, so a failure leaves nothing half-registered.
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

const PRICE_DISPLAY_LABEL: Record<string, string> = {
  inherit: 'مطابق تنظیم سایت',
  show: 'نمایش قیمت',
  hide: 'استعلام قیمت',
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
            {title}
            {optional && <span className="pcw-badge">اختیاری</span>}
          </h3>
          {hint && <p>{hint}</p>}
        </div>
      </header>
      <div className="pcw-section-body">{children}</div>
    </section>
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

export function ProductCreateModal({
  open,
  onClose,
  onCreated,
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
  const [aparat, setAparat] = useState('');

  useEffect(() => {
    if (initialSuppliers?.length) {
      setSuppliers(initialSuppliers);
    } else {
      api<{ data: Option[] }>('/suppliers')
        .then((res) => setSuppliers(res.data))
        .catch(() => {});
    }
  }, [initialSuppliers]);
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
    () => vehicles.flatMap((make) => make.models.map((model) => ({ ...model, make: make.name }))),
    [vehicles],
  );
  // Placement: shelves are every non-basket location, and a basket can only
  // be chosen for the shelf that owns it.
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
  const trims = useMemo(
    () =>
      vehicles.flatMap((make) => make.models).find((model) => model.id === pickModel)?.trims ?? [],
    [vehicles, pickModel],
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
  const categoryName = categories.find((category) => category.id === basic.categoryId)?.name ?? '';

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

  const thumb =
    filePreviews[0]?.url ?? selectedImages[0]?.path ?? validImageUrlList[0] ?? null;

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
  };

  const submit = async () => {
    setError('');
    if (!basic.name.trim() || !basic.categoryId) {
      setError('نام محصول و دسته‌بندی برای ثبت الزامی است.');
      nameRef.current?.focus();
      nameRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    if (aparatInvalid) {
      setError('لینک ویدیوی آپارات معتبر نیست. لینک اشتراک (aparat.com/v/…) یا کد embed را وارد کنید.');
      aparatRef.current?.focus();
      aparatRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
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
              <label className="pcw-field pcw-s2 is-req">
                <span>دسته‌بندی</span>
                <select
                  value={basic.categoryId}
                  onChange={(event) => setBasic({ ...basic, categoryId: event.target.value })}
                >
                  <option value="">انتخاب دسته‌بندی</option>
                  {categories.map((category) => (
                    <option value={category.id} key={category.id}>
                      {category.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="pcw-field pcw-s3">
                <span>تأمین‌کننده</span>
                <select
                  value={basic.supplierId}
                  onChange={(event) => {
                    const supId = event.target.value;
                    setBasic({ ...basic, supplierId: supId });
                    setItems((current) =>
                      current.map((item, idx) =>
                        idx === 0 && !item.supplierId ? { ...item, supplierId: supId } : item,
                      ),
                    );
                  }}
                >
                  <option value="">بدون تأمین‌کننده</option>
                  {suppliers.map((s) => (
                    <option value={s.id} key={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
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
                    <small>{brands.find((brand) => brand.id === item.brandId)?.name ?? 'بدون برند'}</small>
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
                  <label className="pcw-field pcw-s2">
                    <span>برند</span>
                    <select
                      value={item.brandId}
                      onChange={(event) => updateItem(index, { brandId: event.target.value })}
                    >
                      <option value="">بدون برند</option>
                      {brands.map((brand) => (
                        <option value={brand.id} key={brand.id}>
                          {brand.name}
                        </option>
                      ))}
                    </select>
                  </label>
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
                  <label className="pcw-field pcw-s2">
                    <span>قفسه</span>
                    <select
                      value={item.locationId}
                      onChange={(event) =>
                        updateItem(index, {
                          locationId: event.target.value,
                          basketId: '',
                        })
                      }
                    >
                      <option value="">بدون قفسه</option>
                      {shelves.map((location) => (
                        <option value={location.id} key={location.id}>
                          {locationLabel(location)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="pcw-field pcw-s2">
                    <span>سبد (اختیاری)</span>
                    <select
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
                  </label>
                </div>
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

          <Section step={4} title="تصاویر" optional hint="از لینک، آپلود یا کتابخانهٔ رسانه انتخاب کنید. تصاویر به‌صورت فشرده ذخیره می‌شوند.">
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
                    <PwIconButton
                      icon="x"
                      label="حذف تصویر"
                      className="pcw-preview-x"
                      onClick={() => removeImageUrl(url)}
                    />
                  </figure>
                ))}
              </div>
            )}
          </Section>

          <Section step={5} title="خودروهای سازگار" optional hint="مدل و تیپ‌هایی که این قطعه برای آن‌ها مناسب است.">
            <div className="pcw-picker">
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
            {compat.length > 0 && (
              <div className="pcw-chips">
                {compat.map((entry, index) => {
                  const model = models.find((candidate) => candidate.id === entry.modelId);
                  const trim =
                    model?.trims.find((candidate) => candidate.id === entry.trimId)?.name ??
                    'همهٔ تیپ‌ها';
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
                        onClick={() =>
                          setCompat((current) => current.filter((_, i) => i !== index))
                        }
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
              {thumb ? (
                <img src={thumb} alt="" />
              ) : (
                <PwIcon name="image" size={26} />
              )}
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
          <button
            type="button"
            className="pcw-btn pcw-btn--primary"
            disabled={busy}
            onClick={() => void submit()}
          >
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
