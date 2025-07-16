// src/generic-products/entities/generic-product.entity.ts

import { Entity, PrimaryGeneratedColumn, Column, OneToMany } from 'typeorm';
import { Product } from '../../product/entities/product.entity';

@Entity()
export class GenericProduct {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  name: string;

  @Column('float')
  minQuantityUnit: number;

  @Column('float')
  minQuantityMetric: number;

  @OneToMany(() => Product, (product) => product.genericProduct)
  products: Product[];
}
