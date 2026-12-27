import { describe, expect, it, vi } from 'vitest';
import { writeAudit, writeSyncChange, jsonSafe, uuidColumnValue } from './audit-log';

type ChangeRow = {
  entityType: string;
  entityId: string;
  action: string;
  payload?: unknown;
  operationId?: string;
};

function makeTx() {
  const auditRows: unknown[] = [];
  const changeRows: ChangeRow[] = [];
  const tx = {
    auditLog: { create: vi.fn(async ({ data }: { data: unknown }) => auditRows.push(data)) },
    syncChange: {
      create: vi.fn(async ({ data }: { data: ChangeRow }) => changeRows.push(data)),
      // Compaction: one live row per entity — the previous row is dropped.
      deleteMany: vi.fn(async ({ where }: { where: { entityType: string; entityId: string } }) => {
        for (let index = changeRows.length - 1; index >= 0; index -= 1)
          if (
            changeRows[index].entityType === where.entityType &&
            changeRows[index].entityId === where.entityId
          )
            changeRows.splice(index, 1);
      }),
    },
  };
  return { tx, auditRows, changeRows };
}

describe('writeAudit sync publication', () => {
  it('stores a full payload for allowlisted entities and maps actions to created/updated/deleted', async () => {
    const { tx, changeRows } = makeTx();
    await writeAudit(tx as never, {
      userId: 'u1',
      action: 'create',
      entityType: 'product',
      entityId: 'p1',
      after: { name: 'لنت' },
      syncPayload: { id: 'p1', name: 'لنت', salePrice: '2450000' },
    });
    await writeAudit(tx as never, {
      userId: 'u1',
      action: 'pay',
      entityType: 'invoice',
      entityId: 'inv-1',
      after: { paidAmount: '100' },
      syncPayload: { id: 'inv-1', paidAmount: '100' },
    });
    await writeAudit(tx as never, {
      userId: 'u1',
      action: 'delete',
      entityType: 'customer',
      entityId: 'c1',
    });
    expect(changeRows.map((row) => [row.entityType, row.action])).toEqual([
      ['product', 'created'],
      ['invoice', 'updated'],
      ['customer', 'deleted'],
    ]);
    // create/update carry the snapshot; delete only needs the id.
    expect(changeRows[0].payload).toEqual({ id: 'p1', name: 'لنت', salePrice: '2450000' });
    expect(changeRows[2].payload).toEqual({ id: 'c1' });
  });

  it('keeps metadata-only invalidation for entity types offline clients do not cache', async () => {
    const { tx, changeRows } = makeTx();
    await writeAudit(tx as never, {
      userId: 'u1',
      action: 'update',
      entityType: 'purchase_invoice',
      entityId: 'pi1',
      after: { total: '1000' },
    });
    expect(changeRows).toEqual([{ entityType: 'purchase_invoice', entityId: 'pi1', action: 'update' }]);
  });

  it('never lets BigInt or Date reach the Prisma Json column', async () => {
    const { tx, changeRows } = makeTx();
    await writeAudit(tx as never, {
      action: 'create',
      entityType: 'inventory_item',
      entityId: 'i1',
      syncPayload: {
        id: 'i1',
        purchasePrice: 1850000n,
        createdAt: new Date('2026-09-17T00:00:00Z'),
        nested: { salePrice: 20n },
      },
    });
    expect(changeRows[0].payload).toEqual({
      id: 'i1',
      purchasePrice: '1850000',
      createdAt: '2026-09-17T00:00:00.000Z',
      nested: { salePrice: '20' },
    });
    expect(jsonSafe({ a: 1n })).toEqual({ a: '1' });
  });

  it('accepts only real UUIDs into the @db.Uuid audit columns (P2023 regression)', () => {
    const uuid = '11111111-2222-4333-8444-555555555555';
    expect(uuidColumnValue(uuid)).toBe(uuid);
    expect(uuidColumnValue(` ${uuid} `)).toBe(uuid);
    expect(uuidColumnValue('bulk')).toBeNull();
    expect(uuidColumnValue('import')).toBeNull();
    expect(uuidColumnValue('treasury.cashbox.v1')).toBeNull();
    expect(uuidColumnValue('2026-12-01')).toBeNull();
    expect(uuidColumnValue(undefined)).toBeNull();
    expect(uuidColumnValue(null)).toBeNull();
    expect(uuidColumnValue('')).toBeNull();
  });

  it('never sends a non-UUID entityId/userId to AuditLog, but the sync channel keeps the raw id', async () => {
    // Regression: the bulk-price audit passed entityId 'bulk', Prisma failed
    // the INSERT with P2023 ("found `u` at 2") and the surrounding
    // transaction rolled back every price update. Real (non-mocked) audit
    // delegates must therefore only ever receive UUID-or-null here.
    const { tx, auditRows, changeRows } = makeTx();
    await writeAudit(tx as never, {
      userId: 'u1',
      action: 'bulk_price_update',
      entityType: 'inventory_bulk_price',
      entityId: 'bulk',
      after: { updated: 3 },
    });
    expect(auditRows).toEqual([
      expect.objectContaining({
        action: 'bulk_price_update',
        entityType: 'inventory_bulk_price',
        entityId: null,
        userId: null,
      }),
    ]);
    // SyncChange.entityId is a VarChar: the raw marker still identifies the
    // (single, compacted) invalidation row.
    expect(changeRows).toEqual([
      { entityType: 'inventory_bulk_price', entityId: 'bulk', action: 'bulk_price_update' },
    ]);

    const uuid = '11111111-2222-4333-8444-555555555555';
    await writeAudit(tx as never, {
      userId: uuid,
      action: 'update',
      entityType: 'inventory_bulk_price',
      entityId: uuid,
      after: { updated: 1 },
    });
    expect(auditRows[1]).toEqual(expect.objectContaining({ userId: uuid, entityId: uuid }));
  });

  it('tolerates minimal transaction doubles without audit or sync delegates', async () => {
    await expect(
      writeAudit({} as never, { action: 'create', entityType: 'product', entityId: 'p1' }),
    ).resolves.toBeUndefined();
    await expect(
      writeSyncChange({} as never, { entityType: 'product', entityId: 'p1', action: 'created' }),
    ).resolves.toBeUndefined();
  });
});

describe('writeSyncChange compaction', () => {
  it('replaces the previous row so each entity keeps at most one live change', async () => {
    const { tx, changeRows } = makeTx();
    await writeSyncChange(tx as never, {
      entityType: 'inventory_item',
      entityId: 'i1',
      action: 'updated',
      payload: { id: 'i1', quantity: 3 },
    });
    await writeSyncChange(tx as never, {
      entityType: 'inventory_item',
      entityId: 'i1',
      action: 'updated',
      payload: { id: 'i1', quantity: 5 },
    });
    await writeSyncChange(tx as never, {
      entityType: 'invoice',
      entityId: 'inv-1',
      action: 'updated',
      payload: { id: 'inv-1' },
    });
    // The table stays proportional to the entity count — not the mutation
    // count — while every entity's latest state stays pullable.
    expect(changeRows).toHaveLength(2);
    expect(changeRows.find((row) => row.entityId === 'i1')?.payload).toEqual({
      id: 'i1',
      quantity: 5,
    });
    expect(tx.syncChange.deleteMany).toHaveBeenCalledWith({
      where: { entityType: 'inventory_item', entityId: 'i1' },
    });
  });
});
