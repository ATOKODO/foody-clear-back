import { Module } from '@nestjs/common';
import { CycleModule as LegacyCycleModule } from 'src/cycle/cycle.module';
import { CycleAssignmentModule as LegacyCycleAssignmentModule } from 'src/cycle-assignment/cycle-assignment.module';
import { DaySetModule as LegacyDaySetModule } from 'src/day-set/day-set.module';
import { InputDayModule as LegacyInputDayModule } from 'src/input-day/input-day.module';
import { SlotModule as LegacySlotModule } from 'src/slot/slot.module';
import { TemplateModule as LegacyTemplateModule } from 'src/template/template.module';

@Module({
  imports: [
    LegacyInputDayModule,
    LegacyCycleModule,
    LegacyCycleAssignmentModule,
    LegacyDaySetModule,
    LegacySlotModule,
    LegacyTemplateModule,
  ],
})
export class PlanningModule {}
