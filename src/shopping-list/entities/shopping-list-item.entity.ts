import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Product } from 'src/product/entities/product.entity';
import { ProductQuantityInputUnit } from 'src/product/enums/product-quantity-input-unit.enum';
import { ShoppingList } from './shopping-list.entity';

@Entity()
export class ShoppingListItem {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => ShoppingList, (shoppingList) => shoppingList.items, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'shoppingListId' })
  shoppingList: ShoppingList;

  @Column()
  shoppingListId: number;

  @ManyToOne(() => Product, {
    nullable: false,
    eager: true,
    onDelete: 'CASCADE',
  })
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

  @Column({ default: false })
  checked: boolean;
}
