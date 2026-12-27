import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, join, resolve, sep } from 'node:path';
import sharp = require('sharp');
import { PrismaService } from '../../prisma.service';
import { Prisma } from '@prisma/client';
import {
  parseMediaWatermark,
  parseStoreSlider,
  parseVehicleStoryLogos,
  type MediaWatermarkSettings,
} from '@salimvand/shared';
import { composeWatermark, renderProductVariants } from './watermark-render';
import { PRODUCT_IMAGE_MAX_BYTES, fitWebpUnder } from './image-budget';
import { writeSyncChange } from '../../common/audit/audit-log';
import { buildProductSyncPayload } from '../../common/sync/sync-payloads';

/** Allowed image types for the site logo / favicon (SVG is rejected on
 * purpose: served same-origin from /uploads it would allow script injection). */
const SITE_ASSET_MIME: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/x-icon': 'ico',
  'image/vnd.microsoft.icon': 'ico',
};

export type WatermarkJobStatus = {
  status: 'idle' | 'running' | 'done' | 'failed';
  enabled: boolean;
  total: number;
  done: number;
  failed: number;
  startedAt: string | null;
  finishedAt: string | null;
  error: string | null;
};

const IDLE_JOB: WatermarkJobStatus = {
  status: 'idle',
  enabled: false,
  total: 0,
  done: 0,
  failed: 0,
  startedAt: null,
  finishedAt: null,
  error: null,
};

export type CompressJobStatus = {
  status: 'idle' | 'running' | 'done' | 'failed';
  total: number;
  done: number;
  compressed: number;
  skipped: number;
  failed: number;
  savedBytes: number;
  startedAt: string | null;
  finishedAt: string | null;
  error: string | null;
};

const IDLE_COMPRESS_JOB: CompressJobStatus = {
  status: 'idle',
  total: 0,
  done: 0,
  compressed: 0,
  skipped: 0,
  failed: 0,
  savedBytes: 0,
  startedAt: null,
  finishedAt: null,
  error: null,
};

const LARGE_MAX_WIDTH = 800;
const SMALL_MAX_WIDTH = 400;

const MAX_REMOTE_IMAGE_BYTES = 8 * 1024 * 1024;

