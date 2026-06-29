import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { InventoryModule } from 'src/inventory/inventory.module';
import { Product } from 'src/product/entities/product.entity';
import { ShoppingListController } from './shopping-list.controller';
import { ShoppingListService } from './shopping-list.service';
import { ShoppingList } from './entities/shopping-list.entity';
import { ShoppingListItem } from './entities/shopping-list-item.entity';
import { ShoppingListTemplate } from './entities/shopping-list-template.entity';
import { ShoppingListTemplateItem } from './entities/shopping-list-template-item.entity';

@Module({
  imports: [
    InventoryModule,
    TypeOrmModule.forFeature([
      Product,
      ShoppingList,
      ShoppingListItem,
      ShoppingListTemplate,
      ShoppingListTemplateItem,
    ]),
  ],
  controllers: [ShoppingListController],
  providers: [ShoppingListService],
  exports: [ShoppingListService],
})
export class ShoppingListModule {}
