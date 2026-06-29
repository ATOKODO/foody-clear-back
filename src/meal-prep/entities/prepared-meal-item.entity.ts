import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Product } from 'src/product/entities/product.entity';
import { ProductQuantityInputUnit } from 'src/product/enums/product-quantity-input-unit.enum';
import { PreparedDish } from './prepared-dish.entity';
import { PreparedMeal } from './prepared-meal.entity';

@Entity()
export class PreparedMealItem {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => PreparedMeal, (meal) => meal.items, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'mealId' })
  meal: PreparedMeal;

  @Column()
  mealId: number;

  @Column({ type: 'text' })
  itemType: 'product' | 'dish';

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
