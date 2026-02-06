import { PartialType } from '@nestjs/mapped-types';
import { CreateDaySetDto } from './create-day-set.dto';

export class UpdateDaySetDto extends PartialType(CreateDaySetDto) {}
