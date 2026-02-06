import { IsNumber, IsString, Min } from 'class-validator';

export class CreateSlotDto {
  @IsString()
  title: string;

  @IsNumber()
  @Min(0)
  proteins: number;

  @IsNumber()
  @Min(0)
  carbs: number;

  @IsNumber()
  @Min(0)
  lipids: number;
}
