import { IsString, IsNumber } from 'class-validator';
export class CreateNutritionValueDto {
  @IsString()
  label: string;

  @IsNumber()
  amount: number;

  @IsString()
  unit: string;

  @IsNumber()
  per: number;

  @IsNumber()
  productId: number;
}
