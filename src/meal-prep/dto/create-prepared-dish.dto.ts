import {
  IsArray,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ProductQuantityInputUnit } from 'src/product/enums/product-quantity-input-unit.enum';

export class PreparedDishItemInputDto {
  @IsInt()
  @Min(1)
  productId: number;

  @IsNumber()
  @Min(0.000001)
  qty: number;

  @IsOptional()
  @IsEnum(ProductQuantityInputUnit)
  qtyUnit?: ProductQuantityInputUnit | null;
}

export class CreatePreparedDishDto {
  @IsString()
  name: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PreparedDishItemInputDto)
  items: PreparedDishItemInputDto[];
}
