import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CapitalHistoryController } from './capital-history.controller';
import { CapitalHistoryService } from './capital-history.service';

@Module({
  imports: [AuthModule],
  controllers: [CapitalHistoryController],
  providers: [CapitalHistoryService],
})
export class CapitalHistoryModule {}
