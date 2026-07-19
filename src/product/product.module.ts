import { Module } from '@nestjs/common';
import { ProductService } from './product.service';
import { ProductController } from './product.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Product } from './entities/product.entity';
import { Category } from 'src/category/entities/category.entity';
import { GenericProduct } from 'src/generic-product/entities/generic-product.entity';
import { NutritionValue } from 'src/nutrition-value/entities/nutrition-value.entity';
import { Tag } from 'src/tag/entities/tag.entity';
import { ProductPriceVersion } from './entities/product-price-version.entity';
import { ProductPriceBootstrapService } from './product-price-bootstrap.service';
import { ProductPricingService } from './product-pricing.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Product,
      ProductPriceVersion,
      Category,
      GenericProduct,
      Tag,
      NutritionValue,
    ]),
  ],
  controllers: [ProductController],
  providers: [
    ProductService,
    ProductPricingService,
    ProductPriceBootstrapService,
  ],
  exports: [ProductPricingService],
})
export class ProductModule {}
