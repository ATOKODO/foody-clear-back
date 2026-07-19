import { Column, Entity, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { InventoryProduct } from './inventory-product.entity';
import { InventoryPurchaseEvent } from './inventory-purchase-event.entity';

@Entity()
export class Inventory {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  name: string;

  productCount?: number;

  @OneToMany(
    () => InventoryProduct,
    (inventoryProduct) => inventoryProduct.inventory,
  )
  inventoryProducts: InventoryProduct[];

  @OneToMany(
    () => InventoryPurchaseEvent,
    (purchaseEvent) => purchaseEvent.inventory,
  )
  purchaseEvents?: InventoryPurchaseEvent[];
}
