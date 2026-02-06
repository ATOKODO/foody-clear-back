import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
export class Slot {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  title: string;

  @Column('float')
  proteins: number;

  @Column('float')
  carbs: number;

  @Column('float')
  lipids: number;
}
