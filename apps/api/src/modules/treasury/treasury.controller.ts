import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { RolesGuard } from '../../common/auth/roles.guard';
import { Roles } from '../../common/auth/roles.decorator';
import { TreasuryService } from './treasury.service';
import type {
  CreateCashboxEntryInput,
  SaveDailyClosingInput,
  SetOpeningBalanceInput,
  UpdateCashboxEntryInput,
} from './treasury.service';

type AuthenticatedRequest = Request & {
  user?: { id?: string; name?: string; username?: string };
};

@Controller('treasury')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('manager', 'accountant')
export class TreasuryController {
  constructor(private readonly treasury: TreasuryService) {}

  @Get('cashbox')
  @Get('cashbox/summary')
  cashbox(@Query('from') from?: string, @Query('to') to?: string) {
    return this.treasury.cashboxSummary(from, to);
  }

  @Post('entries')
  createEntry(@Body() body: CreateCashboxEntryInput, @Req() request: AuthenticatedRequest) {
    return this.treasury.createEntry(body, {
      userId: request.user?.id,
      userName: request.user?.name ?? request.user?.username,
      ip: request.ip,
    });
  }

  @Patch('entries/:id')
  updateEntry(
    @Param('id') id: string,
    @Body() body: UpdateCashboxEntryInput,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.treasury.updateEntry(id, body, {
      userId: request.user?.id,
      userName: request.user?.name ?? request.user?.username,
      ip: request.ip,
    });
  }

  @Delete('entries/:id')
  deleteEntry(@Param('id') id: string, @Req() request: AuthenticatedRequest) {
    return this.treasury.deleteEntry(id, {
      userId: request.user?.id,
      userName: request.user?.name ?? request.user?.username,
      ip: request.ip,
    });
  }

  @Put('opening-balance')
  setOpeningBalance(
    @Body() body: SetOpeningBalanceInput,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.treasury.setOpeningBalance(body, {
      userId: request.user?.id,
      userName: request.user?.name ?? request.user?.username,
      ip: request.ip,
    });
  }

  @Post('daily-close')
  saveDailyClosing(
    @Body() body: SaveDailyClosingInput,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.treasury.saveDailyClosing(body, {
      userId: request.user?.id,
      userName: request.user?.name ?? request.user?.username,
      ip: request.ip,
    });
  }

  @Get('export')
  @Get('cashbox/export')
  async exportCsv(
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @Res() response: Response,
  ) {
    const csv = await this.treasury.exportCsv(from, to);
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader('Content-Disposition', 'attachment; filename="salimvand-cashbox.csv"');
    return response.send(`﻿${csv}`);
  }
}
