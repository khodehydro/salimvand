import { Body, Controller, Get, Headers, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { RolesGuard } from '../../common/auth/roles.guard';
import { Roles } from '../../common/auth/roles.decorator';
import { StocktakeService } from './stocktake.service';

type AuthRequest = Request & { user?: { id?: string; role?: string } };

@Controller('stocktake')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('super_admin', 'manager', 'warehouse')
export class StocktakeController {
  constructor(private readonly stocktake: StocktakeService) {}

  @Get('lookup')
  @Roles('super_admin', 'manager', 'warehouse', 'seller')
  lookup(@Query('barcode') barcode?: string, @Query('q') q?: string) {
    return this.stocktake.lookupBarcode(barcode ?? q ?? '');
  }

  @Get('android/manifest')
  androidManifest() {
    return {
      ok: true,
      data: {
        version: '1.0',
        barcodeLookupEndpoint: '/api/v1/stocktake/lookup?barcode={code}',
        sessionsEndpoint: '/api/v1/stocktake/sessions',
        scanEndpoint: '/api/v1/stocktake/sessions/{id}/scan',
        countEndpoint: '/api/v1/stocktake/sessions/{id}/count',
        commitEndpoint: '/api/v1/stocktake/sessions/{id}/commit',
        syncOperationsEndpoint: '/api/v1/sync/operations',
        syncBatchEndpoint: '/api/v1/sync/queue',
        supportedSyncOperations: ['stocktake.count', 'stocktake.commit'],
        idempotencyHeader: 'X-Operation-Id',
        deviceHeader: 'X-Device-Id',
      },
    };
  }

  @Get('sessions')
  listSessions() {
    return this.stocktake.listSessions();
  }

  @Post('sessions')
  createSession(
    @Body()
    body: {
      title?: string;
      scopeType?: 'all' | 'shelf' | 'basket' | 'scan';
      scopeId?: string;
      notes?: string;
    },
    @Req() req: AuthRequest,
  ) {
    return this.stocktake.createSession(body ?? {}, req.user?.id ?? '', req.ip);
  }

  @Get('sessions/:id')
  getSession(@Param('id') id: string) {
    return this.stocktake.getSession(id);
  }

  @Post('sessions/:id/scan')
  scanIntoSession(
    @Param('id') id: string,
    @Body()
    body: {
      barcode?: string;
      inventoryItemId?: string;
      countedQty?: number;
      incrementBy?: number;
      addLocationItems?: boolean;
    },
    @Req() req: AuthRequest,
  ) {
    return this.stocktake.scanIntoSession(id, body ?? {}, req.user?.id ?? '');
  }

  @Patch('sessions/:id/count')
  @Post('sessions/:id/count')
  recordCount(
    @Param('id') id: string,
    @Body() body: { inventoryItemId?: string; countedQty?: number; incrementBy?: number; notes?: string },
    @Headers('x-operation-id') headerOpId: string | undefined,
    @Req() req: AuthRequest,
  ) {
    return this.stocktake.recordCount(
      id,
      {
        inventoryItemId: body?.inventoryItemId ?? '',
        countedQty: body?.countedQty,
        incrementBy: body?.incrementBy,
        notes: body?.notes,
        operationId: headerOpId,
      },
      req.user?.id ?? '',
    );
  }

  @Post('sessions/:id/commit')
  commitSession(
    @Param('id') id: string,
    @Body() body: { applyAdjustment?: boolean; onlyCounted?: boolean },
    @Headers('x-operation-id') headerOpId: string | undefined,
    @Req() req: AuthRequest,
  ) {
    return this.stocktake.commitSession(
      id,
      {
        applyAdjustment: body?.applyAdjustment ?? true,
        onlyCounted: body?.onlyCounted ?? true,
        operationId: headerOpId,
      },
      req.user?.id ?? '',
      req.ip,
    );
  }

  @Post('sessions/:id/cancel')
  cancelSession(@Param('id') id: string, @Req() req: AuthRequest) {
    return this.stocktake.cancelSession(id, req.user?.id ?? '', req.ip);
  }
}
