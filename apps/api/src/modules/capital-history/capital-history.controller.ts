import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { RolesGuard } from '../../common/auth/roles.guard';
import { Roles } from '../../common/auth/roles.decorator';
import { CapitalHistoryService } from './capital-history.service';

@Controller('capital-history')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('manager', 'accountant')
export class CapitalHistoryController {
  constructor(private readonly capitalHistory: CapitalHistoryService) {}

  @Get('series')
  series(@Query('from') from?: string, @Query('to') to?: string) {
    return this.capitalHistory.series(from, to);
  }

  @Get('compare')
  compare(
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('limit') limit?: string,
  ) {
    return this.capitalHistory.compare(from, to, limit);
  }
}
