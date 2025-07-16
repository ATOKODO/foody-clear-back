// src/nutrition-values/entities/nutrition-value.entity.ts

import { Entity, PrimaryGeneratedColumn, Column, ManyToOne } from 'typeorm';
import { Product } from '../../product/entities/product.entity';

@Entity()
export class NutritionValue {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  label: string; // ex: Glucides, Protéines, etc.

  @Column('float')
  amount: number;

  @Column()
  unit: string; // ex: g, mg, kcal

  @Column('float')
  per: number; // ex: 100 pour 100g

  @ManyToOne(() => Product, (product) => product.nutritionValues, { onDelete: 'CASCADE' })
  product: Product;
}
