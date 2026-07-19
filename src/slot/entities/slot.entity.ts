import {
  Column,
  Entity,
  ManyToMany,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { DaySet } from '../../day-set/entities/day-set.entity';
import { NutritionValue } from '../../nutrition-value/entities/nutrition-value.entity';

@Entity()
export class Slot {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ unique: true })
  key: string;

  @Column()
  title: string;

  @Column('int', { default: 0 })
  sortOrder: number;

  @Column({ type: 'time', nullable: true })
  startTime: string | null;

  @Column({ type: 'time', nullable: true })
  endTime: string | null;

  @OneToMany(() => NutritionValue, (nutritionValue) => nutritionValue.slot, {
    cascade: true,
    eager: true,
  })
  nutritionValues: NutritionValue[];

  @ManyToMany(() => DaySet, (daySet) => daySet.slots)
  daySets: DaySet[];
}
