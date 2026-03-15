import { Type } from 'class-transformer';
import { ArrayUnique, IsArray, ValidateNested } from 'class-validator';
import { InventoryProductQtyDto } from './inventory-product-qty.dto';

export class ReconcileInventoryProductsDto {
  @IsArray()
  @ArrayUnique((item: InventoryProductQtyDto) => item?.productId)
  @ValidateNested({ each: true })
  @Type(() => InventoryProductQtyDto)
  products: InventoryProductQtyDto[];
}
