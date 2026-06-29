import { IsBoolean } from 'class-validator';

export class CheckAllShoppingListItemsDto {
  @IsBoolean()
  checked: boolean;
}
