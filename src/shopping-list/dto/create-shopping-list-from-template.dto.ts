import { IsOptional, IsString } from 'class-validator';

export class CreateShoppingListFromTemplateDto {
  @IsOptional()
  @IsString()
  name?: string;
}
