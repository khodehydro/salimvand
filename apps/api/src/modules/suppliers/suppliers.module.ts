import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { InventoryModule } from '../inventory/inventory.module';
import { SuppliersController } from './suppliers.controller';
import { PurchaseController } from './purchase.controller';
import { PurchaseService } from './purchase.service';
import { SuppliersService } from './suppliers.service';

@Module({
  imports: [AuthModule, InventoryModule],
  controllers: [SuppliersController, PurchaseController],
  providers: [SuppliersService, PurchaseService],
  exports: [PurchaseService],
})
export class SuppliersModule {}
