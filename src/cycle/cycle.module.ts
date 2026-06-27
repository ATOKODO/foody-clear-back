import { Module } from '@nestjs/common';
import { CycleService } from './cycle.service';
import { CycleController } from './cycle.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Cycle } from './entities/cycle.entity';
import { DaySet } from 'src/day-set/entities/day-set.entity';
import { CycleAssignment } from 'src/cycle-assignment/entities/cycle-assignment.entity';
import { Slot } from 'src/slot/entities/slot.entity';
import { Template } from 'src/template/entities/template.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([Cycle, DaySet, CycleAssignment, Slot, Template]),
  ],
  controllers: [CycleController],
  providers: [CycleService],
})
export class CycleModule {}
