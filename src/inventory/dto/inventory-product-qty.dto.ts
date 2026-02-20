import { IsInt, IsNumber, Min } from 'class-validator';

export class InventoryProductQtyDto {
  @IsInt()
  @Min(1)
  productId: number;

  @IsNumber()
  @Min(0.000001)
  qty: number;
}
