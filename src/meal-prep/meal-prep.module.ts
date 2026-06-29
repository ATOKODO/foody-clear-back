import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Inventory } from 'src/inventory/entities/inventory.entity';
import { InventoryProduct } from 'src/inventory/entities/inventory-product.entity';
import { Product } from 'src/product/entities/product.entity';
import { ShoppingListModule } from 'src/shopping-list/shopping-list.module';
import { MealPrepController } from './meal-prep.controller';
import { MealPrepService } from './meal-prep.service';
import { PreparedDish } from './entities/prepared-dish.entity';
import { PreparedDishItem } from './entities/prepared-dish-item.entity';
import { PreparedMeal } from './entities/prepared-meal.entity';
import { PreparedMealItem } from './entities/prepared-meal-item.entity';

@Module({
  imports: [
    ShoppingListModule,
    TypeOrmModule.forFeature([
      PreparedDish,
      PreparedDishItem,
      PreparedMeal,
      PreparedMealItem,
      Product,
      Inventory,
      InventoryProduct,
    ]),
  ],
  controllers: [MealPrepController],
  providers: [MealPrepService],
  exports: [MealPrepService],
})
export class MealPrepModule {}
