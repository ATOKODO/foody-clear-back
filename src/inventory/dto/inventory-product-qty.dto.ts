import { IsEnum, IsInt, IsNumber, IsOptional, Min } from 'class-validator';
import { ProductQuantityInputUnit } from 'src/product/enums/product-quantity-input-unit.enum';
import { PurchaseAccountingMode } from '../enums/purchase-accounting-mode.enum';

export class InventoryProductQtyDto {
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
  @IsEnum(PurchaseAccountingMode)
  purchaseAccountingMode?: PurchaseAccountingMode;
}
