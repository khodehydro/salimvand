export type CashboxEntryType = 'expense' | 'income';
export type CashboxPaymentMethod = 'cash' | 'card' | 'transfer' | 'petty_cash';

export const TREASURY_SETTING_KEY = 'treasury.cashbox.v1';

export const EXPENSE_CATEGORIES = [
  'اجاره مغازه',
  'قبوض (برق، آب، گاز، تلفن، اینترنت)',
  'حقوق و دستمزد',
  'حمل و پست',
  'بسته‌بندی و ملزومات',
  'تعمیرات و نگهداری',
  'تبلیغات',
  'مالیات و عوارض',
  'برداشت شخصی / تنخواه',
  'سایر هزینه‌ها',
] as const;

export const INCOME_CATEGORIES = [
  'شارژ اولیه صندوق',
  'واریز نقدی به صندوق',
  'درآمد متفرقه',
  'تسویه طلب متفرقه',
  'سایر درآمدها',
] as const;

export const CASHBOX_PAYMENT_METHODS: readonly CashboxPaymentMethod[] = [
  'cash',
  'card',
  'transfer',
  'petty_cash',
];

export const PAYMENT_METHOD_LABELS: Record<CashboxPaymentMethod, string> = {
  cash: 'نقدی (صندوق)',
  card: 'کارت‌خوان',
  transfer: 'واریز / انتقال بانکی',
  petty_cash: 'تنخواه',
};

export type CashboxEntry = {
  id: string;
  type: CashboxEntryType;
  category: string;
  title: string;
  amount: number;
  paymentMethod: CashboxPaymentMethod;
  date: string;
  notes: string;
  receiptNo?: string;
  createdById?: string;
  createdByName: string;
  createdAt: string;
  updatedAt?: string;
};

export type DailyClosingRecord = {
  date: string;
  expectedCash: number;
  countedCash: number;
  difference: number;
  notes: string;
  closedById?: string;
  closedByName: string;
  closedAt: string;
};

export type TreasuryStoreData = {
  version: 1;
  defaultOpeningCash: number;
  openingBalances: Record<string, { amount: number; notes?: string; updatedAt: string; updatedByName?: string }>;
  entries: CashboxEntry[];
  dailyClosings: Record<string, DailyClosingRecord>;
};

export function emptyTreasuryStore(): TreasuryStoreData {
  return {
    version: 1,
    defaultOpeningCash: 0,
    openingBalances: {},
    entries: [],
    dailyClosings: {},
  };
}

export function todayIsoDate(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function monthStartIsoDate(now = new Date()): string {
  return `${now.toISOString().slice(0, 7)}-01`;
}

export function shiftIsoDate(baseIso: string, days: number): string {
  const d = new Date(`${baseIso}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return todayIsoDate();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
