import { IsEnum, IsNumber, IsOptional, Min } from 'class-validator';
import { ProductQuantityInputUnit } from 'src/product/enums/product-quantity-input-unit.enum';

export class UpdateInputDayItemDto {
  @IsNumber()
  @Min(0.000001)
  qty: number;

  @IsOptional()
  @IsEnum(ProductQuantityInputUnit)
  qtyUnit?: ProductQuantityInputUnit;
}
