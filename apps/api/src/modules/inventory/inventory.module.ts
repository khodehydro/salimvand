import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';
import { LocationController } from './location.controller';
import { LocationService } from './location.service';
import { InventoryExcelService } from './inventory-excel.service';
import { ReorderSuggestionsService } from './reorder-suggestions.service';

@Module({
  imports: [AuthModule],
  controllers: [InventoryController, LocationController],
  providers: [InventoryService, LocationService, InventoryExcelService, ReorderSuggestionsService],
  exports: [InventoryService, InventoryExcelService, ReorderSuggestionsService],
})
export class InventoryModule {}
