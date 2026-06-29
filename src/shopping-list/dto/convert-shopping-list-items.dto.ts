import { IsInt, Min } from 'class-validator';

export class ConvertShoppingListItemsDto {
  @IsInt()
  @Min(1)
  inventoryId: number;
}
