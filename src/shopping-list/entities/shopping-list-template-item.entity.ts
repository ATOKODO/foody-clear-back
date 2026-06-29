import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Product } from 'src/product/entities/product.entity';
import { ProductQuantityInputUnit } from 'src/product/enums/product-quantity-input-unit.enum';
import { ShoppingListTemplate } from './shopping-list-template.entity';

@Entity()
export class ShoppingListTemplateItem {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => ShoppingListTemplate, (template) => template.items, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'templateId' })
  template: ShoppingListTemplate;

  @Column()
  templateId: number;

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
}
