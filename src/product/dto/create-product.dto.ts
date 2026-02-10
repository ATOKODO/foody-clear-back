import { Type } from "class-transformer";
import { IsString, IsOptional, IsInt, IsArray, IsNumber, IsUrl, ValidateNested, IsEnum } from "class-validator";
import { CreateProductNutritionValueDto } from './create-product-nutrition-value.dto';
import { QuantityUnit } from "../enums/quantity-unit.enum";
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

  @IsEnum(QuantityUnit)
  quantityUnit: QuantityUnit;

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
  @Type(() => CreateProductNutritionValueDto)
  nutritionValuesCreated?: CreateProductNutritionValueDto[];
}
