import { describe, expect, it, vi } from 'vitest';
import { AccountingService } from './accounting.service';

describe('AccountingService', () => {
  it('computes people ledger summary across debtor customers and creditor suppliers', async () => {
    const prisma = {
      customer: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'c1',
            name: 'تعمیرگاه احمدی',
            mobile: '09121112233',
            address: 'میاندوآب',
            notes: null,
            creditLimit: 3_000_000n,
            isWholesalePartner: true,
            partnerDiscountPercent: 15,
            invoices: [{ id: 'i1', total: 6_000_000n, paidAmount: 2_000_000n, issuedAt: new Date() }],
            payments: [],
            installmentPlans: [],
          },
        ]),
      },
      supplier: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 's1',
            name: 'پخش ایساکو',
            mobile: '09124445566',
            phone: null,
            address: 'ارومیه',
            notes: null,
            purchases: [{ id: 'p1', total: 10_000_000n, paidAmount: 4_000_000n, issuedAt: new Date() }],
            payments: [],
          },
        ]),
      },
    };
    const svc = new AccountingService(prisma as never);
    const res = await svc.peopleLedger();
    expect(res.ok).toBe(true);
    expect(res.data.summary.totalCustomerDebtors).toBe('4000000');
    expect(res.data.summary.overCreditLimitCount).toBe(1);
    expect(res.data.summary.totalSupplierCreditors).toBe('6000000');
    expect(res.data.summary.netReceivableMinusPayable).toBe('-2000000');
  });

  it('calculates real net P&L breakdown by category, brand, supplier, and seller', async () => {
    const prisma = {
      invoice: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'inv-1',
            issuedById: 'u1',
            subtotal: 1_000_000n,
            discount: 100_000n,
            total: 900_000n,
            items: [
              {
                quantity: 2,
                unitPrice: 500_000n,
                lineTotal: 1_000_000n,
                inventoryItem: {
                  purchasePrice: 300_000n,
                  product: { category: { id: 'cat1', name: 'ترمز' } },
                  brand: { id: 'b1', name: 'ایساکو' },
                  supplier: { id: 'sup1', name: 'پخش مرکزی' },
                },
              },
            ],
          },
        ]),
      },
      returnRecord: { findMany: vi.fn().mockResolvedValue([]) },
      user: { findMany: vi.fn().mockResolvedValue([{ id: 'u1', name: 'علی', username: 'ali' }]) },
      setting: {
        findUnique: vi.fn().mockResolvedValue({
          value: {
            entries: [
              { type: 'expense', category: 'اجاره', amount: '150000', date: '2026-12-10' },
            ],
          },
        }),
      },
    };
    const svc = new AccountingService(prisma as never);
    const res = await svc.netProfitAndLoss('2026-12-01', '2026-12-31');
    expect(res.ok).toBe(true);
    expect(res.data.summary.netSalesRial).toBe('900000');
    expect(res.data.summary.cogsRial).toBe('600000');
    expect(res.data.summary.grossProfitRial).toBe('300000');
    expect(res.data.summary.operatingExpensesRial).toBe('150000');
    expect(res.data.summary.netProfitRial).toBe('150000');
    expect(res.data.byCategory[0].label).toBe('ترمز');
    expect(res.data.byBrand[0].label).toBe('ایساکو');
    expect(res.data.bySupplier[0].label).toBe('پخش مرکزی');
    expect(res.data.bySeller[0].label).toBe('علی');
  });

  it('creates an installment plan splitting remaining debt cleanly across N installments', async () => {
    const createPlan = vi.fn().mockImplementation(async ({ data }) => ({ id: 'plan-1', ...data }));
    const tx = {
      customerInstallmentPlan: { create: createPlan },
      customerPayment: { create: vi.fn().mockResolvedValue({}) },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      customer: { findUnique: vi.fn().mockResolvedValue({ id: 'c1', name: 'رضایی' }) },
      $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
    };
    const svc = new AccountingService(prisma as never);
    const res = await svc.createInstallmentPlan(
      {
        customerId: 'c1',
        totalAmount: 10_000_000,
        downPayment: 2_000_000,
        installmentCount: 3,
        intervalDays: 30,
      },
      'u1',
    );
    expect(res.ok).toBe(true);
    const createdInstallments = createPlan.mock.calls[0][0].data.installments.create;
    expect(createdInstallments).toHaveLength(3);
    const sum = createdInstallments.reduce((s: bigint, i: { amount: bigint }) => s + i.amount, 0n);
    expect(sum).toBe(8_000_000n);
  });

  it('sends consolidated check due-date reminder via Telegram and SMS', async () => {
    const sendDirectMessage = vi.fn().mockResolvedValue({
      ok: true,
      results: [{ channel: 'telegram', configured: true, sent: true }],
    });
    const tomorrow = new Date(Date.now() + 86_400_000);
    const prisma = {
      paymentCheck: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'chk-1',
            checkNumber: '123456',
            bank: 'ملت',
            branch: null,
            amount: 8_500_000n,
            dueDate: tomorrow,
            status: 'pending',
            notes: null,
            payment: {
              invoice: { id: 'i1', number: 'INV-10', customerName: 'محمدی', customerMobile: '09123334455', customerId: 'c1' },
            },
          },
        ]),
      },
      supplierCheck: { findMany: vi.fn().mockResolvedValue([]) },
    };
    const svc = new AccountingService(prisma as never, { sendDirectMessage } as never);
    const res = await svc.sendCheckReminder({ sendToTelegram: true, sendToSms: true, horizonDays: 3 });
    expect(res.ok).toBe(true);
    expect(res.data.matchedChecks).toBe(1);
    expect(sendDirectMessage).toHaveBeenCalledTimes(2);
  });
});
