import { Column, Entity, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Cycle } from '../../cycle/entities/cycle.entity';

@Entity()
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
