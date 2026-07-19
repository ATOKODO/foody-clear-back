import {
  Column,
  Entity,
  Index,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Cycle } from '../../cycle/entities/cycle.entity';

@Entity()
@Index('IDX_cycle_assignment_start_date_local', ['startDateLocal'])
@Index('IDX_cycle_assignment_end_date_local', ['endDateLocal'])
export class CycleAssignment {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => Cycle, (cycle) => cycle.assignments, {
    nullable: false,
    eager: true,
    onDelete: 'CASCADE',
  })
  cycle: Cycle;

  @Column({ type: 'date' })
  startDateLocal: string;

  @Column({ type: 'date' })
  endDateLocal: string;
}
