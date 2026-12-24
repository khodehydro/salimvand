// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ReorderSuggestionsPanel, type ReorderData } from './ReorderSuggestionsPanel';

const mocks = vi.hoisted(() => ({
  api: vi.fn(),
  downloadFile: vi.fn(),
}));

vi.mock('../lib/api', () => ({
  api: mocks.api,
  downloadFile: mocks.downloadFile,
}));

const sampleReorder: ReorderData = {
  coverage: 'standard',
  summary: {
    totalItems: 1,
    outOfStockCount: 1,
    criticalCount: 0,
    lowCount: 0,
    totalSuggestedQty: 8,
    totalEstimatedCost: 16_000_000,
    supplierCount: 1,
    unassignedCount: 0,
  },
  suppliers: [{ id: 'sup-1', name: 'پخش لوازم مرکزی', phone: '04432220000', mobile: '09141112233' }],
  items: [
    {
      itemId: 'item-1',
      productId: 'p1',
      productName: 'لنت ترمز ۲۰۶',
      productCode: 'LP-206',
      partNumber: null,
      brandId: 'b1',
      brandName: 'امکو',
      barcode: '6261001',
      locationLabel: 'انبار / A1',
      currentQty: 0,
      minStock: 4,
      soldLast90Days: 9,
      urgency: 'out_of_stock',
      suggestedQty: 8,
      estimatedUnitPrice: 2_000_000,
      estimatedTotalCost: 16_000_000,
      supplierId: 'sup-1',
      supplierName: 'پخش لوازم مرکزی',
      supplierSource: 'assigned',
      lastPurchasePrice: 2_000_000,
    },
  ],
  groups: [
    {
      supplierId: 'sup-1',
      supplierName: 'پخش لوازم مرکزی',
      supplierPhone: '04432220000',
      supplierMobile: '09141112233',
      supplierSource: 'assigned',
      itemCount: 1,
      urgentCount: 1,
      totalSuggestedQty: 8,
      estimatedTotalCost: 16_000_000,
      items: [
        {
          itemId: 'item-1',
          productId: 'p1',
          productName: 'لنت ترمز ۲۰۶',
          productCode: 'LP-206',
          partNumber: null,
          brandId: 'b1',
          brandName: 'امکو',
          barcode: '6261001',
          locationLabel: 'انبار / A1',
          currentQty: 0,
          minStock: 4,
          soldLast90Days: 9,
          urgency: 'out_of_stock',
          suggestedQty: 8,
          estimatedUnitPrice: 2_000_000,
          estimatedTotalCost: 16_000_000,
          supplierId: 'sup-1',
          supplierName: 'پخش لوازم مرکزی',
          supplierSource: 'assigned',
          lastPurchasePrice: 2_000_000,
        },
      ],
    },
  ],
};

describe('ReorderSuggestionsPanel', () => {
  beforeEach(() => {
    mocks.api.mockReset();
    mocks.downloadFile.mockReset();
  });
  afterEach(() => cleanup());

  it('groups items by supplier and triggers purchase prefill callback in 1 click', async () => {
    const onCreatePurchase = vi.fn();
    mocks.api.mockResolvedValue({ data: sampleReorder });

    render(<ReorderSuggestionsPanel onCreatePurchase={onCreatePurchase} />);

    await waitFor(() => expect(screen.getByText('لنت ترمز ۲۰۶')).toBeTruthy());
    expect(screen.getByRole('heading', { name: /پخش لوازم مرکزی/ })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'ثبت فاکتور خرید از این گروه' }));
    expect(onCreatePurchase).toHaveBeenCalledWith({
      supplierId: 'sup-1',
      supplierName: 'پخش لوازم مرکزی',
      lines: [
        {
          inventoryItemId: 'item-1',
          label: 'لنت ترمز ۲۰۶ — امکو (6261001)',
          quantity: 8,
          unitPrice: '2000000',
        },
      ],
    });
  });
});
