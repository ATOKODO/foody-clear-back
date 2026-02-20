import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { Inventory } from './inventory.entity';
import { Product } from '../../product/entities/product.entity';

@Entity()
@Unique('UQ_inventory_product_inventory_product', ['inventoryId', 'productId'])
export class InventoryProduct {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  inventoryId: number;

  @ManyToOne(() => Inventory, (inventory) => inventory.inventoryProducts, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'inventoryId' })
  inventory: Inventory;

  @Column()
  productId: number;

  @ManyToOne(() => Product, (product) => product.inventoryProducts, {
    nullable: false,
    eager: true,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'productId' })
  product: Product;

  @Column('float', { default: 0 })
  qtyOnHandInUnits: number;

  @Column('float', { default: 0 })
  qtyOnHandNormalized: number;
}
