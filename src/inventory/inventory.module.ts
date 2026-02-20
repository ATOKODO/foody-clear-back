import { Module } from '@nestjs/common';
import { InventoryService } from './inventory.service';
import { InventoryController } from './inventory.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Inventory } from './entities/inventory.entity';
import { Product } from 'src/product/entities/product.entity';
import { InventoryProduct } from './entities/inventory-product.entity';

@Module({
  imports: [TypeOrmModule.forFeature([Inventory, Product, InventoryProduct])],
  controllers: [InventoryController],
  providers: [InventoryService],
})
export class InventoryModule {}
