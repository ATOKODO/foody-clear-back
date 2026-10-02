import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { OpenFoodFactsController } from './open-food-facts.controller';
import { OpenFoodFactsService } from './open-food-facts.service';

@Module({
  imports: [ConfigModule],
  controllers: [OpenFoodFactsController],
  providers: [OpenFoodFactsService],
})
export class OpenFoodFactsModule {}
