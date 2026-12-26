import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpException,
  InternalServerErrorException,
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
type AuthenticatedRequest = Request & { user?: { id: string } };
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { RolesGuard } from '../../common/auth/roles.guard';
import { Roles } from '../../common/auth/roles.decorator';
import { InventoryService } from './inventory.service';
import { InventoryExcelService } from './inventory-excel.service';
import type { ExcelExportFilters, ImportApplyInput, ImportPreviewInput } from './inventory-excel.service';
import { ReorderSuggestionsService } from './reorder-suggestions.service';
import type { ReorderQueryFilters } from './reorder-suggestions.service';
import { SocialPublisherService } from '../notifications/social-publisher.service';
import type { BulkPriceInput, BulkPriceRuleInput } from '../../common/inventory/bulk-pricing';
import {
  AdjustInventoryDto,
  CreateInventoryItemDto,
  ReceiveInventoryDto,
  TransferInventoryDto,
  UpdateInventoryItemDto,
} from './inventory.dto';

/**
 * Bulk price endpoints only: an unexpected (non-HTTP) failure is re-thrown as a
 * 500 whose message names the error type and its first line. The generic
 * «خطای داخلی سرور» gave operators nothing to act on. The full error is still
 * logged server-side.
 */
export async function guardBulkPrice<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof HttpException) throw error;
    console.error('bulk-price failure', error);
    const err = (typeof error === 'object' && error !== null ? error : {}) as {
      name?: unknown;
      code?: unknown;
      message?: unknown;
    };
    const type = [err.code, err.name].filter((v) => typeof v === 'string').join(' ') || 'Error';
    const lastLine =
      String(err.message ?? '')
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .pop() ?? '';
    throw new InternalServerErrorException({
      code: 'BULK_PRICE_FAILED',
      message: `تغییر گروهی قیمت ناموفق بود (${type.slice(0, 80)}): ${lastLine.slice(0, 160)}`.trim(),
    });
  }
}

function parseRule(raw: unknown): BulkPriceRuleInput | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  if (typeof raw !== 'object') throw new BadRequestException('ساختار قانون تغییر قیمت نامعتبر است');
  const obj = raw as Record<string, unknown>;
  return {
    mode: obj.mode as BulkPriceRuleInput['mode'],
    direction: obj.direction as BulkPriceRuleInput['direction'],
    value: obj.value as BulkPriceRuleInput['value'],
    roundTo: obj.roundTo as BulkPriceRuleInput['roundTo'],
    skipZeroPrices: typeof obj.skipZeroPrices === 'boolean' ? obj.skipZeroPrices : undefined,
  };
}

function parseStringArray(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw.map((entry) => String(entry)).filter(Boolean);
}

function parseBulkPriceBody(body: Record<string, unknown> = {}): BulkPriceInput {
  return {
    itemIds: parseStringArray(body.itemIds),
    productIds: parseStringArray(body.productIds),
    brandId: typeof body.brandId === 'string' && body.brandId ? body.brandId : undefined,
    categoryId: typeof body.categoryId === 'string' && body.categoryId ? body.categoryId : undefined,
    supplierId: typeof body.supplierId === 'string' && body.supplierId ? body.supplierId : undefined,
    vehicleModelId:
      typeof body.vehicleModelId === 'string' && body.vehicleModelId
        ? body.vehicleModelId
        : undefined,
    search: typeof body.search === 'string' && body.search.trim() ? body.search : undefined,
    activeOnly: typeof body.activeOnly === 'boolean' ? body.activeOnly : undefined,
    inStockOnly: typeof body.inStockOnly === 'boolean' ? body.inStockOnly : undefined,
    sale: parseRule(body.sale),
    purchase: parseRule(body.purchase),
    salePercent:
      body.salePercent !== undefined && body.salePercent !== null && body.salePercent !== ''
        ? (body.salePercent as number | string)
        : undefined,
    purchasePercent:
      body.purchasePercent !== undefined &&
      body.purchasePercent !== null &&
      body.purchasePercent !== ''
        ? (body.purchasePercent as number | string)
        : undefined,
    roundTo:
      body.roundTo !== undefined && body.roundTo !== null && body.roundTo !== ''
        ? (body.roundTo as number | string)
        : undefined,
  };
}

