import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { StatisticsService } from './statistics.service';
import { ProductPriceCorrectionDto } from './dto/product-price-correction.dto';
import { UpdatePurchaseEventExclusionDto } from './dto/update-purchase-event-exclusion.dto';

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

  @Patch('purchase-events/:eventId/exclusion')
  updatePurchaseEventExclusion(
    @Param('eventId') eventId: string,
    @Body() dto: UpdatePurchaseEventExclusionDto,
    @Query('from') fromDateLocal: string,
    @Query('to') toDateLocal: string,
    @Query('timezone') timezone?: string,
  ) {
    return this.statisticsService.updatePurchaseEventExclusion(
      +eventId,
      dto,
      fromDateLocal,
      toDateLocal,
      timezone ?? 'UTC',
    );
  }

  @Post('product-price-corrections')
  correctProductPrice(
    @Body() dto: ProductPriceCorrectionDto,
    @Query('timezone') timezone?: string,
  ) {
    return this.statisticsService.correctProductPrice(dto, timezone ?? 'UTC');
  }
}
