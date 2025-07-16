import { PartialType } from '@nestjs/mapped-types';
import { CreateNutritionValueDto } from './create-nutrition-value.dto';

export class UpdateNutritionValueDto extends PartialType(CreateNutritionValueDto) {}
