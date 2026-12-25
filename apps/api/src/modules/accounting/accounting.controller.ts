import { Body, Controller, Get, Param, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { RolesGuard } from '../../common/auth/roles.guard';
import { Roles } from '../../common/auth/roles.decorator';
import { AccountingService } from './accounting.service';

type AuthRequest = Request & { user?: { id?: string; name?: string; username?: string } };

@Controller('accounting')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('super_admin', 'manager', 'accountant')
export class AccountingController {
  constructor(private readonly accounting: AccountingService) {}

  @Get('ledger')
  peopleLedger(
    @Query('partyType') partyType?: 'customer' | 'supplier' | 'all',
    @Query('q') q?: string,
    @Query('filter') filter?: 'all' | 'debtor' | 'creditor' | 'overlimit',
  ) {
    return this.accounting.peopleLedger({ partyType, q, filter });
  }

  @Get('ledger/:partyType/:partyId')
  partyStatement(
    @Param('partyType') partyType: 'customer' | 'supplier',
    @Param('partyId') partyId: string,
  ) {
    return this.accounting.partyStatement(partyType === 'supplier' ? 'supplier' : 'customer', partyId);
  }

  @Post('ledger/payment')
  @Roles('super_admin', 'manager', 'accountant', 'seller')
  recordLedgerPayment(
    @Body()
    body: {
      customerId?: string;
      amount?: number | string;
      method?: 'cash' | 'card' | 'transfer' | 'credit';
      notes?: string;
      invoiceId?: string;
    },
    @Req() req: AuthRequest,
  ) {
    return this.accounting.recordLedgerPayment(
      {
        customerId: body?.customerId ?? '',
        amount: body?.amount ?? 0,
        method: body?.method ?? 'cash',
        notes: body?.notes,
        invoiceId: body?.invoiceId,
      },
      req.user?.id ?? '',
      req.ip,
    );
  }

  @Get('checks')
  checksRegister(
    @Query('direction') direction?: 'received' | 'issued' | 'all',
    @Query('status') status?: 'pending' | 'cleared' | 'bounced' | 'cancelled' | 'all',
    @Query('horizon') horizon?: 'overdue' | 'today' | 'next7days' | 'all',
  ) {
    return this.accounting.checksRegister({ direction, status, horizon });
  }

  @Patch('checks/:source/:checkId/status')
  updateCheckStatus(
    @Param('source') source: 'received' | 'issued',
    @Param('checkId') checkId: string,
    @Body() body: { status?: 'pending' | 'cleared' | 'bounced' | 'cancelled' },
    @Req() req: AuthRequest,
  ) {
    return this.accounting.updateCheckStatus(
      source === 'issued' ? 'issued' : 'received',
      checkId,
      body?.status ?? 'cleared',
      req.user?.id,
      req.ip,
    );
  }

  @Post('checks/remind')
  sendCheckReminder(
    @Body()
    body: {
      source?: 'received' | 'issued';
      checkId?: string;
      sendToTelegram?: boolean;
      sendToSms?: boolean;
      horizonDays?: number;
    },
  ) {
    return this.accounting.sendCheckReminder(body ?? {});
  }

  @Post('checks/auto-remind')
  autoRemindChecks(@Body() body: { horizonDays?: number; sendToSms?: boolean }) {
    return this.accounting.sendCheckReminder({
      sendToTelegram: true,
      sendToSms: Boolean(body?.sendToSms),
      horizonDays: body?.horizonDays ?? 3,
    });
  }

  @Get('pnl')
  netPnl(@Query('from') from?: string, @Query('to') to?: string) {
    return this.accounting.netProfitAndLoss(from, to);
  }

  @Get('daki')
  dakiDashboard() {
    return this.accounting.dakiDashboard();
  }

  @Put('customers/:id/credit')
  @Roles('super_admin', 'manager', 'accountant', 'seller')
  updateCustomerCredit(
    @Param('id') id: string,
    @Body()
    body: {
      creditLimit?: number | string;
      isWholesalePartner?: boolean;
      partnerDiscountPercent?: number;
      notes?: string;
    },
    @Req() req: AuthRequest,
  ) {
    return this.accounting.updateCustomerCredit(id, body ?? {}, req.user?.id ?? '', req.ip);
  }

  @Post('installments')
  createInstallment(
    @Body()
    body: {
      customerId?: string;
      invoiceId?: string;
      title?: string;
      totalAmount?: number | string;
      downPayment?: number | string;
      installmentCount?: number;
      intervalDays?: number;
      firstDueDate?: string;
      notes?: string;
    },
    @Req() req: AuthRequest,
  ) {
    return this.accounting.createInstallmentPlan(
      {
        customerId: body?.customerId ?? '',
        invoiceId: body?.invoiceId,
        title: body?.title,
        totalAmount: body?.totalAmount ?? 0,
        downPayment: body?.downPayment ?? 0,
        installmentCount: body?.installmentCount ?? 1,
        intervalDays: body?.intervalDays ?? 30,
        firstDueDate: body?.firstDueDate,
        notes: body?.notes,
      },
      req.user?.id ?? '',
      req.ip,
    );
  }

  @Post('installments/:id/pay')
  @Roles('super_admin', 'manager', 'accountant', 'seller')
  payInstallment(
    @Param('id') id: string,
    @Body() body: { amount?: number | string; method?: 'cash' | 'card' | 'transfer' | 'credit'; notes?: string },
    @Req() req: AuthRequest,
  ) {
    return this.accounting.payInstallment(id, body ?? {}, req.user?.id ?? '', req.ip);
  }

  @Post('customers/:id/statement-send')
  @Roles('super_admin', 'manager', 'accountant', 'seller')
  sendCustomerStatement(
    @Param('id') id: string,
    @Body() body: { channels?: Array<'sms' | 'bale' | 'telegram'>; customNote?: string; dryRun?: boolean },
  ) {
    return this.accounting.sendCustomerStatement(id, body ?? {});
  }
}
