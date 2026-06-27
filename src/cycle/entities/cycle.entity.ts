import {
  Column,
  Entity,
  JoinColumn,
  JoinTable,
  ManyToMany,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { DaySet } from '../../day-set/entities/day-set.entity';
import { CycleAssignment } from '../../cycle-assignment/entities/cycle-assignment.entity';
import { NutritionValue } from '../../nutrition-value/entities/nutrition-value.entity';
import { Slot } from '../../slot/entities/slot.entity';
import { Template } from '../../template/entities/template.entity';

export enum CycleDurationType {
  JOUR = 'jour',
  SEMAINE = 'semaine',
  MOIS = 'mois',
}

export enum CycleColor {
  RED = 'red',
  BLUE = 'blue',
  GREEN = 'green',
  YELLOW = 'yellow',
  ORANGE = 'orange',
  PURPLE = 'purple',
  PINK = 'pink',
}

@Entity()
export class Cycle {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  title: string;

  @Column({
    type: 'enum',
    enum: CycleColor,
    default: CycleColor.BLUE,
  })
  color: CycleColor;

  @OneToMany(() => NutritionValue, (nutritionValue) => nutritionValue.cycle, {
    cascade: true,
    eager: true,
  })
  nutritionValues: NutritionValue[];

  @Column('int', { nullable: true })
  durationDays: number | null;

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

  @ManyToMany(() => Slot, { eager: true })
  @JoinTable({ name: 'cycle_default_slots' })
  slots: Slot[];

  @Column({ nullable: true })
  defaultTemplateId: number | null;

  @ManyToOne(() => Template, (template) => template.defaultCycles, {
    nullable: true,
    eager: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'defaultTemplateId' })
  defaultTemplate: Template | null;

  @OneToMany(() => CycleAssignment, (assignment) => assignment.cycle)
  assignments: CycleAssignment[];
}
