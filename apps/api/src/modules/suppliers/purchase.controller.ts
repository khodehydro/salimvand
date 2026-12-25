import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Optional,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { RolesGuard } from '../../common/auth/roles.guard';
import { Roles } from '../../common/auth/roles.decorator';
import { PurchaseService } from './purchase.service';
import { ReorderSuggestionsService } from '../inventory/reorder-suggestions.service';
import { CreatePurchaseDto, SupplierPaymentDto } from './purchase.dto';

type AuthRequest = Request & { user?: { id: string } };
@Controller('purchases')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('super_admin', 'manager', 'accountant')
export class PurchaseController {
  constructor(
    private readonly purchases: PurchaseService,
    @Optional() private readonly reorder?: ReorderSuggestionsService,
  ) {}
  @Get() list(@Query('supplierId') supplierId?: string) {
    return this.purchases.list(supplierId);
  }
  @Get('reorder-suggestions')
  reorderSuggestions(
    @Query('supplierId') supplierId?: string,
    @Query('brandId') brandId?: string,
    @Query('coverage') coverage?: string,
    @Query('includeNearReorder') includeNearReorder?: string,
  ) {
    if (!this.reorder) throw new BadRequestException('سرویس پیشنهاد خرید در دسترس نیست');
    return this.reorder.suggestions({
      supplierId: supplierId || undefined,
      brandId: brandId || undefined,
      coverage: this.reorder.validateCoverage(coverage),
      includeNearReorder: includeNearReorder === 'true' || includeNearReorder === '1',
    });
  }
  @Get('reorder-suggestions/export')
  async exportReorderSuggestions(
    @Query('format') format: string | undefined,
    @Query('supplierId') supplierId: string | undefined,
    @Query('brandId') brandId: string | undefined,
    @Query('coverage') coverage: string | undefined,
    @Res() response: Response,
  ) {
    if (!this.reorder) throw new BadRequestException('سرویس پیشنهاد خرید در دسترس نیست');
    const filters = {
      supplierId: supplierId || undefined,
      brandId: brandId || undefined,
      coverage: this.reorder.validateCoverage(coverage),
    };
    if (format === 'csv') {
      const csv = await this.reorder.exportCsv(filters);
      response.setHeader('Content-Type', 'text/csv; charset=utf-8');
      response.setHeader(
        'Content-Disposition',
        'attachment; filename="salimvand-reorder-suggestions.csv"',
      );
      return response.send(`﻿${csv}`);
    }
    const workbook = await this.reorder.exportWorkbook(filters);
    response.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    response.setHeader(
      'Content-Disposition',
      'attachment; filename="salimvand-reorder-suggestions.xlsx"',
    );
    return response.send(workbook);
  }
  @Get('scan-barcode')
  @Roles('super_admin', 'manager', 'accountant', 'warehouse')
  scanBarcode(@Query('barcode') barcode?: string, @Query('markupPercent') markupPercent?: string) {
    return this.purchases.scanBarcodeForPurchase(barcode ?? '', markupPercent ? Number(markupPercent) : 30);
  }

  @Post('excel-preview')
  @Roles('super_admin', 'manager', 'accountant', 'warehouse')
  excelPreview(
    @Body()
    body: {
      fileBase64?: string;
      csvText?: string;
      fileName?: string;
      supplierId?: string;
      markupPercent?: number;
    },
  ) {
    return this.purchases.previewSupplierExcel(body ?? {});
  }

  @Post('fast-create')
  @Roles('super_admin', 'manager', 'accountant')
  fastCreate(
    @Body()
    body: {
      supplierId?: string;
      lines?: Array<{
        inventoryItemId?: string;
        barcode?: string;
        productName?: string;
        brandName?: string;
        categoryId?: string;
        quantity?: number;
        unitPrice?: number | string;
        newSalePrice?: number | string;
      }>;
      paidAmount?: number | string;
      pricingMode?: 'wac' | 'latest';
      autoUpdateSalePrice?: boolean;
      markupPercent?: number;
      createMissing?: boolean;
      defaultCategoryId?: string;
    },
    @Req() request: AuthRequest,
  ) {
    return this.purchases.fastCreate(
      {
        supplierId: body?.supplierId ?? '',
        lines: body?.lines ?? [],
        paidAmount: body?.paidAmount,
        pricingMode: body?.pricingMode ?? 'wac',
        autoUpdateSalePrice: Boolean(body?.autoUpdateSalePrice),
        markupPercent: body?.markupPercent,
        createMissing: Boolean(body?.createMissing),
        defaultCategoryId: body?.defaultCategoryId,
      },
      request.user?.id ?? '',
      request.ip,
    );
  }

  @Get(':id') get(@Param('id') id: string) {
    return this.purchases.get(id);
  }
  @Post() @Roles('manager') create(@Body() body: CreatePurchaseDto, @Req() request: AuthRequest) {
    return this.purchases.create(
      body.supplierId ?? '',
      body.lines ?? [],
      body.paidAmount,
      request.user?.id ?? '',
      request.ip,
    );
  }
  @Patch('checks/:checkId/status') updateCheckStatus(@Param('checkId') checkId: string, @Body() body: { status?: 'pending' | 'cleared' | 'bounced' | 'cancelled' }, @Req() request: AuthRequest) {
    return this.purchases.updateCheckStatus(checkId, body.status ?? 'pending', request.user?.id, request.ip);
  }

  @Post(':id/payments') pay(
    @Param('id') id: string,
    @Body() body: SupplierPaymentDto,
    @Req() request: AuthRequest,
  ) {
    return this.purchases.pay(
      id,
      body.amount ?? 0,
      body.method ?? 'transfer',
      body.notes,
      request.user?.id ?? '',
      request.ip,
      body.check,
    );
  }
}
