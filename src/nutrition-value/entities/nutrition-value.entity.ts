import { Column, Entity, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Product } from '../../product/entities/product.entity';
import { NutritionKey } from '../enums/nutrition-key.enum';
import { NutritionReference } from '../enums/nutrition-reference.enum';
import { NutritionUnit } from '../enums/nutrition-unit.enum';

@Entity()
export class NutritionValue {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'enum', enum: NutritionKey, nullable: true })
  nutritionKey: NutritionKey;

  @Column('float')
  amount: number;

  @Column({ type: 'enum', enum: NutritionUnit, nullable: true })
  unit: NutritionUnit;

  @Column({ type: 'enum', enum: NutritionReference, nullable: true })
  reference: NutritionReference;

  @ManyToOne(() => Product, (product) => product.nutritionValues, { onDelete: 'CASCADE' })
  product: Product;
}
