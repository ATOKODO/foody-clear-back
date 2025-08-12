import { Type } from "class-transformer";
import { IsString, IsOptional, IsInt, IsArray, IsNumber, IsUrl, ValidateNested } from "class-validator";
import { CreateNutritionValueDto } from "src/nutrition-value/dto/create-nutrition-value.dto";
export class CreateProductDto {
  @IsString()
  name: string;

  @IsOptional()
  @IsString()
  barcode?: string;

  @IsInt()
  @IsOptional()
  categoryId: number;

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  tagIds?: number[];

  @IsOptional()
  @IsInt()
  genericProductId?: number;

  @IsString()
  unitType: string;

  @IsNumber()
  quantityPerUnit: number;

  @IsString()
  quantityUnit: string;

  @IsOptional()
  @IsNumber()
  price?: number;

  @IsOptional()
  @IsUrl()
  url?: string;

  @IsOptional()
  @IsString()
  memo?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateNutritionValueDto)
  nutritionValuesCreated?: CreateNutritionValueDto[];
}
