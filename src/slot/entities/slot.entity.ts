import { Column, Entity, ManyToMany, PrimaryGeneratedColumn } from 'typeorm';
import { DaySet } from '../../day-set/entities/day-set.entity';

@Entity()
export class Slot {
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

  @ManyToMany(() => DaySet, (daySet) => daySet.slots)
  daySets: DaySet[];
}
