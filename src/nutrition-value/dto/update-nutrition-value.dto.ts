import { PartialType } from '@nestjs/mapped-types';
import { CreateNutritionValueDto } from './create-nutrition-value.dto';
import { IsOptional, IsInt } from 'class-validator';

export class UpdateNutritionValueDto extends PartialType(
  CreateNutritionValueDto,
) {
  @IsOptional()
  @IsInt()
  id?: number; // nécessaire pour matcher une NV existante lors d'un PATCH produit
}
