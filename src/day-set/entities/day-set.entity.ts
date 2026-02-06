import {
  Column,
  Entity,
  JoinTable,
  ManyToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Cycle } from '../../cycle/entities/cycle.entity';
import { Slot } from '../../slot/entities/slot.entity';

@Entity()
export class DaySet {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  title: string;

  @Column('float')
  proteins: number;

  @Column('float')
  carbs: number;

  @Column('float')
  lipids: number;

  @ManyToMany(() => Cycle, (cycle) => cycle.daySets)
  cycles: Cycle[];

  @ManyToMany(() => Slot, (slot) => slot.daySets, { eager: true })
  @JoinTable()
  slots: Slot[];
}
