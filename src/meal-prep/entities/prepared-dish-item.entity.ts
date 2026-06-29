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

@Entity()
export class PreparedDishItem {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => PreparedDish, (dish) => dish.items, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'dishId' })
  dish: PreparedDish;

  @Column()
  dishId: number;

  @ManyToOne(() => Product, {
    nullable: false,
    eager: true,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'productId' })
  product: Product;

  @Column()
  productId: number;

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
