import { IsEnum, IsInt, IsNumber, IsOptional, IsString, Min } from 'class-validator';
import { ProductQuantityInputUnit } from 'src/product/enums/product-quantity-input-unit.enum';

export class CreateTemplateItemDto {
  @IsInt()
  @Min(1)
  productId: number;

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
}
