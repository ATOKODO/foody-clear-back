import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Product } from 'src/product/entities/product.entity';
import { Slot } from 'src/slot/entities/slot.entity';
import { ProductQuantityInputUnit } from 'src/product/enums/product-quantity-input-unit.enum';
import { Template } from './template.entity';

@Entity()
export class TemplateItem {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => Template, (template) => template.items, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'templateId' })
  template: Template;

  @ManyToOne(() => Slot, {
    nullable: true,
    eager: true,
    onDelete: 'SET NULL',
  })
  slot: Slot | null;

  @Column({ type: 'text', nullable: true })
  slotKey: string | null;

  @Column({ type: 'time', default: '06:00:00' })
  preferredTime: string;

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
    enumName: 'template_item_qtyunit_enum',
    nullable: true,
  })
  qtyUnit: ProductQuantityInputUnit | null;

  @Column('float', { nullable: true })
  qtyNormalized: number | null;
}
