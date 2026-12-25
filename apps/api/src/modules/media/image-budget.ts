import sharp = require('sharp');

/** Product images are served as WebP and kept under this size so pages load
 * fast on mobile networks. Applies to every uploaded product image (large and
 * thumbnail) — both manual uploads and uploads made while creating a product. */
export const PRODUCT_IMAGE_MAX_BYTES = 30 * 1024;

const QUALITY_STEPS = [82, 74, 66, 58, 50, 42, 35, 28, 22];
const WIDTH_FACTORS = [1, 0.85, 0.7, 0.55, 0.42];
const MIN_WIDTH = 240;

/**
 * Re-encodes `input` as WebP, no wider than `maxWidth`, and returns the first
 * encoding under `maxBytes`. Quality is lowered first; if that is not enough
 * the image is scaled down. If nothing fits, the smallest encoding is returned.
 */
export async function fitWebpUnder(
  input: Buffer,
  maxWidth: number,
  maxBytes = PRODUCT_IMAGE_MAX_BYTES,
): Promise<Buffer> {
  let smallest: Buffer | null = null;
  for (const factor of WIDTH_FACTORS) {
    const width = Math.max(MIN_WIDTH, Math.round(maxWidth * factor));
    for (const quality of QUALITY_STEPS) {
      const out = await sharp(input)
        .resize({ width, withoutEnlargement: true })
        .webp({ quality, effort: 4 })
        .toBuffer();
      if (!smallest || out.length < smallest.length) smallest = out;
      if (out.length <= maxBytes) return out;
    }
  }
  return smallest as Buffer;
}
