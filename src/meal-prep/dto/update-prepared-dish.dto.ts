import { PartialType } from '@nestjs/mapped-types';
import { CreatePreparedDishDto } from './create-prepared-dish.dto';

export class UpdatePreparedDishDto extends PartialType(CreatePreparedDishDto) {}
