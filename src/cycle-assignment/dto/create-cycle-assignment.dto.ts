import { IsDateString, IsInt, Min } from 'class-validator';

export class CreateCycleAssignmentDto {
  @IsInt()
  @Min(1)
  cycleId: number;

  @IsDateString()
  startDateLocal: string;

  @IsDateString()
  endDateLocal: string;
}
