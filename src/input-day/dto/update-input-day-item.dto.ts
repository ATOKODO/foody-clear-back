import {
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { ProductQuantityInputUnit } from 'src/product/enums/product-quantity-input-unit.enum';

export class UpdateInputDayItemDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  productId?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  inventoryId?: number;

  @IsOptional()
  @IsNumber()
  @Min(0.000001)
  qty?: number;

  @IsOptional()
  @IsEnum(ProductQuantityInputUnit)
  qtyUnit?: ProductQuantityInputUnit;

  @IsOptional()
  @IsInt()
  @Min(1)
  slotId?: number | null;

  @IsOptional()
  @IsString()
  slotKey?: string | null;

  @IsOptional()
  @IsString()
  dateLocal?: string;

  @IsOptional()
  @IsDateString()
  occurredAt?: string | null;
}
