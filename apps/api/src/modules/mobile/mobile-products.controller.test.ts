import { describe, expect, it, vi } from 'vitest';
import { MobileProductsController } from './mobile-products.controller';
import { ROLES_KEY } from '../../common/auth/roles.decorator';

describe('MobileProductsController', () => {
  it('keeps the seller/warehouse/accountant role guard', () => {
    expect(Reflect.getMetadata(ROLES_KEY, MobileProductsController)).toEqual([
      'seller',
      'warehouse',
      'accountant',
    ]);
  });

  it('parses query params and forwards them to the service', async () => {
    const searchProducts = vi.fn(async () => ({ ok: true, data: [] }));
    const controller = new MobileProductsController({ searchProducts } as never);
    await controller.search(
      'لنت',
      '2',
      '10',
      'true',
      'cat-1',
      'brand-1',
      'active',
      'low',
      'loc-1',
      'لنت جلو',
      '1000',
      '9000',
      'price-asc',
    );
    expect(searchProducts).toHaveBeenCalledWith({
      q: 'لنت',
      page: 2,
      pageSize: 10,
      inStock: true,
      categoryId: 'cat-1',
      brandId: 'brand-1',
      status: 'active',
      stock: 'low',
      locationId: 'loc-1',
      nameQuery: 'لنت جلو',
      minPrice: '1000',
      maxPrice: '9000',
      sort: 'price-asc',
    });
    await controller.search();
    expect(searchProducts).toHaveBeenLastCalledWith({
      q: undefined,
      page: undefined,
      pageSize: undefined,
      inStock: false,
      categoryId: undefined,
      brandId: undefined,
      status: undefined,
      stock: undefined,
      locationId: undefined,
      nameQuery: undefined,
      minPrice: undefined,
      maxPrice: undefined,
      sort: undefined,
    });
  });

  it('forwards barcode lookups', async () => {
    const productByBarcode = vi.fn(async () => ({ ok: true, data: null }));
    const controller = new MobileProductsController({ productByBarcode } as never);
    await controller.byBarcode('6260000000042');
    expect(productByBarcode).toHaveBeenCalledWith('6260000000042');
  });
});
