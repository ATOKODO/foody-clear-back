import { Module } from '@nestjs/common';
import { NutritionValueService } from './nutrition-value.service';
import { NutritionValueController } from './nutrition-value.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Product } from 'src/product/entities/product.entity';
import { NutritionValue } from './entities/nutrition-value.entity';

@Module({
  imports: [TypeOrmModule.forFeature([NutritionValue, Product])],
  controllers: [NutritionValueController],
  providers: [NutritionValueService],
})
export class NutritionValueModule {}
