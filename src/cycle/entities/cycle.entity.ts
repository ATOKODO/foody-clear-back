import {
  Column,
  Entity,
  JoinTable,
  ManyToMany,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { DaySet } from '../../day-set/entities/day-set.entity';
import { CycleAssignment } from '../../cycle-assignment/entities/cycle-assignment.entity';

export enum CycleDurationType {
  JOUR = 'jour',
  SEMAINE = 'semaine',
  MOIS = 'mois',
}

@Entity()
export class Cycle {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  title: string;

  @Column()
  color: string;

  @Column('float')
  proteins: number;

  @Column('float')
  carbs: number;

  @Column('float')
  lipids: number;

  @Column('int')
  durationCount: number;

  @Column({
    type: 'enum',
    enum: CycleDurationType,
  })
  durationType: CycleDurationType;

  @ManyToMany(() => DaySet, (daySet) => daySet.cycles, { eager: true })
  @JoinTable()
  daySets: DaySet[];

  @Column('int', { array: true, default: '{}' })
  daySetOrder: number[];

  @OneToMany(() => CycleAssignment, (assignment) => assignment.cycle)
  assignments: CycleAssignment[];
}
