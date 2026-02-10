import { OmitType } from '@nestjs/mapped-types';
import { CreateNutritionValueDto } from 'src/nutrition-value/dto/create-nutrition-value.dto';

export class CreateProductNutritionValueDto extends OmitType(
  CreateNutritionValueDto,
  ['productId'] as const,
) {}
