import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp = require('sharp');
import { MediaService } from './media.service';

const root = mkdtempSync(join(tmpdir(), 'salimvand-wm-'));
const uploads = join(root, 'products');
process.env.UPLOAD_DIR = uploads;
process.env.ORIGINALS_DIR = join(root, 'originals');

type Row = { id: string; productId: string; path: string; sort: number; isPrimary: boolean };

function fakePrisma(settings: Record<string, unknown>, rows: Row[] = []) {
  const state = { rows, settings };
  const prisma = {
    state,
    setting: {
      findUnique: async ({ where }: { where: { key: string } }) =>
        where.key in state.settings ? { value: state.settings[where.key] } : null,
      update: async ({ where, data }: { where: { key: string }; data: { value: unknown } }) => {
        state.settings[where.key] = data.value;
        return {};
      },
    },
    productImage: {
      findMany: async () => state.rows,
      findFirst: async () => null,
      findUnique: async () => null,
      create: async ({ data }: { data: Omit<Row, 'id'> & { alt?: string } }) => {
        const row = { id: `img-${state.rows.length + 1}`, ...data } as Row;
        state.rows.push(row);
        return row;
      },
      updateMany: async ({ where, data }: { where: { path: string }; data: { path: string } }) => {
        for (const row of state.rows) if (row.path === where.path) row.path = data.path;
        return { count: 1 };
      },
    },
    product: {
      findFirst: async () => ({ id: 'p1', images: [] }),
      update: async () => ({}),
    },
    $transaction: async () => undefined,
  };
  return prisma;
}

async function waitForJob(service: MediaService) {
  for (let i = 0; i < 100; i++) {
    const { data } = service.getWatermarkStatus();
    if (data.status !== 'running') return data;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('job did not finish');
}

beforeAll(async () => {
  const site = join(root, 'site');
  mkdirSync(site, { recursive: true });
  // Semi-transparent red square as the watermark.
  const mark = await sharp({
    create: { width: 200, height: 80, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 1 } },
  })
    .png()
    .toBuffer();
  writeFileSync(join(site, 'watermark-test1.png'), mark);
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

const photo = () =>
  sharp({ create: { width: 1200, height: 800, channels: 3, background: '#446688' } })
    .jpeg()
    .toBuffer();

describe('product image watermark', () => {
  it('watermarks new uploads into a versioned folder and keeps the clean source', async () => {
    const prisma = fakePrisma({
      'media.watermark': {
        enabled: true,
        imagePath: '/uploads/site/watermark-test1.png',
        position: 'tiled',
        sizePercent: 30,
        opacity: 40,
      },
    });
    const service = new MediaService(prisma as never);
    const result = await service.upload(
      'p1',
      { buffer: await photo(), mimetype: 'image/jpeg', originalname: 'a.jpg' },
      'لنت',
    );
    const path = (result.data as { path: string }).path;
    expect(path).toMatch(/^\/uploads\/products\/[0-9a-f-]{36}\/w[a-z0-9]+\/large\.webp$/);
    const dirId = path.split('/')[3];
    const abs = join(uploads, path.slice('/uploads/products/'.length));
    expect(existsSync(abs)).toBe(true);
    // The clean master is outside the public uploads tree.
    expect(existsSync(join(root, 'originals', `${dirId}.webp`))).toBe(true);
    expect(existsSync(join(uploads, dirId, 'source.webp'))).toBe(false);
    const meta = await sharp(readFileSync(abs)).metadata();
    expect(meta.width).toBe(900);
  });

  it('re-renders every image on apply and reverts to clean files when disabled', async () => {
    const clean = join(uploads, 'legacy1');
    mkdirSync(clean, { recursive: true });
    writeFileSync(join(clean, 'large.webp'), await sharp(await photo()).webp().toBuffer());
    const rows: Row[] = [
      { id: 'a', productId: 'p1', path: '/uploads/products/legacy1/large.webp', sort: 0, isPrimary: true },
      { id: 'b', productId: 'p2', path: '/uploads/products/legacy1/large.webp', sort: 0, isPrimary: false },
    ];
    const settings: Record<string, unknown> = {
      'media.watermark': {
        enabled: true,
        imagePath: '/uploads/site/watermark-test1.png',
        position: 'bottom-right',
        sizePercent: 25,
        opacity: 60,
      },
    };
    const prisma = fakePrisma(settings, rows);
    const service = new MediaService(prisma as never);

    await service.applyWatermarkToAll();
    const job = await waitForJob(service);
    expect(job.status).toBe('done');
    expect(job.failed).toBe(0);
    // Both rows share the same file, so both get the same new versioned path.
    expect(rows[0].path).toBe(rows[1].path);
    expect(rows[0].path).toMatch(/^\/uploads\/products\/legacy1\/w[a-z0-9]+\/large\.webp$/);
    expect(existsSync(join(uploads, rows[0].path.slice('/uploads/products/'.length)))).toBe(true);
    // The clean source was preserved from the legacy file.
    expect(existsSync(join(root, 'originals', 'legacy1.webp'))).toBe(true);
    expect(existsSync(join(clean, 'source.webp'))).toBe(false);

    // Turning the watermark off must not stack anything: back to the clean root file.
    settings['media.watermark'] = { ...(settings['media.watermark'] as object), enabled: false };
    await service.applyWatermarkToAll();
    await waitForJob(service);
    expect(rows[0].path).toBe('/uploads/products/legacy1/large.webp');
  });

  it('previews the watermark on a sample photo without writing rows', async () => {
    const prisma = fakePrisma({});
    const service = new MediaService(prisma as never);
    const result = await service.previewWatermark({
      imagePath: '/uploads/site/watermark-test1.png',
      position: 'center',
      sizePercent: 40,
      opacity: 80,
    });
    expect(result.data.dataUrl).toMatch(/^data:image\/webp;base64,/);
    await expect(service.previewWatermark({ position: 'center' })).rejects.toThrow('واترمارک');
  });
});
