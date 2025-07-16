import { Module } from '@nestjs/common';
import { NutritionValueService } from './nutrition-value.service';
import { NutritionValueController } from './nutrition-value.controller';

@Module({
  controllers: [NutritionValueController],
  providers: [NutritionValueService],
})
export class NutritionValueModule {}
