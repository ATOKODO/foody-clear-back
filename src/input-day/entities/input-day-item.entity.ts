import { Column, Entity, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Product } from '../../product/entities/product.entity';
import { Slot } from '../../slot/entities/slot.entity';

@Entity()
export class InputDayItem {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'date' })
  dateLocal: string;

  @ManyToOne(() => Slot, {
    nullable: true,
    eager: true,
    onDelete: 'SET NULL',
  })
  slot: Slot | null;

  @Column({ nullable: true })
  slotKey: string | null;

  @ManyToOne(() => Product, {
    nullable: false,
    eager: true,
    onDelete: 'CASCADE',
  })
  product: Product;

  @Column('float')
  qty: number;
}
