import { Column, Entity, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { InputDayItem } from './input-day-item.entity';

@Entity()
export class InputDay {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'date', unique: true })
  dateLocal: string;

  @OneToMany(() => InputDayItem, (item) => item.inputDay)
  items: InputDayItem[];
}
