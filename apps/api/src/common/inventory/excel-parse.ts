import { BadRequestException } from '@nestjs/common';

/** Normalizes Persian and Arabic-Indic digits to ASCII digits and strips thousands separators. */
export function normalizeFaDigits(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

/** Parses Persian/English formatted prices and integer quantities (e.g. «۱٬۲۵۰٬۰۰۰ ریال» -> 1250000). */
export function parsePersianInt(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? Math.round(raw) : null;
  }
  const normalized = normalizeFaDigits(raw)
    .replace(/ریال|تومان|عدد|دانه/g, '')
    .replace(/[,٬\s\u200c]/g, '')
    .trim();
  if (!normalized) return null;
  if (!/^-?\d+(\.\d+)?$/.test(normalized)) return null;
  const num = Math.round(Number(normalized));
  return Number.isFinite(num) ? num : null;
}

/** Normalizes Persian/Arabic strings for header & lookup matching (ی/ي, ک/ك, ZWNJ, whitespace). */
export function normalizeLookupKey(raw: unknown): string {
  return normalizeFaDigits(raw)
    .trim()
    .toLowerCase()
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[\u200c\s]+/g, ' ')
    .replace(/[^\u0600-\u06ff\u0041-\u005a\u0061-\u007a\u0030-\u0039]+/g, ' ')
    .trim();
}

export type ParsedExcelRow = {
  rowNumber: number;
  itemId: string;
  barcode: string;
  code: string;
  productName: string;
  brandName: string;
  categoryName: string;
  supplierName: string;
  quantity: number | null;
  minStock: number | null;
  purchasePrice: number | null;
  salePrice: number | null;
  notes: string;
  errors: string[];
};

type ColumnField =
  | 'itemId'
  | 'barcode'
  | 'code'
  | 'productName'
  | 'brandName'
  | 'categoryName'
  | 'supplierName'
  | 'quantity'
  | 'minStock'
  | 'purchasePrice'
  | 'salePrice'
  | 'notes';

const HEADER_ALIASES: Record<ColumnField, string[]> = {
  itemId: ['شناسه قلم', 'شناسه', 'itemid', 'item id', 'id'],
  barcode: ['بارکد', 'بارکد کالا', 'بارکد محصول', 'barcode'],
  code: ['کد کالا', 'کد محصول', 'کد', 'code', 'product code'],
  productName: ['نام کالا', 'نام محصول', 'محصول', 'شرح کالا', 'شرح', 'productname', 'product name', 'name'],
  brandName: ['برند', 'برند کالا', 'برند محصول', 'brand'],
  categoryName: ['دسته بندی', 'دسته‌بندی', 'گروه کالا', 'گروه', 'category'],
  supplierName: ['تامین کننده', 'تأمین کننده', 'تأمین‌کننده', 'تامین‌کننده', 'فروشنده', 'supplier'],
  quantity: ['موجودی', 'موجودی فعلی', 'موجودی واحد اصلی', 'تعداد', 'انبار', 'quantity', 'stock'],
  minStock: ['نقطه سفارش', 'حداقل موجودی', 'حد نصاب', 'نقطه سفارش حداقل موجودی', 'minstock', 'min stock', 'reorder point'],
  purchasePrice: ['قیمت خرید', 'قیمت خرید ریال', 'بهای خرید', 'نرخ خرید', 'purchaseprice', 'purchase price', 'buy price'],
  salePrice: ['قیمت فروش', 'قیمت فروش ریال', 'قیمت فروش اول', 'نرخ فروش', 'saleprice', 'sale price', 'sell price'],
  notes: ['یادداشت', 'توضیحات', 'ملاحظات', 'notes', 'note', 'اطلاعات بیشتر'],
};

const COLUMN_MATCH_ORDER: ColumnField[] = [
  'itemId',
  'barcode',
  'code',
  'productName',
  'brandName',
  'categoryName',
  'supplierName',
  'minStock',
  'purchasePrice',
  'salePrice',
  'quantity',
  'notes',
];

export function detectColumnMapping(headers: unknown[]): Partial<Record<ColumnField, number>> {
  const mapping: Partial<Record<ColumnField, number>> = {};
  headers.forEach((header, index) => {
    const key = normalizeLookupKey(header);
    if (!key) return;
    for (const field of COLUMN_MATCH_ORDER) {
      if (mapping[field] !== undefined) continue;
      const aliases = HEADER_ALIASES[field];
      if (aliases.some((alias) => key === normalizeLookupKey(alias) || key.includes(normalizeLookupKey(alias)))) {
        // Avoid confusing secondary accounting columns like «قیمت فروش دوم» or «قیمت خرید واحد فرعی»
        if (
          (field === 'salePrice' || field === 'purchasePrice') &&
          (key.includes('دوم') || key.includes('فرعی'))
        ) {
          continue;
        }
        // Avoid confusing «حداقل موجودی / نقطه سفارش» with «موجودی فعلی»
        if (
          field === 'quantity' &&
          (key.includes('حداقل') || key.includes('نقطه') || key.includes('سفارش') || key.includes('پیشنهاد'))
        ) {
          continue;
        }
        mapping[field] = index;
        break;
      }
    }
  });
  return mapping;
}

