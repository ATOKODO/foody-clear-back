import { Column, Entity, ManyToMany, PrimaryGeneratedColumn } from 'typeorm';
import { DaySet } from '../../day-set/entities/day-set.entity';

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

  @Column('float', { default: 0 })
  proteins: number;

  @Column('float', { default: 0 })
  carbs: number;

  @Column('float', { default: 0 })
  lipids: number;

  @ManyToMany(() => DaySet, (daySet) => daySet.slots)
  daySets: DaySet[];
}
