import { Module } from '@nestjs/common';
import { GenericProductService } from './generic-product.service';
import { GenericProductController } from './generic-product.controller';

@Module({
  controllers: [GenericProductController],
  providers: [GenericProductService],
})
export class GenericProductModule {}
