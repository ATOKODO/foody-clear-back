import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  Min,
} from 'class-validator';
import { ProductQuantityInputUnit } from 'src/product/enums/product-quantity-input-unit.enum';

export class UpdateShoppingListItemDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  productId?: number;

  @IsOptional()
  @IsNumber()
  @Min(0.000001)
  qty?: number;

  @IsOptional()
  @IsEnum(ProductQuantityInputUnit)
  qtyUnit?: ProductQuantityInputUnit | null;

  @IsOptional()
  @IsBoolean()
  checked?: boolean;
}
