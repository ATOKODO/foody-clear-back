import { PartialType } from '@nestjs/mapped-types';
import { CreatePreparedMealDto } from './create-prepared-meal.dto';

export class UpdatePreparedMealDto extends PartialType(CreatePreparedMealDto) {}
