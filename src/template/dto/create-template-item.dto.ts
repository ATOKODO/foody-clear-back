import {
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Min,
} from 'class-validator';
import { ProductQuantityInputUnit } from 'src/product/enums/product-quantity-input-unit.enum';

export class CreateTemplateItemDto {
  @IsOptional()
  @IsIn(['product', 'dish', 'meal'])
  itemType?: 'product' | 'dish' | 'meal';

  @IsOptional()
  @IsInt()
  @Min(1)
  productId?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  dishId?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  mealId?: number | null;

  @IsNumber()
  @Min(0.000001)
  qty: number;

  @IsOptional()
  @IsEnum(ProductQuantityInputUnit)
  qtyUnit?: ProductQuantityInputUnit;

  @IsOptional()
  @IsInt()
  @Min(1)
  slotId?: number | null;

  @IsOptional()
  @IsString()
  slotKey?: string;

  @IsOptional()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/)
  preferredTime?: string;
}
