import {
  Column,
  CreateDateColumn,
  Entity,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Product } from '../../product/entities/product.entity';
import { Slot } from '../../slot/entities/slot.entity';
import { InputDay } from './input-day.entity';

@Entity()
export class InputDayItem {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => InputDay, (inputDay) => inputDay.items, {
    nullable: false,
    eager: true,
    onDelete: 'CASCADE',
  })
  inputDay: InputDay;

  @ManyToOne(() => Slot, {
    nullable: true,
    eager: true,
    onDelete: 'SET NULL',
  })
  slot: Slot | null;

  @Column({type: 'text', nullable: true })
  slotKey: string | null;

  @ManyToOne(() => Product, {
    nullable: false,
    eager: true,
    onDelete: 'CASCADE',
  })
  product: Product;

  @Column('float')
  qty: number;

  @CreateDateColumn({ type: 'timestamptz' })
  insertedAt: Date;
}
