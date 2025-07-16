// src/categories/entities/category.entity.ts

import { Entity, PrimaryGeneratedColumn, Column, OneToMany } from 'typeorm';
import { Product } from '../../product/entities/product.entity';

@Entity()
export class Category {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  name: string;

  @Column()
  warnBeforeDays: number;

  @Column()
  recentlyExpiredDays: number;

  @Column('float')
  minQuantity: number;

  @OneToMany(() => Product, (product) => product.category)
  products: Product[];
}

