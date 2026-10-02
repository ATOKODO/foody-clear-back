import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Product } from '../../product/entities/product.entity';
import { Slot } from '../../slot/entities/slot.entity';
import { InputDay } from './input-day.entity';
import { Inventory } from '../../inventory/entities/inventory.entity';
import { ProductQuantityInputUnit } from '../../product/enums/product-quantity-input-unit.enum';
import { TemplateItem } from 'src/template/entities/template-item.entity';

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

  @Column({ type: 'text', nullable: true })
  slotKey: string | null;

  @ManyToOne(() => Product, {
    nullable: false,
    eager: true,
    onDelete: 'CASCADE',
  })
  product: Product;

  @Column('float')
  qty: number;

  @Column({
    type: 'enum',
    enum: ProductQuantityInputUnit,
    nullable: true,
  })
  qtyUnit: ProductQuantityInputUnit | null;

  @Column('float', { nullable: true })
  qtyNormalized: number | null;

  @Column({ nullable: true })
  inventoryId: number | null;

  @Column({ type: 'jsonb', nullable: true })
  inventoryAllocations: { inventoryId: number; qtyNormalized: number }[] | null;

  @ManyToOne(() => Inventory, {
    nullable: true,
    eager: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'inventoryId' })
  inventory: Inventory | null;

  @CreateDateColumn({ type: 'timestamptz' })
  insertedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  occurredAt: Date | null;

  @Column({ nullable: true })
  templateItemId: number | null;

  @ManyToOne(() => TemplateItem, {
    nullable: true,
    eager: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'templateItemId' })
  templateItem: TemplateItem | null;
}
