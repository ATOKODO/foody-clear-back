import { Module } from '@nestjs/common';
import { InputDayService } from './input-day.service';
import { InputDayController } from './input-day.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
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

@Module({
  imports: [
    TypeOrmModule.forFeature([
      InputDay,
      InputDayItem,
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
  providers: [InputDayService],
  exports: [InputDayService],
})
export class InputDayModule {}
