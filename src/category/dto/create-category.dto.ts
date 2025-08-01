import { IsString, IsInt, Min } from 'class-validator';

export class CreateCategoryDto {
  @IsString()
  name: string;

  @IsInt()
  @Min(0)
  warnBeforeDays: number;

  @IsInt()
  @Min(0)
  recentlyExpiredDays: number;

  @IsInt()
  @Min(0)
  minQuantity: number;
}
