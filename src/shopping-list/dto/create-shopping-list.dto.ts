import {
  ArrayNotEmpty,
  IsArray,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ShoppingListItemQtyDto } from './shopping-list-item-qty.dto';

export class CreateShoppingListDto {
  @IsString()
  name: string;

  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => ShoppingListItemQtyDto)
  items?: ShoppingListItemQtyDto[];
}
