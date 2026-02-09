import { IsEnum, IsNumber } from 'class-validator';
import { NutritionKey } from '../enums/nutrition-key.enum';
import { NutritionReference } from '../enums/nutrition-reference.enum';
import { NutritionUnit } from '../enums/nutrition-unit.enum';
export class CreateNutritionValueDto {
  @IsEnum(NutritionKey)
  nutritionKey: NutritionKey;

  @IsNumber()
  amount: number;

  @IsEnum(NutritionUnit)
  unit: NutritionUnit;

  @IsEnum(NutritionReference)
  reference: NutritionReference;

  @IsNumber()
  productId: number;
}
