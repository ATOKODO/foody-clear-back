import { Module } from '@nestjs/common';
import { GenericProductService } from './generic-product.service';
import { GenericProductController } from './generic-product.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GenericProduct } from './entities/generic-product.entity';

@Module({
  imports: [ TypeOrmModule.forFeature([GenericProduct]) ],
  controllers: [GenericProductController],
  providers: [GenericProductService],
})
export class GenericProductModule {}
