import { IsDateString, IsInt, IsOptional, Min } from 'class-validator';

export class UpdateCycleAssignmentDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  cycleId?: number;

  @IsOptional()
  @IsDateString()
  startDateLocal?: string;

  @IsOptional()
  @IsDateString()
  endDateLocal?: string;
}
