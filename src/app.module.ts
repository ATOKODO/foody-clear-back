import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { DatabaseModule } from './database/database.module';
import { ConfigModule } from '@nestjs/config';
import { ProductModule } from './product/product.module';
import { CategoryModule } from './category/category.module';
import { NutritionValueModule } from './nutrition-value/nutrition-value.module';
import { GenericProductModule } from './generic-product/generic-product.module';
import { TagModule } from './tag/tag.module';
import { CycleModule } from './cycle/cycle.module';
import { DaySetModule } from './day-set/day-set.module';
import { SlotModule } from './slot/slot.module';
import { InventoryModule } from './inventory/inventory.module';
import { CycleAssignmentModule } from './cycle-assignment/cycle-assignment.module';
import { InputDayModule } from './input-day/input-day.module';
import { MetaModule } from './meta/meta.module';
import { StatisticsModule } from './statistics/statistics.module';
import { TemplateModule } from './template/template.module';


@Module({
  imports: [
    ConfigModule.forRoot({isGlobal: true}),
    DatabaseModule,
    ProductModule,
    CategoryModule,
    NutritionValueModule,
    GenericProductModule,
    TagModule,
    CycleModule,
    DaySetModule,
    SlotModule,
    InventoryModule,
    CycleAssignmentModule,
    InputDayModule,
    TemplateModule,
    MetaModule,
    StatisticsModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
