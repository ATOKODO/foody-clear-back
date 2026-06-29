import { IsOptional, IsString } from 'class-validator';

export class UpdateShoppingListTemplateDto {
  @IsOptional()
  @IsString()
  name?: string;
}
