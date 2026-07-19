// src/products/entities/product.entity.ts

import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  ManyToMany,
  JoinTable,
  OneToMany,
} from 'typeorm';
import { Category } from '../../category/entities/category.entity';
import { Tag } from '../../tag/entities/tag.entity';
import { GenericProduct } from '../../generic-product/entities/generic-product.entity';
import { NutritionValue } from '../../nutrition-value/entities/nutrition-value.entity';
import { QuantityUnit } from '../enums/quantity-unit.enum';
import { ProductUnitType } from '../enums/product-unit-type.enum';
import { ProductPriceUnit } from '../enums/product-price-unit.enum';
import { PortionUnit } from '../enums/portion-unit.enum';
import { InventoryProduct } from '../../inventory/entities/inventory-product.entity';
import { ProductPriceVersion } from './product-price-version.entity';
import { InventoryPurchaseEvent } from 'src/inventory/entities/inventory-purchase-event.entity';

@Entity()
export class Product {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  name: string;

  @Column({ nullable: true })
  barcode: string;

  @ManyToOne(() => Category, (category) => category.products, {
    eager: true,
    nullable: true,
  })
  category: Category | null;

  @ManyToMany(() => Tag, { cascade: true, eager: true })
  @JoinTable()
  tags: Tag[];

  @ManyToOne(() => GenericProduct, (generic) => generic.products, {
    nullable: true,
    eager: true,
  })
  genericProduct: GenericProduct | null;

  @Column({ type: 'enum', enum: ProductUnitType, nullable: true })
  unitType: ProductUnitType | null;

  @Column('float')
  quantityPerUnit: number;

  @Column({ type: 'enum', enum: QuantityUnit, nullable: true })
  quantityUnit: QuantityUnit | null;

  @Column('float', { nullable: true })
  quantityNormalized: number;

  @Column('int', { nullable: true })
  portionCount: number | null;

  @Column({ type: 'enum', enum: PortionUnit, nullable: true })
  portionUnit: PortionUnit | null;

  @Column('float', { nullable: true })
  portionQuantityNormalized: number | null;

  @Column('float', { nullable: true })
  price: number | null;

  @Column({ type: 'enum', enum: ProductPriceUnit, nullable: true })
  priceUnit: ProductPriceUnit | null;

  @Column({ nullable: true })
  url: string;

  @Column({ type: 'text', nullable: true })
  memo: string;

  @OneToMany(() => NutritionValue, (nv) => nv.product, {
    cascade: true,
    eager: true,
  })
  nutritionValues: NutritionValue[];

  @OneToMany(
    () => InventoryProduct,
    (inventoryProduct) => inventoryProduct.product,
  )
  inventoryProducts?: InventoryProduct[];

  @OneToMany(() => ProductPriceVersion, (priceVersion) => priceVersion.product)
  priceVersions?: ProductPriceVersion[];

  @OneToMany(
    () => InventoryPurchaseEvent,
    (purchaseEvent) => purchaseEvent.product,
  )
  purchaseEvents?: InventoryPurchaseEvent[];
}
