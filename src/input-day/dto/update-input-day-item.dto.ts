import { IsNumber, Min } from 'class-validator';

export class UpdateInputDayItemDto {
  @IsNumber()
  @Min(0.000001)
  qty: number;
}
