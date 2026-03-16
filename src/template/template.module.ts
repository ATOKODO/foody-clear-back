import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TemplateController } from './template.controller';
import { TemplateService } from './template.service';
import { Template } from './entities/template.entity';
import { TemplateItem } from './entities/template-item.entity';
import { Product } from 'src/product/entities/product.entity';
import { Slot } from 'src/slot/entities/slot.entity';
import { Inventory } from 'src/inventory/entities/inventory.entity';
import { InventoryProduct } from 'src/inventory/entities/inventory-product.entity';
import { DaySet } from 'src/day-set/entities/day-set.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Template,
      TemplateItem,
      Product,
      Slot,
      Inventory,
      InventoryProduct,
      DaySet,
    ]),
  ],
  controllers: [TemplateController],
  providers: [TemplateService],
  exports: [TemplateService],
})
export class TemplateModule {}
