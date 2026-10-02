import { PartialType } from '@nestjs/mapped-types';
import { CreateProductDto } from './create-product.dto';
import {
  IsOptional,
  IsNumber,
  IsBoolean,
  IsArray,
  ArrayNotEmpty,
  ValidateNested,
  IsEnum,
  IsInt,
  Min,
  IsString,
} from 'class-validator';
import { Type } from 'class-transformer';
import { UpdateProductNutritionValueDto } from './update-product-nutrition-value.dto';
import { QuantityUnit } from '../enums/quantity-unit.enum';
import { ProductUnitType } from '../enums/product-unit-type.enum';
import { ProductPriceUnit } from '../enums/product-price-unit.enum';
import { PortionUnit } from '../enums/portion-unit.enum';

export class UpdateProductDto extends PartialType(CreateProductDto) {
  @IsOptional()
  @IsEnum(QuantityUnit)
  readonly quantityUnit?: QuantityUnit;

  @IsOptional()
  @IsEnum(ProductUnitType)
  readonly unitType?: ProductUnitType;

  @IsOptional()
  @IsEnum(ProductPriceUnit)
  readonly priceUnit?: ProductPriceUnit;

  @IsOptional()
  @IsString()
  readonly priceEffectiveFrom?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  readonly portionCount?: number;

  @IsOptional()
  @IsEnum(PortionUnit)
  readonly portionUnit?: PortionUnit;

  @IsOptional()
  @IsNumber()
  @Min(0.000001)
  readonly portionQuantityNormalized?: number;

  @IsOptional()
  @IsNumber()
  readonly categoryId?: number;

  @IsOptional()
  @IsBoolean()
  readonly clearCategory?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  readonly tagIdsToAdd?: number[];

  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  readonly tagIdsToRemove?: number[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => UpdateProductNutritionValueDto)
  nutritionValuesUpdated?: UpdateProductNutritionValueDto[];

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  @Min(1, { each: true })
  nutritionValueIdsToRemove?: number[];
}
