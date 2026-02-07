import { Module } from '@nestjs/common';
import { InputDayService } from './input-day.service';
import { InputDayController } from './input-day.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { InputDayItem } from './entities/input-day-item.entity';
import { InputDay } from './entities/input-day.entity';
import { CycleAssignment } from 'src/cycle-assignment/entities/cycle-assignment.entity';
import { Product } from 'src/product/entities/product.entity';
import { Cycle } from 'src/cycle/entities/cycle.entity';
import { DaySet } from 'src/day-set/entities/day-set.entity';
import { Slot } from 'src/slot/entities/slot.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      InputDay,
      InputDayItem,
      CycleAssignment,
      Product,
      Cycle,
      DaySet,
      Slot,
    ]),
  ],
  controllers: [InputDayController],
  providers: [InputDayService],
})
export class InputDayModule {}
