import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Slot } from '../../slot/entities/slot.entity';
import { InputDay } from './input-day.entity';
import { ExternalMealEntryPaymentStatus } from '../enums/external-meal-entry-payment-status.enum';

@Entity()
export class InputDayExternalEntry {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => InputDay, (inputDay) => inputDay.externalEntries, {
    nullable: false,
    eager: true,
    onDelete: 'CASCADE',
  })
  inputDay: InputDay;

  @ManyToOne(() => Slot, {
    nullable: true,
    eager: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'slotId' })
  slot: Slot | null;

  @Column({ nullable: true })
  slotId: number | null;

  @Column({ type: 'text', nullable: true })
  slotKey: string | null;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column({ type: 'varchar', length: 120, nullable: true })
  restaurantName: string | null;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  @Column({
    type: 'enum',
    enum: ExternalMealEntryPaymentStatus,
    default: ExternalMealEntryPaymentStatus.PAID,
  })
  paymentStatus: ExternalMealEntryPaymentStatus;

  @Column('float', { nullable: true })
  priceAmount: number | null;

  @Column('float')
  energyKcal: number;

  @Column('float')
  proteins: number;

  @Column('float')
  carbs: number;

  @Column('float')
  lipids: number;

  @CreateDateColumn({ type: 'timestamptz' })
  insertedAt: Date;

  @Column({ type: 'timestamptz' })
  occurredAt: Date;
}
