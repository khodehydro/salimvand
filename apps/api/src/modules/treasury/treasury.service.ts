import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../prisma.service';
import { writeAudit } from '../../common/audit/audit-log';
import {
  CASHBOX_PAYMENT_METHODS,
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  PAYMENT_METHOD_LABELS,
  TREASURY_SETTING_KEY,
  emptyTreasuryStore,
  monthStartIsoDate,
  todayIsoDate,
  type CashboxEntry,
  type CashboxEntryType,
  type CashboxPaymentMethod,
  type DailyClosingRecord,
  type TreasuryStoreData,
} from './treasury.constants';

export type CreateCashboxEntryInput = {
  type: CashboxEntryType;
  category: string;
  title: string;
  amount: number | string;
  paymentMethod?: CashboxPaymentMethod;
  date?: string;
  notes?: string;
  receiptNo?: string;
};

export type UpdateCashboxEntryInput = Partial<CreateCashboxEntryInput>;

export type SetOpeningBalanceInput = {
  date?: string;
  amount: number | string;
  notes?: string;
  isDefault?: boolean;
};

export type SaveDailyClosingInput = {
  date?: string;
  countedCash: number | string;
  notes?: string;
};

type ActorInfo = {
  userId?: string;
  userName?: string;
  ip?: string;
};

type InvoiceForProfit = {
  items: Array<{
    quantity: number;
    unitPrice: bigint | number | string;
    inventoryItem?: { purchasePrice: bigint | number | string | null } | null;
  }>;
};

function parseIsoDay(value: string | undefined, fallback: string, endOfDay = false): string {
  if (!value || !value.trim()) return fallback;
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    throw new BadRequestException('فرمت تاریخ باید YYYY-MM-DD باشد');
  }
  const parsed = new Date(`${trimmed}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z`);
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestException('تاریخ انتخاب‌شده معتبر نیست');
  }
  return trimmed;
}

function parseRialAmount(raw: number | string | undefined, fieldLabel: string, allowZero = false): number {
  const normalized = String(raw ?? '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[,٬\s]/g, '')
    .trim();
  if (!/^\d+(\.\d+)?$/.test(normalized)) {
    throw new BadRequestException(`${fieldLabel} باید عدد معتبر به ریال باشد`);
  }
  const num = Math.round(Number(normalized));
  if (!Number.isFinite(num) || num < 0 || (!allowZero && num <= 0)) {
    throw new BadRequestException(
      allowZero ? `${fieldLabel} نامعتبر است` : `${fieldLabel} باید بزرگ‌تر از صفر باشد`,
    );
  }
  return num;
}

function toSafeNumber(value: bigint | number | string | null | undefined): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'bigint') return Number(value);
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizeStore(raw: unknown): TreasuryStoreData {
  if (!raw || typeof raw !== 'object') return emptyTreasuryStore();
  const obj = raw as Partial<TreasuryStoreData>;
  const entries: CashboxEntry[] = Array.isArray(obj.entries)
    ? obj.entries
        .filter((item): item is CashboxEntry => Boolean(item && typeof item === 'object' && typeof (item as CashboxEntry).id === 'string'))
        .map((item) => ({
          id: String(item.id),
          type: item.type === 'income' ? 'income' : 'expense',
          category: String(item.category ?? 'سایر هزینه‌ها'),
          title: String(item.title ?? ''),
          amount: Math.max(0, Math.round(Number(item.amount) || 0)),
          paymentMethod: CASHBOX_PAYMENT_METHODS.includes(item.paymentMethod)
            ? item.paymentMethod
            : 'cash',
          date: /^\d{4}-\d{2}-\d{2}$/.test(String(item.date ?? ''))
            ? String(item.date)
            : todayIsoDate(),
          notes: String(item.notes ?? ''),
          receiptNo: item.receiptNo ? String(item.receiptNo) : undefined,
          createdById: item.createdById ? String(item.createdById) : undefined,
          createdByName: String(item.createdByName ?? 'مدیر'),
          createdAt: String(item.createdAt ?? new Date().toISOString()),
          updatedAt: item.updatedAt ? String(item.updatedAt) : undefined,
        }))
    : [];
  const openingBalances =
    obj.openingBalances && typeof obj.openingBalances === 'object' ? obj.openingBalances : {};
  const dailyClosings =
    obj.dailyClosings && typeof obj.dailyClosings === 'object' ? obj.dailyClosings : {};
  return {
    version: 1,
    defaultOpeningCash: Math.max(0, Math.round(Number(obj.defaultOpeningCash) || 0)),
    openingBalances,
    entries,
    dailyClosings,
  };
}

