import { describe, expect, it } from 'vitest';
import { productMatchesSearch, scoreProductMatch, tokenizeSearchQuery } from './product-search';

const HANDLE = {
  name: 'دستگیره سقف سمند راست بژ روشن',
  code: 'SAM-0042',
  partNumber: '۹۸۰۱۲۳۴۵',
  categoryName: 'لوازم داخل کابین',
  brandNames: ['ایساکو'],
  vehicleNames: ['ایران خودرو سمند'],
  keywords: ['دستگیره سقف'],
  description: 'دستگیره سقفی سمت راست خودرو سمند رنگ بژ روشن',
};

describe('tokenizeSearchQuery', () => {
  it('splits on whitespace and de-duplicates', () => {
    expect(tokenizeSearchQuery('  سقف  سمند سقف ')).toEqual(['سقف', 'سمند']);
  });

  it('normalizes Arabic letters, half-spaces and digits', () => {
    // ي/ى/ك Arabic forms, ZWNJ inside می‌رود, Persian digits.
    expect(tokenizeSearchQuery('يدكی می‌رود ۲۰۶')).toEqual(['یدکی', 'می', 'رود', '206']);
  });

  it('returns no tokens for blank or punctuation-only queries', () => {
    expect(tokenizeSearchQuery('   ')).toEqual([]);
    expect(tokenizeSearchQuery('،؛')).toEqual([]);
    expect(tokenizeSearchQuery('!!!')).toEqual([]);
  });

  it('treats quotes and dashes as separators', () => {
    expect(tokenizeSearchQuery('«سمند»!')).toEqual(['سمند']);
    expect(tokenizeSearchQuery('SAM-0042')).toEqual(['sam', '0042']);
  });
});

describe('order-independent matching', () => {
  it('matches the same product whatever order the words are typed in', () => {
    const forward = tokenizeSearchQuery('دستگیره سقف سمند راست بژ روشن');
    const shuffled = tokenizeSearchQuery('سقف سمند دستگیره بژ روشن راست');
    expect(productMatchesSearch(forward, HANDLE)).toBe(true);
    expect(productMatchesSearch(shuffled, HANDLE)).toBe(true);
    // The verbatim phrase earns a bonus, but both orders are real matches.
    expect(scoreProductMatch(shuffled, HANDLE)).toBeGreaterThan(0);
    expect(scoreProductMatch(forward, HANDLE)).toBeGreaterThan(scoreProductMatch(shuffled, HANDLE));
  });

  it('requires every token to hit somewhere (no partial-token matches)', () => {
    expect(productMatchesSearch(tokenizeSearchQuery('دستگیره سقف آبی'), HANDLE)).toBe(false);
    expect(productMatchesSearch(tokenizeSearchQuery('دستگیره'), HANDLE)).toBe(true);
  });

  it('normalizes Arabic-script queries against Persian product names', () => {
    expect(productMatchesSearch(tokenizeSearchQuery('دستگیره سقف سمند'), HANDLE)).toBe(true);
    expect(
      productMatchesSearch(tokenizeSearchQuery('لنت ترمز'), {
        name: 'لنت ترمز جلو پژو ۲۰۶',
      }),
    ).toBe(true);
  });

  it('unifies Persian and Latin digits in codes and part numbers', () => {
    expect(productMatchesSearch(tokenizeSearchQuery('98012345'), HANDLE)).toBe(true);
    expect(productMatchesSearch(tokenizeSearchQuery('سام-۰۰۴۲'), HANDLE)).toBe(false);
    expect(scoreProductMatch(tokenizeSearchQuery('sam-0042'), HANDLE)).toBeGreaterThan(0);
  });

  it('matches glued words against spaced field text', () => {
    expect(
      productMatchesSearch(tokenizeSearchQuery('برفپاکن'), { name: 'تیغه برف پاک کن پژو ۲۰۶' }),
    ).toBe(true);
  });

  it('expands domain synonyms (شاگرد ≡ راست)', () => {
    expect(productMatchesSearch(tokenizeSearchQuery('دستگیره سقف سمند شاگرد'), HANDLE)).toBe(true);
    expect(productMatchesSearch(tokenizeSearchQuery('دستگیره سقف سمند راننده'), HANDLE)).toBe(
      false,
    );
  });

  it('tolerates a one-letter typo in longer tokens', () => {
    expect(productMatchesSearch(tokenizeSearchQuery('دستگره سقف'), HANDLE)).toBe(true);
    expect(productMatchesSearch(tokenizeSearchQuery('دستگر سقف'), HANDLE)).toBe(false);
  });
});

describe('scoreProductMatch ranking', () => {
  it('ranks an exact code/barcode hit above a name-only hit', () => {
    const byCode = scoreProductMatch(tokenizeSearchQuery('sam-0042'), HANDLE);
    const byNamePart = scoreProductMatch(tokenizeSearchQuery('سمند'), HANDLE);
    expect(byCode).toBeGreaterThan(byNamePart + 400);
  });

  it('ranks name hits above description-only hits', () => {
    const inName = scoreProductMatch(tokenizeSearchQuery('روشن'), HANDLE);
    const onlyDescription = scoreProductMatch(tokenizeSearchQuery('روشن'), {
      name: 'دستگیره سقف سمند',
      description: 'رنگ روشن',
    });
    expect(inName).toBeGreaterThan(onlyDescription);
  });

  it('returns 0 for an empty token list', () => {
    expect(scoreProductMatch([], HANDLE)).toBe(0);
    expect(productMatchesSearch([], HANDLE)).toBe(true);
  });
});
