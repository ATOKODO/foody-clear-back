import { Column, Entity, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { InventoryProduct } from './inventory-product.entity';

@Entity()
export class Inventory {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  name: string;

  productCount?: number;

  @OneToMany(() => InventoryProduct, (inventoryProduct) => inventoryProduct.inventory)
  inventoryProducts: InventoryProduct[];
}
