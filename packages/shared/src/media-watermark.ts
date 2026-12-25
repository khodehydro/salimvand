/** Product-image watermark settings (stored under the `media.watermark` key).
 * Shared by the API (rendering) and the admin panel (editor + preview), so both
 * sides agree on the ten placements and the clamps. */

export const WATERMARK_POSITIONS = [
  'top-left',
  'top-center',
  'top-right',
  'middle-left',
  'center',
  'middle-right',
  'bottom-left',
  'bottom-center',
  'bottom-right',
  'tiled',
] as const;

export type WatermarkPosition = (typeof WATERMARK_POSITIONS)[number];

export type MediaWatermarkSettings = {
  enabled: boolean;
  /** Public path of the uploaded watermark (/uploads/site/watermark-*.png). */
  imagePath: string;
  position: WatermarkPosition;
  /** Watermark width as a percentage of the product image width (5–60). */
  sizePercent: number;
  /** Watermark opacity in percent (5–100). */
  opacity: number;
};

export const DEFAULT_MEDIA_WATERMARK: MediaWatermarkSettings = {
  enabled: false,
  imagePath: '',
  position: 'bottom-right',
  sizePercent: 25,
  opacity: 60,
};

export const WATERMARK_SIZE_RANGE = { min: 5, max: 60 } as const;
export const WATERMARK_OPACITY_RANGE = { min: 5, max: 100 } as const;

const WATERMARK_PATH_PATTERN = /^\/uploads\/site\/watermark-[A-Za-z0-9-]+\.png$/;

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
}

/** Normalises whatever is stored or posted: unknown positions fall back to the
 * default, sizes and opacity are clamped, and a path outside uploads/site is
 * dropped so nothing else on disk can be read as a watermark. */
export function parseMediaWatermark(value: unknown): MediaWatermarkSettings {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const position = (WATERMARK_POSITIONS as readonly string[]).includes(String(raw.position))
    ? (raw.position as WatermarkPosition)
    : DEFAULT_MEDIA_WATERMARK.position;
  const imagePath =
    typeof raw.imagePath === 'string' && WATERMARK_PATH_PATTERN.test(raw.imagePath)
      ? raw.imagePath
      : '';
  return {
    enabled: raw.enabled === true,
    imagePath,
    position,
    sizePercent: clampInt(
      raw.sizePercent,
      WATERMARK_SIZE_RANGE.min,
      WATERMARK_SIZE_RANGE.max,
      DEFAULT_MEDIA_WATERMARK.sizePercent,
    ),
    opacity: clampInt(
      raw.opacity,
      WATERMARK_OPACITY_RANGE.min,
      WATERMARK_OPACITY_RANGE.max,
      DEFAULT_MEDIA_WATERMARK.opacity,
    ),
  };
}

export const WATERMARK_POSITION_LABELS: Record<WatermarkPosition, string> = {
  'top-left': 'بالا چپ',
  'top-center': 'بالا وسط',
  'top-right': 'بالا راست',
  'middle-left': 'وسط چپ',
  center: 'مرکز',
  'middle-right': 'وسط راست',
  'bottom-left': 'پایین چپ',
  'bottom-center': 'پایین وسط',
  'bottom-right': 'پایین راست',
  tiled: 'پوشش کامل (الگو)',
};
