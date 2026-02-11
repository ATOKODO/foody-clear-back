import { Type } from 'class-transformer';
import {
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { CreateTargetNutritionValueDto } from 'src/nutrition-value/dto/create-target-nutrition-value.dto';

export class CreateSlotDto {
  @IsString()
  key: string;

  @IsString()
  title: string;

  @IsInt()
  @Min(0)
  sortOrder: number;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateTargetNutritionValueDto)
  nutritionValues?: CreateTargetNutritionValueDto[];
}
