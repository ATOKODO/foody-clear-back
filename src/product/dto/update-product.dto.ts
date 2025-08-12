import { PartialType } from '@nestjs/mapped-types';
import { CreateProductDto } from './create-product.dto';
import {
  IsOptional,
  IsNumber,
  IsBoolean,
  IsArray,
  ArrayNotEmpty,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { UpdateNutritionValueDto } from 'src/nutrition-value/dto/update-nutrition-value.dto';

export class UpdateProductDto extends PartialType(CreateProductDto) {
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
