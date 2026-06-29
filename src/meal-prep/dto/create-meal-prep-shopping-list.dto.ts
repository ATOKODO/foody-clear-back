import { IsOptional, IsString } from 'class-validator';

export class CreateMealPrepShoppingListDto {
  @IsOptional()
  @IsString()
  name?: string;
}
