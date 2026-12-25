import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CatalogController } from './catalog.controller';
import { CatalogService } from './catalog.service';
import { CatalogAdminController } from './catalog-admin.controller';
import { CatalogAdminService } from './catalog-admin.service';
import { ReferenceController } from './reference.controller';
import { ReferenceService } from './reference.service';
import { CompatibilityController } from './compatibility.controller';
import { CompatibilityService } from './compatibility.service';
import { ProductsBackupService } from './products-backup.service';
import { AnalyticsModule } from '../analytics/analytics.module';
import { CampaignsModule } from '../campaigns/campaigns.module';

@Module({
  imports: [AuthModule, AnalyticsModule, CampaignsModule],
  controllers: [
    CatalogController,
    CatalogAdminController,
    ReferenceController,
    CompatibilityController,
  ],
  providers: [
    CatalogService,
    CatalogAdminService,
    ReferenceService,
    CompatibilityService,
    ProductsBackupService,
  ],
  exports: [CatalogAdminService, ProductsBackupService],
})
export class CatalogModule {}
