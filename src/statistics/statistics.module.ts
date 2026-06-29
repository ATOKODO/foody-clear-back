import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { InputDayExternalEntry } from 'src/input-day/entities/input-day-external-entry.entity';
import { InventoryPurchaseEvent } from 'src/inventory/entities/inventory-purchase-event.entity';
import { InputDayModule } from 'src/input-day/input-day.module';
import { Product } from 'src/product/entities/product.entity';
import { ProductPriceVersion } from 'src/product/entities/product-price-version.entity';
import { ProductModule } from 'src/product/product.module';
import { StatisticsController } from './statistics.controller';
import { StatisticsService } from './statistics.service';

@Module({
  imports: [
    InputDayModule,
    ProductModule,
    TypeOrmModule.forFeature([
      InventoryPurchaseEvent,
      InputDayExternalEntry,
      Product,
      ProductPriceVersion,
    ]),
  ],
  controllers: [StatisticsController],
  providers: [StatisticsService],
})
export class StatisticsModule {}
