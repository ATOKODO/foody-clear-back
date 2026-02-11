import { Column, Entity, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Product } from '../../product/entities/product.entity';
import { NutritionKey } from '../enums/nutrition-key.enum';
import { NutritionReference } from '../enums/nutrition-reference.enum';
import { NutritionUnit } from '../enums/nutrition-unit.enum';
import { Slot } from '../../slot/entities/slot.entity';
import { DaySet } from '../../day-set/entities/day-set.entity';
import { Cycle } from '../../cycle/entities/cycle.entity';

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

  @ManyToOne(() => Product, (product) => product.nutritionValues, {
    onDelete: 'CASCADE',
    nullable: true,
  })
  product: Product | null;

  @ManyToOne(() => Slot, (slot) => slot.nutritionValues, {
    onDelete: 'CASCADE',
    nullable: true,
  })
  slot: Slot | null;

  @ManyToOne(() => DaySet, (daySet) => daySet.nutritionValues, {
    onDelete: 'CASCADE',
    nullable: true,
  })
  daySet: DaySet | null;

  @ManyToOne(() => Cycle, (cycle) => cycle.nutritionValues, {
    onDelete: 'CASCADE',
    nullable: true,
  })
  cycle: Cycle | null;
}
