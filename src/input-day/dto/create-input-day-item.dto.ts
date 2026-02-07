import { IsInt, IsNumber, IsOptional, IsString, Min } from 'class-validator';

export class CreateInputDayItemDto {
  @IsInt()
  @Min(1)
  productId: number;

  @IsNumber()
  @Min(0.000001)
  qty: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  slotId?: number;

  @IsOptional()
  @IsString()
  slotKey?: string;
}
