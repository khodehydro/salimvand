import type { Prisma } from '@prisma/client';
import { SYNONYM_GROUPS, formatPersianNumber, normalizePersianText } from '@salimvand/shared';

/**
 * Prisma condition builders for order-independent token search.
 *
 * A query is tokenized with the shared engine (`tokenizeSearchQuery`); the
 * database filter then demands EVERY token somewhere in the searchable
 * fields (`AND` of per-token `OR`s) — the exact complement of the in-memory
 * scorer in `@salimvand/shared` (`scoreProductMatch`), which re-ranks the
 * candidates the filter returns. Token order therefore never matters.
 *
 * Each token is tried in several spellings so stored text matches however
 * the user typed: as-is (already Persian-normalized by the tokenizer), with
 * all separators removed («abc123» finds «ABC-123» codes), with Persian
 * digits («206» finds «۲۰۶» names and vice versa), and with its domain
 * synonyms («شاگرد» finds products named «… راست …»).
 */
const compactOf = (token: string) => token.replace(/[^\p{L}\p{N}]/gu, '');

let synonymVariants: Map<string, string[]> | null = null;

/** Synonym group members for a token (including its compact form), built
 * once from the copilot vocabulary the shared scorer also reads. */
function synonymsOf(token: string): string[] {
  if (!synonymVariants) {
    synonymVariants = new Map();
    for (const group of SYNONYM_GROUPS) {
      const members = [
        ...new Set(group.map((entry) => normalizePersianText(entry)).filter(Boolean)),
      ];
      for (const member of members) {
        synonymVariants.set(member, members);
        synonymVariants.set(compactOf(member), members);
      }
    }
  }
  return synonymVariants.get(token) ?? synonymVariants.get(compactOf(token)) ?? [];
}

export function searchTokenVariants(token: string): string[] {
  const variants = new Set<string>();
  const add = (base: string) => {
    if (!base) return;
    variants.add(base);
    variants.add(formatPersianNumber(base));
  };
  add(token);
  add(compactOf(token));
  for (const synonym of synonymsOf(token)) {
    add(synonym);
    add(compactOf(synonym));
  }
  return [...variants];
}

/**
 * `AND` conditions over `tokens`: every token must satisfy at least one of
 * the conditions produced for its spelling variants.
 */
export function searchTokenAndWhere<T>(
  tokens: string[],
  conditionsForVariant: (variant: string) => T[],
): Array<{ OR: T[] }> {
  return tokens.map((token) => ({
    OR: searchTokenVariants(token).flatMap((variant) => conditionsForVariant(variant)),
  }));
}

const insensitiveContains = (variant: string) => ({
  contains: variant,
  mode: 'insensitive' as const,
});

/**
 * Per-token conditions over every product field worth searching: name, code,
 * part number, description, SEO keywords, category name, vehicle
 * compatibility (make/model/trim) and inventory barcode/brand.
 */
function productFieldConditions(variant: string): Prisma.ProductWhereInput[] {
  return [
    { name: insensitiveContains(variant) },
    { code: insensitiveContains(variant) },
    { partNumber: insensitiveContains(variant) },
    { description: insensitiveContains(variant) },
    { seoKeywords: { has: variant } },
    { category: { name: insensitiveContains(variant) } },
    {
      compatibilities: {
        some: {
          OR: [
            { model: { name: insensitiveContains(variant) } },
            { model: { make: { name: insensitiveContains(variant) } } },
            { trim: { name: insensitiveContains(variant) } },
          ],
        },
      },
    },
    {
      inventoryItems: {
        some: {
          OR: [
            { barcode: insensitiveContains(variant) },
            { brand: { name: insensitiveContains(variant) } },
          ],
        },
      },
    },
  ];
}

/** Strict token filter: every token must hit somewhere (the normal path). */
export function productSearchAndWhere(tokens: string[]): Prisma.ProductWhereInput[] {
  return searchTokenAndWhere<Prisma.ProductWhereInput>(tokens, productFieldConditions);
}

/**
 * Loose sibling of the strict filter: ANY token hitting anywhere qualifies
 * as a candidate. Used only as a fallback when the strict filter finds
 * nothing (e.g. a one-letter typo in one word) — the shared scorer then
 * applies the real token rules to this wider net.
 */
export function productSearchOrWhere(tokens: string[]): Prisma.ProductWhereInput[] {
  return searchTokenAndWhere(tokens, productFieldConditions).flatMap((entry) => entry.OR);
}
