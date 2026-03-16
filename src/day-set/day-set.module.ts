import { Module } from '@nestjs/common';
import { DaySetService } from './day-set.service';
import { DaySetController } from './day-set.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DaySet } from './entities/day-set.entity';
import { Slot } from 'src/slot/entities/slot.entity';
import { Template } from 'src/template/entities/template.entity';

@Module({
  imports: [TypeOrmModule.forFeature([DaySet, Slot, Template])],
  controllers: [DaySetController],
  providers: [DaySetService],
})
export class DaySetModule {}
