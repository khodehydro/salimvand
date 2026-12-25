import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import {
  PublicWholesalePortalController,
  WholesalePortalAdminController,
} from './wholesale-portal.controller';
import { WholesalePortalService } from './wholesale-portal.service';

@Module({
  imports: [AuthModule, NotificationsModule],
  controllers: [WholesalePortalAdminController, PublicWholesalePortalController],
  providers: [WholesalePortalService],
  exports: [WholesalePortalService],
})
export class WholesalePortalModule {}
