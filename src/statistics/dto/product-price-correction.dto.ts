import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { ProductPriceUnit } from 'src/product/enums/product-price-unit.enum';

export class ProductPriceCorrectionDto {
  @IsInt()
  @Min(1)
  productId: number;

  @IsNumber()
  @Min(0)
  price: number;

  @IsEnum(ProductPriceUnit)
  priceUnit: ProductPriceUnit;

  @IsString()
  effectiveFrom: string;

  @IsOptional()
  @IsString()
  effectiveTo?: string | null;

  @IsOptional()
  @IsBoolean()
  recalculatePurchases?: boolean;
}
