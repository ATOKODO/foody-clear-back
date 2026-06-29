import { IsString } from 'class-validator';

export class CreateShoppingListTemplateDto {
  @IsString()
  name: string;
}
