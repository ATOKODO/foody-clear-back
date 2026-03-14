import { PartialType } from '@nestjs/mapped-types';
import { IsEnum, IsOptional, IsString } from 'class-validator';
import { CreateCycleDto } from './create-cycle.dto';

export enum CycleAssignmentRescheduleScope {
  FUTURE = 'future',
  ALL = 'all',
}

export enum CycleAssignmentGapMode {
  PRESERVE = 'preserve',
  COMPACT = 'compact',
}

export class UpdateCycleDto extends PartialType(CreateCycleDto) {
  @IsOptional()
  @IsEnum(CycleAssignmentRescheduleScope)
  assignmentRescheduleScope?: CycleAssignmentRescheduleScope;

  @IsOptional()
  @IsEnum(CycleAssignmentGapMode)
  assignmentGapMode?: CycleAssignmentGapMode;

  @IsOptional()
  @IsString()
  assignmentEffectiveDateLocal?: string;
}
