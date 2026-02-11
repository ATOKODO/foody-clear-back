import { OmitType } from '@nestjs/mapped-types';
import { CreateNutritionValueDto } from './create-nutrition-value.dto';

export class CreateTargetNutritionValueDto extends OmitType(
  CreateNutritionValueDto,
  ['productId'] as const,
) {}
