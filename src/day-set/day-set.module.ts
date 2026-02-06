import { Module } from '@nestjs/common';
import { DaySetService } from './day-set.service';
import { DaySetController } from './day-set.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DaySet } from './entities/day-set.entity';

@Module({
  imports: [TypeOrmModule.forFeature([DaySet])],
  controllers: [DaySetController],
  providers: [DaySetService],
})
export class DaySetModule {}
