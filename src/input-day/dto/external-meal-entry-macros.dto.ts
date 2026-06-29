import { IsNumber, Min } from 'class-validator';

export class ExternalMealEntryMacrosDto {
  @IsNumber()
  @Min(0)
  energyKcal: number;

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
