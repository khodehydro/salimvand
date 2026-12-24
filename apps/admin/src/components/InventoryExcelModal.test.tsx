// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { InventoryExcelModal } from './InventoryExcelModal';

const mocks = vi.hoisted(() => ({
  api: vi.fn(),
  downloadFile: vi.fn(),
}));

vi.mock('../lib/api', () => ({
  api: mocks.api,
  downloadFile: mocks.downloadFile,
}));

describe('InventoryExcelModal', () => {
  beforeEach(() => {
    mocks.api.mockReset();
    mocks.downloadFile.mockReset();
  });
  afterEach(() => cleanup());

  it('downloads styled Excel export and previews + applies CSV price import', async () => {
    const onApplied = vi.fn();
    mocks.downloadFile.mockResolvedValue(undefined);
    mocks.api.mockImplementation(async (path: string) => {
      if (path === '/inventory/excel/import/preview') {
        return {
          data: {
            totalRows: 1,
            matchedCount: 1,
            changedCount: 1,
            unchangedCount: 0,
            unmatchedCount: 0,
            creatableCount: 0,
            errorCount: 0,
            salePriceChangeCount: 1,
            purchasePriceChangeCount: 0,
            minStockChangeCount: 0,
            rows: [
              {
                rowNumber: 2,
                status: 'changed',
                barcode: '6260001',
                productName: 'لنت ترمز ۲۰۶',
                brandName: 'امکو',
                canCreate: false,
                diffs: [{ field: 'salePrice', label: 'قیمت فروش', oldValue: 2000000, newValue: 2400000, deltaPercent: 20 }],
                errors: [],
              },
            ],
          },
        };
      }
      if (path === '/inventory/excel/import/apply') {
        return { data: { updatedCount: 1, createdCount: 0, skippedCount: 0, priceChangesCount: 1, errors: [] } };
      }
      return { data: {} };
    });

    render(<InventoryExcelModal onClose={vi.fn()} onApplied={onApplied} />);

    // 1) Export workbook
    fireEvent.click(screen.getByRole('button', { name: /دانلود فایل اکسل کالاها و قیمت‌ها/ }));
    await waitFor(() => expect(mocks.downloadFile).toHaveBeenCalled());

    // 2) Switch to import tab and upload a CSV file
    fireEvent.click(screen.getByRole('tab', { name: /ورود اکسل/ }));
    const file = new File(['بارکد,نام کالا,قیمت فروش\n6260001,لنت ترمز ۲۰۶,2400000'], 'prices.csv', {
      type: 'text/csv',
    });
    fireEvent.change(screen.getByLabelText('انتخاب فایل اکسل یا CSV کالاها'), {
      target: { files: [file] },
    });

    await waitFor(() => expect(screen.getByText('لنت ترمز ۲۰۶')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: /تأیید و اعمال تغییرات/ }));
    await waitFor(() => expect(onApplied).toHaveBeenCalledTimes(1));
  });
});
