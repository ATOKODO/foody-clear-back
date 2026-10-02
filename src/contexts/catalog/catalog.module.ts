import { Module } from '@nestjs/common';
import { CategoryModule as LegacyCategoryModule } from 'src/category/category.module';
import { GenericProductModule as LegacyGenericProductModule } from 'src/generic-product/generic-product.module';
import { NutritionValueModule as LegacyNutritionValueModule } from 'src/nutrition-value/nutrition-value.module';
import { ProductModule as LegacyProductModule } from 'src/product/product.module';
import { TagModule as LegacyTagModule } from 'src/tag/tag.module';
import { OpenFoodFactsModule } from 'src/open-food-facts/open-food-facts.module';

@Module({
  imports: [
    OpenFoodFactsModule,
    LegacyProductModule,
    LegacyCategoryModule,
    LegacyGenericProductModule,
    LegacyNutritionValueModule,
    LegacyTagModule,
  ],
})
export class CatalogModule {}