@Controller('inventory')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('warehouse')
export class InventoryController {
  constructor(
    private readonly inventory: InventoryService,
    @Optional() private readonly social?: SocialPublisherService,
    @Optional() private readonly excel?: InventoryExcelService,
    @Optional() private readonly reorder?: ReorderSuggestionsService,
  ) {}
  @Get('summary') @Roles('manager', 'warehouse', 'accountant') summary() {
    return this.inventory.summary();
  }
  @Get('items') @Roles('warehouse', 'accountant') list(
    @Query('q') q?: string,
    @Query('brandId') brandId?: string,
    @Query('locationId') locationId?: string,
    @Query('status') status?: 'low' | 'out',
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    return this.inventory.list({ q, brandId, locationId, status, cursor, limit });
  }
  /** Flat label rows for the product-label studio page (برچسب محصولات). */
  @Get('labels') @Roles('warehouse', 'accountant') labels(@Query('q') q?: string) {
    return this.inventory.labelItems(q);
  }
  @Post('bulk-prices/preview') @Roles('manager', 'warehouse') previewBulkPrices(
    @Body() body: Record<string, unknown>,
  ) {
    return guardBulkPrice(() => this.inventory.previewBulkPrices(parseBulkPriceBody(body)));
  }
  @Post('bulk-prices') @Roles('manager', 'warehouse') bulkPrices(
    @Body() body: Record<string, unknown>,
    @Req() request: AuthenticatedRequest,
  ) {
    return guardBulkPrice(() =>
      this.inventory.bulkUpdatePrices(parseBulkPriceBody(body), request?.user?.id),
    );
  }
  @Post('items') create(
    @Body() body: CreateInventoryItemDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.inventory.create({ ...body, userId: request.user?.id });
  }
  @Delete('items/:id') async removeItem(
    @Param('id') id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.inventory.removeItem(id, request.user?.id);
  }
  @Patch('items/:id') updateItem(
    @Param('id') id: string,
    @Body() body: UpdateInventoryItemDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.inventory.updateItem(id, body, request.user?.id);
  }
  /** Publishes product announcement for an inventory item to Telegram/Bale channels */
  @Post('items/:id/publish')
  @Roles('manager', 'warehouse', 'seller')
  async publishItem(@Param('id') id: string) {
    if (!this.social) throw new BadRequestException('سرویس انتشار در دسترس نیست');
    return { ok: true, data: await this.social.publishProduct(id) };
  }
  @Post('items/:id/adjust') adjust(
    @Param('id') itemId: string,
    @Body() body: AdjustInventoryDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.inventory.adjust({
      itemId,
      quantity: Number(body.quantity),
      userId: request.user?.id ?? '',
      reason: body.reason,
    });
  }
  @Post('receive') receive(
    @Body() body: ReceiveInventoryDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.inventory.receive({
      itemId: body.itemId ?? '',
      quantity: Number(body.quantity),
      userId: request.user?.id ?? '',
      reason: body.reason,
    });
  }
  @Post('transfer') transfer(
    @Body() body: TransferInventoryDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.inventory.transfer(
      body.itemId ?? '',
      body.locationId ?? '',
      request.user?.id ?? '',
      undefined,
      body.basketId ?? null,
    );
  }
  @Get('low-stock') lowStock() {
    return this.inventory.lowStock();
  }
  @Get('reconciliation') @Roles('manager', 'warehouse') reconciliation() {
    return this.inventory.reconciliation();
  }
  @Get('barcode/:code') barcode(@Param('code') code: string) {
    return this.inventory.byBarcode(code);
  }
  @Get('items/:id/transactions') transactions(@Param('id') itemId: string) {
    return this.inventory.transactions(itemId);
  }
  /** Sale-price timeline of a stock line (Shamsi dates) — the inflation view. */
  @Get('items/:id/price-history')
  @Roles('warehouse', 'manager', 'accountant')
  priceHistory(@Param('id') itemId: string) {
    return this.inventory.priceHistory(itemId);
  }

  /** Export products & prices as styled RTL Excel (.xlsx) ready for edit & re-import. */
  @Get('excel/export')
  @Roles('manager', 'warehouse', 'accountant')
  async exportProductsExcel(
    @Query('scope') scope: ExcelExportFilters['scope'] | undefined,
    @Query('q') q: string | undefined,
    @Query('brandId') brandId: string | undefined,
    @Query('supplierId') supplierId: string | undefined,
    @Query('categoryId') categoryId: string | undefined,
    @Res() response: Response,
  ) {
    if (!this.excel) throw new BadRequestException('سرویس اکسل در دسترس نیست');
    const workbook = await this.excel.exportProductsWorkbook({
      scope,
      q,
      brandId,
      supplierId,
      categoryId,
    });
    response.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    response.setHeader(
      'Content-Disposition',
      'attachment; filename="salimvand-products-prices.xlsx"',
    );
    return response.send(workbook);
  }

  /** Download blank RTL Excel import template with example & Persian instructions sheet. */
  @Get('excel/template')
  @Roles('manager', 'warehouse')
  async downloadExcelTemplate(@Res() response: Response) {
    if (!this.excel) throw new BadRequestException('سرویس اکسل در دسترس نیست');
    const workbook = await this.excel.exportTemplateWorkbook();
    response.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    response.setHeader(
      'Content-Disposition',
      'attachment; filename="salimvand-products-template.xlsx"',
    );
    return response.send(workbook);
  }

  /** Dry-run Excel/CSV import preview: matches rows against inventory & returns field diffs. */
  @Post('excel/import/preview')
  @Roles('manager', 'warehouse')
  previewExcelImport(@Body() body: ImportPreviewInput) {
    if (!this.excel) throw new BadRequestException('سرویس اکسل در دسترس نیست');
    return this.excel.previewImport(body);
  }

  /** Apply reviewed Excel/CSV changes to prices, reorder points, stock, and new items. */
  @Post('excel/import/apply')
  @Roles('manager', 'warehouse')
  applyExcelImport(@Body() body: ImportApplyInput, @Req() request: AuthenticatedRequest) {
    if (!this.excel) throw new BadRequestException('سرویس اکسل در دسترس نیست');
    return this.excel.applyImport(body, {
      userId: request.user?.id,
      ip: request.ip,
    });
  }

  /** Supplier-grouped reorder suggestions based on reorder point (minStock) and 90-day velocity. */
  @Get('reorder-suggestions')
  @Roles('manager', 'warehouse', 'accountant')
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

  /** Export supplier purchase requisition as RTL Excel (.xlsx) or CSV (.csv). */
  @Get('reorder-suggestions/export')
  @Roles('manager', 'warehouse', 'accountant')
  async exportReorderSuggestions(
    @Query('format') format: string | undefined,
    @Query('supplierId') supplierId: string | undefined,
    @Query('brandId') brandId: string | undefined,
    @Query('coverage') coverage: string | undefined,
    @Res() response: Response,
  ) {
    if (!this.reorder) throw new BadRequestException('سرویس پیشنهاد خرید در دسترس نیست');
    const filters: ReorderQueryFilters = {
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
}
