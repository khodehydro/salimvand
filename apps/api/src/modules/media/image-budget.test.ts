import sharp = require('sharp');
import { describe, expect, it } from 'vitest';
import { PRODUCT_IMAGE_MAX_BYTES, fitWebpUnder } from './image-budget';

async function noisePhoto(width: number, height: number): Promise<Buffer> {
  // Random noise is the worst case for WebP, so it exercises the budget loop.
  const raw = Buffer.alloc(width * height * 3);
  for (let i = 0; i < raw.length; i++) raw[i] = (i * 2654435761) % 256;
  return sharp(raw, { raw: { width, height, channels: 3 } }).png().toBuffer();
}

describe('fitWebpUnder', () => {
  it('keeps a product photo under 30 KB and outputs WebP', async () => {
    const input = await noisePhoto(900, 900);
    const out = await fitWebpUnder(input, 800);
    expect(out.length).toBeLessThanOrEqual(PRODUCT_IMAGE_MAX_BYTES);
    const meta = await sharp(out).metadata();
    expect(meta.format).toBe('webp');
    expect(meta.width ?? 0).toBeLessThanOrEqual(800);
  });

  it('does not enlarge small images', async () => {
    const input = await noisePhoto(200, 200);
    const meta = await sharp(await fitWebpUnder(input, 800)).metadata();
    expect(meta.width).toBe(200);
  });
});
