import { SYNONYM_GROUPS, normalizePersianText } from './ai-copilot';

/**
 * Order-independent product search engine shared by the storefront, the admin
 * panel and the Android API.
 *
 * The query is tokenized (`tokenizeSearchQuery`) and a product matches only
 * when EVERY token hits somewhere in its searchable fields — so
 * «دستگیره سقف سمند راست بژ روشن» and «سقف سمند دستگیره بژ روشن راست» return
 * exactly the same product set. Hits are scored per field (`scoreProductMatch`)
 * so the best match sorts first: exact code / part-number / barcode matches
 * outrank name hits, which outrank category/brand/description hits.
 *
 * Matching is forgiving on top of plain substring containment:
 *  - Persian normalization (Arabic ي/ك variants, ZWNJ half-spaces, diacritics,
 *    Persian/Arabic/Latin digits) — see `normalizePersianText`.
 *  - Glued words: «برفپاکن» still hits a field containing «برف پاک کن» because
 *    matching also runs against the separator-free ("compact") field text.
 *  - Domain synonyms from the AI-copilot vocabulary («شاگرد» ≡ «راست»).
 *  - One-edit typos for tokens of 4+ characters («دستگره» → «دستگیره»).
 */

/** The searchable text of one product, in whatever shape a caller has it. */
export interface ProductSearchFields {
  name?: string | null;
  code?: string | null;
  partNumber?: string | null;
  categoryName?: string | null;
  brandNames?: Iterable<string | null | undefined>;
  barcodes?: Iterable<string | null | undefined>;
  /** Free-form vehicle strings, e.g. «ایران خودرو سمند» or a trim name. */
  vehicleNames?: Iterable<string | null | undefined>;
  keywords?: Iterable<string | null | undefined>;
  description?: string | null;
}

/** Split a raw query into normalized, de-duplicated tokens. Anything that
 * is not a letter or a digit (quotes, dashes, bangs…) acts as a separator,
 * so «"سمند"» and «سمند» tokenize identically and «!!!» yields no tokens. */
export function tokenizeSearchQuery(query: string): string[] {
  const normalized = normalizePersianText(query).replace(/[^\p{L}\p{N}\s]/gu, ' ');
  if (!normalized.trim()) return [];
  return [...new Set(normalized.split(/\s+/).filter(Boolean))];
}

interface SearchField {
  weight: number;
  normalized: string;
  compact: string;
  words: string[];
  /** Compacts of consecutive 2–3 word groups — lets a glued token match a
   * spaced phrase («برفپاکن» against «برف پاک کن») up to one typo. */
  compactRuns: string[];
}

/** Text with every separator removed — «برف پاک‌کن» and «برفپاکن» coincide. */
function compactOf(normalized: string): string {
  return normalized.replace(/[^\p{L}\p{N}]/gu, '');
}

function toSearchField(weight: number, text: string): SearchField {
  const normalized = normalizePersianText(text);
  const words = normalized ? normalized.split(/\s+/).filter(Boolean) : [];
  const compactRuns: string[] = [];
  for (let i = 0; i < words.length; i += 1) {
    for (let size = 2; size <= 3 && i + size <= words.length; size += 1) {
      compactRuns.push(
        words
          .slice(i, i + size)
          .map(compactOf)
          .join(''),
      );
    }
  }
  return {
    weight,
    normalized,
    compact: compactOf(normalized),
    words,
    compactRuns,
  };
}

function joinValues(values?: Iterable<string | null | undefined>): string {
  if (!values) return '';
  return [...values].filter((value): value is string => Boolean(value)).join(' ');
}

function buildSearchFields(fields: ProductSearchFields): SearchField[] {
  return [
    toSearchField(60, fields.code ?? ''),
    toSearchField(60, fields.partNumber ?? ''),
    toSearchField(60, joinValues(fields.barcodes)),
    toSearchField(50, fields.name ?? ''),
    toSearchField(34, joinValues(fields.vehicleNames)),
    toSearchField(28, fields.categoryName ?? ''),
    toSearchField(28, joinValues(fields.brandNames)),
    toSearchField(22, joinValues(fields.keywords)),
    toSearchField(12, fields.description ?? ''),
  ];
}

