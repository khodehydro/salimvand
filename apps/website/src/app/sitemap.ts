import type { MetadataRoute } from 'next';
import { toAbsoluteUrl, vehicleSlug } from '@salimvand/shared';

type ProductSitemapRow = { slug: string; updatedAt: string; images?: string[] };
type SitemapData = {
  products: ProductSitemapRow[];
  categories: Array<{ slug: string; updatedAt: string }>;
  vehicles: Array<{ slug?: string; bareSlug?: string; name?: string; updatedAt?: string }>;
  vehicleTrims?: Array<{ id?: string; slug?: string; name?: string }>;
  vehicleMakes?: Array<{ id?: string; slug?: string; name?: string }>;
  categoryVehicles?: Array<{ categorySlug: string; vehicleSlug: string; updatedAt?: string }>;
  brands?: Array<{ slug: string; updatedAt?: string }>;
};

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = (
    process.env.PUBLIC_SITE_URL ??
    process.env.APP_URL ??
    'https://salimvand.ir'
  ).replace(/\/+$/, '');
  const api = (process.env.API_URL ?? 'https://api.salimvand.ir/api/v1').replace(/\/+$/, '');

  const homeImages: string[] = [];
  try {
    const metaRes = await fetch(`${api}/public/meta`, {
      next: { revalidate: 3600 },
      headers: { Accept: 'application/json' },
    });
    if (metaRes.ok) {
      const metaBody = (await metaRes.json()) as {
        data?: {
          profile?: { logoUrl?: string };
          slider?: { slides?: Array<{ path?: string }> };
        };
      };
      const logo = toAbsoluteUrl(base, metaBody.data?.profile?.logoUrl);
      if (logo) homeImages.push(logo);
      for (const slide of metaBody.data?.slider?.slides ?? []) {
        const abs = toAbsoluteUrl(base, slide?.path);
        if (abs) homeImages.push(abs);
      }
    }
  } catch {
    // Sitemap still works cleanly without optional homepage images.
  }

  const uniqueHomeImages = Array.from(new Set(homeImages));
  const entries: MetadataRoute.Sitemap = [
    {
      url: base,
      changeFrequency: 'daily',
      priority: 1,
      ...(uniqueHomeImages.length ? { images: uniqueHomeImages } : {}),
    },
    { url: `${base}/vehicles`, changeFrequency: 'weekly', priority: 0.9 },
    { url: `${base}/location/miandoab`, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${base}/policies`, changeFrequency: 'monthly', priority: 0.5 },
  ];
  try {
    // Revalidate hourly so Google always sees fresh product, category and car slugs;
    // if the API is down we still return the 3 static hub pages instead of 500.
    const response = await fetch(`${api}/public/sitemap`, {
      next: { revalidate: 3600 },
      headers: { Accept: 'application/json' },
    });
    if (response.ok) {
      const body = (await response.json()) as { data: SitemapData };
      // Only include entries with a non-empty slug and avoid redirect URLs (/p/).
      // Canonical product URLs are /product/{slug}, never /p/{slug}.
      const validProducts = (body.data?.products ?? []).filter((p) => p.slug && p.slug.trim());
      const validCategories = (body.data?.categories ?? []).filter((c) => c.slug && c.slug.trim());
      const validVehicles = (body.data?.vehicles ?? [])
        .map((v) => ({
          slug: v.slug?.trim() || (v.name ? v.name.toLowerCase().replace(/\s+/g, '-') : ''),
        }))
        .filter((v) => v.slug && v.slug !== vehicleSlug('', ''));
      const validVehicleTrims = (body.data?.vehicleTrims ?? [])
        .map((t) => ({ slug: t.slug?.trim() || '' }))
        .filter((t) => t.slug && t.slug !== vehicleSlug('', ''));
      const validVehicleMakes = (body.data?.vehicleMakes ?? [])
        .map((m) => ({ slug: m.slug?.trim() || '' }))
        .filter((m) => m.slug && m.slug !== vehicleSlug('', ''));

      entries.push(
        ...validProducts.map((product) => {
          const productImages = Array.from(
            new Set(
              (product.images ?? [])
                .map((img) => toAbsoluteUrl(base, img))
                .filter((url): url is string => Boolean(url)),
            ),
          );
          return {
            url: `${base}/product/${encodeURIComponent(product.slug)}`,
            lastModified: product.updatedAt ? new Date(product.updatedAt) : undefined,
            changeFrequency: 'weekly' as const,
            priority: 0.8,
            ...(productImages.length ? { images: productImages } : {}),
          };
        }),
      );
      entries.push(
        ...validCategories.map((category) => ({
          url: `${base}/category/${encodeURIComponent(category.slug)}`,
          lastModified: category.updatedAt ? new Date(category.updatedAt) : undefined,
          changeFrequency: 'weekly' as const,
          priority: 0.7,
        })),
      );
      entries.push(
        ...validVehicles.map((vehicle) => ({
          url: `${base}/vehicle/${encodeURIComponent(vehicle.slug)}`,
          changeFrequency: 'weekly' as const,
          priority: 0.8,
        })),
      );
      entries.push(
        ...validVehicleTrims.map((trim) => ({
          url: `${base}/vehicle/${encodeURIComponent(trim.slug)}`,
          changeFrequency: 'weekly' as const,
          priority: 0.8,
        })),
      );
      entries.push(
        ...validVehicleMakes.map((make) => ({
          url: `${base}/vehicle/${encodeURIComponent(make.slug)}`,
          changeFrequency: 'weekly' as const,
          priority: 0.75,
        })),
      );
      const validCategoryVehicles = (body.data?.categoryVehicles ?? []).filter(
        (cv) => cv.categorySlug?.trim() && cv.vehicleSlug?.trim(),
      );
      entries.push(
        ...validCategoryVehicles.map((cv) => ({
          url: `${base}/category/${encodeURIComponent(cv.categorySlug)}/${encodeURIComponent(cv.vehicleSlug)}`,
          lastModified: cv.updatedAt ? new Date(cv.updatedAt) : undefined,
          changeFrequency: 'weekly' as const,
          priority: 0.75,
        })),
      );
      const validBrands = (body.data?.brands ?? []).filter((b) => b.slug?.trim());
      entries.push(
        ...validBrands.map((brand) => ({
          url: `${base}/brand/${encodeURIComponent(brand.slug)}`,
          lastModified: brand.updatedAt ? new Date(brand.updatedAt) : undefined,
          changeFrequency: 'weekly' as const,
          priority: 0.7,
        })),
      );
    }
  } catch {
    // The core sitemap remains available if the API is temporarily unavailable.
  }
  // Deduplicate by URL to prevent Google from seeing the same page twice
  // (e.g. if a product and category accidentally share a slug).
  const seen = new Set<string>();
  return entries.filter((e) => {
    if (seen.has(e.url)) return false;
    seen.add(e.url);
    return true;
  });
}
