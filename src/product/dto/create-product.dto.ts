import { Type } from 'class-transformer';
import {
  IsString,
  IsOptional,
  IsInt,
  IsArray,
  IsNumber,
  IsUrl,
  ValidateNested,
  IsEnum,
  Min,
} from 'class-validator';
import { CreateProductNutritionValueDto } from './create-product-nutrition-value.dto';
import { QuantityUnit } from '../enums/quantity-unit.enum';
import { ProductUnitType } from '../enums/product-unit-type.enum';
import { ProductPriceUnit } from '../enums/product-price-unit.enum';
import { PortionUnit } from '../enums/portion-unit.enum';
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
  genericProductId?: number | null;

  @IsEnum(ProductUnitType)
  unitType: ProductUnitType;

  @IsNumber()
  @Min(0.000001)
  quantityPerUnit: number;

  @IsEnum(QuantityUnit)
  quantityUnit: QuantityUnit;

  @IsOptional()
  @IsInt()
  @Min(1)
  portionCount?: number;

  @IsOptional()
  @IsEnum(PortionUnit)
  portionUnit?: PortionUnit;

  @IsOptional()
  @IsNumber()
  @Min(0.000001)
  portionQuantityNormalized?: number;

  @IsOptional()
  @IsNumber()
  price?: number;

  @IsOptional()
  @IsEnum(ProductPriceUnit)
  priceUnit?: ProductPriceUnit;

  @IsOptional()
  @IsString()
  priceEffectiveFrom?: string;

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
