import { Module } from '@nestjs/common';
import { InputDayService } from './input-day.service';
import { InputDayController } from './input-day.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { InputDayExternalEntry } from './entities/input-day-external-entry.entity';
import { InputDayItem } from './entities/input-day-item.entity';
import { InputDay } from './entities/input-day.entity';
import { CycleAssignment } from 'src/cycle-assignment/entities/cycle-assignment.entity';
import { Product } from 'src/product/entities/product.entity';
import { Cycle } from 'src/cycle/entities/cycle.entity';
import { DaySet } from 'src/day-set/entities/day-set.entity';
import { Slot } from 'src/slot/entities/slot.entity';
import { Inventory } from 'src/inventory/entities/inventory.entity';
import { InventoryProduct } from 'src/inventory/entities/inventory-product.entity';
import { Template } from 'src/template/entities/template.entity';
import { TemplateItem } from 'src/template/entities/template-item.entity';
import { SystemClock } from 'src/shared/infrastructure/system-clock';
import { TypeOrmUnitOfWork } from 'src/shared/infrastructure/typeorm/typeorm-unit-of-work';
import { CLOCK } from 'src/shared/kernel/clock';
import { UNIT_OF_WORK } from 'src/shared/kernel/unit-of-work';
import { TypeOrmCatalogProductAdapter } from 'src/contexts/planning/infrastructure/adapters/typeorm-catalog-product.adapter';
import { TypeOrmInventoryStockAdapter } from 'src/contexts/planning/infrastructure/adapters/typeorm-inventory-stock.adapter';
import {
  TypeOrmPlanningReadModel,
  planningReadModelProvider,
} from 'src/contexts/planning/infrastructure/read-models/typeorm-planning-read-model';
import { CATALOG_PRODUCT_PORT } from 'src/contexts/planning/application/ports/catalog-product.port';
import { INVENTORY_STOCK_PORT } from 'src/contexts/planning/application/ports/inventory-stock.port';
import { INPUT_DAY_COMMANDS_PORT } from 'src/contexts/planning/application/ports/input-day-commands.port';
import { inputDayUseCaseProviders } from 'src/contexts/planning/application/use-cases/input-day.use-cases';
import { MealPrepModule } from 'src/meal-prep/meal-prep.module';

@Module({
  imports: [
    MealPrepModule,
    TypeOrmModule.forFeature([
      InputDay,
      InputDayItem,
      InputDayExternalEntry,
      CycleAssignment,
      Product,
      Cycle,
      DaySet,
      Slot,
      Inventory,
      InventoryProduct,
      Template,
      TemplateItem,
    ]),
  ],
  controllers: [InputDayController],
  providers: [
    SystemClock,
    TypeOrmUnitOfWork,
    TypeOrmCatalogProductAdapter,
    TypeOrmInventoryStockAdapter,
    TypeOrmPlanningReadModel,
    InputDayService,
    planningReadModelProvider,
    {
      provide: CLOCK,
      useExisting: SystemClock,
    },
    {
      provide: UNIT_OF_WORK,
      useExisting: TypeOrmUnitOfWork,
    },
    {
      provide: CATALOG_PRODUCT_PORT,
      useExisting: TypeOrmCatalogProductAdapter,
    },
    {
      provide: INVENTORY_STOCK_PORT,
      useExisting: TypeOrmInventoryStockAdapter,
    },
    {
      provide: INPUT_DAY_COMMANDS_PORT,
      useExisting: InputDayService,
    },
    ...inputDayUseCaseProviders,
  ],
  exports: [InputDayService],
})
export class InputDayModule {}
