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
} from 'class-validator';
import { Type } from 'class-transformer';
import { UpdateNutritionValueDto } from 'src/nutrition-value/dto/update-nutrition-value.dto';
import { QuantityUnit } from '../enums/quantity-unit.enum';

export class UpdateProductDto extends PartialType(CreateProductDto) {
  @IsOptional()
  @IsEnum(QuantityUnit)
  readonly quantityUnit?: QuantityUnit;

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
  @Type(() => UpdateNutritionValueDto)
  nutritionValuesUpdated?: UpdateNutritionValueDto[];
}
