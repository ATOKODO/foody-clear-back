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
import { Cycle } from '../../cycle/entities/cycle.entity';
import { Slot } from '../../slot/entities/slot.entity';
import { NutritionValue } from '../../nutrition-value/entities/nutrition-value.entity';
import { Template } from 'src/template/entities/template.entity';

@Entity()
export class DaySet {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  title: string;

  @OneToMany(() => NutritionValue, (nutritionValue) => nutritionValue.daySet, {
    cascade: true,
    eager: true,
  })
  nutritionValues: NutritionValue[];

  @ManyToMany(() => Cycle, (cycle) => cycle.daySets)
  cycles: Cycle[];

  @ManyToMany(() => Slot, (slot) => slot.daySets, { eager: true })
  @JoinTable()
  slots: Slot[];

  @Column({ nullable: true })
  templateId: number | null;

  @ManyToOne(() => Template, (template) => template.daySets, {
    nullable: true,
    eager: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'templateId' })
  template: Template | null;
}
