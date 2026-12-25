import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { RolesGuard } from '../../common/auth/roles.guard';
import { Roles } from '../../common/auth/roles.decorator';
import { WholesalePortalService } from './wholesale-portal.service';

type AuthRequest = Request & { user?: { id?: string; role?: string } };

function extractBearer(header?: string): string {
  if (!header?.startsWith('Bearer ')) throw new BadRequestException('ورود همکار الزامی است');
  return header.slice(7);
}

@Controller('wholesale-portal')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('super_admin', 'manager')
export class WholesalePortalAdminController {
  constructor(private readonly portal: WholesalePortalService) {}

  @Get('partners')
  listPartners() {
    return this.portal.listPartners();
  }

  @Post('partners')
  createPartner(
    @Body()
    body: {
      name?: string;
      shopName?: string;
      mobile?: string;
      portalCode?: string;
      discountPercent?: number;
      creditLimit?: number | string;
      address?: string;
      notes?: string;
      customerId?: string;
    },
    @Req() req: AuthRequest,
  ) {
    return this.portal.createPartner(body ?? {}, req.user?.id ?? '', req.ip);
  }

  @Patch('partners/:id')
  updatePartner(
    @Param('id') id: string,
    @Body()
    body: {
      name?: string;
      shopName?: string;
      portalCode?: string;
      regenerateCode?: boolean;
      discountPercent?: number;
      creditLimit?: number | string;
      address?: string;
      notes?: string;
      isActive?: boolean;
    },
    @Req() req: AuthRequest,
  ) {
    return this.portal.updatePartner(id, body ?? {}, req.user?.id ?? '', req.ip);
  }

  @Get('partners/:id/prices')
  getPartnerPrices(@Param('id') id: string) {
    return this.portal.getPartnerPrices(id);
  }

  @Put('partners/:id/prices')
  savePartnerPrices(
    @Param('id') id: string,
    @Body() body: { overrides?: Array<{ productId: string; wholesalePriceRial: number | string | null }> },
    @Req() req: AuthRequest,
  ) {
    return this.portal.savePartnerPriceOverrides(id, body?.overrides ?? [], req.user?.id ?? '', req.ip);
  }

  @Patch('products/:id/wholesale-price')
  setProductWholesalePrice(
    @Param('id') id: string,
    @Body() body: { wholesalePriceRial?: number | string | null },
  ) {
    return this.portal.setProductWholesalePrice(id, body?.wholesalePriceRial ?? null);
  }

  @Get('orders')
  listOrders(@Query('status') status?: string) {
    return this.portal.listOrders(status);
  }

  @Patch('orders/:id/status')
  updateOrderStatus(
    @Param('id') id: string,
    @Body() body: { status?: string },
    @Req() req: AuthRequest,
  ) {
    return this.portal.updateOrderStatus(id, body?.status ?? 'confirmed', req.user?.id ?? '', req.ip);
  }

  @Post('orders/:id/convert-to-invoice')
  @Roles('super_admin', 'manager', 'seller', 'accountant')
  convertToInvoice(
    @Param('id') id: string,
    @Body() body: { paidNow?: number | string },
    @Req() req: AuthRequest,
  ) {
    return this.portal.convertOrderToInvoice(id, req.user?.id ?? '', req.ip, body?.paidNow);
  }

  @Post('orders/:id/share')
  @Roles('super_admin', 'manager', 'seller', 'accountant')
  shareOrder(
    @Param('id') id: string,
    @Body() body: { channels?: Array<'bale' | 'sms' | 'telegram'> },
  ) {
    return this.portal.shareOrderToPartner(id, body ?? {});
  }
}

@Controller('public/wholesale')
export class PublicWholesalePortalController {
  constructor(private readonly portal: WholesalePortalService) {}

  @Post('login')
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  login(@Body() body: { mobile?: string; portalCode?: string }) {
    return this.portal.partnerLogin(body?.mobile ?? '', body?.portalCode ?? '');
  }

  @Get('catalog')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  catalog(
    @Headers('authorization') authHeader?: string,
    @Query('q') q?: string,
    @Query('categoryId') categoryId?: string,
    @Query('vehicle') vehicle?: string,
    @Query('inStock') inStock?: string,
  ) {
    const payload = this.portal.verifyPartnerToken(extractBearer(authHeader));
    return this.portal.getPartnerCatalog(payload.sub, {
      q,
      categoryId,
      vehicle,
      inStock: inStock === 'true' || inStock === '1',
    });
  }

  @Post('orders')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  createOrder(
    @Headers('authorization') authHeader: string | undefined,
    @Body()
    body: {
      items?: Array<{ productId: string; inventoryItemId?: string; quantity: number }>;
      customerNote?: string;
      notes?: string;
    },
  ) {
    const payload = this.portal.verifyPartnerToken(extractBearer(authHeader));
    return this.portal.createPartnerOrder(payload.sub, body ?? {});
  }

  @Get('orders')
  @Throttle({ default: { limit: 40, ttl: 60_000 } })
  myOrders(@Headers('authorization') authHeader?: string) {
    const payload = this.portal.verifyPartnerToken(extractBearer(authHeader));
    return this.portal.getPartnerOrders(payload.sub);
  }
}
