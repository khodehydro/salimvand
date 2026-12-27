import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { RolesGuard } from '../../common/auth/roles.guard';
import { Roles } from '../../common/auth/roles.decorator';
import { MobileProductsService } from './mobile-products.service';

/**
 * Android API surface (requires `Authorization: Bearer <access-token>`):
 *
 *   GET /mobile/products/search?q=&page=&pageSize=&inStock=&categoryId=&brandId=
 *       &status=&stock=&locationId=&nameQuery=&minPrice=&maxPrice=&sort=
 *   GET /mobile/products/barcode/{barcode}
 *
 * Search is token-based and word-order independent; see
 * docs/android-product-search-guide.md for the full client contract.
 * The extended `stock`/`locationId`/`nameQuery`/`minPrice`/`maxPrice`/
 * `sort` parameters are all optional — omitting them keeps every
 * pre-existing field/value; the response is additive-only
 * (`matchedItems` + placement fields) so older app versions are safe.
 */
@Controller('mobile/products')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('seller', 'warehouse', 'accountant')
@Throttle({ default: { limit: 300, ttl: 60_000 } })
export class MobileProductsController {
  constructor(private readonly mobile: MobileProductsService) {}

  @Get('search')
  search(
    @Query('q') q?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('inStock') inStock?: string,
    @Query('categoryId') categoryId?: string,
    @Query('brandId') brandId?: string,
    @Query('status') status?: string,
    @Query('stock') stock?: string,
    @Query('locationId') locationId?: string,
    @Query('nameQuery') nameQuery?: string,
    @Query('minPrice') minPrice?: string,
    @Query('maxPrice') maxPrice?: string,
    @Query('sort') sort?: string,
  ) {
    return this.mobile.searchProducts({
      q,
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
      inStock: inStock === 'true' || inStock === '1',
      categoryId,
      brandId,
      status,
      stock,
      locationId,
      nameQuery,
      minPrice,
      maxPrice,
      sort,
    });
  }

  @Get('barcode/:barcode')
  byBarcode(@Param('barcode') barcode: string) {
    return this.mobile.productByBarcode(barcode);
  }
}
