import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { CreateTargetNutritionValueDto } from 'src/nutrition-value/dto/create-target-nutrition-value.dto';

export class CreateDaySetDto {
  @IsString()
  title: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateTargetNutritionValueDto)
  nutritionValues?: CreateTargetNutritionValueDto[];

  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  slotIds?: number[];

  @IsOptional()
  @IsInt()
  @Min(1)
  templateId?: number | null;
}
