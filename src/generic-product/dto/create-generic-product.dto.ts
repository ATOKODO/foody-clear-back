// src/generic-products/dto/create-generic-product.dto.ts

import { IsString, IsNumber, Min } from 'class-validator';

export class CreateGenericProductDto {
  @IsString()
  name: string;

  @IsNumber()
  @Min(0)
  minQuantityUnit: number;

  @IsNumber()
  @Min(0)
  minQuantityMetric: number;
}
