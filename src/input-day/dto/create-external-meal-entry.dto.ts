import { Type } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { ExternalMealEntryPaymentStatus } from '../enums/external-meal-entry-payment-status.enum';
import { ExternalMealEntryMacrosDto } from './external-meal-entry-macros.dto';

export class CreateExternalMealEntryDto {
  @IsOptional()
  @IsString()
  dateLocal?: string;

  @IsDateString()
  occurredAt: string;

  @IsString()
  @MaxLength(120)
  name: string;

  @IsEnum(ExternalMealEntryPaymentStatus)
  paymentStatus: ExternalMealEntryPaymentStatus;

  @IsOptional()
  @IsNumber()
  @Min(0.01)
  priceAmount?: number | null;

  @ValidateNested()
  @Type(() => ExternalMealEntryMacrosDto)
  nutritionValue: ExternalMealEntryMacrosDto;

  @IsOptional()
  @IsInt()
  @Min(1)
  slotId?: number | null;

  @IsOptional()
  @IsString()
  slotKey?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  restaurantName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;
}
