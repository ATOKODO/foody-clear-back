import { PartialType } from '@nestjs/mapped-types';
import { CreateGenericProductDto } from './create-generic-product.dto';

export class UpdateGenericProductDto extends PartialType(
  CreateGenericProductDto,
) {}
