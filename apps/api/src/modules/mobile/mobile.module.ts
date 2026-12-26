import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MobileProductsController } from './mobile-products.controller';
import { MobileProductsService } from './mobile-products.service';

@Module({
  imports: [AuthModule],
  controllers: [MobileProductsController],
  providers: [MobileProductsService],
})
export class MobileModule {}
