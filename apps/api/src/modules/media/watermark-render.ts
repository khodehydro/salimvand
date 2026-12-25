import sharp = require('sharp');
import type { MediaWatermarkSettings } from '@salimvand/shared';
import { fitWebpUnder } from './image-budget';

const LARGE_MAX_WIDTH = 800;
const SMALL_MAX_WIDTH = 400;

/** Upper bound on tiles in «tiled» mode so a huge photo cannot explode the job. */
const MAX_TILES = 400;

type PreparedMark = { data: Buffer; width: number; height: number };

/** Resize the mark to `targetWidth` and multiply its alpha channel by the
 * opacity. Working on raw RGBA keeps the transparency exact. */
async function prepareMark(mark: Buffer, targetWidth: number, opacity: number): Promise<PreparedMark> {
  const { data, info } = await sharp(mark)
    .resize({ width: targetWidth })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const alphaScale = opacity / 100;
  for (let i = 3; i < data.length; i += 4) data[i] = Math.round(data[i] * alphaScale);
  return { data, width: info.width, height: info.height };
}

/** Composite the watermark onto a source image.
 * The mark is sized relative to the source width, so the same settings look the
 * same on the 900px large variant and the 400px thumbnail. */
export async function composeWatermark(
  source: Buffer,
  mark: Buffer,
  settings: Pick<MediaWatermarkSettings, 'position' | 'sizePercent' | 'opacity'>,
): Promise<Buffer> {
  const meta = await sharp(source).metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (!width || !height) throw new Error('image has no dimensions');

  const markWidth = Math.max(8, Math.round((width * settings.sizePercent) / 100));
  const prepared = await prepareMark(mark, markWidth, settings.opacity);
  const markPng = await sharp(prepared.data, {
    raw: { width: prepared.width, height: prepared.height, channels: 4 },
  })
    .png()
    .toBuffer();

  const composites =
    settings.position === 'tiled'
      ? tiledPlacements(width, height, prepared, markPng)
      : [anchoredPlacement(width, height, prepared, markPng, settings.position)];

  return sharp(source)
    .composite(composites)
    .webp({ quality: 84 })
    .toBuffer();
}

function anchoredPlacement(
  width: number,
  height: number,
  mark: PreparedMark,
  markPng: Buffer,
  position: Exclude<MediaWatermarkSettings['position'], 'tiled'>,
) {
  const margin = Math.round(Math.min(width, height) * 0.03);
  const [vertical, horizontal] = position.includes('top')
    ? ['top', position.split('-')[1]]
    : position.includes('bottom')
      ? ['bottom', position.split('-')[1]]
      : ['middle', position.replace('middle-', '')];

  const left =
    position === 'center' || position === 'top-center' || position === 'bottom-center'
      ? Math.round((width - mark.width) / 2)
      : horizontal === 'left'
        ? margin
        : width - mark.width - margin;
  const top =
    vertical === 'top'
      ? margin
      : vertical === 'bottom'
        ? height - mark.height - margin
        : Math.round((height - mark.height) / 2);

  return {
    input: markPng,
    left: Math.max(0, left),
    top: Math.max(0, top),
  };
}

/** Repeats the mark over the whole frame, offsetting every other row so the
 * pattern does not line up in columns. */
function tiledPlacements(width: number, height: number, mark: PreparedMark, markPng: Buffer) {
  let stepX = mark.width + Math.round(mark.width * 0.8);
  let stepY = mark.height + Math.round(mark.height * 0.8);
  const count = () => Math.ceil(width / stepX) * Math.ceil(height / stepY);
  while (count() > MAX_TILES) {
    stepX = Math.round(stepX * 1.2);
    stepY = Math.round(stepY * 1.2);
  }

  const placements: { input: Buffer; left: number; top: number }[] = [];
  for (let row = 0, top = 0; top < height; row++, top += stepY) {
    const shift = row % 2 === 1 ? Math.round(stepX / 2) : 0;
    for (let left = shift; left < width; left += stepX) {
      placements.push({ input: markPng, left: Math.max(0, left), top: Math.max(0, top) });
    }
  }
  return placements;
}

/** Large (900px) and thumbnail (400px) variants of one product image.
 * Without a mark the output is the plain resize; with a mark both variants get
 * the same watermark, sized relative to their own width. */
export async function renderProductVariants(
  source: Buffer,
  settings: Pick<MediaWatermarkSettings, 'position' | 'sizePercent' | 'opacity'>,
  mark: Buffer | null,
): Promise<{ large: Buffer; small: Buffer }> {
  // Every stored variant is kept under PRODUCT_IMAGE_MAX_BYTES (see image-budget).
  if (!mark) {
    return {
      large: await fitWebpUnder(source, LARGE_MAX_WIDTH),
      small: await fitWebpUnder(source, SMALL_MAX_WIDTH),
    };
  }
  const thumbSource = await sharp(source)
    .resize({ width: SMALL_MAX_WIDTH, withoutEnlargement: true })
    .webp({ quality: 90 })
    .toBuffer();
  const large = await composeWatermark(source, mark, settings);
  const small = await composeWatermark(thumbSource, mark, settings);
  return {
    large: await fitWebpUnder(large, LARGE_MAX_WIDTH),
    small: await fitWebpUnder(small, SMALL_MAX_WIDTH),
  };
}
