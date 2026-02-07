import { IsInt, IsNumber, IsString, Min } from 'class-validator';

export class CreateSlotDto {
  @IsString()
  key: string;

  @IsString()
  title: string;

  @IsInt()
  @Min(0)
  sortOrder: number;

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
