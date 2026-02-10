import { OmitType } from '@nestjs/mapped-types';
import { UpdateNutritionValueDto } from 'src/nutrition-value/dto/update-nutrition-value.dto';

export class UpdateProductNutritionValueDto extends OmitType(
  UpdateNutritionValueDto,
  ['productId'] as const,
) {}
