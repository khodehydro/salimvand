import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { RolesGuard } from '../../common/auth/roles.guard';
import { Roles } from '../../common/auth/roles.decorator';
import { AiCopilotService } from './ai-copilot.service';
import { AiProviderService } from './ai-provider.service';

type AuthRequest = Request & { user?: { id?: string; name?: string; username?: string } };

@Controller()
export class PublicAiController {
  constructor(private readonly copilot: AiCopilotService) {}

  @Post('public/ai/search')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  publicSearch(@Body() body: { q?: string; inStockOnly?: boolean; limit?: number }) {
    return this.copilot.smartPartSearch(body?.q ?? '', {
      inStockOnly: Boolean(body?.inStockOnly),
      limit: body?.limit ? Number(body.limit) : 8,
    });
  }

  @Get('public/ai/search')
  @Throttle({ default: { limit: 45, ttl: 60_000 } })
  publicSearchGet(
    @Query('q') q?: string,
    @Query('inStock') inStock?: string,
    @Query('limit') limit?: string,
  ) {
    return this.copilot.smartPartSearch(q ?? '', {
      inStockOnly: inStock === 'true' || inStock === '1',
      limit: limit ? Number(limit) : 8,
    });
  }

  @Get('public/seo/combinations')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  seoCombinations() {
    return this.copilot.seoCombinations();
  }
}

@Controller('ai-copilot')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('super_admin', 'manager', 'warehouse', 'seller', 'accountant')
export class AiCopilotController {
  constructor(
    private readonly copilot: AiCopilotService,
    private readonly aiProvider: AiProviderService,
  ) {}

  @Get('status')
  async status() {
    const cfg = await this.aiProvider.getConfig();
    return {
      ok: true,
      data: {
        provider: cfg.provider,
        isExternalConfigured: this.aiProvider.isExternalConfigured(cfg),
        model: cfg.model ?? null,
        enabledForSeo: cfg.enabledForSeo,
        enabledForSearch: cfg.enabledForSearch,
        keys: this.aiProvider.describeKeys(cfg),
      },
    };
  }

  @Post('test-connection')
  @Roles('super_admin', 'manager')
  async testConnection() {
    return { ok: true, data: await this.aiProvider.testConnection() };
  }

  @Post('search')
  search(@Body() body: { q?: string; inStockOnly?: boolean; limit?: number }) {
    return this.copilot.smartPartSearch(body?.q ?? '', {
      inStockOnly: Boolean(body?.inStockOnly),
      limit: body?.limit ? Number(body.limit) : 12,
    });
  }

  @Post('parse-product')
  parseProduct(@Body() body: { text?: string }) {
    return this.copilot.parseQuickProductInput(body?.text ?? '');
  }

  @Post('quick-product')
  @Roles('super_admin', 'manager', 'warehouse')
  quickCreateProduct(
    @Body()
    body: {
      name?: string;
      categoryId?: string;
      brandName?: string;
      brandId?: string;
      compatibilities?: Array<{ modelId: string; trimId?: string | null }>;
      purchasePriceRial?: number | string;
      salePriceRial?: number | string;
      quantity?: number;
      locationCode?: string;
      partNumber?: string;
      code?: string;
      description?: string;
      seoTitle?: string;
      seoDescription?: string;
      seoKeywords?: string[];
    },
    @Req() req: AuthRequest,
  ) {
    return this.copilot.quickCreateProduct(
      {
        name: body?.name ?? '',
        categoryId: body?.categoryId ?? '',
        brandName: body?.brandName,
        brandId: body?.brandId,
        compatibilities: body?.compatibilities,
        purchasePriceRial: body?.purchasePriceRial,
        salePriceRial: body?.salePriceRial,
        quantity: body?.quantity,
        locationCode: body?.locationCode,
        partNumber: body?.partNumber,
        code: body?.code,
        description: body?.description,
        seoTitle: body?.seoTitle,
        seoDescription: body?.seoDescription,
        seoKeywords: body?.seoKeywords,
      },
      { userId: req.user?.id, ip: req.ip },
    );
  }

  @Get('inventory-insights')
  @Roles('super_admin', 'manager', 'warehouse', 'accountant')
  inventoryInsights() {
    return this.copilot.inventoryInsights();
  }

  @Post('chat')
  chat(@Body() body: { message?: string }) {
    return this.copilot.adminChat(body?.message ?? '');
  }

  @Get('seo/audit')
  @Roles('super_admin', 'manager')
  seoAudit() {
    return this.copilot.seoAudit();
  }

  @Post('seo/generate/:productId')
  @Roles('super_admin', 'manager')
  generateSeo(
    @Param('productId') productId: string,
    @Body() body: { useAi?: boolean; apply?: boolean },
  ) {
    return this.copilot.generateProductSeo(productId, {
      useAi: Boolean(body?.useAi),
      apply: Boolean(body?.apply),
    });
  }

  @Post('seo/bulk-fill')
  @Roles('super_admin', 'manager')
  bulkFillSeo(
    @Body()
    body: {
      useAi?: boolean;
      productIds?: string[];
      onlyMissing?: boolean;
      limit?: number;
    },
  ) {
    return this.copilot.bulkFillSeo({
      useAi: Boolean(body?.useAi),
      productIds: body?.productIds,
      onlyMissing: body?.onlyMissing ?? true,
      limit: body?.limit ? Number(body.limit) : 50,
    });
  }

  @Get('seo/combinations')
  seoCombinations() {
    return this.copilot.seoCombinations();
  }
}
