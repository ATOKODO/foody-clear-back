import { PartialType } from '@nestjs/mapped-types';
import { CreateProductDto } from './create-product.dto';
import { IsOptional, IsNumber, IsBoolean, IsArray, ArrayNotEmpty } from 'class-validator';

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

}
