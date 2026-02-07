import { Type } from 'class-transformer';
import { ArrayNotEmpty, IsArray, ValidateNested } from 'class-validator';
import { CreateInputDayItemDto } from './create-input-day-item.dto';

export class CreateInputDayItemsDto {
  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => CreateInputDayItemDto)
  items: CreateInputDayItemDto[];
}
