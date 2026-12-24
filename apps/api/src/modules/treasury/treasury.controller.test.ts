import { describe, expect, it, vi } from 'vitest';
import { TreasuryController } from './treasury.controller';

describe('TreasuryController', () => {
  it('delegates all treasury endpoints to TreasuryService with actor metadata', async () => {
    const service = {
      cashboxSummary: vi.fn(async () => ({ ok: true, data: {} })),
      createEntry: vi.fn(async () => ({ ok: true, data: { id: 'e1' } })),
      updateEntry: vi.fn(async () => ({ ok: true, data: { id: 'e1' } })),
      deleteEntry: vi.fn(async () => ({ ok: true, data: { id: 'e1' } })),
      setOpeningBalance: vi.fn(async () => ({ ok: true, data: {} })),
      saveDailyClosing: vi.fn(async () => ({ ok: true, data: {} })),
      exportCsv: vi.fn(async () => 'a,b'),
    };
    const controller = new TreasuryController(service as never);
    const req = { user: { id: 'u1', name: 'حمید' }, ip: '127.0.0.1' } as never;

    await controller.cashbox('2026-12-01', '2026-12-24');
    expect(service.cashboxSummary).toHaveBeenCalledWith('2026-12-01', '2026-12-24');

    await controller.createEntry(
      { type: 'expense', category: 'حمل و پست', title: 'پست', amount: 100_000 },
      req,
    );
    expect(service.createEntry).toHaveBeenCalledWith(expect.any(Object), {
      userId: 'u1',
      userName: 'حمید',
      ip: '127.0.0.1',
    });

    await controller.updateEntry('e1', { amount: 200_000 }, req);
    expect(service.updateEntry).toHaveBeenCalledWith('e1', { amount: 200_000 }, expect.any(Object));

    await controller.deleteEntry('e1', req);
    expect(service.deleteEntry).toHaveBeenCalledWith('e1', expect.any(Object));

    await controller.setOpeningBalance({ amount: 5_000_000 }, req);
    expect(service.setOpeningBalance).toHaveBeenCalledWith({ amount: 5_000_000 }, expect.any(Object));

    await controller.saveDailyClosing({ countedCash: 1_000_000 }, req);
    expect(service.saveDailyClosing).toHaveBeenCalledWith({ countedCash: 1_000_000 }, expect.any(Object));

    const res = { setHeader: vi.fn(), send: vi.fn() };
    await controller.exportCsv('2026-12-01', '2026-12-24', res as never);
    expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'text/csv; charset=utf-8');
    expect(res.send).toHaveBeenCalled();
  });
});
