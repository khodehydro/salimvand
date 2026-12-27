/**
 * Shelf/basket codes are operator-entered ("A1", "A10", "قفسه ۲", …) and the
 * locations table only guarantees code uniqueness within one parent, so a
 * plain SQL `ORDER BY code` is neither natural (A10 lands before A2) nor
 * grouped by warehouse. Every consumer — the panel location list and the
 * sync bootstrap snapshot offline clients seed from — sorts with these
 * helpers so shelves always arrive in the operator's intended sequence:
 * digit runs compare by value, a parent's own code precedes its children,
 * and siblings stay in natural code order.
 */
/** Persian/Arabic-Indic digits count as digits for ordering ("قفسه ۲" < "قفسه ۱۰"). */
const toLatinDigits = (value: string) =>
  value
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660));

export function compareNaturalCode(a: string, b: string): number {
  if (a === b) return 0;
  const chunksA = toLatinDigits(a).match(/\d+|\D+/g) ?? [];
  const chunksB = toLatinDigits(b).match(/\d+|\D+/g) ?? [];
  const shared = Math.min(chunksA.length, chunksB.length);
  for (let i = 0; i < shared; i += 1) {
    const chunkA = chunksA[i];
    const chunkB = chunksB[i];
    if (/^\d+$/.test(chunkA) && /^\d+$/.test(chunkB)) {
      const digitsA = chunkA.replace(/^0+/, '');
      const digitsB = chunkB.replace(/^0+/, '');
      if (digitsA.length !== digitsB.length) return digitsA.length < digitsB.length ? -1 : 1;
      if (digitsA !== digitsB) return digitsA < digitsB ? -1 : 1;
      // Numerically equal: the shorter spelling ("1" before "01") wins.
      if (chunkA.length !== chunkB.length) return chunkA.length < chunkB.length ? -1 : 1;
      continue;
    }
    const lowerA = chunkA.toLowerCase();
    const lowerB = chunkB.toLowerCase();
    if (lowerA !== lowerB) return lowerA < lowerB ? -1 : 1;
    if (chunkA !== chunkB) return chunkA < chunkB ? -1 : 1;
  }
  if (chunksA.length !== chunksB.length) return chunksA.length < chunksB.length ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Sorts a nested location tree level by level (children, grandchildren…). */
export function sortLocationTree<T extends { code: string }>(nodes: T[]): T[] {
  nodes.sort((left, right) => compareNaturalCode(left.code, right.code));
  for (const node of nodes) {
    const children = (node as { children?: unknown }).children;
    if (Array.isArray(children)) sortLocationTree(children as T[]);
  }
  return nodes;
}

export type LocationPathNode = { id: string; parentId: string | null; code: string };

function locationPath(
  node: LocationPathNode,
  byId: ReadonlyMap<string, LocationPathNode>,
): string[] {
  const codes: string[] = [];
  const seen = new Set<string>();
  let current: LocationPathNode | undefined = node;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    codes.unshift(current.code);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return codes;
}

/**
 * Orders a flat location list the way the tree reads: warehouse first, then
 * its shelves in code order, each shelf's baskets right after the shelf.
 * Paths compare element by element, so "WH1" < "WH1/A2" < "WH1/A10" < "WH2".
 */
export function sortFlatLocations<T extends LocationPathNode>(nodes: T[]): T[] {
  const byId = new Map(nodes.map((node) => [node.id, node] as const));
  return nodes.sort((left, right) => {
    const pathA = locationPath(left, byId);
    const pathB = locationPath(right, byId);
    const shared = Math.min(pathA.length, pathB.length);
    for (let i = 0; i < shared; i += 1) {
      const compared = compareNaturalCode(pathA[i], pathB[i]);
      if (compared !== 0) return compared;
    }
    return pathA.length === pathB.length ? 0 : pathA.length < pathB.length ? -1 : 1;
  });
}
