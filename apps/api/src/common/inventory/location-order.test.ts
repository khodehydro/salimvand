import { describe, expect, it } from 'vitest';
import {
  compareNaturalCode,
  sortFlatLocations,
  sortLocationTree,
} from './location-order';

describe('compareNaturalCode', () => {
  it('orders digit runs by value instead of lexicographically', () => {
    expect(['A10', 'A2', 'A1', 'A20', 'B1'].sort(compareNaturalCode)).toEqual([
      'A1',
      'A2',
      'A10',
      'A20',
      'B1',
    ]);
    expect(compareNaturalCode('A2', 'A10')).toBeLessThan(0);
    expect(compareNaturalCode('قفسه ۱۰', 'قفسه ۲')).toBeGreaterThan(0);
  });

  it('is deterministic for equal numbers with different zero padding', () => {
    expect(['A01', 'A1'].sort(compareNaturalCode)).toEqual(['A1', 'A01']);
    expect(compareNaturalCode('01', '01')).toBe(0);
  });
});

describe('sortLocationTree', () => {
  it('sorts every nesting level naturally', () => {
    const nodes = [
      { code: 'A10', children: [{ code: 'B10' }, { code: 'B2' }] },
      { code: 'A2', children: [] },
    ];
    sortLocationTree(nodes);
    expect(nodes.map((node) => node.code)).toEqual(['A2', 'A10']);
    expect(nodes[1].children.map((child) => child.code)).toEqual(['B2', 'B10']);
  });
});

describe('sortFlatLocations', () => {
  it('groups shelves and baskets under their warehouse in code order', () => {
    const wh1 = { id: 'wh1', parentId: null, code: 'WH1' };
    const wh2 = { id: 'wh2', parentId: null, code: 'WH2' };
    const a10 = { id: 'a10', parentId: 'wh1', code: 'A10' };
    const a2 = { id: 'a2', parentId: 'wh1', code: 'A2' };
    const basket = { id: 'b1', parentId: 'a2', code: 'B1' };
    const shelfWh2 = { id: 'a1w2', parentId: 'wh2', code: 'A1' };
    const sorted = sortFlatLocations([a10, shelfWh2, basket, wh2, a2, wh1]);
    expect(sorted.map((node) => node.id)).toEqual(['wh1', 'a2', 'b1', 'a10', 'wh2', 'a1w2']);
  });
});
