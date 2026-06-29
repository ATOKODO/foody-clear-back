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
import { PreparedDish } from 'src/meal-prep/entities/prepared-dish.entity';
import { PreparedMeal } from 'src/meal-prep/entities/prepared-meal.entity';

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

  @Column({ type: 'text', default: 'product' })
  itemType: 'product' | 'dish' | 'meal';

  @ManyToOne(() => Product, {
    nullable: true,
    eager: true,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'productId' })
  product: Product | null;

  @Column({ nullable: true })
  productId: number | null;

  @ManyToOne(() => PreparedDish, {
    nullable: true,
    eager: true,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'dishId' })
  dish: PreparedDish | null;

  @Column({ nullable: true })
  dishId: number | null;

  @ManyToOne(() => PreparedMeal, {
    nullable: true,
    eager: true,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'mealId' })
  meal: PreparedMeal | null;

  @Column({ nullable: true })
  mealId: number | null;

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
