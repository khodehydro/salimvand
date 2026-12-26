import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { TreasuryService } from './treasury.service';
import { TREASURY_SETTING_KEY } from './treasury.constants';

function createMockPrisma() {
  let storedValue: unknown = null;
  const auditLogs: unknown[] = [];
  const tx = {
    setting: {
      upsert: vi.fn(async (args: { create: { value: unknown }; update: { value: unknown } }) => {
        storedValue = args.update?.value ?? args.create?.value;
        return { key: TREASURY_SETTING_KEY, value: storedValue };
      }),
    },
    auditLog: {
      create: vi.fn(async (args: unknown) => {
        auditLogs.push(args);
        return args;
      }),
    },
  };
  const prisma = {
    setting: {
      findUnique: vi.fn(async ({ where }: { where: { key: string } }) =>
        where.key === TREASURY_SETTING_KEY ? { key: where.key, value: storedValue } : null,
      ),
    },
    $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
    payment: {
      findMany: vi.fn(async () => [
        { amount: 50_000_000n, method: 'cash' },
        { amount: 30_000_000n, method: 'card' },
        { amount: 10_000_000n, method: 'transfer' },
      ]),
    },
    customerPayment: {
      findMany: vi.fn(async () => [{ amount: 5_000_000n, method: 'cash' }]),
    },
    supplierPayment: {
      findMany: vi.fn(async () => [
        { amount: 15_000_000n, method: 'cash' },
        { amount: 8_000_000n, method: 'transfer' },
      ]),
    },
    returnRecord: {
      findMany: vi.fn(async () => [{ refundAmount: 2_000_000n }]),
    },
    invoice: {
      findMany: vi.fn(async () => [
        {
          items: [
            { quantity: 2, unitPrice: 40_000_000n, inventoryItem: { purchasePrice: 30_000_000n } },
          ],
        },
      ]),
    },
  };
  return { prisma, tx, auditLogs };
}

describe('TreasuryService', () => {
  it('calculates cashbox balance, operating expenses, P&L, and daily closing accurately', async () => {
    const { prisma } = createMockPrisma();
    const service = new TreasuryService(prisma as never);
    const actor = { userId: 'u1', userName: 'حمید' };

    await service.setOpeningBalance({ date: '2026-12-01', amount: '۱۰٬۰۰۰٬۰۰۰' }, actor);
    await service.createEntry(
      {
        type: 'expense',
        category: 'اجاره مغازه',
        title: 'اجاره ماهانه',
        amount: '20,000,000',
        paymentMethod: 'cash',
        date: '2026-12-05',
      },
      actor,
    );
    await service.createEntry(
      {
        type: 'expense',
        category: 'قبوض (برق، آب، گاز، تلفن، اینترنت)',
        title: 'قبض برق',
        amount: 3_000_000,
        paymentMethod: 'transfer',
        date: '2026-12-06',
      },
      actor,
    );
    await service.createEntry(
      {
        type: 'income',
        category: 'درآمد متفرقه',
        title: 'فروش ضایعات کارتن',
        amount: 2_000_000,
        paymentMethod: 'cash',
        date: '2026-12-06',
      },
      actor,
    );

    const res = await service.cashboxSummary('2026-12-01', '2026-12-24');
    expect(res.ok).toBe(true);
    // Cash inflow: 50M + 5M - 2M returns = 53M
    expect(res.data.autoInflow.cash).toBe(53_000_000);
    // Cash balance: opening 10M + inflow 53M + manual income cash 2M - supplier cash 15M - expense cash 20M = 30M
    expect(res.data.cashBalance).toBe(30_000_000);
    // Bank/card balance: (30M + 10M) - 8M - 3M = 29M
    expect(res.data.bankCardBalance).toBe(29_000_000);
    expect(res.data.manual.totalOperatingExpenses).toBe(23_000_000);
    expect(res.data.pnl.grossRevenue).toBe(80_000_000);
    expect(res.data.pnl.totalCost).toBe(60_000_000);
    expect(res.data.pnl.grossProfit).toBe(20_000_000);
    // Net operating profit: 20M gross - 23M expenses + 2M operating income = -1M
    expect(res.data.pnl.netOperatingProfit).toBe(-1_000_000);
    expect(res.data.expensesByCategory).toHaveLength(2);

    // Daily closing reconciliation detects surplus/shortage cleanly
    const close = await service.saveDailyClosing(
      { date: '2026-12-06', countedCash: 29_500_000, notes: 'کسری ۵۰۰ هزار ریال' },
      actor,
    );
    expect(close.ok).toBe(true);
    expect(close.data.countedCash).toBe(29_500_000);
    expect(typeof close.data.expectedCash).toBe('number');
    expect(close.data.difference).toBe(29_500_000 - close.data.expectedCash);
  });

  it('audits date-keyed store writes with a null entityId instead of a non-UUID (P2023 regression)', async () => {
    // Opening-balance and daily-closing writes pass a calendar date as the
    // audit entityId. AuditLog.entityId is @db.Uuid, so that value (and the
    // old 'treasury.cashbox.v1' fallback) must never reach the audit INSERT —
    // inside writeStore's transaction it would roll back the setting upsert.
    const { prisma, auditLogs } = createMockPrisma();
    const service = new TreasuryService(prisma as never);
    const actor = { userId: '11111111-2222-4333-8444-555555555555', userName: 'مدیر' };

    await service.setOpeningBalance({ date: '2026-12-01', amount: '۱۰٬۰۰۰٬۰۰۰' }, actor);
    await service.saveDailyClosing({ date: '2026-12-06', countedCash: '1000' }, actor);

    const calls = auditLogs as Array<{ data: { action: string; entityId: unknown } }>;
    expect(calls.map((c) => c.data.action)).toEqual([
      'set_cashbox_opening_balance',
      'close_cashbox_day',
    ]);
    expect(calls.every((c) => c.data.entityId === null)).toBe(true);
  });

  it('updates, deletes entries, exports CSV, and validates inputs', async () => {
    const { prisma } = createMockPrisma();
    const service = new TreasuryService(prisma as never);
    const actor = { userId: 'u2', userName: 'حسابدار' };

    await expect(
      service.createEntry({ type: 'expense', category: 'اجاره مغازه', title: 'الف', amount: 0 }, actor),
    ).rejects.toBeInstanceOf(BadRequestException);

    const created = await service.createEntry(
      {
        type: 'expense',
        category: 'حمل و پست',
        title: 'پست بسته مشتری',
        amount: 500_000,
        paymentMethod: 'cash',
        date: '2026-12-10',
      },
      actor,
    );
    const updated = await service.updateEntry(
      created.data.id,
      { title: 'هزینه پست پیشتاز', amount: 650_000 },
      actor,
    );
    expect(updated.data.title).toBe('هزینه پست پیشتاز');
    expect(updated.data.amount).toBe(650_000);

    const csv = await service.exportCsv('2026-12-01', '2026-12-24');
    expect(csv).toContain('هزینه پست پیشتاز');
    expect(csv).toContain('650000');

    await service.deleteEntry(created.data.id, actor);
    await expect(service.deleteEntry(created.data.id, actor)).rejects.toBeInstanceOf(NotFoundException);
  });
});
