import {
  ArrayUnique,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsPositive,
  Min,
  ValidateNested,
} from 'class-validator';
import { CycleColor, CycleDurationType } from '../entities/cycle.entity';
import { Type } from 'class-transformer';
import { CreateTargetNutritionValueDto } from 'src/nutrition-value/dto/create-target-nutrition-value.dto';

export class CreateCycleDto {
  @IsString()
  title: string;

  @IsEnum(CycleColor)
  color: CycleColor;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateTargetNutritionValueDto)
  nutritionValues?: CreateTargetNutritionValueDto[];

  @IsInt()
  @Min(1)
  durationDays: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  durationCount?: number;

  @IsOptional()
  @IsEnum(CycleDurationType)
  durationType?: CycleDurationType;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  daySetIds?: number[];

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  @Min(0, { each: true })
  daySetOrder?: number[];

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  slotIds?: number[];

  @IsOptional()
  @IsInt()
  @IsPositive()
  defaultTemplateId?: number | null;
}
