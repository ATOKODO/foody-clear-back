import {
  ArrayNotEmpty,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsArray,
  IsString,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ProductQuantityInputUnit } from 'src/product/enums/product-quantity-input-unit.enum';

export class CreateInputDayItemDto {
  @IsInt()
  @Min(1)
  productId: number;

  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Type(() => Number)
  inventoryIds?: number[];

  @IsOptional()
  @IsInt()
  @Min(1)
  inventoryId?: number;

  @IsNumber()
  @Min(0.000001)
  qty: number;

  @IsOptional()
  @IsEnum(ProductQuantityInputUnit)
  qtyUnit?: ProductQuantityInputUnit;

  @IsOptional()
  @IsInt()
  @Min(1)
  slotId?: number;

  @IsOptional()
  @IsString()
  slotKey?: string;

  @IsOptional()
  @IsDateString()
  occurredAt?: string;
}