function csvCell(value: unknown): string {
  const text = String(value ?? '').replace(/\r?\n/g, ' ');
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

@Injectable()
export class TreasuryService {
  constructor(private readonly prisma: PrismaService) {}

  private async readStore(): Promise<TreasuryStoreData> {
    const row = await this.prisma.setting.findUnique({
      where: { key: TREASURY_SETTING_KEY },
    });
    return normalizeStore(row?.value);
  }

  private async writeStore(
    nextStore: TreasuryStoreData,
    action: string,
    actor: ActorInfo,
    entityId?: string,
    before?: unknown,
    after?: unknown,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.setting.upsert({
        where: { key: TREASURY_SETTING_KEY },
        update: {
          value: nextStore as never,
          updatedById: actor.userId ?? null,
        },
        create: {
          key: TREASURY_SETTING_KEY,
          value: nextStore as never,
          updatedById: actor.userId ?? null,
        },
      });
      // Callers pass an entry UUID (kept) or a calendar date for
      // opening-balance/daily-closing writes. AuditLog.entityId is @db.Uuid,
      // so writeAudit stores null for the date form instead of letting
      // Prisma fail with P2023 and roll back the setting upsert above; the
      // settings-key fallback that used to sit here had the same defect.
      await writeAudit(tx, {
        userId: actor.userId,
        action,
        entityType: 'treasury',
        entityId,
        before,
        after,
        ip: actor.ip,
      });
    });
  }

  private validateEntryInput(
    input: CreateCashboxEntryInput,
    existing?: CashboxEntry,
  ): Omit<CashboxEntry, 'id' | 'createdById' | 'createdByName' | 'createdAt' | 'updatedAt'> {
    const type: CashboxEntryType =
      input.type === 'income' || input.type === 'expense'
        ? input.type
        : existing?.type ?? 'expense';
    const title = String(input.title ?? existing?.title ?? '').trim();
    if (title.length < 2) {
      throw new BadRequestException('عنوان هزینه یا تراکنش باید حداقل ۲ نویسه باشد');
    }
    if (title.length > 160) {
      throw new BadRequestException('عنوان نباید بیشتر از ۱۶۰ نویسه باشد');
    }
    const allowedCategories: readonly string[] =
      type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
    const fallbackCategory =
      type === 'income' ? INCOME_CATEGORIES[1] : EXPENSE_CATEGORIES[9];
    const rawCategory = String(input.category ?? existing?.category ?? fallbackCategory).trim();
    if (!rawCategory) {
      throw new BadRequestException('دسته‌بندی تراکنش الزامی است');
    }
    // Allow predefined categories plus custom concise labels (<= 80 chars).
    if (rawCategory.length > 80) {
      throw new BadRequestException('نام دسته‌بندی بیش از حد طولانی است');
    }
    const category = allowedCategories.includes(rawCategory) ? rawCategory : rawCategory;
    const amount = parseRialAmount(input.amount ?? existing?.amount, 'مبلغ');
    const rawMethod = input.paymentMethod ?? existing?.paymentMethod ?? 'cash';
    const paymentMethod: CashboxPaymentMethod = CASHBOX_PAYMENT_METHODS.includes(rawMethod)
      ? rawMethod
      : 'cash';
    const date = parseIsoDay(input.date ?? existing?.date, todayIsoDate());
    const notes = String(input.notes ?? existing?.notes ?? '').trim().slice(0, 500);
    const receiptNo = String(input.receiptNo ?? existing?.receiptNo ?? '').trim().slice(0, 80);
    return {
      type,
      category,
      title,
      amount,
      paymentMethod,
      date,
      notes,
      ...(receiptNo ? { receiptNo } : {}),
    };
  }

  /** Computes opening cash balance effective for a start date (latest opening <= from, else default). */
  private resolveOpeningCash(store: TreasuryStoreData, fromDate: string): number {
    const dates = Object.keys(store.openingBalances)
      .filter((date) => date <= fromDate)
      .sort();
    if (dates.length > 0) {
      const latest = dates[dates.length - 1];
      return Math.max(0, Math.round(Number(store.openingBalances[latest]?.amount) || 0));
    }
    return Math.max(0, Math.round(Number(store.defaultOpeningCash) || 0));
  }

  async cashboxSummary(fromRaw?: string, toRaw?: string) {
    const today = todayIsoDate();
    const from = parseIsoDay(fromRaw, monthStartIsoDate());
    const to = parseIsoDay(toRaw, today, true);
    if (from > to) {
      throw new BadRequestException('تاریخ شروع بازه نمی‌تواند بعد از تاریخ پایان باشد');
    }

    const startDate = new Date(`${from}T00:00:00.000Z`);
    const endDate = new Date(`${to}T23:59:59.999Z`);

    const prismaExt = this.prisma as unknown as {
      payment?: {
        findMany: (args: unknown) => Promise<Array<{ amount: bigint | number; method: string }>>;
      };
      customerPayment?: {
        findMany: (args: unknown) => Promise<Array<{ amount: bigint | number; method: string }>>;
      };
      supplierPayment?: {
        findMany: (args: unknown) => Promise<Array<{ amount: bigint | number; method: string }>>;
      };
      returnRecord?: {
        findMany: (args: unknown) => Promise<Array<{ refundAmount: bigint | number }>>;
      };
      invoice?: {
        findMany: (args: unknown) => Promise<InvoiceForProfit[]>;
      };
    };

    const [store, payments, customerPayments, supplierPayments, returns, issuedInvoices] =
      await Promise.all([
        this.readStore(),
        prismaExt.payment?.findMany
          ? prismaExt.payment.findMany({
              where: { receivedAt: { gte: startDate, lte: endDate } },
              select: { amount: true, method: true },
            })
          : Promise.resolve([]),
        prismaExt.customerPayment?.findMany
          ? prismaExt.customerPayment.findMany({
              where: { paidAt: { gte: startDate, lte: endDate } },
              select: { amount: true, method: true },
            })
          : Promise.resolve([]),
        prismaExt.supplierPayment?.findMany
          ? prismaExt.supplierPayment.findMany({
              where: { paidAt: { gte: startDate, lte: endDate } },
              select: { amount: true, method: true },
            })
          : Promise.resolve([]),
        prismaExt.returnRecord?.findMany
          ? prismaExt.returnRecord.findMany({
              where: { createdAt: { gte: startDate, lte: endDate } },
              select: { refundAmount: true },
            })
          : Promise.resolve([]),
        prismaExt.invoice?.findMany
          ? prismaExt.invoice.findMany({
              where: { status: 'issued', issuedAt: { gte: startDate, lte: endDate } },
              select: {
                items: {
                  select: {
                    quantity: true,
                    unitPrice: true,
                    inventoryItem: { select: { purchasePrice: true } },
                  },
                },
              },
            })
          : Promise.resolve([]),
      ]);

    // 1) Automatic inflows from sales & customer debt repayments (only liquid money methods!)
    const autoInflow = { cash: 0, card: 0, transfer: 0, credit: 0, total: 0 };
    for (const row of [...payments, ...customerPayments]) {
      const amt = toSafeNumber(row.amount);
      if (row.method === 'cash') autoInflow.cash += amt;
      else if (row.method === 'card') autoInflow.card += amt;
      else if (row.method === 'transfer') autoInflow.transfer += amt;
      else autoInflow.credit += amt;
      autoInflow.total += amt;
    }

    // 2) Automatic returns refunded to customers
    const returnsTotal = returns.reduce(
      (sum: number, row: { refundAmount: bigint | number }) => sum + toSafeNumber(row.refundAmount),
      0,
    );
    autoInflow.cash = Math.max(0, autoInflow.cash - returnsTotal);

    // 3) Automatic outflows to suppliers (liquid payments only)
    const autoOutflow = {
      supplierCash: 0,
      supplierCard: 0,
      supplierTransfer: 0,
      supplierCredit: 0,
      supplierTotal: 0,
    };
    for (const row of supplierPayments) {
      const amt = toSafeNumber(row.amount);
      if (row.method === 'cash') autoOutflow.supplierCash += amt;
      else if (row.method === 'card') autoOutflow.supplierCard += amt;
      else if (row.method === 'transfer') autoOutflow.supplierTransfer += amt;
      else autoOutflow.supplierCredit += amt;
      autoOutflow.supplierTotal += amt;
    }

    // 4) Real sales revenue, COGS & Gross Profit in range
    let grossRevenue = 0;
    let totalCost = 0;
    for (const inv of issuedInvoices) {
      for (const item of inv.items ?? []) {
        const qty = Number(item.quantity) || 0;
        const unitSale = toSafeNumber(item.unitPrice);
        const unitCost = toSafeNumber(item.inventoryItem?.purchasePrice);
        grossRevenue += unitSale * qty;
        totalCost += unitCost * qty;
      }
    }
    const grossProfit = grossRevenue - totalCost;

    // 5) Manual cashbox & operating expense entries in range
    const rangeEntries = store.entries
      .filter((entry) => entry.date >= from && entry.date <= to)
      .sort((a, b) => (a.date === b.date ? b.createdAt.localeCompare(a.createdAt) : b.date.localeCompare(a.date)));

    const isCashMethod = (m: CashboxPaymentMethod) => m === 'cash' || m === 'petty_cash';

    let expenseCash = 0;
    let expenseBank = 0;
    let expenseCount = 0;
    let incomeCash = 0;
    let incomeBank = 0;
    let incomeCount = 0;
    const expenseMap = new Map<string, { category: string; amount: number; count: number }>();

    for (const entry of rangeEntries) {
      if (entry.type === 'expense') {
        expenseCount += 1;
        if (isCashMethod(entry.paymentMethod)) expenseCash += entry.amount;
        else expenseBank += entry.amount;
        const existing = expenseMap.get(entry.category) ?? {
          category: entry.category,
          amount: 0,
          count: 0,
        };
        existing.amount += entry.amount;
        existing.count += 1;
        expenseMap.set(entry.category, existing);
      } else {
        incomeCount += 1;
        if (isCashMethod(entry.paymentMethod)) incomeCash += entry.amount;
        else incomeBank += entry.amount;
      }
    }

    const totalOperatingExpenses = expenseCash + expenseBank;
    const totalManualIncome = incomeCash + incomeBank;
    const manualOtherIncome = rangeEntries
      .filter((entry) => entry.type === 'income')
      .reduce((sum, entry) => sum + entry.amount, 0);

    const openingCash = this.resolveOpeningCash(store, from);
    const cashBalance = openingCash + autoInflow.cash + incomeCash - autoOutflow.supplierCash - expenseCash;
    const bankCardBalance =
      autoInflow.card +
      autoInflow.transfer +
      incomeBank -
      autoOutflow.supplierCard -
      autoOutflow.supplierTransfer -
      expenseBank;
    const totalLiquidBalance = cashBalance + bankCardBalance;

    // Net operating profit: gross profit minus operating expenses (plus misc other income excluding cash drawer top-ups)
    const operatingIncome = rangeEntries
      .filter((entry) => entry.type === 'income' && entry.category !== 'شارژ اولیه صندوق' && entry.category !== 'واریز نقدی به صندوق')
      .reduce((sum, entry) => sum + entry.amount, 0);
    const netOperatingProfit = grossProfit - totalOperatingExpenses + operatingIncome;

    const expensesByCategory = [...expenseMap.values()]
      .sort((a, b) => b.amount - a.amount)
      .map((row) => ({
        ...row,
        percent: totalOperatingExpenses > 0 ? Math.round((row.amount / totalOperatingExpenses) * 100) : 0,
      }));

    const dailyClosings: DailyClosingRecord[] = Object.values(store.dailyClosings)
      .filter((record) => record.date >= from && record.date <= to)
      .sort((a, b) => b.date.localeCompare(a.date));

    return {
      ok: true,
      data: {
        range: { from, to },
        openingCash,
        cashBalance,
        bankCardBalance,
        totalLiquidBalance,
        autoInflow: { ...autoInflow, returnsTotal },
        autoOutflow,
        manual: {
          totalOperatingExpenses,
          expenseCash,
          expenseBank,
          expenseCount,
          totalManualIncome,
          incomeCash,
          incomeBank,
          incomeCount,
          manualOtherIncome,
        },
        pnl: {
          grossRevenue,
          totalCost,
          grossProfit,
          totalOperatingExpenses,
          operatingIncome,
          netOperatingProfit,
        },
        expensesByCategory,
        entries: rangeEntries,
        dailyClosings,
        openingBalanceEntry: store.openingBalances[from] ?? null,
        categories: {
          expense: [...EXPENSE_CATEGORIES],
          income: [...INCOME_CATEGORIES],
        },
      },
    };
  }

  async createEntry(input: CreateCashboxEntryInput, actor: ActorInfo) {
    const store = await this.readStore();
    const validated = this.validateEntryInput(input);
    const nowIso = new Date().toISOString();
    const entry: CashboxEntry = {
      id: randomUUID(),
      ...validated,
      createdById: actor.userId,
      createdByName: actor.userName?.trim() || 'مدیر فروشگاه',
      createdAt: nowIso,
    };
    const nextStore: TreasuryStoreData = {
      ...store,
      entries: [entry, ...store.entries],
    };
    await this.writeStore(nextStore, 'create_cashbox_entry', actor, entry.id, undefined, entry);
    return { ok: true, data: entry };
  }

  async updateEntry(id: string, input: UpdateCashboxEntryInput, actor: ActorInfo) {
    const store = await this.readStore();
    const index = store.entries.findIndex((item) => item.id === id);
    if (index === -1) throw new NotFoundException('تراکنش صندوق یافت نشد');
    const before = store.entries[index];
    const validated = this.validateEntryInput(
      {
        type: (input.type ?? before.type) as CashboxEntryType,
        category: input.category ?? before.category,
        title: input.title ?? before.title,
        amount: input.amount ?? before.amount,
        paymentMethod: input.paymentMethod ?? before.paymentMethod,
        date: input.date ?? before.date,
        notes: input.notes ?? before.notes,
        receiptNo: input.receiptNo ?? before.receiptNo,
      },
      before,
    );
    const updated: CashboxEntry = {
      ...before,
      ...validated,
      updatedAt: new Date().toISOString(),
    };
    const entries = [...store.entries];
    entries[index] = updated;
    await this.writeStore({ ...store, entries }, 'update_cashbox_entry', actor, id, before, updated);
    return { ok: true, data: updated };
  }

  async deleteEntry(id: string, actor: ActorInfo) {
    const store = await this.readStore();
    const existing = store.entries.find((item) => item.id === id);
    if (!existing) throw new NotFoundException('تراکنش صندوق یافت نشد');
    const nextStore: TreasuryStoreData = {
      ...store,
      entries: store.entries.filter((item) => item.id !== id),
    };
    await this.writeStore(nextStore, 'delete_cashbox_entry', actor, id, existing, undefined);
    return { ok: true, data: { id } };
  }

  async setOpeningBalance(input: SetOpeningBalanceInput, actor: ActorInfo) {
    const store = await this.readStore();
    const amount = parseRialAmount(input.amount, 'موجودی اول دوره', true);
    const date = parseIsoDay(input.date, todayIsoDate());
    const notes = String(input.notes ?? '').trim().slice(0, 300);
    const before = store.openingBalances[date];
    const nextStore: TreasuryStoreData = {
      ...store,
      defaultOpeningCash: input.isDefault ? amount : store.defaultOpeningCash,
      openingBalances: {
        ...store.openingBalances,
        [date]: {
          amount,
          ...(notes ? { notes } : {}),
          updatedAt: new Date().toISOString(),
          updatedByName: actor.userName?.trim() || 'مدیر فروشگاه',
        },
      },
    };
    await this.writeStore(
      nextStore,
      'set_cashbox_opening_balance',
      actor,
      date,
      before,
      nextStore.openingBalances[date],
    );
    return { ok: true, data: { date, amount, isDefault: Boolean(input.isDefault) } };
  }

  async saveDailyClosing(input: SaveDailyClosingInput, actor: ActorInfo) {
    const date = parseIsoDay(input.date, todayIsoDate());
    const countedCash = parseRialAmount(input.countedCash, 'مبلغ شمارش‌شدهٔ صندوق', true);
    const summary = await this.cashboxSummary(date, date);
    const expectedCash = summary.data.cashBalance;
    const difference = countedCash - expectedCash;
    const record: DailyClosingRecord = {
      date,
      expectedCash,
      countedCash,
      difference,
      notes: String(input.notes ?? '').trim().slice(0, 400),
      closedById: actor.userId,
      closedByName: actor.userName?.trim() || 'مدیر فروشگاه',
      closedAt: new Date().toISOString(),
    };
    const store = await this.readStore();
    const before = store.dailyClosings[date];
    const nextStore: TreasuryStoreData = {
      ...store,
      dailyClosings: {
        ...store.dailyClosings,
        [date]: record,
      },
    };
    await this.writeStore(
      nextStore,
      'close_cashbox_day',
      actor,
      date,
      before,
      record,
    );
    return { ok: true, data: record };
  }

  async exportCsv(fromRaw?: string, toRaw?: string): Promise<string> {
    const summary = await this.cashboxSummary(fromRaw, toRaw);
    const { range, openingCash, cashBalance, bankCardBalance, pnl, entries, dailyClosings } =
      summary.data;
    const lines: string[] = [
      ['خلاصه صندوق و هزینه‌های جاری', `از ${range.from}`, `تا ${range.to}`].map(csvCell).join(','),
      ['موجودی اول دوره (ریال)', openingCash].map(csvCell).join(','),
      ['مانده نقدی صندوق (ریال)', cashBalance].map(csvCell).join(','),
      ['مانده کارت‌خوان و بانک (ریال)', bankCardBalance].map(csvCell).join(','),
      ['فروش کل (ریال)', pnl.grossRevenue].map(csvCell).join(','),
      ['سود ناخالص (ریال)', pnl.grossProfit].map(csvCell).join(','),
      ['جمع هزینه‌های جاری (ریال)', pnl.totalOperatingExpenses].map(csvCell).join(','),
      ['سود خالص عملیاتی (ریال)', pnl.netOperatingProfit].map(csvCell).join(','),
      '',
      ['تاریخ', 'نوع', 'دسته‌بندی', 'عنوان', 'روش پرداخت', 'مبلغ (ریال)', 'شماره رسید', 'ثبت‌کننده', 'یادداشت']
        .map(csvCell)
        .join(','),
      ...entries.map((entry) =>
        [
          entry.date,
          entry.type === 'expense' ? 'هزینه جاری' : 'واریز / درآمد صندوق',
          entry.category,
          entry.title,
          PAYMENT_METHOD_LABELS[entry.paymentMethod] ?? entry.paymentMethod,
          entry.amount,
          entry.receiptNo ?? '',
          entry.createdByName,
          entry.notes,
        ]
          .map(csvCell)
          .join(','),
      ),
    ];
    if (dailyClosings.length > 0) {
      lines.push('');
      lines.push(
        ['بستن روز', 'تاریخ', 'مورد انتظار (ریال)', 'شمارش‌شده (ریال)', 'مغایرت (ریال)', 'ثبت‌کننده', 'یادداشت']
          .map(csvCell)
          .join(','),
      );
      for (const close of dailyClosings) {
        lines.push(
          [
            'بستن صندوق',
            close.date,
            close.expectedCash,
            close.countedCash,
            close.difference,
            close.closedByName,
            close.notes,
          ]
            .map(csvCell)
            .join(','),
        );
      }
    }
    return lines.join('\n');
  }
}
