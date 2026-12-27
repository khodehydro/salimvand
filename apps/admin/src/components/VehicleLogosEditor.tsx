import { useEffect, useMemo, useState } from 'react';
import {
  VEHICLE_LOGO_LIMIT,
  formatPersianNumber,
  type VehicleStoryLogosSettings,
} from '@salimvand/shared';
import { api } from '../lib/api';
import { MediaImage } from './MediaImage';

type VehicleTree = Array<{
  id: string;
  name: string;
  models: Array<{ id: string; name: string }>;
}>;

/**
 * Editor for the mobile vehicle story logos (settings key
 * `store.vehicle_logos`): upload a square logo, tick which of the defined
 * vehicle models it stands for, and it appears as a circular story above
 * the storefront search box. Clicking it lists those models' products.
 */
export function VehicleLogosEditor({
  value,
  onChange,
  onBusyChange,
}: {
  value: VehicleStoryLogosSettings;
  onChange: (value: VehicleStoryLogosSettings) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [makes, setMakes] = useState<VehicleTree>([]);
  const [treeError, setTreeError] = useState('');
  const [stagedPath, setStagedPath] = useState('');
  const [stagedIds, setStagedIds] = useState<string[]>([]);

  useEffect(() => {
    api<{ data: VehicleTree }>('/vehicles/tree')
      .then((result) => setMakes(result.data))
      .catch((cause: Error) => setTreeError(cause.message));
  }, []);

  const nameById = useMemo(
    () =>
      new Map(
        makes.flatMap((make) =>
          make.models.map((model) => [model.id, `${make.name} · ${model.name}`] as const),
        ),
      ),
    [makes],
  );

  const upload = async (file?: File) => {
    if (!file || busy || value.logos.length >= VEHICLE_LOGO_LIMIT) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setMessage('فرمت مجاز: JPG، PNG یا WebP');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setMessage('حجم تصویر باید حداکثر ۵ مگابایت باشد');
      return;
    }
    setBusy(true);
    onBusyChange(true);
    setMessage('');
    try {
      const body = new FormData();
      body.append('file', file);
      const result = await api<{ data: { path: string } }>('/media/settings/vehicle-logo/upload', {
        method: 'POST',
        body,
      });
      setStagedPath(result.data.path);
      setMessage('تصویر بارگذاری شد؛ خودروهای مربوط را انتخاب و «افزودن لوگو» را بزنید.');
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
      onBusyChange(false);
    }
  };

  const toggleModel = (id: string, checked: boolean) =>
    setStagedIds((current) =>
      checked ? [...new Set([...current, id])] : current.filter((item) => item !== id),
    );

  const toggleMake = (make: VehicleTree[number], checked: boolean) =>
    setStagedIds((current) => {
      const ids = make.models.map((model) => model.id);
      return checked
        ? [...new Set([...current, ...ids])]
        : current.filter((id) => !ids.includes(id));
    });

  const addLogo = () => {
    if (!stagedPath || !stagedIds.length || value.logos.length >= VEHICLE_LOGO_LIMIT) return;
    onChange({ logos: [...value.logos, { path: stagedPath, vehicleModelIds: stagedIds }] });
    setStagedPath('');
    setStagedIds([]);
    setMessage('لوگو اضافه شد؛ برای انتشار روی سایت، تنظیمات را ذخیره کنید.');
  };

  const move = (index: number, direction: number) => {
    const logos = [...value.logos];
    [logos[index], logos[index + direction]] = [logos[index + direction], logos[index]];
    onChange({ logos });
  };

  return (
    <fieldset className="store-slider-editor vehicle-logo-editor" disabled={busy}>
      <legend>لوگوهای خودرو — ردیف استوری موبایل</legend>
      <p className="muted">
        در نسخهٔ موبایل سایت، بالای باکس جستجو به‌صورت لوگوهای دایره‌ای (مثل استوری اینستاگرام)
        نمایش داده می‌شوند؛ زیر لوگو نامی نوشته نمی‌شود. با کلیک روی هر لوگو، فهرست محصولات
        خودروهای انتخاب‌شده‌اش نمایش داده می‌شود. تصویر مربعی بارگذاری کنید (برش دایره‌ای
        خودکار است) و مشخص کنید این لوگو برای کدام خودروهای تعریف‌شده است.
      </p>

      <label>
        افزودن تصویر لوگو
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          disabled={value.logos.length >= VEHICLE_LOGO_LIMIT}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            void upload(file);
          }}
        />
      </label>

      {stagedPath && (
        <div className="vehicle-logo-staged">
          <MediaImage src={stagedPath} alt="لوگوی در حال افزودن" />
          <span>
            خودروهای انتخاب‌شده: {formatPersianNumber(stagedIds.length)} — پس از انتخاب،
            دکمهٔ «افزودن لوگو» را بزنید.
          </span>
        </div>
      )}

      {treeError ? (
        <p className="muted">بارگذاری فهرست خودروها ناموفق بود: {treeError}</p>
      ) : (
        <div className="vehicle-logo-makes">
          {makes.map((make) => {
            const selectedCount = make.models.filter((model) =>
              stagedIds.includes(model.id),
            ).length;
            const allSelected = make.models.length > 0 && selectedCount === make.models.length;
            return (
              <div key={make.id} className="vehicle-logo-make">
                <div className="vehicle-logo-make-head">
                  <span>{make.name}</span>
                  <button
                    type="button"
                    disabled={!stagedPath || make.models.length === 0}
                    onClick={() => toggleMake(make, !allSelected)}
                  >
                    {allSelected ? 'حذف انتخاب همهٔ مدل‌ها' : 'انتخاب همهٔ مدل‌ها'}
                  </button>
                </div>
                <div className="vehicle-logo-models">
                  {make.models.map((model) => (
                    <label key={model.id}>
                      <input
                        type="checkbox"
                        checked={stagedIds.includes(model.id)}
                        disabled={!stagedPath}
                        onChange={(event) => toggleModel(model.id, event.target.checked)}
                      />
                      {model.name}
                    </label>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="vehicle-logo-add">
        <button
          type="button"
          disabled={!stagedPath || !stagedIds.length}
          onClick={addLogo}
        >
          افزودن لوگو
        </button>
      </div>

      <p role="status">
        {busy
          ? 'در حال بارگذاری تصویر…'
          : message ||
            `${formatPersianNumber(value.logos.length)} از ${formatPersianNumber(VEHICLE_LOGO_LIMIT)} لوگو`}
      </p>

      <ol className="store-slider-list vehicle-logo-list">
        {value.logos.map((logo, index) => (
          <li key={logo.path}>
            <MediaImage
              src={logo.path}
              alt={`لوگوی ${formatPersianNumber(index + 1)}`}
            />
            <span>
              {logo.vehicleModelIds
                .map((id) => nameById.get(id) ?? 'خودروی ناموجود')
                .join('، ')}
            </span>
            <div className="store-slider-order">
              <button
                type="button"
                disabled={index === 0}
                aria-label={`انتقال لوگوی ${formatPersianNumber(index + 1)} به قبل`}
                onClick={() => move(index, -1)}
              >
                ↑
              </button>
              <button
                type="button"
                disabled={index === value.logos.length - 1}
                aria-label={`انتقال لوگوی ${formatPersianNumber(index + 1)} به بعد`}
                onClick={() => move(index, 1)}
              >
                ↓
              </button>
              <button
                type="button"
                onClick={() =>
                  onChange({ logos: value.logos.filter((_, i) => i !== index) })
                }
              >
                حذف
              </button>
            </div>
          </li>
        ))}
      </ol>
      <small className="muted">
        افزودن، حذف و ترتیب پس از «ذخیره تنظیمات» منتشر می‌شوند؛ در موبایل این ردیف جای ردیف
        لینک‌های بالای صفحه را می‌گیرد و روی دسکتاپ نمایش داده نمی‌شود (لینک‌ها برای سئو در
        صفحه می‌مانند).
      </small>
    </fieldset>
  );
}
