import { Module } from '@nestjs/common';
import { CycleAssignmentService } from './cycle-assignment.service';
import { CycleAssignmentController } from './cycle-assignment.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CycleAssignment } from './entities/cycle-assignment.entity';
import { Cycle } from 'src/cycle/entities/cycle.entity';

@Module({
  imports: [TypeOrmModule.forFeature([CycleAssignment, Cycle])],
  controllers: [CycleAssignmentController],
  providers: [CycleAssignmentService],
  exports: [CycleAssignmentService],
})
export class CycleAssignmentModule {}
