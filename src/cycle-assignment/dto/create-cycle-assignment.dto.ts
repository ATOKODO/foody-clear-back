import { IsDateString, IsInt, IsOptional, Min } from 'class-validator';

export class CreateCycleAssignmentDto {
  @IsInt()
  @Min(1)
  cycleId: number;

  @IsDateString()
  startDateLocal: string;

  @IsOptional()
  @IsDateString()
  endDateLocal?: string;
}
