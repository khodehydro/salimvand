import { describe, expect, it } from 'vitest';
import {
  buildThermalCashboxReportHtml,
  buildThermalInvoiceHtml,
  buildThermalInvoiceText,
  escapeThermalHtml,
} from './thermal-receipt';

describe('thermal-receipt', () => {
  it('escapes dangerous HTML characters', () => {
    expect(escapeThermalHtml('<script>"alert(1)"</script>')).toBe(
      '&lt;script&gt;&quot;alert(1)&quot;&lt;/script&gt;',
    );
  });

  it('builds 80mm thermal invoice receipt with Jalali date, items, discount, debt and QR', () => {
    const html = buildThermalInvoiceHtml(
      {
        number: '1403-105',
        issuedAt: '2026-12-24T10:30:00Z',
        storeName: 'سلیم‌وند <میاندوآب>',
        storePhone: '09141112233',
        customerName: 'علی رضایی',
        customerMobile: '09129998877',
        subtotal: '5000000',
        discount: '500000',
        discountPercent: 10,
        total: '4500000',
        paidAmount: '3000000',
        publicShortCode: 'abc12',
        qrDataUrl: 'data:image/png;base64,AAA',
        items: [
          { productName: 'لنت ترمز <۲۰۶>', quantity: 2, unitPrice: '2500000', lineTotal: '5000000' },
        ],
        payments: [{ amount: '3000000', method: 'cash' }],
      },
      { width: '80mm', copies: 2 },
    );

    expect(html).toContain('size: 80mm auto');
    expect(html).toContain('سلیم‌وند &lt;میاندوآب&gt;');
    expect(html).toContain('لنت ترمز &lt;۲۰۶&gt;');
    expect(html).toContain('نسخهٔ مشتری');
    expect(html).toContain('نسخهٔ فروشگاه');
    expect(html).toContain('مانده بدهی');
    expect(html).toContain('data:image/png;base64,AAA');
  });

  it('builds plain-text receipt and 80mm cashbox Z-report', () => {
    const text = buildThermalInvoiceText({
      number: '1403-99',
      total: '1200000',
      paidAmount: '1200000',
      items: [{ productName: 'فیلتر روغن', quantity: 1, unitPrice: '1200000', lineTotal: '1200000' }],
    });
    expect(text).toContain('فیلتر روغن');
    expect(text).toContain('مبلغ کل:');

    const zReport = buildThermalCashboxReportHtml({
      from: '2026-12-24',
      to: '2026-12-24',
      openingCash: 1000000,
      cashBalance: 4500000,
      bankCardBalance: 2000000,
      totalLiquidBalance: 6500000,
      autoInflow: { cash: 5000000, card: 2000000, transfer: 0, total: 7000000, returnsTotal: 0 },
      autoOutflow: { supplierCash: 0, supplierCard: 0, supplierTransfer: 0, supplierTotal: 0 },
      manual: { totalOperatingExpenses: 1500000, totalManualIncome: 0, expenseCount: 1, incomeCount: 0 },
      pnl: { grossRevenue: 7000000, totalCost: 5000000, grossProfit: 2000000, totalOperatingExpenses: 1500000, netOperatingProfit: 500000 },
      expensesByCategory: [{ category: 'حمل و پست', amount: 1500000, count: 1 }],
      dailyClosing: { countedCash: 4500000, expectedCash: 4500000, difference: 0, closedByName: 'حمید' },
    });
    expect(zReport).toContain('گزارش صندوق و هزینه‌های جاری');
    expect(zReport).toContain('حمل و پست');
    expect(zReport).toContain('حمید');
  });
});
