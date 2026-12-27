import { Controller, Get, Param, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CatalogService } from './catalog.service';

@Controller()
@Throttle({ default: { limit: 90, ttl: 60_000 } })
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('public/meta')
  meta() {
    return this.catalog.meta();
  }

  @Get('public/products')
  products(
    @Query('q') q?: string,
    @Query('categoryId') categoryId?: string,
    @Query('categorySlug') categorySlug?: string,
    @Query('vehicleModelId') vehicleModelId?: string,
    @Query('vehicleModelIds') vehicleModelIds?: string,
    @Query('vehicleTrimId') vehicleTrimId?: string,
    @Query('brandId') brandId?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('inStock') inStock?: string,
  ) {
    return this.catalog.listPublicProducts({
      q,
      categoryId,
      categorySlug,
      vehicleModelId,
      vehicleModelIds: vehicleModelIds
        ? vehicleModelIds.split(',').map((id) => id.trim()).filter(Boolean).slice(0, 60)
        : undefined,
      vehicleTrimId,
      brandId,
      page: Number(page ?? 1),
      pageSize: Number(pageSize ?? 24),
      inStock: inStock === 'true',
    });
  }

  @Get('public/products/:slug')
  product(@Param('slug') slug: string) {
    return this.catalog.getPublicProduct(slug);
  }

  @Get('public/category-vehicle')
  categoryVehicle(
    @Query('categorySlug') categorySlug?: string,
    @Query('vehicleSlug') vehicleSlugParam?: string,
    @Query('vehicle') vehicleParam?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.catalog.getCategoryVehiclePage({
      categorySlug: categorySlug ?? '',
      vehicleSlug: vehicleSlugParam ?? vehicleParam ?? '',
      page: page ? Number(page) : 1,
      pageSize: pageSize ? Number(pageSize) : 24,
    });
  }

  @Get('public/brands/:slug')
  brandPage(
    @Param('slug') slug: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('inStock') inStock?: string,
  ) {
    return this.catalog.getBrandPage(slug, {
      page: page ? Number(page) : 1,
      pageSize: pageSize ? Number(pageSize) : 24,
      inStock: inStock === 'true' || inStock === '1',
    });
  }

  @Get('public/sitemap')
  sitemap() {
    return this.catalog.sitemap();
  }

  @Get('public/filters')
  filters() {
    return this.catalog.listFilters();
  }

  @Get('public/vehicles/explorer')
  vehicleExplorer(
    @Query('makeId') makeId?: string,
    @Query('make') make?: string,
    @Query('modelId') modelId?: string,
    @Query('model') model?: string,
    @Query('trimId') trimId?: string,
    @Query('trim') trim?: string,
    @Query('year') year?: string,
    @Query('q') q?: string,
    @Query('categorySlug') categorySlug?: string,
    @Query('brandId') brandId?: string,
    @Query('inStock') inStock?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('popularLimit') popularLimit?: string,
  ) {
    return this.catalog.vehicleExplorer({
      makeId,
      make,
      modelId,
      model,
      trimId,
      trim,
      year,
      q,
      categorySlug,
      brandId,
      inStock: inStock === 'true',
      page: page ? Number(page) : 1,
      pageSize: pageSize ? Number(pageSize) : 24,
      popularLimit: popularLimit ? Number(popularLimit) : 8,
    });
  }
}
