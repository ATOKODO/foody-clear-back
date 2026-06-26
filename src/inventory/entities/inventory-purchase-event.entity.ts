import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Inventory } from './inventory.entity';
import { Product } from 'src/product/entities/product.entity';
import { ProductQuantityInputUnit } from 'src/product/enums/product-quantity-input-unit.enum';
import { ProductPriceUnit } from 'src/product/enums/product-price-unit.enum';
import { ProductPriceVersion } from 'src/product/entities/product-price-version.entity';
import { InventoryPurchasePricingStatus } from '../enums/inventory-purchase-pricing-status.enum';
import { PurchaseExclusionReason } from '../enums/purchase-exclusion-reason.enum';

@Entity()
@Index('IDX_inventory_purchase_event_occurred_at', ['occurredAt'])
export class InventoryPurchaseEvent {
  @PrimaryGeneratedColumn()
  id: number;

  @Column('int', { nullable: true })
  inventoryId: number | null;

  @ManyToOne(() => Inventory, (inventory) => inventory.purchaseEvents, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'inventoryId' })
  inventory: Inventory | null;

  @Column({ type: 'varchar', nullable: true })
  inventoryNameSnapshot: string | null;

  @Column('int', { nullable: true })
  productId: number | null;

  @ManyToOne(() => Product, (product) => product.purchaseEvents, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'productId' })
  product: Product | null;

  @Column()
  productNameSnapshot: string;

  @Column('float')
  qty: number;

  @Column({ type: 'enum', enum: ProductQuantityInputUnit })
  qtyUnit: ProductQuantityInputUnit;

  @Column('float')
  qtyNormalized: number;

  @Column('float')
  qtyInProductUnits: number;

  @Column('float', { nullable: true })
  priceSnapshot: number | null;

  @Column({ type: 'enum', enum: ProductPriceUnit, nullable: true })
  priceUnitSnapshot: ProductPriceUnit | null;

  @Column('int', { nullable: true })
  priceVersionId: number | null;

  @ManyToOne(() => ProductPriceVersion, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'priceVersionId' })
  priceVersion: ProductPriceVersion | null;

  @Column('float', { nullable: true })
  expenseAmount: number | null;

  @Column({
    type: 'enum',
    enum: InventoryPurchasePricingStatus,
    default: InventoryPurchasePricingStatus.COMPLETE,
  })
  pricingStatus: InventoryPurchasePricingStatus;

  @Column('boolean', { default: false })
  excludedFromStats: boolean;

  @Column({
    type: 'enum',
    enum: PurchaseExclusionReason,
    nullable: true,
  })
  exclusionReason: PurchaseExclusionReason | null;

  @Column({ type: 'timestamptz' })
  occurredAt: Date;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
