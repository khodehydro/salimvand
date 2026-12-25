import { afterAll, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp = require('sharp');
import { MediaService } from './media.service';
import { PRODUCT_IMAGE_MAX_BYTES } from './image-budget';

const root = mkdtempSync(join(tmpdir(), 'salimvand-compress-'));
const uploads = join(root, 'products');
process.env.UPLOAD_DIR = uploads;
process.env.ORIGINALS_DIR = join(root, 'originals');

afterAll(() => rmSync(root, { recursive: true, force: true }));

async function noisyWebp(width: number, height: number): Promise<Buffer> {
  const raw = Buffer.alloc(width * height * 3);
  for (let i = 0; i < raw.length; i++) raw[i] = (i * 2654435761) % 256;
  return sharp(raw, { raw: { width, height, channels: 3 } }).webp({ quality: 95 }).toBuffer();
}

function fakePrisma(rows: { path: string; productId: string }[]) {
  return {
    productImage: { findMany: async () => rows },
    product: { update: async () => ({}) },
    setting: { findUnique: async () => null },
  };
}

describe('product image compression job', () => {
  it('shrinks over-budget files in place and leaves small ones alone', async () => {
    const folder = join(uploads, 'p-big');
    mkdirSync(folder, { recursive: true });
    const bigBefore = await noisyWebp(640, 640);
    writeFileSync(join(folder, 'large.webp'), bigBefore);
    writeFileSync(join(folder, 'small.webp'), await noisyWebp(320, 320));
    const tiny = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#336699' } })
      .webp()
      .toBuffer();
    const smallFolder = join(uploads, 'p-tiny');
    mkdirSync(smallFolder, { recursive: true });
    writeFileSync(join(smallFolder, 'large.webp'), tiny);

    const service = new MediaService(
      fakePrisma([
        { path: '/uploads/products/p-big/large.webp', productId: 'p1' },
        { path: '/uploads/products/p-tiny/large.webp', productId: 'p2' },
      ]) as never,
    );
    await service.startCompression();
    for (let i = 0; i < 100; i++) {
      if (service.getCompressStatus().data.status !== 'running') break;
      await new Promise((r) => setTimeout(r, 50));
    }
    const job = service.getCompressStatus().data;
    expect(job.status).toBe('done');
    expect(job.total).toBe(2);
    expect(job.compressed).toBe(1);
    expect(job.savedBytes).toBeGreaterThan(0);
    expect(statSync(join(folder, 'large.webp')).size).toBeLessThanOrEqual(PRODUCT_IMAGE_MAX_BYTES);
    expect(readFileSync(join(folder, 'large.webp')).length).toBeLessThan(bigBefore.length);
    expect(readFileSync(join(smallFolder, 'large.webp')).equals(tiny)).toBe(true);
  }, 60_000);
});