@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name);
  private readonly uploadRoot =
    process.env.UPLOAD_DIR ?? join(process.cwd(), 'uploads', 'products');
  private watermarkJob: WatermarkJobStatus = { ...IDLE_JOB };
  private watermarkRerunRequested = false;
  private compressJob: CompressJobStatus = { ...IDLE_COMPRESS_JOB };

  constructor(private readonly prisma: PrismaService) {}

  async list() {
    const [images, siteAssets] = await Promise.all([
      this.prisma.productImage.findMany({
        orderBy: { sort: 'asc' },
        include: { product: { select: { id: true, name: true, slug: true } } },
      }),
      this.listSiteAssets(),
    ]);
    const sizes = await Promise.all(images.map((img) => this.localFileSize(img.path)));
    const withSizes = images.map((img, i) => ({ ...img, sizeBytes: sizes[i] }));
    return { ok: true, data: [...withSizes, ...siteAssets] };
  }

  /** Size in bytes of a locally stored upload (`/uploads/...`); null for
   * external links or missing files. Only paths inside the uploads folder are read. */
  private async localFileSize(publicPath: string): Promise<number | null> {
    if (!publicPath.startsWith('/uploads/')) return null;
    const base = resolve(this.uploadRoot, '..');
    const file = resolve(base, publicPath.slice('/uploads/'.length));
    if (!file.startsWith(base + sep)) return null;
    try {
      return (await stat(file)).size;
    } catch {
      return null;
    }
  }

  /** Everything uploaded on the server must be visible in the media library:
   * site assets (logo / favicon stored under uploads/site) are listed next to
   * the product images so the operator can copy their link or remove them. */
  private async listSiteAssets() {
    const dir = this.siteAssetDir();
    let files: string[];
    try {
      files = await readdir(dir);
    } catch {
      return [];
    }
    const names = files.filter((name) => /\.(png|jpe?g|webp|ico)$/i.test(name));
    const sizes = await Promise.all(
      names.map((name) => this.localFileSize(`/uploads/site/${name}`)),
    );
    return names.map((name, i) => ({
        id: `site:${name}`,
        path: `/uploads/site/${name}`,
        sizeBytes: sizes[i],
        kind: 'site' as const,
        label: name.startsWith('logo')
          ? 'لوگوی سایت'
          : name.startsWith('favicon')
            ? 'آیکون سایت'
            : name.startsWith('watermark-')
              ? 'واترمارک محصولات'
            : name.startsWith('slide-')
              ? 'تصویر اسلایدر فروشگاه'
            : name.startsWith('vehicle-logo-')
              ? 'لوگوی خودرو (استوری موبایل)'
              : 'رسانهٔ سایت',
        alt: null,
        isPrimary: false,
        product: null,
      }));
  }

  /** Delete a site asset file (uploads/site/<name>). Only plain file names
   * are accepted — no traversal, no subdirectories. If the store profile
   * still references the file (logoUrl / faviconUrl), the reference is
   * cleared too so the site never renders a broken image. */
  async removeSiteAsset(name: string) {
    const safe = name ?? '';
    if (!safe || safe.includes('/') || safe.includes('\\') || safe !== basename(safe))
      throw new BadRequestException('نام فایل نامعتبر است');
    if (!/^[A-Za-z0-9._-]+$/.test(safe)) throw new BadRequestException('نام فایل نامعتبر است');
    const path = `/uploads/site/${safe}`;
    const row = await this.prisma.setting.findUnique({ where: { key: 'store.profile' } });
    const profile = (row?.value ?? {}) as Record<string, unknown>;
    const fields = ['logoUrl', 'faviconUrl'];
    if (fields.some((field) => profile[field] === path)) {
      for (const field of fields) if (profile[field] === path) profile[field] = '';
      await this.prisma.setting.update({
        where: { key: 'store.profile' },
        data: { value: profile as Prisma.InputJsonValue },
      });
    }
    if (safe.startsWith('watermark-')) {
      const wmRow = await this.prisma.setting.findUnique({ where: { key: 'media.watermark' } });
      const wm = parseMediaWatermark(wmRow?.value);
      if (wm.imagePath === path) {
        await this.prisma.setting.update({
          where: { key: 'media.watermark' },
          data: { value: { ...wm, imagePath: '', enabled: false } as Prisma.InputJsonValue },
        });
      }
    }
    // Media-library deletion must also remove published vehicle-logo references.
    if (safe.startsWith('vehicle-logo-')) {
      const logosRow = await this.prisma.setting.findUnique({ where: { key: 'store.vehicle_logos' } });
      const logos = parseVehicleStoryLogos(logosRow?.value);
      if (logos?.logos.some((logo) => logo.path === path)) {
        await this.prisma.setting.update({
          where: { key: 'store.vehicle_logos' },
          data: {
            value: { logos: logos.logos.filter((logo) => logo.path !== path) },
          },
        });
      }
    }
    // Media-library deletion must also remove published slider references.
    if (safe.startsWith('slide-')) {
      const sliderRow = await this.prisma.setting.findUnique({ where: { key: 'store.slider' } });
      const slider = parseStoreSlider(sliderRow?.value);
      if (slider?.slides.some((slide) => slide.path === path)) {
        await this.prisma.setting.update({
          where: { key: 'store.slider' },
          data: {
            value: { slides: slider.slides.filter((slide) => slide.path !== path) },
          },
        });
      }
    }
    await rm(join(this.siteAssetDir(), safe), { force: true });
    return { ok: true, data: { id: `site:${safe}` } };
  }

  private siteAssetDir() {
    return join(this.uploadRoot, '..', 'site');
  }

  /** Clean (unwatermarked) masters live OUTSIDE the public uploads tree. The
   * whole uploads folder is served statically, so a copy kept there would let
   * anyone download the image without the mark. */
  private originalsDir() {
    return process.env.ORIGINALS_DIR ?? join(process.cwd(), 'originals');
  }

  private originalPath(dirId: string) {
    return join(this.originalsDir(), `${dirId}.webp`);
  }

  /** Store logo / favicon uploads under uploads/site and return the public
   * path the operator saves into store.profile (logoUrl / faviconUrl). */
  async uploadSiteAsset(
    kind: string,
    file: { buffer: Buffer; mimetype: string; originalname: string },
  ) {
    if (
      kind !== 'logo' &&
      kind !== 'favicon' &&
      kind !== 'slide' &&
      kind !== 'watermark' &&
      kind !== 'vehicle-logo'
    )
      throw new BadRequestException('نوع تصویر نامعتبر است (logo، favicon، slide، vehicle-logo یا watermark)');
    if (!file?.buffer?.length) throw new BadRequestException('فایل تصویر معتبر نیست');
    if (kind === 'watermark') {
      // Watermarks need transparency, so only PNG/WebP are accepted. The 900 KB
      // cap keeps the upload under the nginx body limit used for the CMS.
      if (file.buffer.length > 900 * 1024)
        throw new BadRequestException('حجم واترمارک باید کمتر از ۹۰۰ کیلوبایت باشد');
      if (!['image/png', 'image/webp'].includes(file.mimetype))
        throw new BadRequestException('واترمارک باید PNG یا WebP با پس‌زمینهٔ شفاف باشد');
      let output: Buffer;
      try {
        output = await sharp(file.buffer, { limitInputPixels: 24_000_000 })
          .rotate()
          .resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true })
          .png({ compressionLevel: 9 })
          .toBuffer();
      } catch {
        throw new BadRequestException('فایل واترمارک معتبر نیست');
      }
      const dir = this.siteAssetDir();
      await mkdir(dir, { recursive: true });
      const name = `watermark-${randomUUID().slice(0, 8)}.png`;
      await writeFile(join(dir, name), output);
      return { ok: true, data: { kind, path: `/uploads/site/${name}` } };
    }
    if (kind === 'slide') {
      if (file.buffer.length > 5 * 1024 * 1024)
        throw new BadRequestException('حجم تصویر اسلایدر نباید بیشتر از ۵ مگابایت باشد');
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.mimetype))
        throw new BadRequestException('تصویر اسلایدر باید PNG، JPG یا WebP باشد');
      let output: Buffer;
      try {
        // Decode real pixels, reject bombs/invalid bytes, apply EXIF rotation,
        // strip metadata and write a bounded static WebP (never SVG/HTML).
        output = await sharp(file.buffer, { limitInputPixels: 24_000_000 })
          .rotate()
          .resize({ width: 1600, height: 1200, fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 82 })
          .toBuffer();
      } catch {
        throw new BadRequestException('تصویر اسلایدر معتبر نیست یا ابعاد آن بیش از حد بزرگ است');
      }
      const dir = this.siteAssetDir();
      await mkdir(dir, { recursive: true });
      const name = `slide-${randomUUID().slice(0, 8)}.webp`;
      await writeFile(join(dir, name), output);
      return { ok: true, data: { kind, path: `/uploads/site/${name}` } };
    }
    if (kind === 'vehicle-logo') {
      // Circular story logos are shown cropped to a disc on phones: bound
      // them to a small square WebP so a huge source photo can never be
      // shipped to every mobile visitor.
      if (file.buffer.length > 5 * 1024 * 1024)
        throw new BadRequestException('حجم لوگوی خودرو نباید بیشتر از ۵ مگابایت باشد');
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.mimetype))
        throw new BadRequestException('لوگوی خودرو باید PNG، JPG یا WebP باشد');
      let output: Buffer;
      try {
        output = await sharp(file.buffer, { limitInputPixels: 24_000_000 })
          .rotate()
          .resize({ width: 512, height: 512, fit: 'cover' })
          .webp({ quality: 85 })
          .toBuffer();
      } catch {
        throw new BadRequestException('فایل لوگوی خودرو معتبر نیست');
      }
      const dir = this.siteAssetDir();
      await mkdir(dir, { recursive: true });
      const name = `vehicle-logo-${randomUUID().slice(0, 8)}.webp`;
      await writeFile(join(dir, name), output);
      return { ok: true, data: { kind, path: `/uploads/site/${name}` } };
    }
    const extension = SITE_ASSET_MIME[file.mimetype];
    if (!extension)
      throw new BadRequestException('فرمت مجاز: PNG، JPG، WebP یا ICO (حجم حداکثر ۱ مگابایت)');
    if (file.buffer.length > 1024 * 1024)
      throw new BadRequestException('حجم فایل نباید بیشتر از ۱ مگابایت باشد');
    // nginx caps the CMS proxy body at ~1MB; stay safely below it.
    if (file.buffer.length > 900 * 1024)
      throw new BadRequestException('حجم فایل باید کمتر از ۹۰۰ کیلوبایت باشد');
    const dir = this.siteAssetDir();
    await mkdir(dir, { recursive: true });
    // A fresh filename per upload acts as a cache-buster for browsers and CDN.
    const name = `${kind}-${randomUUID().slice(0, 8)}.${extension}`;
    await writeFile(join(dir, name), file.buffer);
    return { ok: true, data: { kind, path: `/uploads/site/${name}` } };
  }

  async upload(
    productId: string,
    file: { buffer: Buffer; mimetype: string; originalname: string },
    alt?: string,
  ) {
    if (!file?.buffer?.length || !file.mimetype.startsWith('image/'))
      throw new BadRequestException('فایل تصویر معتبر نیست');
    if (file.buffer.length > 5 * 1024 * 1024)
      throw new BadRequestException('حجم تصویر نباید بیشتر از ۵ مگابایت باشد');
    await this.ensureProduct(productId);
    const isPrimary = await this.firstImageBecomesPrimary(productId);
    const id = randomUUID();
    const dir = join(this.uploadRoot, id);
    await mkdir(dir, { recursive: true });
    // The clean source is kept so the watermark can be re-rendered later
    // without stacking a second mark on an already watermarked file.
    const source = await sharp(file.buffer)
      .rotate()
      .resize({ width: 900, withoutEnlargement: true })
      .webp({ quality: 92 })
      .toBuffer();
    await mkdir(this.originalsDir(), { recursive: true });
    await writeFile(this.originalPath(id), source);
    const settings = await this.watermarkSettings();
    const mark = settings.enabled ? await this.loadWatermark(settings) : null;
    const sub = mark ? `w${this.stamp()}` : '';
    const variants = await renderProductVariants(source, settings, mark);
    await mkdir(join(dir, sub), { recursive: true });
    await writeFile(join(dir, sub, 'large.webp'), variants.large);
    await writeFile(join(dir, sub, 'small.webp'), variants.small);
    const path = `/uploads/products/${id}/${sub ? `${sub}/` : ''}large.webp`;
    const image = await this.prisma.productImage.create({
      data: { productId, path, alt: alt?.trim() || undefined, sort: 0, isPrimary },
    });
    await this.publishProductImageChange(productId);
    return { ok: true, data: image };
  }

  async addFromUrl(productId: string, url: string, alt?: string) {
    if (!/^https:\/\//i.test(url))
      throw new BadRequestException('آدرس تصویر باید با https شروع شود');
    await this.ensureProduct(productId);
    const isPrimary = await this.firstImageBecomesPrimary(productId);
    const image = await this.prisma.productImage.create({
      data: { productId, path: url, alt: alt?.trim() || undefined, sort: 0, isPrimary },
    });
    await this.publishProductImageChange(productId);
    return { ok: true, data: image };
  }

  async selectExisting(productId: string, imageId: string, alt?: string) {
    await this.ensureProduct(productId);
    const isPrimary = await this.firstImageBecomesPrimary(productId);
    const source = await this.prisma.productImage.findUnique({ where: { id: imageId } });
    if (!source) throw new NotFoundException('رسانه پیدا نشد');
    const image = await this.prisma.productImage.create({
      data: {
        productId,
        path: source.path,
        alt: alt?.trim() || source.alt || undefined,
        sort: 0,
        isPrimary,
      },
    });
    await this.publishProductImageChange(productId);
    return { ok: true, data: image };
  }

  async reorder(productId: string, imageIds: string[]) {
    await this.ensureProduct(productId);
    const images = await this.prisma.productImage.findMany({
      where: { productId },
      select: { id: true },
    });
    const valid = new Set(images.map((image: { id: string }) => image.id));
    if (
      imageIds.length !== images.length ||
      imageIds.some((id) => !valid.has(id)) ||
      new Set(imageIds).size !== imageIds.length
    )
      throw new BadRequestException('ترتیب تصاویر نامعتبر است');
    await this.prisma.$transaction(
      imageIds.map((id, sort) =>
        this.prisma.productImage.update({ where: { id }, data: { sort } }),
      ),
    );
    await this.publishProductImageChange(productId);
    return { ok: true, data: { imageIds } };
  }

  async makePrimary(productId: string, imageId: string) {
    await this.ensureProduct(productId);
    const result = await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await tx.productImage.updateMany({ where: { productId }, data: { isPrimary: false } });
      const image = await tx.productImage.update({
        where: { id: imageId, productId },
        data: { isPrimary: true },
      });
      return { ok: true, data: image };
    });
    await this.publishProductImageChange(productId);
    return result;
  }

  async remove(productId: string, imageId: string) {
    const image = await this.prisma.productImage.findFirst({ where: { id: imageId, productId } });
    if (!image) throw new NotFoundException('تصویر پیدا نشد');
    await this.prisma.productImage.delete({ where: { id: imageId } });
    await this.publishProductImageChange(productId);
    return { ok: true, data: { id: imageId } };
  }

  /** Watermark settings as stored in the `media.watermark` key. */
  private async watermarkSettings(): Promise<MediaWatermarkSettings> {
    const row = await this.prisma.setting.findUnique({ where: { key: 'media.watermark' } });
    return parseMediaWatermark(row?.value);
  }

  private async loadWatermark(settings: MediaWatermarkSettings): Promise<Buffer | null> {
    if (!settings.imagePath) return null;
    try {
      return await readFile(join(this.siteAssetDir(), basename(settings.imagePath)));
    } catch {
      return null;
    }
  }

  private stamp() {
    return Date.now().toString(36);
  }

  /** Renders the watermark preview on a real product photo (or a neutral frame
   * when the catalogue has no local image yet). Uses the same compositor as the
   * live rendering, so the preview matches what is published. */
  async previewWatermark(input: unknown) {
    const settings = parseMediaWatermark({ ...((input as object) ?? {}), enabled: true });
    const mark = await this.loadWatermark(settings);
    if (!mark) throw new BadRequestException('ابتدا یک فایل واترمارک آپلود کنید');
    const sample = await this.previewSample();
    const output = await composeWatermark(sample, mark, settings);
    return {
      ok: true,
      data: { dataUrl: `data:image/webp;base64,${output.toString('base64')}` },
    };
  }

  private async previewSample(): Promise<Buffer> {
    const images = await this.prisma.productImage.findMany({
      where: { path: { startsWith: '/uploads/products/' } },
      orderBy: { sort: 'asc' },
      take: 20,
      select: { path: true },
    });
    for (const image of images) {
      const dirId = image.path.split('/')[3];
      if (!dirId) continue;
      try {
        const source = await readFile(this.originalPath(dirId));
        return await sharp(source).resize({ width: 900, withoutEnlargement: true }).toBuffer();
      } catch {
        // No clean source for this product yet; try the next one.
      }
    }
    return sharp({
      create: { width: 900, height: 675, channels: 3, background: '#e9edf2' },
    })
      .webp()
      .toBuffer();
  }

  getWatermarkStatus() {
    return { ok: true, data: this.watermarkJob };
  }

  /** Re-renders every product image with the current watermark settings.
   * Each run writes new files under a fresh w<stamp> folder and points the
   * rows at them, so crawlers and CDNs see new URLs and re-index the photos. */
  async applyWatermarkToAll() {
    if (this.compressJob.status === 'running')
      throw new BadRequestException('کاهش حجم تصاویر در حال انجام است؛ پس از پایان دوباره تلاش کنید');
    if (this.watermarkJob.status === 'running') {
      // Settings changed mid-run: render again once the current pass finishes.
      this.watermarkRerunRequested = true;
      return this.getWatermarkStatus();
    }
    const settings = await this.watermarkSettings();
    const mark = settings.enabled ? await this.loadWatermark(settings) : null;
    if (settings.enabled && !mark)
      throw new BadRequestException('ابتدا فایل واترمارک را آپلود و ذخیره کنید');

    const rows = await this.prisma.productImage.findMany({
      select: { path: true, productId: true },
    });
    const groups = new Map<string, Set<string>>();
    for (const row of rows) {
      const set = groups.get(row.path) ?? new Set<string>();
      set.add(row.productId);
      groups.set(row.path, set);
    }
    this.watermarkJob = {
      ...IDLE_JOB,
      status: 'running',
      enabled: settings.enabled,
      total: groups.size,
      startedAt: new Date().toISOString(),
    };
    void this.runWatermarkJob(settings, mark, groups).catch((error: unknown) => {
      this.logger.error(`watermark job failed: ${(error as Error).message}`);
      this.watermarkJob = {
        ...this.watermarkJob,
        status: 'failed',
        error: (error as Error).message,
        finishedAt: new Date().toISOString(),
      };
    });
    return this.getWatermarkStatus();
  }

  private async runWatermarkJob(
    settings: MediaWatermarkSettings,
    mark: Buffer | null,
    groups: Map<string, Set<string>>,
  ) {
    const stamp = this.stamp();
    const touched = new Set<string>();
    for (const [path, productIds] of groups) {
      try {
        const next = await this.renderPathForWatermark(path, settings, mark, stamp);
        if (next !== path) {
          await this.prisma.productImage.updateMany({ where: { path }, data: { path: next } });
          for (const id of productIds) touched.add(id);
        }
      } catch (error) {
        this.watermarkJob.failed += 1;
        this.logger.warn(`watermark skipped for ${path}: ${(error as Error).message}`);
      }
      this.watermarkJob.done += 1;
    }
    // Touching updatedAt moves the product in the sitemap lastmod, and the sync
    // row hands the new image URL to offline clients.
    for (const productId of touched) {
      await this.prisma.product
        .update({ where: { id: productId }, data: { updatedAt: new Date() } })
        .catch(() => undefined);
      await this.publishProductImageChange(productId).catch(() => undefined);
    }
    this.watermarkJob = {
      ...this.watermarkJob,
      status: 'done',
      finishedAt: new Date().toISOString(),
    };
    if (this.watermarkRerunRequested) {
      this.watermarkRerunRequested = false;
      await this.applyWatermarkToAll();
    }
  }

  getCompressStatus() {
    return { ok: true, data: this.compressJob };
  }

  /** Shrinks every existing local product image to the 30 KB budget. Files are
   * rewritten in place (same URL, same rows) only when they are over budget and
   * the new encoding is smaller, so nothing is re-watermarked and nothing stacks. */
  async startCompression() {
    if (this.compressJob.status === 'running') return this.getCompressStatus();
    if (this.watermarkJob.status === 'running')
      throw new BadRequestException('واترمارک در حال اعمال است؛ پس از پایان دوباره تلاش کنید');
    const rows = await this.prisma.productImage.findMany({
      where: { path: { startsWith: '/uploads/products/' } },
      select: { path: true, productId: true },
    });
    const groups = new Map<string, Set<string>>();
    for (const row of rows) {
      const folder = row.path.slice(0, row.path.lastIndexOf('/'));
      const set = groups.get(folder) ?? new Set<string>();
      set.add(row.productId);
      groups.set(folder, set);
    }
    this.compressJob = {
      ...IDLE_COMPRESS_JOB,
      status: 'running',
      total: groups.size,
      startedAt: new Date().toISOString(),
    };
    void this.runCompression(groups).catch((error: unknown) => {
      this.logger.error(`compression job failed: ${(error as Error).message}`);
      this.compressJob = {
        ...this.compressJob,
        status: 'failed',
        error: (error as Error).message,
        finishedAt: new Date().toISOString(),
      };
    });
    return this.getCompressStatus();
  }

  private async runCompression(groups: Map<string, Set<string>>) {
    const touched = new Set<string>();
    for (const [folder, productIds] of groups) {
      try {
        const saved = await this.compressFolder(folder);
        if (saved > 0) {
          this.compressJob.compressed += 1;
          this.compressJob.savedBytes += saved;
          for (const id of productIds) touched.add(id);
        } else {
          this.compressJob.skipped += 1;
        }
      } catch (error) {
        this.compressJob.failed += 1;
        this.logger.warn(`compression skipped for ${folder}: ${(error as Error).message}`);
      }
      this.compressJob.done += 1;
    }
    // Same as the watermark job: bump updatedAt and publish so the sitemap and
    // offline clients pick up the (smaller) image.
    for (const productId of touched) {
      await this.prisma.product
        .update({ where: { id: productId }, data: { updatedAt: new Date() } })
        .catch(() => undefined);
      await this.publishProductImageChange(productId).catch(() => undefined);
    }
    this.compressJob = {
      ...this.compressJob,
      status: 'done',
      finishedAt: new Date().toISOString(),
    };
  }

  /** Re-encodes large.webp / small.webp in one product folder when over budget.
   * Returns the number of bytes saved (0 when nothing changed). */
  private async compressFolder(publicFolder: string): Promise<number> {
    const base = resolve(this.uploadRoot, '..');
    const dir = resolve(base, publicFolder.slice('/uploads/'.length));
    if (!dir.startsWith(base + sep)) throw new Error('path outside uploads');
    let saved = 0;
    for (const [name, maxWidth] of [
      ['large.webp', LARGE_MAX_WIDTH],
      ['small.webp', SMALL_MAX_WIDTH],
    ] as const) {
      const file = join(dir, name);
      const before = await stat(file).catch(() => null);
      if (!before || before.size <= PRODUCT_IMAGE_MAX_BYTES) continue;
      const out = await fitWebpUnder(await readFile(file), maxWidth);
      if (out.length >= before.size) continue;
      const tmp = `${file}.tmp`;
      await writeFile(tmp, out);
      await rename(tmp, file);
      saved += before.size - out.length;
    }
    return saved;
  }

  /** Returns the path the image should use after this pass. With the watermark
   * off, a clean root variant is produced; with it on, a fresh w<stamp> set. */
  private async renderPathForWatermark(
    path: string,
    settings: MediaWatermarkSettings,
    mark: Buffer | null,
    stamp: string,
  ): Promise<string> {
    const external = /^https:\/\//i.test(path);
    if (external && !settings.enabled) return path;

    let dirId: string;
    let source: Buffer;
    if (external) {
      source = await this.downloadSource(path);
      dirId = randomUUID();
      await mkdir(this.originalsDir(), { recursive: true });
      await writeFile(this.originalPath(dirId), source);
    } else {
      const match = /^\/uploads\/products\/([A-Za-z0-9-]+)\//.exec(path);
      if (!match) return path;
      dirId = match[1];
      try {
        source = await readFile(this.originalPath(dirId));
      } catch {
        // Upload predates watermarking: the file at `path` is still clean.
        source = await readFile(join(this.uploadRoot, path.slice('/uploads/products/'.length)));
        await mkdir(this.originalsDir(), { recursive: true });
        await writeFile(this.originalPath(dirId), source);
      }
    }

    const sub = settings.enabled ? `w${stamp}` : '';
    const next = `/uploads/products/${dirId}/${sub ? `${sub}/` : ''}large.webp`;
    if (!settings.enabled && next === path) return path;

    const variants = await renderProductVariants(source, settings, mark);
    const target = join(this.uploadRoot, dirId, sub);
    await mkdir(target, { recursive: true });
    await writeFile(join(target, 'large.webp'), variants.large);
    await writeFile(join(target, 'small.webp'), variants.small);
    return next;
  }

  /** Fetches an externally hosted product image so it can be watermarked and
   * served from this server. Size and content-type are bounded. */
  private async downloadSource(url: string): Promise<Buffer> {
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (!(res.headers.get('content-type') ?? '').startsWith('image/'))
      throw new Error('not an image');
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length > MAX_REMOTE_IMAGE_BYTES) throw new Error('image too large');
    return sharp(bytes, { limitInputPixels: 24_000_000 })
      .rotate()
      .resize({ width: 900, withoutEnlargement: true })
      .webp({ quality: 92 })
      .toBuffer();
  }

  private async ensureProduct(productId: string) {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, deletedAt: null },
    });
    if (!product) throw new NotFoundException('محصول پیدا نشد');
  }

  /** The first image attached to a product becomes its primary one
   * automatically: sync events and bootstrap only carry the primary image
   * (imageUrl), so a product whose first image stayed non-primary would
   * never show a picture on offline clients. */
  private async firstImageBecomesPrimary(productId: string) {
    const primary = await this.prisma.productImage.findFirst({
      where: { productId, isPrimary: true },
      select: { id: true },
    });
    return !primary;
  }

  /** Offline caches key products by their primary image (bootstrap sends
   * imageUrl), so every image mutation publishes a product change row. */
  private async publishProductImageChange(productId: string) {
    const product = await this.prisma.product.findFirst({
      where: { id: productId },
      include: { images: { where: { isPrimary: true }, orderBy: { sort: 'asc' }, take: 1 } },
    });
    if (!product) return;
    await writeSyncChange(this.prisma, {
      entityType: 'product',
      entityId: productId,
      action: 'updated',
      payload: buildProductSyncPayload(product, product.images[0]),
    });
  }
}
