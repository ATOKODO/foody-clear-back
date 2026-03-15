import { Controller, Get, Param, Query } from '@nestjs/common';
import { StatisticsService } from './statistics.service';

@Controller('statistics')
export class StatisticsController {
  constructor(private readonly statisticsService: StatisticsService) {}

  @Get('timeline')
  getTimeline(
    @Query('from') fromDateLocal: string,
    @Query('to') toDateLocal: string,
    @Query('timezone') timezone?: string,
  ) {
    return this.statisticsService.getTimeline(
      fromDateLocal,
      toDateLocal,
      timezone ?? 'UTC',
    );
  }

  @Get('product-price-history/:productId')
  getProductPriceHistory(
    @Param('productId') productId: string,
    @Query('from') fromDateLocal: string,
    @Query('to') toDateLocal: string,
    @Query('timezone') timezone?: string,
  ) {
    return this.statisticsService.getProductPriceHistory(
      +productId,
      fromDateLocal,
      toDateLocal,
      timezone ?? 'UTC',
    );
  }
}