/** True when the Levenshtein distance between a and b is at most 1. */
function withinOneEdit(a: string, b: string): boolean {
  const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a];
  if (longer.length - shorter.length > 1) return false;
  if (shorter.length === longer.length) {
    let diffs = 0;
    for (let i = 0; i < shorter.length; i += 1) {
      if (shorter[i] !== longer[i]) {
        diffs += 1;
        if (diffs > 1) return false;
      }
    }
    return true;
  }
  let i = 0;
  let j = 0;
  let skipped = false;
  while (i < shorter.length && j < longer.length) {
    if (shorter[i] === longer[j]) {
      i += 1;
      j += 1;
    } else if (!skipped) {
      skipped = true;
      j += 1;
    } else {
      return false;
    }
  }
  return true;
}

/** Synonym lookup built once from the copilot vocabulary. Lazily filled so
 * module-initialization order across the shared barrel file cannot matter. */
let synonymIndex: Map<string, string[]> | null = null;

function synonymsFor(token: string): string[] {
  if (!synonymIndex) {
    synonymIndex = new Map();
    for (const group of SYNONYM_GROUPS) {
      const members = [
        ...new Set(group.map((entry) => normalizePersianText(entry)).filter(Boolean)),
      ];
      for (const member of members) {
        synonymIndex.set(member, members);
        synonymIndex.set(compactOf(member), members);
      }
    }
  }
  return synonymIndex.get(token) ?? synonymIndex.get(compactOf(token)) ?? [];
}

/** How strongly one token hits one field, as a weight multiplier. */
type HitKind = 'exact' | 'word' | 'prefix' | 'substring' | 'compact' | 'synonym' | 'fuzzy';

const HIT_FACTOR: Record<HitKind, number> = {
  exact: 1.2,
  word: 1,
  prefix: 0.85,
  substring: 0.7,
  compact: 0.65,
  synonym: 0.5,
  fuzzy: 0.4,
};

function tokenHitKind(token: string, field: SearchField): HitKind | null {
  if (field.normalized === token) return 'exact';
  if (field.words.includes(token)) return 'word';
  if (field.words.some((word) => word.startsWith(token))) return 'prefix';
  if (field.normalized.includes(token)) return 'substring';
  const tokenCompact = compactOf(token);
  if (tokenCompact.length >= 3 && field.compact.includes(tokenCompact)) return 'compact';
  if (tokenCompact.length >= 4 && field.compactRuns.some((run) => withinOneEdit(tokenCompact, run)))
    return 'fuzzy';
  for (const variant of synonymsFor(token)) {
    if (variant === token) continue;
    if (field.normalized.includes(variant)) return 'synonym';
    const variantCompact = compactOf(variant);
    if (variantCompact.length >= 3 && field.compact.includes(variantCompact)) return 'synonym';
  }
  if (token.length >= 4) {
    for (const word of field.words) {
      if (word.length >= 3 && withinOneEdit(token, word)) return 'fuzzy';
    }
  }
  return null;
}

/**
 * Relevance score of one product for an already-tokenized query.
 * Returns 0 when any token fails to hit every searchable field (the product
 * is not a match); otherwise the sum of the best per-token field scores,
 * plus bonuses for an exact identifier match and a verbatim name phrase.
 */
export function scoreProductMatch(tokens: string[], product: ProductSearchFields): number {
  if (tokens.length === 0) return 0;
  const searchFields = buildSearchFields(product);
  let score = 0;
  for (const token of tokens) {
    let best = 0;
    for (const field of searchFields) {
      if (!field.normalized) continue;
      const hit = tokenHitKind(token, field);
      if (hit) best = Math.max(best, field.weight * HIT_FACTOR[hit]);
    }
    if (best === 0) return 0;
    score += best;
  }
  // Verbatim phrase inside the name — a bonus on top of the order-independent
  // token match, so the naturally-worded result still floats to the top.
  if (tokens.length > 1) {
    const nameField = searchFields[3];
    if (nameField.normalized.includes(tokens.join(' '))) score += 60;
  }
  // A full identifier pasted into the box (code, part number, barcode) beats
  // every name-only match, whatever the surrounding words were.
  const queryCompact = compactOf(tokens.join(' '));
  if (queryCompact.length >= 3) {
    for (const identifier of searchFields.slice(0, 3)) {
      if (identifier.compact && identifier.compact === queryCompact) score += 500;
    }
  }
  return Math.round(score);
}

/** Order-independent membership test: every token must hit somewhere. */
export function productMatchesSearch(tokens: string[], product: ProductSearchFields): boolean {
  if (tokens.length === 0) return true;
  return scoreProductMatch(tokens, product) > 0;
}
