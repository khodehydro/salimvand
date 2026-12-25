import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { RolesGuard } from '../../common/auth/roles.guard';
import { Roles } from '../../common/auth/roles.decorator';
import { CampaignsService, type SmsSegmentType } from './campaigns.service';

type AuthRequest = Request & { user?: { id?: string } };

@Controller()
export class PublicCampaignsController {
  constructor(private readonly campaigns: CampaignsService) {}

  @Get('public/flash-sales/active')
  activeFlashSales() {
    return this.campaigns.getActivePublicFlashSales();
  }
}

@Controller('campaigns')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('super_admin', 'manager')
export class CampaignsAdminController {
  constructor(private readonly campaigns: CampaignsService) {}

  @Post('sms/audience-preview')
  previewAudience(
    @Body()
    body: {
      segmentType?: SmsSegmentType;
      vehicleModelId?: string;
      vehicleTrimId?: string;
      categoryId?: string;
      inactiveDays?: number;
    },
  ) {
    return this.campaigns.previewSmsAudience(body ?? {});
  }

  @Post('sms/send')
  sendSms(
    @Body()
    body: {
      title?: string;
      segmentType?: SmsSegmentType;
      vehicleModelId?: string;
      vehicleTrimId?: string;
      categoryId?: string;
      inactiveDays?: number;
      message?: string;
      dryRun?: boolean;
    },
    @Req() req: AuthRequest,
  ) {
    return this.campaigns.sendSmsCampaign(body ?? {}, req.user?.id ?? '', req.ip);
  }

  @Get('sms')
  listSms() {
    return this.campaigns.listSmsCampaigns();
  }

  @Get('flash-sales')
  listFlashSales() {
    return this.campaigns.listFlashSales();
  }

  @Post('flash-sales')
  createFlashSale(
    @Body()
    body: {
      title?: string;
      description?: string;
      startsAt?: string;
      endsAt?: string;
      durationHours?: number;
      discountPercent?: number;
      productIds?: string[];
      items?: Array<{ productId: string; discountPercent?: number; specialPrice?: number | string }>;
      notifyTelegram?: boolean;
      notifyBale?: boolean;
    },
    @Req() req: AuthRequest,
  ) {
    return this.campaigns.createFlashSale(body ?? {}, req.user?.id ?? '', req.ip);
  }

  @Patch('flash-sales/:id')
  toggleFlashSale(
    @Param('id') id: string,
    @Body() body: { isActive?: boolean; extendHours?: number },
    @Req() req: AuthRequest,
  ) {
    return this.campaigns.toggleFlashSale(id, body ?? {}, req.user?.id ?? '', req.ip);
  }

  @Delete('flash-sales/:id')
  deleteFlashSale(@Param('id') id: string, @Req() req: AuthRequest) {
    return this.campaigns.deleteFlashSale(id, req.user?.id ?? '', req.ip);
  }
}
