import { IsEnum, IsInt, IsNumber, IsString, Min } from 'class-validator';
import { CycleDurationType } from '../entities/cycle.entity';

export class CreateCycleDto {
  @IsString()
  title: string;

  @IsString()
  color: string;

  @IsNumber()
  @Min(0)
  proteins: number;

  @IsNumber()
  @Min(0)
  carbs: number;

  @IsNumber()
  @Min(0)
  lipids: number;

  @IsInt()
  @Min(0)
  durationCount: number;

  @IsEnum(CycleDurationType)
  durationType: CycleDurationType;
}
