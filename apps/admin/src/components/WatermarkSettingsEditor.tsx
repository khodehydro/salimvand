import { useEffect, useRef, useState } from 'react';
import {
  WATERMARK_OPACITY_RANGE,
  WATERMARK_POSITION_LABELS,
  WATERMARK_SIZE_RANGE,
  formatPersianNumber,
  type MediaWatermarkSettings,
  type WatermarkPosition,
} from '@salimvand/shared';
import { api } from '../lib/api';
import { MediaImage } from './MediaImage';
import { PwButton, PwIcon } from './products-ui';

type JobStatus = {
  status: 'idle' | 'running' | 'done' | 'failed';
  total: number;
  done: number;
  failed: number;
  error: string | null;
};

/** The nine anchor points, row by row. «tiled» is rendered separately. */
const ANCHOR_GRID: WatermarkPosition[] = [
  'top-left',
  'top-center',
  'top-right',
  'middle-left',
  'center',
  'middle-right',
  'bottom-left',
  'bottom-center',
  'bottom-right',
];

export function WatermarkSettingsEditor({
  value,
  onChange,
  onMessage,
}: {
  value: MediaWatermarkSettings;
  onChange: (next: MediaWatermarkSettings) => void;
  onMessage: (text: string) => void;
}) {
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [job, setJob] = useState<JobStatus | null>(null);
  const [applying, setApplying] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const update = (patch: Partial<MediaWatermarkSettings>) => onChange({ ...value, ...patch });

  // Live preview: re-rendered on the server with the same compositor that
  // publishes the images, debounced so dragging a slider stays smooth.
  useEffect(() => {
    if (!value.imagePath) {
      setPreview(null);
      setPreviewError(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      api<{ data: { dataUrl: string } }>('/media/watermark/preview', {
        method: 'POST',
        body: JSON.stringify({
          imagePath: value.imagePath,
          position: value.position,
          sizePercent: value.sizePercent,
          opacity: value.opacity,
        }),
      })
        .then((result) => {
          if (cancelled) return;
          setPreview(result.data.dataUrl);
          setPreviewError(null);
        })
        .catch((error: Error) => {
          if (cancelled) return;
          setPreviewError(error.message);
        });
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [value.imagePath, value.position, value.sizePercent, value.opacity]);

  // Read the job state on mount, so a re-render started by a save is visible.
  useEffect(() => {
    let cancelled = false;
    api<{ data: JobStatus }>('/media/watermark/status')
      .then((result) => {
        if (!cancelled) setJob(result.data);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  // While a run is active, poll until it finishes.
  useEffect(() => {
    if (job?.status !== 'running') return;
    const timer = window.setTimeout(() => {
      api<{ data: JobStatus }>('/media/watermark/status')
        .then((result) => setJob(result.data))
        .catch(() => undefined);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [job]);

  const uploadMark = async (file: File | null) => {
    if (!file) {
      onMessage('ابتدا یک فایل واترمارک انتخاب کنید.');
      return;
    }
    setUploading(true);
    try {
      const data = new FormData();
      data.append('file', file);
      const result = await api<{ data: { path: string } }>('/media/settings/watermark/upload', {
        method: 'POST',
        body: data,
      });
      update({ imagePath: result.data.path });
      onMessage('واترمارک آپلود شد — برای اعمال روی محصولات، تنظیمات را ذخیره کنید.');
    } catch (error) {
      onMessage((error as Error).message);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const applyNow = async () => {
    setApplying(true);
    try {
      const result = await api<{ data: JobStatus }>('/media/watermark/apply', { method: 'POST' });
      setJob(result.data);
      onMessage('اعمال واترمارک روی همه تصاویر محصولات شروع شد.');
    } catch (error) {
      onMessage((error as Error).message);
    } finally {
      setApplying(false);
    }
  };

  const running = job?.status === 'running';
  const progress = job && job.total > 0 ? Math.round((job.done / job.total) * 100) : 0;

  return (
    <div className="wm-editor">
      <label className="sw-switch-card">
        <input
          type="checkbox"
          checked={value.enabled}
          onChange={(e) => update({ enabled: e.target.checked })}
        />
        <span>
          <b>درج واترمارک روی تصاویر محصولات</b>
          <small>
            با فعال بودن، تصاویر هر محصول هنگام آپلود و پس از ذخیره این بخش با واترمارک منتشر
            می‌شوند. آدرس تصاویر تغییر می‌کند تا موتورهای جست‌وجو تصاویر واترمارک‌دار را دوباره
            ایندکس کنند.
          </small>
        </span>
      </label>

      <div className="wm-grid">
        <div className="wm-controls">
          <div className="wm-field">
            <strong>فایل واترمارک</strong>
            <small>PNG یا WebP با پس‌زمینهٔ شفاف، حداکثر ۹۰۰ کیلوبایت. لوگوی شما بهترین نتیجه را دارد.</small>
            <div className="wm-upload-row">
              <input
                ref={fileRef}
                className="sw-file-input"
                type="file"
                accept="image/png,image/webp"
                disabled={uploading}
                onChange={(e) => void uploadMark(e.target.files?.[0] ?? null)}
              />
              {value.imagePath && (
                <PwButton
                  variant="ghost"
                  size="sm"
                  icon="trash"
                  onClick={() => update({ imagePath: '', enabled: false })}
                >
                  حذف واترمارک
                </PwButton>
              )}
            </div>
          </div>

          <label className="wm-field">
            <span className="wm-field-head">
              <strong>اندازه</strong>
              <b>{formatPersianNumber(value.sizePercent)}٪ عرض تصویر</b>
            </span>
            <input
              type="range"
              min={WATERMARK_SIZE_RANGE.min}
              max={WATERMARK_SIZE_RANGE.max}
              step={1}
              value={value.sizePercent}
              onChange={(e) => update({ sizePercent: Number(e.target.value) })}
            />
          </label>

          <label className="wm-field">
            <span className="wm-field-head">
              <strong>شفافیت</strong>
              <b>{formatPersianNumber(value.opacity)}٪</b>
            </span>
            <input
              type="range"
              min={WATERMARK_OPACITY_RANGE.min}
              max={WATERMARK_OPACITY_RANGE.max}
              step={1}
              value={value.opacity}
              onChange={(e) => update({ opacity: Number(e.target.value) })}
            />
          </label>

          <div className="wm-field">
            <strong>جایگاه</strong>
            <div className="wm-position-block">
              <div className="wm-position-grid" role="radiogroup" aria-label="جایگاه واترمارک">
                {ANCHOR_GRID.map((position) => (
                  <button
                    key={position}
                    type="button"
                    role="radio"
                    aria-checked={value.position === position}
                    aria-label={WATERMARK_POSITION_LABELS[position]}
                    title={WATERMARK_POSITION_LABELS[position]}
                    className={`wm-position-cell${value.position === position ? ' is-active' : ''}`}
                    onClick={() => update({ position })}
                  >
                    <span className="wm-position-dot" />
                  </button>
                ))}
              </div>
              <button
                type="button"
                role="radio"
                aria-checked={value.position === 'tiled'}
                className={`wm-position-tiled${value.position === 'tiled' ? ' is-active' : ''}`}
                onClick={() => update({ position: 'tiled' })}
              >
                <PwIcon name="grid" size={15} />
                {WATERMARK_POSITION_LABELS.tiled}
              </button>
            </div>
          </div>
        </div>

        <div className="wm-preview-col">
          <strong>پیش‌نمایش زنده</strong>
          <div className="wm-preview-frame">
            {!value.imagePath ? (
              <p className="wm-preview-empty">ابتدا فایل واترمارک را آپلود کنید.</p>
            ) : preview ? (
              <img src={preview} alt="پیش‌نمایش واترمارک روی تصویر محصول" />
            ) : previewError ? (
              <p className="wm-preview-empty">{previewError}</p>
            ) : (
              <p className="wm-preview-empty">در حال ساخت پیش‌نمایش…</p>
            )}
          </div>
          {value.imagePath && (
            <div className="wm-mark-thumb">
              <small>واترمارک انتخاب‌شده</small>
              <MediaImage src={value.imagePath} alt="واترمارک" />
            </div>
          )}
        </div>
      </div>

      <div className="wm-apply-row">
        <div>
          <strong>اعمال روی محصولات موجود</strong>
          <small>
            ذخیرهٔ تنظیمات، همهٔ تصاویر را خودکار بازنویسی می‌کند. دکمهٔ زیر برای اجرای دوباره است.
          </small>
          {job && job.status !== 'idle' && (
            <div className="wm-job">
              <span>
                {running
                  ? `در حال پردازش ${formatPersianNumber(job.done)} از ${formatPersianNumber(job.total)} (${formatPersianNumber(progress)}٪)`
                  : job.status === 'done'
                    ? `پایان یافت: ${formatPersianNumber(job.done)} تصویر پردازش شد`
                    : `خطا: ${job.error ?? 'نامشخص'}`}
                {job.failed > 0 && ` — ${formatPersianNumber(job.failed)} تصویر رد شد`}
              </span>
              {running && (
                <div className="wm-progress" aria-hidden="true">
                  <span style={{ width: `${progress}%` }} />
                </div>
              )}
            </div>
          )}
        </div>
        <PwButton
          variant="secondary"
          icon="refresh"
          disabled={applying || running || (value.enabled && !value.imagePath)}
          onClick={() => void applyNow()}
        >
          اعمال روی همه تصاویر
        </PwButton>
      </div>
    </div>
  );
}
