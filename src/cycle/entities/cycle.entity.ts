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
import { NutritionValue } from '../../nutrition-value/entities/nutrition-value.entity';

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

  @OneToMany(() => NutritionValue, (nutritionValue) => nutritionValue.cycle, {
    cascade: true,
    eager: true,
  })
  nutritionValues: NutritionValue[];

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
