import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { InputDayExternalEntry } from './input-day-external-entry.entity';
import { InputDayItem } from './input-day-item.entity';
import { Template } from 'src/template/entities/template.entity';

@Entity()
export class InputDay {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'date', unique: true })
  dateLocal: string;

  @OneToMany(() => InputDayItem, (item) => item.inputDay)
  items: InputDayItem[];

  @OneToMany(() => InputDayExternalEntry, (entry) => entry.inputDay)
  externalEntries: InputDayExternalEntry[];

  @Column({ nullable: true })
  manualTemplateId: number | null;

  @ManyToOne(() => Template, {
    nullable: true,
    eager: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'manualTemplateId' })
  manualTemplate: Template | null;
}
