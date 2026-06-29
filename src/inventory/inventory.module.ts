import { Module } from '@nestjs/common';
import { InventoryService } from './inventory.service';
import { InventoryController } from './inventory.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Inventory } from './entities/inventory.entity';
import { Product } from 'src/product/entities/product.entity';
import { InventoryProduct } from './entities/inventory-product.entity';
import { InventoryPurchaseEvent } from './entities/inventory-purchase-event.entity';
import { ProductPriceVersion } from 'src/product/entities/product-price-version.entity';
import { ProductModule } from 'src/product/product.module';

@Module({
  imports: [
    ProductModule,
    TypeOrmModule.forFeature([
      Inventory,
      Product,
      InventoryProduct,
      InventoryPurchaseEvent,
      ProductPriceVersion,
    ]),
  ],
  controllers: [InventoryController],
  providers: [InventoryService],
  exports: [InventoryService],
})
export class InventoryModule {}
