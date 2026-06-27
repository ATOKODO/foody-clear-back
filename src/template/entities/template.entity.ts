import { Column, Entity, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { TemplateItem } from './template-item.entity';
import { DaySet } from 'src/day-set/entities/day-set.entity';
import { Cycle } from 'src/cycle/entities/cycle.entity';

@Entity()
export class Template {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  title: string;

  @OneToMany(() => TemplateItem, (item) => item.template, {
    cascade: true,
    eager: true,
  })
  items: TemplateItem[];

  @OneToMany(() => DaySet, (daySet) => daySet.template)
  daySets?: DaySet[];

  @OneToMany(() => Cycle, (cycle) => cycle.defaultTemplate)
  defaultCycles?: Cycle[];
}
