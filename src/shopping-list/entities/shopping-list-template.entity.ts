import {
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { ShoppingListTemplateItem } from './shopping-list-template-item.entity';

@Entity()
export class ShoppingListTemplate {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  name: string;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @OneToMany(() => ShoppingListTemplateItem, (item) => item.template, {
    cascade: true,
    eager: true,
  })
  items: ShoppingListTemplateItem[];
}
