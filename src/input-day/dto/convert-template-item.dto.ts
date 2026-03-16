import { IsInt, Min } from 'class-validator';

export class ConvertTemplateItemDto {
  @IsInt()
  @Min(1)
  inventoryId: number;
}
