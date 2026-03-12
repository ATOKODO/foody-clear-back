// src/generic-products/dto/create-generic-product.dto.ts

import { IsString, IsNumber, Min, IsEnum, IsOptional } from 'class-validator';
import { PortionUnit } from '../../product/enums/portion-unit.enum';
import { QuantityUnit } from '../../product/enums/quantity-unit.enum';

export class CreateGenericProductDto {
  @IsString()
  name: string;

  @IsNumber()
  @Min(0)
  minQuantityUnit: number;

  @IsOptional()
  @IsEnum(PortionUnit)
  minQuantityUnitType?: PortionUnit;

  @IsNumber()
  @Min(0)
  minQuantityMetric: number;

  @IsOptional()
  @IsEnum(QuantityUnit)
  minQuantityMetricType?: QuantityUnit;
}