/** RFC-4180 CSV parser supporting UTF-8 BOM, Persian Excel CSV delimiters (comma / semicolon / tab), and quotes. */
export function parseDelimitedText(text: string): string[][] {
  const cleaned = text.replace(/^﻿/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const firstLine = cleaned.split('\n').find((line) => line.trim().length > 0) ?? '';
  const commaCount = (firstLine.match(/,/g) ?? []).length;
  const semiCount = (firstLine.match(/;/g) ?? []).length;
  const tabCount = (firstLine.match(/\t/g) ?? []).length;
  const delimiter = tabCount > commaCount && tabCount > semiCount ? '\t' : semiCount > commaCount ? ';' : ',';

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          currentCell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentCell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentCell.trim());
      currentCell = '';
    } else if (ch === '\n') {
      currentRow.push(currentCell.trim());
      if (currentRow.some((cell) => cell.length > 0)) rows.push(currentRow);
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += ch;
    }
  }
  currentRow.push(currentCell.trim());
  if (currentRow.some((cell) => cell.length > 0)) rows.push(currentRow);
  return rows;
}

/** Converts raw 2D sheet rows into normalized ParsedExcelRow records with validation errors. */
export function extractExcelRows(matrix: unknown[][]): ParsedExcelRow[] {
  if (!matrix.length) throw new BadRequestException('فایل اکسل یا CSV خالی است');
  const headerIndex = matrix.findIndex((row) =>
    Array.isArray(row) && row.some((cell) => String(cell ?? '').trim().length > 0),
  );
  if (headerIndex === -1) throw new BadRequestException('سطر عنوان ستون‌ها در فایل یافت نشد');

  const headers = matrix[headerIndex];
  const mapping = detectColumnMapping(headers);
  if (
    mapping.productName === undefined &&
    mapping.barcode === undefined &&
    mapping.code === undefined &&
    mapping.itemId === undefined
  ) {
    throw new BadRequestException(
      'ستون شناسه کالا در فایل یافت نشد؛ حداقل یکی از ستون‌های «نام کالا»، «کد کالا» یا «بارکد» لازم است',
    );
  }

  const getCell = (row: unknown[], field: ColumnField): unknown => {
    const idx = mapping[field];
    if (idx === undefined) return undefined;
    return row[idx];
  };

  const parsed: ParsedExcelRow[] = [];
  for (let i = headerIndex + 1; i < matrix.length; i += 1) {
    const row = matrix[i];
    if (!Array.isArray(row) || !row.some((cell) => String(cell ?? '').trim().length > 0)) {
      continue;
    }
    const itemId = String(getCell(row, 'itemId') ?? '').trim();
    const barcode = normalizeFaDigits(getCell(row, 'barcode')).trim();
    const code = normalizeFaDigits(getCell(row, 'code')).trim();
    const productName = String(getCell(row, 'productName') ?? '').trim();
    const brandName = String(getCell(row, 'brandName') ?? '').trim();
    const categoryName = String(getCell(row, 'categoryName') ?? '').trim();
    const supplierName = String(getCell(row, 'supplierName') ?? '').trim();
    const notes = String(getCell(row, 'notes') ?? '').trim();

    const errors: string[] = [];
    const parseOptionalNonNegInt = (field: ColumnField, label: string): number | null => {
      const raw = getCell(row, field);
      if (raw === undefined || raw === null || String(raw).trim() === '') return null;
      const val = parsePersianInt(raw);
      if (val === null || val < 0) {
        errors.push(`${label} نامعتبر است (${String(raw)})`);
        return null;
      }
      return val;
    };

    const quantity = parseOptionalNonNegInt('quantity', 'موجودی');
    const minStock = parseOptionalNonNegInt('minStock', 'نقطه سفارش');
    const purchasePrice = parseOptionalNonNegInt('purchasePrice', 'قیمت خرید');
    const salePrice = parseOptionalNonNegInt('salePrice', 'قیمت فروش');

    if (!itemId && !barcode && !code && !productName) {
      errors.push('ردیف بدون نام، کد یا بارکد کالا است');
    }

    parsed.push({
      rowNumber: i + 1,
      itemId,
      barcode,
      code,
      productName,
      brandName,
      categoryName,
      supplierName,
      quantity,
      minStock,
      purchasePrice,
      salePrice,
      notes,
      errors,
    });
  }

  return parsed;
}

export type ReorderCoverageMode = 'min_only' | 'standard' | 'monthly';

/** Computes smart suggested reorder quantity based on reorder point (minStock) and sales velocity. */
export function suggestReorderQuantity(params: {
  currentQty: number;
  minStock: number | null;
  soldLast90Days: number;
  coverage?: ReorderCoverageMode;
}): { suggestedQty: number; urgency: 'out_of_stock' | 'critical' | 'low' } {
  const current = Math.max(0, Math.round(params.currentQty));
  const minPoint = Math.max(0, Math.round(params.minStock ?? 0));
  const deficit = Math.max(1, minPoint - current);
  const monthlySales = Math.ceil(Math.max(0, params.soldLast90Days) / 3);

  const urgency: 'out_of_stock' | 'critical' | 'low' =
    current === 0 ? 'out_of_stock' : minPoint > 0 && current <= Math.floor(minPoint / 2) ? 'critical' : 'low';

  const coverage: ReorderCoverageMode = params.coverage ?? 'standard';
  let targetStock: number;
  if (coverage === 'min_only') {
    targetStock = Math.max(minPoint, 1);
  } else if (coverage === 'monthly') {
    targetStock = Math.max(minPoint * 2, monthlySales, 2);
  } else {
    // standard: cover at least 2x minStock OR 1 month of recent sales (whichever is higher)
    targetStock = Math.max(minPoint > 0 ? minPoint * 2 : Math.max(monthlySales * 2, 2), monthlySales, 2);
  }

  const suggestedQty = Math.max(1, deficit, targetStock - current);
  return { suggestedQty, urgency };
}
