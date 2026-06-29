import {
  IsArray,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
  IsIn,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ProductQuantityInputUnit } from 'src/product/enums/product-quantity-input-unit.enum';

export class PreparedMealItemInputDto {
  @IsIn(['product', 'dish'])
  itemType: 'product' | 'dish';

  @IsOptional()
  @IsInt()
  @Min(1)
  productId?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  dishId?: number | null;

  @IsNumber()
  @Min(0.000001)
  qty: number;

  @IsOptional()
  @IsEnum(ProductQuantityInputUnit)
  qtyUnit?: ProductQuantityInputUnit | null;
}

export class CreatePreparedMealDto {
  @IsString()
  name: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PreparedMealItemInputDto)
  items: PreparedMealItemInputDto[];
}
