// src/generic-products/entities/generic-product.entity.ts

import { Entity, PrimaryGeneratedColumn, Column, OneToMany } from 'typeorm';
import { Product } from '../../product/entities/product.entity';
import { PortionUnit } from '../../product/enums/portion-unit.enum';
import { QuantityUnit } from '../../product/enums/quantity-unit.enum';

@Entity()
export class GenericProduct {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  name: string;

  @Column('float')
  minQuantityUnit: number;

  @Column({ type: 'enum', enum: PortionUnit, nullable: true })
  minQuantityUnitType: PortionUnit | null;

  @Column('float')
  minQuantityMetric: number;

  @Column({ type: 'enum', enum: QuantityUnit, nullable: true })
  minQuantityMetricType: QuantityUnit | null;

  @OneToMany(() => Product, (product) => product.genericProduct)
  products: Product[];
}
