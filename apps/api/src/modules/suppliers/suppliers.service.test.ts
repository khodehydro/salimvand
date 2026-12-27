import { describe, expect, it, vi } from 'vitest';
import { calculateSupplierDebt } from './suppliers.service';
import { SuppliersService } from './suppliers.service';
import type { PrismaService } from '../../prisma.service';

describe('SuppliersService', () => {
  const service = new SuppliersService({} as PrismaService);

  it('requires a supplier name before writing', async () => {
    await expect(service.create({ name: '  ' }, 'actor-id')).rejects.toThrow(
      'نام تأمین‌کننده الزامی است',
    );
  });

  it('rejects an empty update before writing', async () => {
    const prisma = {
      supplier: {
        findFirst: async () => ({ id: 'supplier-id', name: 'تأمین‌کننده', isActive: true }),
      },
    };
    await expect(
      new SuppliersService(prisma as unknown as PrismaService).update(
        'supplier-id',
        {},
        'actor-id',
      ),
    ).rejects.toThrow('تغییری برای ذخیره ارسال نشده است');
  });

  it('publishes a supplier sync snapshot on create so Android caches gain the line via pull', async () => {
    const syncCreate = vi.fn(async () => ({}));
    const prisma = {
      supplier: {
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
          id: 'supplier-1',
          isActive: true,
          deletedAt: null,
          ...data,
        })),
      },
      auditLog: { create: vi.fn(async () => ({})) },
      syncChange: { deleteMany: vi.fn(async () => ({})), create: syncCreate },
    };
    const service = new SuppliersService(prisma as unknown as PrismaService);
    await service.create({ name: 'تأمین‌کننده نمونه', mobile: '09123456789' }, 'actor-id');
    expect(syncCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        entityType: 'supplier',
        entityId: 'supplier-1',
        action: 'created',
        payload: expect.objectContaining({
          id: 'supplier-1',
          name: 'تأمین‌کننده نمونه',
          mobile: '09123456789',
        }),
      }),
    });
  });

  it('calculates outstanding supplier debt from purchase invoices', () => {
    expect(
      calculateSupplierDebt([
        { total: 5000n, paidAmount: 1000n },
        { total: 2000n, paidAmount: 2000n },
      ]),
    ).toBe(4000n);
  });

  it('does not report debt for fully paid purchases', () => {
    expect(calculateSupplierDebt([{ total: 5000n, paidAmount: 5000n }])).toBe(0n);
  });
});
