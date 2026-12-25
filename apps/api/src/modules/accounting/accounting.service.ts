import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../prisma.service';
import { writeAudit } from '../../common/audit/audit-log';
import { NotificationsService } from '../notifications/notifications.service';
import {
  TREASURY_SETTING_KEY,
  emptyTreasuryStore,
  type TreasuryStoreData,
} from '../treasury/treasury.constants';
import { formatRial, toAsciiDigits } from '@salimvand/shared';

function parseIsoDate(value?: string, fallback?: Date): Date | undefined {
  if (!value?.trim()) return fallback;
  const cleaned = toAsciiDigits(value).trim();
  const d = new Date(cleaned.length <= 10 ? `${cleaned}T00:00:00.000Z` : cleaned);
  if (Number.isNaN(d.getTime())) throw new BadRequestException('تاریخ واردشده نامعتبر است');
  return d;
}

function num(v: bigint | number | null | undefined): number {
  if (typeof v === 'bigint') return Number(v);
  return Number(v ?? 0);
}

@Injectable()
export class AccountingService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  private async readTreasuryStore(): Promise<TreasuryStoreData> {
    try {
      const row = await this.prisma.setting.findUnique({ where: { key: TREASURY_SETTING_KEY } });
      if (!row || !row.value || typeof row.value !== 'object') return emptyTreasuryStore();
      return { ...emptyTreasuryStore(), ...(row.value as Partial<TreasuryStoreData>) };
    } catch {
      return emptyTreasuryStore();
    }
  }

  /** 1. Unified People Ledger (دفتر معین اشخاص — مشتریان و تأمین‌کنندگان: بدهکاران و بستانکاران). */
  async peopleLedger(query?: { partyType?: 'customer' | 'supplier' | 'all'; q?: string; filter?: 'all' | 'debtor' | 'creditor' | 'overlimit' }) {
    const partyType = query?.partyType ?? 'all';
    const q = query?.q?.trim().toLowerCase() ?? '';

    const [customers, suppliers] = await Promise.all([
      partyType === 'supplier'
        ? Promise.resolve([])
        : this.prisma.customer.findMany({
            where: { isActive: true },
            orderBy: { name: 'asc' },
            include: {
              invoices: {
                where: { status: 'issued' },
                select: { id: true, total: true, paidAmount: true, issuedAt: true },
              },
              payments: { select: { id: true, invoiceId: true, amount: true, paidAt: true } },
              installmentPlans: {
                where: { status: 'active' },
                include: { installments: { where: { status: { in: ['pending', 'partial'] } } } },
              },
            },
          }),
      partyType === 'customer'
        ? Promise.resolve([])
        : this.prisma.supplier.findMany({
            where: { isActive: true, deletedAt: null },
            orderBy: { name: 'asc' },
            include: {
              purchases: {
                where: { status: 'issued' },
                select: { id: true, total: true, paidAmount: true, issuedAt: true },
              },
              supplierPayments: { select: { id: true, amount: true, paidAt: true } },
            },
          }),
    ]);

    const now = new Date();
    const customerRows = customers
      .map((c) => {
        const totalInvoiced = c.invoices.reduce((s, i) => s + i.total, 0n);
        const invoicePaid = c.invoices.reduce((s, i) => s + i.paidAmount, 0n);
        const directPayments = c.payments.filter((p) => !p.invoiceId).reduce((s, p) => s + p.amount, 0n);
        const totalPaid = invoicePaid + directPayments;
        const balance = totalInvoiced > totalPaid ? totalInvoiced - totalPaid : 0n; // positive = customer debtor (بدهکار)
        const creditLimit = c.creditLimit ?? 0n;
        const overCreditLimit = creditLimit > 0n && balance > creditLimit;
        const overdueInstallments = c.installmentPlans
          .flatMap((p) => p.installments)
          .filter((inst) => inst.dueDate < now && inst.paidAmount < inst.amount);
        const nextInstallment = c.installmentPlans
          .flatMap((p) => p.installments)
          .filter((inst) => inst.paidAmount < inst.amount)
          .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime())[0];
        return {
          partyType: 'customer' as const,
          partyId: c.id,
          name: c.name,
          mobile: c.mobile,
          address: c.address,
          totalBilled: String(totalInvoiced),
          totalPaid: String(totalPaid),
          balance: String(balance),
          status: balance > 0n ? ('debtor' as const) : ('settled' as const),
          creditLimit: String(creditLimit),
          availableCredit: creditLimit > 0n ? String(creditLimit > balance ? creditLimit - balance : 0n) : null,
          overCreditLimit,
          isWholesalePartner: Boolean(c.isWholesalePartner),
          partnerDiscountPercent: c.partnerDiscountPercent ?? 0,
          invoiceCount: c.invoices.length,
          overdueInstallmentCount: overdueInstallments.length,
          nextInstallmentDueDate: nextInstallment?.dueDate ?? null,
          notes: c.notes,
        };
      })
      .filter((row) => !q || row.name.toLowerCase().includes(q) || row.mobile.includes(q));

    const supplierRows = suppliers
      .map((s) => {
        const totalPurchased = s.purchases.reduce((acc, p) => acc + p.total, 0n);
        const totalPaid = s.purchases.reduce((acc, p) => acc + p.paidAmount, 0n);
        const balance = totalPurchased > totalPaid ? totalPurchased - totalPaid : 0n; // positive = store is debtor to supplier (بستانکار)
        return {
          partyType: 'supplier' as const,
          partyId: s.id,
          name: s.name,
          mobile: s.mobile || s.phone || '',
          address: s.address,
          totalBilled: String(totalPurchased),
          totalPaid: String(totalPaid),
          balance: String(balance),
          status: balance > 0n ? ('creditor' as const) : ('settled' as const),
          creditLimit: '0',
          availableCredit: null,
          overCreditLimit: false,
          isWholesalePartner: false,
          partnerDiscountPercent: 0,
          invoiceCount: s.purchases.length,
          overdueInstallmentCount: 0,
          nextInstallmentDueDate: null,
          notes: s.notes,
        };
      })
      .filter((row) => !q || row.name.toLowerCase().includes(q) || row.mobile.includes(q));

    let allRows = [...customerRows, ...supplierRows];
    if (query?.filter === 'debtor') allRows = allRows.filter((r) => r.status === 'debtor');
    if (query?.filter === 'creditor') allRows = allRows.filter((r) => r.status === 'creditor');
    if (query?.filter === 'overlimit') allRows = allRows.filter((r) => r.overCreditLimit || r.overdueInstallmentCount > 0);

    const totalCustomerDebtors = customerRows.reduce((s, r) => s + BigInt(r.balance), 0n);
    const totalSupplierCreditors = supplierRows.reduce((s, r) => s + BigInt(r.balance), 0n);
    const overCreditCount = customerRows.filter((r) => r.overCreditLimit).length;

    return {
      ok: true,
      data: {
        summary: {
          totalCustomerDebtors: String(totalCustomerDebtors),
          debtorCustomersCount: customerRows.filter((r) => BigInt(r.balance) > 0n).length,
          totalSupplierCreditors: String(totalSupplierCreditors),
          creditorSuppliersCount: supplierRows.filter((r) => BigInt(r.balance) > 0n).length,
          netReceivableMinusPayable: String(totalCustomerDebtors - totalSupplierCreditors),
          overCreditLimitCount: overCreditCount,
        },
        rows: allRows.sort((a, b) => Number(BigInt(b.balance) - BigInt(a.balance))),
      },
    };
  }

  /** Detailed chronological ledger (دفتر معین تفصیلی) for one customer or supplier. */
  async partyStatement(partyType: 'customer' | 'supplier', partyId: string) {
    if (partyType === 'customer') {
      const customer = await this.prisma.customer.findUnique({
        where: { id: partyId },
        include: {
          invoices: {
            where: { status: 'issued' },
            orderBy: { issuedAt: 'asc' },
            select: { id: true, number: true, total: true, paidAmount: true, issuedAt: true, paymentStatus: true },
          },
          payments: {
            orderBy: { paidAt: 'asc' },
            select: { id: true, amount: true, method: true, notes: true, paidAt: true, invoiceId: true },
          },
          installmentPlans: {
            orderBy: { createdAt: 'desc' },
            include: { installments: { orderBy: { sequence: 'asc' } } },
          },
        },
      });
      if (!customer) throw new NotFoundException('مشتری یافت نشد');

      const events: Array<{
        date: Date;
        type: 'invoice' | 'payment' | 'installment_down';
        refId: string;
        title: string;
        debitRial: string; // بدهکار (بدهی مشتری)
        creditRial: string; // بستانکار (پرداخت مشتری)
        runningBalanceRial: string;
      }> = [];

      for (const inv of customer.invoices) {
        events.push({
          date: inv.issuedAt,
          type: 'invoice',
          refId: inv.id,
          title: `فاکتور فروش ${inv.number}`,
          debitRial: String(inv.total),
          creditRial: '0',
          runningBalanceRial: '0',
        });
      }
      for (const pay of customer.payments) {
        events.push({
          date: pay.paidAt,
          type: 'payment',
          refId: pay.id,
          title: `دریافت وجه (${pay.method})${pay.notes ? ` — ${pay.notes}` : ''}`,
          debitRial: '0',
          creditRial: String(pay.amount),
          runningBalanceRial: '0',
        });
      }
      events.sort((a, b) => a.date.getTime() - b.date.getTime());
      let running = 0n;
      let totalDebit = 0n;
      let totalCredit = 0n;
      for (const ev of events) {
        const d = BigInt(ev.debitRial);
        const c = BigInt(ev.creditRial);
        totalDebit += d;
        totalCredit += c;
        running += d - c;
        ev.runningBalanceRial = String(running > 0n ? running : 0n);
      }

      return {
        ok: true,
        data: {
          party: {
            type: 'customer' as const,
            id: customer.id,
            name: customer.name,
            mobile: customer.mobile,
            address: customer.address,
            creditLimit: String(customer.creditLimit ?? 0n),
            isWholesalePartner: Boolean(customer.isWholesalePartner),
            partnerDiscountPercent: customer.partnerDiscountPercent ?? 0,
          },
          summary: {
            totalDebitRial: String(totalDebit),
            totalCreditRial: String(totalCredit),
            balanceRial: String(totalDebit > totalCredit ? totalDebit - totalCredit : 0n),
          },
          events,
          installmentPlans: customer.installmentPlans,
        },
      };
    }

    const supplier = await this.prisma.supplier.findUnique({
      where: { id: partyId },
      include: {
        purchases: {
          where: { status: 'issued' },
          orderBy: { issuedAt: 'asc' },
          select: { id: true, number: true, total: true, paidAmount: true, issuedAt: true },
        },
        supplierPayments: {
          orderBy: { paidAt: 'asc' },
          select: { id: true, amount: true, method: true, notes: true, paidAt: true },
        },
      },
    });
    if (!supplier) throw new NotFoundException('تأمین‌کننده یافت نشد');
    const events: Array<{
      date: Date;
      type: 'purchase' | 'payment';
      refId: string;
      title: string;
      creditRial: string; // بستانکار (طلب تأمین‌کننده)
      debitRial: string; // بدهکار (پرداخت فروشگاه)
      runningBalanceRial: string;
    }> = [];
    for (const p of supplier.purchases) {
      events.push({
        date: p.issuedAt,
        type: 'purchase',
        refId: p.id,
        title: `فاکتور خرید ${p.number}`,
        creditRial: String(p.total),
        debitRial: '0',
        runningBalanceRial: '0',
      });
    }
    for (const pay of supplier.supplierPayments) {
      events.push({
        date: pay.paidAt,
        type: 'payment',
        refId: pay.id,
        title: `پرداخت به تأمین‌کننده (${pay.method})${pay.notes ? ` — ${pay.notes}` : ''}`,
        creditRial: '0',
        debitRial: String(pay.amount),
        runningBalanceRial: '0',
      });
    }
    events.sort((a, b) => a.date.getTime() - b.date.getTime());
    let running = 0n;
    let totalBilled = 0n;
    let totalPaid = 0n;
    for (const ev of events) {
      const c = BigInt(ev.creditRial);
      const d = BigInt(ev.debitRial);
      totalBilled += c;
      totalPaid += d;
      running += c - d;
      ev.runningBalanceRial = String(running > 0n ? running : 0n);
    }

    return {
      ok: true,
      data: {
        party: {
          type: 'supplier' as const,
          id: supplier.id,
          name: supplier.name,
          mobile: supplier.mobile || supplier.phone || '',
          address: supplier.address,
        },
        summary: {
          totalBilledRial: String(totalBilled),
          totalPaidRial: String(totalPaid),
          balanceRial: String(totalBilled > totalPaid ? totalBilled - totalPaid : 0n),
        },
        events,
      },
    };
  }

  /** Record a direct customer settlement / ledger entry (دریافت وجه دفتر معین). */
  async recordLedgerPayment(
    input: {
      customerId: string;
      amount: number | string;
      method?: 'cash' | 'card' | 'transfer' | 'credit';
      notes?: string;
      invoiceId?: string;
    },
    actorId: string,
    ip?: string,
  ) {
    const cleaned = toAsciiDigits(String(input.amount ?? '')).replace(/\D/g, '');
    const amount = cleaned ? BigInt(cleaned) : 0n;
    if (amount <= 0n) throw new BadRequestException('مبلغ دریافتی باید مثبت باشد');
    const method = input.method ?? 'cash';
    if (!['cash', 'card', 'transfer', 'credit'].includes(method))
      throw new BadRequestException('روش پرداخت نامعتبر است');

    return this.prisma.$transaction(async (tx) => {
      const customer = await tx.customer.findUnique({ where: { id: input.customerId } });
      if (!customer) throw new NotFoundException('مشتری یافت نشد');

      let remaining = amount;
      let linkedInvoiceId: string | null = input.invoiceId || null;

      if (linkedInvoiceId) {
        const inv = await tx.invoice.findUnique({ where: { id: linkedInvoiceId } });
        if (!inv || inv.status !== 'issued') throw new NotFoundException('فاکتور یافت نشد');
        const debt = inv.total - inv.paidAmount;
        if (debt > 0n) {
          const applied = remaining > debt ? debt : remaining;
          const nextPaid = inv.paidAmount + applied;
          await tx.invoice.update({
            where: { id: inv.id },
            data: {
              paidAmount: nextPaid,
              paymentStatus: nextPaid >= inv.total ? 'paid' : 'partial',
              paidAt: nextPaid >= inv.total ? new Date() : inv.paidAt,
            },
          });
          remaining -= applied;
        }
      } else {
        // Auto-allocate to oldest unpaid issued invoices first
        const unpaidInvoices = await tx.invoice.findMany({
          where: { customerId: customer.id, status: 'issued', paymentStatus: { in: ['unpaid', 'partial'] } },
          orderBy: { issuedAt: 'asc' },
        });
        for (const inv of unpaidInvoices) {
          if (remaining <= 0n) break;
          const debt = inv.total - inv.paidAmount;
          if (debt <= 0n) continue;
          const applied = remaining > debt ? debt : remaining;
          const nextPaid = inv.paidAmount + applied;
          await tx.invoice.update({
            where: { id: inv.id },
            data: {
              paidAmount: nextPaid,
              paymentStatus: nextPaid >= inv.total ? 'paid' : 'partial',
              paidAt: nextPaid >= inv.total ? new Date() : inv.paidAt,
            },
          });
          if (!linkedInvoiceId) linkedInvoiceId = inv.id;
          remaining -= applied;
        }
      }

      const payment = await tx.customerPayment.create({
        data: {
          customerId: customer.id,
          invoiceId: linkedInvoiceId,
          amount,
          method,
          notes: input.notes?.trim() || 'ثبت دریافت دفتر معین',
          receivedById: actorId,
        },
      });

      await writeAudit(tx, {
        userId: actorId,
        ip,
        action: 'create',
        entityType: 'customer_payment',
        entityId: payment.id,
        after: { customerId: customer.id, amount: String(amount), method },
      });

      return { ok: true, data: payment };
    });
  }

  /** 2. Unified Checks Register (دفتر چک‌های دریافتی و پرداختی). */
  async checksRegister(query?: {
    direction?: 'received' | 'issued' | 'all';
    status?: 'pending' | 'cleared' | 'bounced' | 'cancelled' | 'all';
    horizon?: 'overdue' | 'today' | 'next7days' | 'all';
  }) {
    const direction = query?.direction ?? 'all';
    const statusFilter = query?.status && query.status !== 'all' ? query.status : undefined;
    const horizon = query?.horizon ?? 'all';

    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const todayEnd = new Date(todayStart.getTime() + 86_400_000);
    const next7End = new Date(todayStart.getTime() + 7 * 86_400_000);

    const [receivedChecks, issuedChecks] = await Promise.all([
      direction === 'issued'
        ? Promise.resolve([])
        : this.prisma.paymentCheck.findMany({
            where: statusFilter ? { status: statusFilter } : undefined,
            orderBy: { dueDate: 'asc' },
            include: {
              payment: {
                include: {
                  invoice: {
                    select: { id: true, number: true, customerName: true, customerMobile: true, customerId: true },
                  },
                },
              },
            },
          }),
      direction === 'received'
        ? Promise.resolve([])
        : this.prisma.supplierCheck.findMany({
            where: statusFilter ? { status: statusFilter } : undefined,
            orderBy: { dueDate: 'asc' },
            include: {
              payment: {
                include: {
                  supplier: { select: { id: true, name: true, mobile: true, phone: true } },
                  invoice: { select: { id: true, number: true } },
                },
              },
            },
          }),
    ]);

    const rows = [
      ...receivedChecks.map((c) => {
        const due = new Date(c.dueDate);
        const isOverdue = c.status === 'pending' && due < todayStart;
        const isToday = c.status === 'pending' && due >= todayStart && due < todayEnd;
        return {
          id: c.id,
          source: 'received' as const,
          direction: 'received' as const,
          checkNumber: c.checkNumber ?? null,
          bank: c.bank ?? null,
          branch: c.branch ?? null,
          amount: String(c.amount),
          dueDate: c.dueDate,
          status: c.status,
          isOverdue,
          isToday,
          daysUntilDue: Math.round((due.getTime() - todayStart.getTime()) / 86_400_000),
          partyName: c.payment.invoice.customerName ?? 'مشتری',
          partyMobile: c.payment.invoice.customerMobile ?? null,
          partyId: c.payment.invoice.customerId ?? null,
          invoiceId: c.payment.invoice.id,
          invoiceNumber: c.payment.invoice.number,
          notes: c.notes ?? null,
        };
      }),
      ...issuedChecks.map((c) => {
        const due = new Date(c.dueDate);
        const isOverdue = c.status === 'pending' && due < todayStart;
        const isToday = c.status === 'pending' && due >= todayStart && due < todayEnd;
        return {
          id: c.id,
          source: 'issued' as const,
          direction: 'issued' as const,
          checkNumber: c.checkNumber ?? null,
          bank: c.bank ?? null,
          branch: c.branch ?? null,
          amount: String(c.amount),
          dueDate: c.dueDate,
          status: c.status,
          isOverdue,
          isToday,
          daysUntilDue: Math.round((due.getTime() - todayStart.getTime()) / 86_400_000),
          partyName: c.payment.supplier.name,
          partyMobile: c.payment.supplier.mobile || c.payment.supplier.phone || null,
          partyId: c.payment.supplier.id,
          invoiceId: c.payment.invoice.id,
          invoiceNumber: c.payment.invoice.number,
          notes: null,
        };
      }),
    ].sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime());

    const filtered = rows.filter((r) => {
      if (horizon === 'overdue') return r.isOverdue;
      if (horizon === 'today') return r.isToday;
      if (horizon === 'next7days') return r.status === 'pending' && new Date(r.dueDate) <= next7End;
      return true;
    });

    const pendingReceived = rows.filter((r) => r.direction === 'received' && r.status === 'pending');
    const pendingIssued = rows.filter((r) => r.direction === 'issued' && r.status === 'pending');
    const overdueAll = rows.filter((r) => r.isOverdue);
    const dueSoon7 = rows.filter((r) => r.status === 'pending' && new Date(r.dueDate) <= next7End);

    return {
      ok: true,
      data: {
        summary: {
          pendingReceivedCount: pendingReceived.length,
          pendingReceivedAmount: String(pendingReceived.reduce((s, r) => s + BigInt(r.amount), 0n)),
          pendingIssuedCount: pendingIssued.length,
          pendingIssuedAmount: String(pendingIssued.reduce((s, r) => s + BigInt(r.amount), 0n)),
          overdueCount: overdueAll.length,
          overdueAmount: String(overdueAll.reduce((s, r) => s + BigInt(r.amount), 0n)),
          dueNext7DaysCount: dueSoon7.length,
          dueNext7DaysAmount: String(dueSoon7.reduce((s, r) => s + BigInt(r.amount), 0n)),
        },
        rows: filtered,
      },
    };
  }

  /** Update check status (received OR issued) from unified checks register. */
  async updateCheckStatus(
    source: 'received' | 'issued',
    checkId: string,
    status: 'pending' | 'cleared' | 'bounced' | 'cancelled',
    actorId?: string,
    ip?: string,
  ) {
    if (!['pending', 'cleared', 'bounced', 'cancelled'].includes(status))
      throw new BadRequestException('وضعیت چک معتبر نیست');
    const now = new Date();
    if (source === 'received') {
      const existing = await this.prisma.paymentCheck.findUnique({ where: { id: checkId } });
      if (!existing) throw new NotFoundException('چک دریافتی یافت نشد');
      const updated = await this.prisma.paymentCheck.update({
        where: { id: checkId },
        data: {
          status,
          clearedAt: status === 'cleared' ? now : null,
          bouncedAt: status === 'bounced' ? now : null,
        },
      });
      if (actorId)
        await writeAudit(this.prisma as never, {
          userId: actorId,
          ip,
          action: 'update',
          entityType: 'payment_check',
          entityId: checkId,
          before: { status: existing.status },
          after: { status },
        });
      return { ok: true, data: updated };
    }
    const existing = await this.prisma.supplierCheck.findUnique({ where: { id: checkId } });
    if (!existing) throw new NotFoundException('چک پرداختی یافت نشد');
    const updated = await this.prisma.supplierCheck.update({
      where: { id: checkId },
      data: {
        status,
        clearedAt: status === 'cleared' ? now : null,
        bouncedAt: status === 'bounced' ? now : null,
      },
    });
    if (actorId)
      await writeAudit(this.prisma as never, {
        userId: actorId,
        ip,
        action: 'update',
        entityType: 'supplier_check',
        entityId: checkId,
        before: { status: existing.status },
        after: { status },
      });
    return { ok: true, data: updated };
  }

  /** Send check due-date reminder via Telegram and/or SMS (single check OR automatic batch for due/overdue checks). */
  async sendCheckReminder(input: {
    source?: 'received' | 'issued';
    checkId?: string;
    sendToTelegram?: boolean;
    sendToSms?: boolean;
    horizonDays?: number;
  }) {
    const horizonDays = Math.max(0, Math.min(30, Number(input.horizonDays ?? 3)));
    const register = await this.checksRegister({ status: 'pending', horizon: 'all' });
    const targetChecks = register.data.rows.filter((r) => {
      if (input.checkId) return r.id === input.checkId && (!input.source || r.source === input.source);
      return r.daysUntilDue <= horizonDays;
    });

    if (!targetChecks.length) {
      return {
        ok: true,
        data: { matchedChecks: 0, message: 'چک سررسید نزدیک یا معوقی برای یادآوری یافت نشد.', deliveries: [] },
      };
    }

    const sendToTelegram = input.sendToTelegram ?? true;
    const sendToSms = Boolean(input.sendToSms);
    const faDate = (d: Date | string) => new Date(d).toLocaleDateString('fa-IR');
    const deliveries: Array<{ target: string; results: Array<{ channel: string; sent: boolean; error?: string }> }> = [];

    // Consolidated Telegram digest to store management
    if (sendToTelegram && this.notifications) {
      const lines = targetChecks.slice(0, 15).map((c) => {
        const kind = c.direction === 'received' ? 'دریافتی' : 'پرداختی';
        const timing = c.isOverdue
          ? `${Math.abs(c.daysUntilDue)} روز گذشته`
          : c.isToday
            ? 'سررسید امروز'
            : `${c.daysUntilDue} روز دیگر`;
        return `• [${kind}] ${c.partyName} — ${formatRial(c.amount)} — سررسید ${faDate(c.dueDate)} (${timing})${c.bank ? ` — ${c.bank}` : ''}`;
      });
      const digest = `یادآور سررسید چک‌های فروشگاه سلیم‌وند\n\n${lines.join('\n')}`;
      const res = await this.notifications.sendDirectMessage({ channels: ['telegram'], message: digest });
      deliveries.push({ target: 'telegram:store', results: res.results });
    }

    // Individual SMS to customers with received checks (or supplier if mobile present)
    if (sendToSms && this.notifications) {
      for (const c of targetChecks.slice(0, 20)) {
        if (!c.partyMobile) continue;
        const msg =
          c.direction === 'received'
            ? `${c.partyName} عزیز، یادآوری چک به مبلغ ${formatRial(c.amount)} به شماره ${c.checkNumber || c.invoiceNumber} با سررسید ${faDate(c.dueDate)} در فروشگاه لوازم یدکی سلیم‌وند میاندوآب.`
            : `یادآوری چک پرداختی به ${c.partyName} به مبلغ ${formatRial(c.amount)} با سررسید ${faDate(c.dueDate)} (فروشگاه سلیم‌وند).`;
        const res = await this.notifications.sendDirectMessage({
          channels: ['sms'],
          mobile: c.partyMobile,
          message: msg,
          template: 'check.reminder',
        });
        deliveries.push({ target: `${c.partyName} (${c.partyMobile})`, results: res.results });
      }
    }

    return {
      ok: true,
      data: {
        matchedChecks: targetChecks.length,
        message: `یادآوری برای ${targetChecks.length} چک آماده و ارسال شد.`,
        checks: targetChecks,
        deliveries,
      },
    };
  }

  /** 3. Real Net Profit & Loss (سود و زیان خالص به تفکیک دسته‌بندی، برند، تأمین‌کننده و فروشنده). */
  async netProfitAndLoss(fromStr?: string, toStr?: string) {
    const from = parseIsoDate(fromStr);
    const to = parseIsoDate(toStr);
    let toEnd: Date | undefined;
    if (to) {
      toEnd = new Date(to);
      toEnd.setUTCHours(23, 59, 59, 999);
    }

    const dateFilter =
      from || toEnd
        ? { issuedAt: { ...(from ? { gte: from } : {}), ...(toEnd ? { lte: toEnd } : {}) } }
        : undefined;
    const createdFilter =
      from || toEnd
        ? { createdAt: { ...(from ? { gte: from } : {}), ...(toEnd ? { lte: toEnd } : {}) } }
        : undefined;

    const [invoices, returns, users, treasury] = await Promise.all([
      this.prisma.invoice.findMany({
        where: { status: 'issued', ...dateFilter },
        include: {
          items: {
            include: {
              inventoryItem: {
                select: {
                  purchasePrice: true,
                  product: { select: { category: { select: { id: true, name: true } } } },
                  brand: { select: { id: true, name: true } },
                  supplier: { select: { id: true, name: true } },
                },
              },
            },
          },
        },
      }),
      this.prisma.returnRecord.findMany({
        where: createdFilter ? { createdAt: createdFilter.createdAt } : undefined,
        include: {
          invoiceItem: {
            include: {
              inventoryItem: {
                select: {
                  purchasePrice: true,
                  product: { select: { category: { select: { id: true, name: true } } } },
                  brand: { select: { id: true, name: true } },
                  supplier: { select: { id: true, name: true } },
                },
              },
            },
          },
        },
      }),
      this.prisma.user.findMany({ select: { id: true, name: true, username: true } }),
      this.readTreasuryStore(),
    ]);

    const userMap = new Map(users.map((u) => [u.id, u.name || u.username]));

    type Bucket = {
      key: string;
      label: string;
      qtySold: number;
      revenueRial: bigint;
      cogsRial: bigint;
      grossProfitRial: bigint;
      marginPercent: number;
    };
    const makeBucketMap = () => new Map<string, Bucket>();
    const addTo = (
      map: Map<string, Bucket>,
      key: string,
      label: string,
      qty: number,
      revenue: bigint,
      cogs: bigint,
    ) => {
      const cur = map.get(key) ?? {
        key,
        label,
        qtySold: 0,
        revenueRial: 0n,
        cogsRial: 0n,
        grossProfitRial: 0n,
        marginPercent: 0,
      };
      cur.qtySold += qty;
      cur.revenueRial += revenue;
      cur.cogsRial += cogs;
      cur.grossProfitRial += revenue - cogs;
      cur.marginPercent =
        cur.revenueRial > 0n
          ? Math.round((Number(cur.grossProfitRial) * 100) / Number(cur.revenueRial))
          : 0;
      map.set(key, cur);
    };

    const byCategory = makeBucketMap();
    const byBrand = makeBucketMap();
    const bySupplier = makeBucketMap();
    const bySeller = makeBucketMap();

    let grossSalesRial = 0n;
    let totalCogsRial = 0n;
    let totalDiscountRial = 0n;
    let totalReturnsRial = 0n;
    let returnedCogsRial = 0n;

    for (const inv of invoices) {
      totalDiscountRial += inv.discount;
      const sellerKey = inv.issuedById || 'unknown';
      const sellerLabel = userMap.get(sellerKey) ?? 'فروشنده نامشخص';
      let invDiscountAllocated = 0n;
      const invSub = inv.subtotal > 0n ? inv.subtotal : inv.total + inv.discount;
      for (let idx = 0; idx < inv.items.length; idx += 1) {
        const line = inv.items[idx];
        const lineDiscount =
          inv.discount > 0n && invSub > 0n
            ? idx === inv.items.length - 1
              ? inv.discount - invDiscountAllocated
              : (line.lineTotal * inv.discount) / invSub
            : 0n;
        invDiscountAllocated += lineDiscount;
        const netRev = line.lineTotal > lineDiscount ? line.lineTotal - lineDiscount : 0n;
        const unitCost = line.inventoryItem?.purchasePrice ?? 0n;
        const lineCogs = unitCost * BigInt(line.quantity);

        grossSalesRial += netRev;
        totalCogsRial += lineCogs;

        const catKey = line.inventoryItem?.product?.category?.id ?? 'uncat';
        const catLabel = line.inventoryItem?.product?.category?.name ?? 'بدون دسته‌بندی';
        addTo(byCategory, catKey, catLabel, line.quantity, netRev, lineCogs);

        const brandKey = line.inventoryItem?.brand?.id ?? 'nobrand';
        const brandLabel = line.inventoryItem?.brand?.name ?? 'متفرقه / بدون برند';
        addTo(byBrand, brandKey, brandLabel, line.quantity, netRev, lineCogs);

        const supKey = line.inventoryItem?.supplier?.id ?? 'nosup';
        const supLabel = line.inventoryItem?.supplier?.name ?? 'بدون تأمین‌کننده';
        addTo(bySupplier, supKey, supLabel, line.quantity, netRev, lineCogs);

        addTo(bySeller, sellerKey, sellerLabel, line.quantity, netRev, lineCogs);
      }
    }

    for (const ret of returns) {
      const refund = ret.refundAmount;
      totalReturnsRial += refund;
      const unitCost = ret.invoiceItem.inventoryItem?.purchasePrice ?? 0n;
      const retCost = unitCost * BigInt(ret.quantity);
      returnedCogsRial += retCost;

      const catKey = ret.invoiceItem.inventoryItem?.product?.category?.id ?? 'uncat';
      const catLabel = ret.invoiceItem.inventoryItem?.product?.category?.name ?? 'بدون دسته‌بندی';
      addTo(byCategory, catKey, catLabel, -ret.quantity, -refund, -retCost);

      const brandKey = ret.invoiceItem.inventoryItem?.brand?.id ?? 'nobrand';
      const brandLabel = ret.invoiceItem.inventoryItem?.brand?.name ?? 'متفرقه / بدون برند';
      addTo(byBrand, brandKey, brandLabel, -ret.quantity, -refund, -retCost);

      const supKey = ret.invoiceItem.inventoryItem?.supplier?.id ?? 'nosup';
      const supLabel = ret.invoiceItem.inventoryItem?.supplier?.name ?? 'بدون تأمین‌کننده';
      addTo(bySupplier, supKey, supLabel, -ret.quantity, -refund, -retCost);
    }

    // Operating expenses from cashbox treasury store in the selected date range
    const fromIso = from ? from.toISOString().slice(0, 10) : '';
    const toIso = to ? to.toISOString().slice(0, 10) : '';
    const expensesInRange = (treasury.entries ?? []).filter((e) => {
      if (e.type !== 'expense') return false;
      const d = String(e.date ?? '').slice(0, 10);
      if (fromIso && d < fromIso) return false;
      if (toIso && d > toIso) return false;
      return true;
    });
    const otherIncomeInRange = (treasury.entries ?? []).filter((e) => {
      if (e.type !== 'income') return false;
      const d = String(e.date ?? '').slice(0, 10);
      if (fromIso && d < fromIso) return false;
      if (toIso && d > toIso) return false;
      return true;
    });

    const operatingExpensesRial = expensesInRange.reduce((s, e) => s + BigInt(Math.round(Number(e.amount ?? 0))), 0n);
    const otherIncomeRial = otherIncomeInRange.reduce((s, e) => s + BigInt(Math.round(Number(e.amount ?? 0))), 0n);
    const expensesByCategory = new Map<string, bigint>();
    for (const exp of expensesInRange) {
      const cat = exp.category || 'سایر هزینه‌ها';
      expensesByCategory.set(cat, (expensesByCategory.get(cat) ?? 0n) + BigInt(Math.round(Number(exp.amount ?? 0))));
    }

    const netSalesRial = grossSalesRial - totalReturnsRial;
    const netCogsRial = totalCogsRial - returnedCogsRial;
    const grossProfitRial = netSalesRial - netCogsRial;
    const netProfitRial = grossProfitRial + otherIncomeRial - operatingExpensesRial;
    const grossMarginPercent = netSalesRial > 0n ? Math.round((Number(grossProfitRial) * 100) / Number(netSalesRial)) : 0;
    const netMarginPercent = netSalesRial > 0n ? Math.round((Number(netProfitRial) * 100) / Number(netSalesRial)) : 0;

    const serializeBuckets = (m: Map<string, Bucket>) =>
      [...m.values()]
        .sort((a, b) => Number(b.grossProfitRial - a.grossProfitRial))
        .map((b) => ({
          key: b.key,
          label: b.label,
          qtySold: b.qtySold,
          revenueRial: String(b.revenueRial),
          cogsRial: String(b.cogsRial),
          grossProfitRial: String(b.grossProfitRial),
          marginPercent: b.marginPercent,
        }));

    return {
      ok: true,
      data: {
        period: { from: fromStr ?? null, to: toStr ?? null, invoiceCount: invoices.length, returnCount: returns.length },
        summary: {
          grossSalesRial: String(grossSalesRial),
          discountRial: String(totalDiscountRial),
          returnsRial: String(totalReturnsRial),
          netSalesRial: String(netSalesRial),
          cogsRial: String(netCogsRial),
          grossProfitRial: String(grossProfitRial),
          grossMarginPercent,
          otherIncomeRial: String(otherIncomeRial),
          operatingExpensesRial: String(operatingExpensesRial),
          netProfitRial: String(netProfitRial),
          netMarginPercent,
        },
        expensesByCategory: [...expensesByCategory.entries()].map(([category, amount]) => ({
          category,
          amountRial: String(amount),
        })),
        byCategory: serializeBuckets(byCategory),
        byBrand: serializeBuckets(byBrand),
        bySupplier: serializeBuckets(bySupplier),
        bySeller: serializeBuckets(bySeller),
      },
    };
  }

  /** 4. Installments & Daki (نسیه / دفتر دَکی و اقساط با سقف اعتبار). */
  async dakiDashboard() {
    const now = new Date();
    const [customers, plans] = await Promise.all([
      this.prisma.customer.findMany({
        where: { isActive: true },
        orderBy: { name: 'asc' },
        include: {
          invoices: { where: { status: 'issued' }, select: { total: true, paidAmount: true } },
          payments: { select: { amount: true } },
          installmentPlans: {
            where: { status: 'active' },
            include: { installments: { orderBy: { sequence: 'asc' } } },
          },
        },
      }),
      this.prisma.customerInstallmentPlan.findMany({
        orderBy: { createdAt: 'desc' },
        take: 60,
        include: {
          customer: { select: { id: true, name: true, mobile: true, creditLimit: true } },
          installments: { orderBy: { sequence: 'asc' } },
        },
      }),
    ]);

    const customerBalances = customers.map((c) => {
      const totalInvoiced = c.invoices.reduce((s, i) => s + i.total, 0n);
      const totalPaid =
        c.invoices.reduce((s, i) => s + i.paidAmount, 0n) + c.payments.reduce((s, p) => s + p.amount, 0n);
      const debt = totalInvoiced > totalPaid ? totalInvoiced - totalPaid : 0n;
      const creditLimit = c.creditLimit ?? 0n;
      const overdueInst = c.installmentPlans
        .flatMap((p) => p.installments)
        .filter((i) => i.paidAmount < i.amount && i.dueDate < now);
      return {
        customerId: c.id,
        name: c.name,
        mobile: c.mobile,
        address: c.address,
        notes: c.notes,
        creditLimit: String(creditLimit),
        currentDebt: String(debt),
        availableCredit: creditLimit > 0n ? String(creditLimit > debt ? creditLimit - debt : 0n) : null,
        overCreditLimit: creditLimit > 0n && debt > creditLimit,
        isWholesalePartner: Boolean(c.isWholesalePartner),
        partnerDiscountPercent: c.partnerDiscountPercent ?? 0,
        activePlansCount: c.installmentPlans.length,
        overdueInstallmentsCount: overdueInst.length,
        hasDakiActivity: debt > 0n || creditLimit > 0n || c.installmentPlans.length > 0,
      };
    });

    const allInstallments = plans.flatMap((p) =>
      p.installments.map((i) => ({
        ...i,
        customerName: p.customer.name,
        customerMobile: p.customer.mobile,
        planTitle: p.title,
      })),
    );
    const pendingInstallments = allInstallments.filter((i) => i.paidAmount < i.amount);
    const overdueInstallments = pendingInstallments.filter((i) => i.dueDate < now);
    const upcoming7Days = pendingInstallments.filter(
      (i) => i.dueDate >= now && i.dueDate <= new Date(now.getTime() + 7 * 86_400_000),
    );

    return {
      ok: true,
      data: {
        summary: {
          totalDakiDebtRial: String(customerBalances.reduce((s, c) => s + BigInt(c.currentDebt), 0n)),
          customersWithDebtCount: customerBalances.filter((c) => BigInt(c.currentDebt) > 0n).length,
          overCreditLimitCount: customerBalances.filter((c) => c.overCreditLimit).length,
          activePlansCount: plans.filter((p) => p.status === 'active').length,
          overdueInstallmentsCount: overdueInstallments.length,
          overdueInstallmentsRial: String(overdueInstallments.reduce((s, i) => s + (i.amount - i.paidAmount), 0n)),
          upcoming7DaysCount: upcoming7Days.length,
          upcoming7DaysRial: String(upcoming7Days.reduce((s, i) => s + (i.amount - i.paidAmount), 0n)),
        },
        customers: customerBalances.filter((c) => c.hasDakiActivity || c.isWholesalePartner),
        plans: plans.map((p) => {
          const paidTotal = p.downPayment + p.installments.reduce((s, i) => s + i.paidAmount, 0n);
          const remainingTotal = p.totalAmount > paidTotal ? p.totalAmount - paidTotal : 0n;
          return {
            ...p,
            paidTotal: String(paidTotal),
            remainingTotal: String(remainingTotal),
            overdueCount: p.installments.filter((i) => i.paidAmount < i.amount && i.dueDate < now).length,
          };
        }),
        overdueInstallments: overdueInstallments.slice(0, 30).map((i) => ({
          id: i.id,
          planId: i.planId,
          sequence: i.sequence,
          customerName: i.customerName,
          customerMobile: i.customerMobile,
          planTitle: i.planTitle,
          amount: String(i.amount),
          paidAmount: String(i.paidAmount),
          remainingAmount: String(i.amount - i.paidAmount),
          dueDate: i.dueDate,
        })),
      },
    };
  }

  /** Update customer credit limit (سقف اعتبار دکی) and wholesale partner flags. */
  async updateCustomerCredit(
    customerId: string,
    input: {
      creditLimit?: number | string;
      isWholesalePartner?: boolean;
      partnerDiscountPercent?: number;
      notes?: string;
    },
    actorId: string,
    ip?: string,
  ) {
    const customer = await this.prisma.customer.findUnique({ where: { id: customerId } });
    if (!customer) throw new NotFoundException('مشتری یافت نشد');
    const cleanedLimit =
      input.creditLimit !== undefined
        ? toAsciiDigits(String(input.creditLimit)).replace(/\D/g, '')
        : undefined;
    const nextLimit = cleanedLimit !== undefined ? BigInt(cleanedLimit || '0') : customer.creditLimit;
    const nextPartner =
      input.isWholesalePartner !== undefined ? Boolean(input.isWholesalePartner) : customer.isWholesalePartner;
    const nextDiscount =
      input.partnerDiscountPercent !== undefined
        ? Math.max(0, Math.min(70, Math.round(Number(input.partnerDiscountPercent) || 0)))
        : customer.partnerDiscountPercent;

    const updated = await this.prisma.customer.update({
      where: { id: customerId },
      data: {
        creditLimit: nextLimit >= 0n ? nextLimit : 0n,
        isWholesalePartner: nextPartner,
        partnerDiscountPercent: nextDiscount,
        ...(input.notes !== undefined ? { notes: input.notes.trim() || null } : {}),
      },
    });
    await writeAudit(this.prisma as never, {
      userId: actorId,
      ip,
      action: 'update',
      entityType: 'customer',
      entityId: customerId,
      before: {
        creditLimit: String(customer.creditLimit),
        isWholesalePartner: customer.isWholesalePartner,
        partnerDiscountPercent: customer.partnerDiscountPercent,
      },
      after: {
        creditLimit: String(updated.creditLimit),
        isWholesalePartner: updated.isWholesalePartner,
        partnerDiscountPercent: updated.partnerDiscountPercent,
      },
    });
    return { ok: true, data: updated };
  }

  /** Create a new customer installment plan (طرح اقساط با سررسید خودکار). */
  async createInstallmentPlan(
    input: {
      customerId: string;
      invoiceId?: string;
      title?: string;
      totalAmount: number | string;
      downPayment?: number | string;
      installmentCount: number;
      intervalDays?: number;
      firstDueDate?: string;
      notes?: string;
    },
    actorId: string,
    ip?: string,
  ) {
    const total = BigInt(toAsciiDigits(String(input.totalAmount ?? '')).replace(/\D/g, '') || '0');
    const downPayment = BigInt(toAsciiDigits(String(input.downPayment ?? '0')).replace(/\D/g, '') || '0');
    const count = Math.max(1, Math.min(36, Math.round(Number(input.installmentCount) || 1)));
    const intervalDays = Math.max(7, Math.min(120, Math.round(Number(input.intervalDays) || 30)));

    if (total <= 0n) throw new BadRequestException('مبلغ کل باید مثبت باشد');
    if (downPayment < 0n || downPayment > total) throw new BadRequestException('مبلغ پیش‌پرداخت معتبر نیست');

    const remaining = total - downPayment;
    const firstDue = parseIsoDate(input.firstDueDate) ?? new Date(Date.now() + intervalDays * 86_400_000);
    const basePart = remaining / BigInt(count);
    const remainder = remaining % BigInt(count);

    const customer = await this.prisma.customer.findUnique({ where: { id: input.customerId } });
    if (!customer) throw new NotFoundException('مشتری یافت نشد');

    const plan = await this.prisma.$transaction(async (tx) => {
      const created = await tx.customerInstallmentPlan.create({
        data: {
          customerId: customer.id,
          invoiceId: input.invoiceId || null,
          title: input.title?.trim() || `طرح اقساط ${customer.name} (${count} قسط)`,
          totalAmount: total,
          downPayment,
          installmentCount: count,
          intervalDays,
          status: remaining === 0n ? 'completed' : 'active',
          notes: input.notes?.trim() || null,
          createdById: actorId,
          installments: {
            create: Array.from({ length: count }, (_, idx) => {
              const dueDate = new Date(firstDue.getTime() + idx * intervalDays * 86_400_000);
              const amount = basePart + (idx === count - 1 ? remainder : 0n);
              return {
                sequence: idx + 1,
                amount,
                dueDate,
                status: 'pending',
              };
            }),
          },
        },
        include: { installments: { orderBy: { sequence: 'asc' } }, customer: true },
      });

      if (downPayment > 0n) {
        await tx.customerPayment.create({
          data: {
            customerId: customer.id,
            invoiceId: input.invoiceId || null,
            amount: downPayment,
            method: 'cash',
            notes: `پیش‌پرداخت ${created.title}`,
            receivedById: actorId,
          },
        });
      }

      await writeAudit(tx, {
        userId: actorId,
        ip,
        action: 'create',
        entityType: 'customer_installment_plan',
        entityId: created.id,
        after: { customerId: customer.id, totalAmount: String(total), downPayment: String(downPayment), count },
      });
      return created;
    });

    return { ok: true, data: plan };
  }

  /** Record payment for a specific installment (قسط). */
  async payInstallment(
    installmentId: string,
    input: { amount?: number | string; method?: 'cash' | 'card' | 'transfer' | 'credit'; notes?: string },
    actorId: string,
    ip?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const inst = await tx.customerInstallment.findUnique({
        where: { id: installmentId },
        include: { plan: true },
      });
      if (!inst) throw new NotFoundException('قسط یافت نشد');
      const remaining = inst.amount - inst.paidAmount;
      if (remaining <= 0n) throw new BadRequestException('این قسط قبلاً تسویه شده است');

      const payAmt = input.amount
        ? BigInt(toAsciiDigits(String(input.amount)).replace(/\D/g, '') || '0')
        : remaining;
      if (payAmt <= 0n || payAmt > remaining) throw new BadRequestException('مبلغ پرداخت قسط معتبر نیست');

      const nextPaid = inst.paidAmount + payAmt;
      const isFullyPaid = nextPaid >= inst.amount;
      const updatedInst = await tx.customerInstallment.update({
        where: { id: inst.id },
        data: {
          paidAmount: nextPaid,
          status: isFullyPaid ? 'paid' : 'partial',
          paidAt: isFullyPaid ? new Date() : null,
          notes: input.notes?.trim() || inst.notes,
        },
      });

      await tx.customerPayment.create({
        data: {
          customerId: inst.plan.customerId,
          invoiceId: inst.plan.invoiceId,
          amount: payAmt,
          method: input.method ?? 'cash',
          notes: input.notes?.trim() || `پرداخت قسط ${inst.sequence} از ${inst.plan.title}`,
          receivedById: actorId,
        },
      });

      const unpaidLeft = await tx.customerInstallment.count({
        where: { planId: inst.planId, status: { not: 'paid' } },
      });
      if (unpaidLeft === 0) {
        await tx.customerInstallmentPlan.update({
          where: { id: inst.planId },
          data: { status: 'completed' },
        });
      }

      await writeAudit(tx, {
        userId: actorId,
        ip,
        action: 'update',
        entityType: 'customer_installment',
        entityId: inst.id,
        after: { paidAmount: String(nextPaid), status: updatedInst.status },
      });

      return { ok: true, data: updatedInst };
    });
  }

  /** Generate and send periodic statement / debt reminder via SMS, Bale, Telegram, or WhatsApp deep link. */
  async sendCustomerStatement(
    customerId: string,
    input: {
      channels?: Array<'sms' | 'bale' | 'telegram'>;
      customNote?: string;
      dryRun?: boolean;
    },
  ) {
    const stmt = await this.partyStatement('customer', customerId);
    const stmtData = stmt.data as {
      party: { name: string; mobile: string };
      summary: { totalDebitRial: string; totalCreditRial: string; balanceRial: string };
      events: Array<{ type: string }>;
      installmentPlans?: Array<{ installments: Array<{ sequence: number; amount: bigint; paidAmount: bigint; dueDate: Date }> }>;
    };
    const party = stmtData.party;
    const balance = BigInt(stmtData.summary.balanceRial);
    const unpaidInvoicesCount = stmtData.events.filter((e) => e.type === 'invoice').length;
    const nextInst = (stmtData.installmentPlans ?? [])
      .flatMap((p) => p.installments)
      .filter((i) => i.paidAmount < i.amount)
      .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime())[0];

    const lines = [
      `صورتحساب مشتری گرامی: ${party.name}`,
      `فروشگاه لوازم یدکی خودرو سلیم‌وند (میاندوآب)`,
      `تعداد فاکتورها: ${unpaidInvoicesCount.toLocaleString('fa-IR')}`,
      `مجموع خرید: ${formatRial(stmtData.summary.totalDebitRial)}`,
      `مجموع پرداختی: ${formatRial(stmtData.summary.totalCreditRial)}`,
      `مانده بدهی قابل تسویه: ${formatRial(balance)}`,
    ];
    if (nextInst) {
      lines.push(
        `نزدیک‌ترین سررسید قسط: قسط ${nextInst.sequence} به مبلغ ${formatRial(BigInt(nextInst.amount) - BigInt(nextInst.paidAmount))} در تاریخ ${new Date(nextInst.dueDate).toLocaleDateString('fa-IR')}`,
      );
    }
    if (input.customNote?.trim()) lines.push(`یادداشت: ${input.customNote.trim()}`);
    lines.push('جهت تسویه یا استعلام با شماره فروشگاه تماس بگیرید.');

    const message = lines.join('\n');
    const normalizedPhone = party.mobile.replace(/\D/g, '');
    const intlPhone = normalizedPhone.startsWith('0') ? `98${normalizedPhone.slice(1)}` : normalizedPhone;
    const whatsappUrl = `https://wa.me/${intlPhone}?text=${encodeURIComponent(message)}`;
    const baleUrl = `https://ble.ir/${intlPhone}`;

    if (input.dryRun || !this.notifications) {
      return { ok: true, data: { message, whatsappUrl, baleUrl, deliveries: [] } };
    }

    const channels = input.channels?.length ? input.channels : (['sms'] as const);
    const deliveries: Array<{ channel: string; configured: boolean; sent: boolean; error?: string }> = [];
    for (const ch of channels) {
      if (ch === 'sms' && !party.mobile) {
        deliveries.push({ channel: 'sms', configured: true, sent: false, error: 'شماره موبایل مشتری ثبت نشده است' });
        continue;
      }
      const res = await this.notifications.sendDirectMessage({
        channels: [ch],
        mobile: party.mobile,
        message,
        template: 'customer.statement',
      });
      deliveries.push(...res.results);
    }

    return {
      ok: true,
      data: { message, whatsappUrl, baleUrl, deliveries },
    };
  }
}
