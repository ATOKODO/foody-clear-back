import { Injectable, NotFoundException } from '@nestjs/common';
import { CreateDaySetDto } from './dto/create-day-set.dto';
import { UpdateDaySetDto } from './dto/update-day-set.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { DaySet } from './entities/day-set.entity';
import { Slot } from 'src/slot/entities/slot.entity';
import { Template } from 'src/template/entities/template.entity';
import { DaySetAggregate } from 'src/contexts/planning/domain/aggregates/day-set.aggregate';

@Injectable()
export class DaySetService {
  constructor(
    @InjectRepository(DaySet)
    private readonly daySetRepo: Repository<DaySet>,

    @InjectRepository(Slot)
    private readonly slotRepo: Repository<Slot>,

    @InjectRepository(Template)
    private readonly templateRepo: Repository<Template>,
  ) {}

  async create(createDaySetDto: CreateDaySetDto): Promise<DaySet> {
    const { slotIds, templateId, ...payload } = createDaySetDto;
    const slots = slotIds?.length ? await this.getSlotsByIdsOrFail(slotIds) : [];
    const template =
      typeof templateId === 'number' ? await this.getTemplateByIdOrFail(templateId) : null;
    this.assertTemplateSlotsMatchDaySet(template, slots);
    const daySet = this.daySetRepo.create({
      ...payload,
      slots,
      template,
      templateId: template?.id ?? null,
    });
    return this.daySetRepo.save(daySet);
  }

  findAll(): Promise<DaySet[]> {
    return this.daySetRepo.find();
  }

  async findOne(id: number): Promise<DaySet> {
    const daySet = await this.daySetRepo.findOne({ where: { id } });
    if (!daySet) {
      throw new NotFoundException(`DaySet with id ${id} not found`);
    }
    return daySet;
  }

  async update(id: number, updateDaySetDto: UpdateDaySetDto): Promise<DaySet> {
    const daySet = await this.findOne(id);
    const { slotIds, templateId, ...payload } = updateDaySetDto;
    Object.assign(daySet, payload);
    if (slotIds) {
      daySet.slots = await this.getSlotsByIdsOrFail(slotIds);
    }
    if (Object.prototype.hasOwnProperty.call(updateDaySetDto, 'templateId')) {
      daySet.template =
        typeof templateId === 'number' ? await this.getTemplateByIdOrFail(templateId) : null;
      daySet.templateId = daySet.template?.id ?? null;
    }
    this.assertTemplateSlotsMatchDaySet(daySet.template ?? null, daySet.slots ?? []);
    return this.daySetRepo.save(daySet);
  }

  async remove(id: number): Promise<void> {
    const result = await this.daySetRepo.delete(id);
    if (result.affected === 0) {
      throw new NotFoundException(`DaySet with id ${id} not found`);
    }
  }

  private async getSlotsByIdsOrFail(slotIds: number[]): Promise<Slot[]> {
    const uniqueIds = Array.from(new Set(slotIds));
    const slots = await this.slotRepo.find({
      where: { id: In(uniqueIds) },
      order: { sortOrder: 'ASC', id: 'ASC' },
    });

    if (slots.length !== uniqueIds.length) {
      const foundIds = new Set(slots.map((slot) => slot.id));
      const missingIds = uniqueIds.filter((id) => !foundIds.has(id));
      throw new NotFoundException(`Slot(s) with id(s) ${missingIds.join(', ')} not found`);
    }

    return slots;
  }

  private async getTemplateByIdOrFail(templateId: number): Promise<Template> {
    const template = await this.templateRepo.findOne({
      where: { id: templateId },
      relations: {
        items: {
          slot: true,
        },
      },
    });

    if (!template) {
      throw new NotFoundException(`Template with id ${templateId} not found`);
    }

    return template;
  }

  private assertTemplateSlotsMatchDaySet(template: Template | null, slots: Slot[]): void {
    if (!template) {
      return;
    }

    const invalidSlotIds = DaySetAggregate.getInvalidTemplateSlotIds(
      (template.items ?? []).map((item) => item.slot?.id ?? null),
      slots.map((slot) => slot.id),
    );

    if (invalidSlotIds.length > 0) {
      throw new NotFoundException(
        `Template contains slot(s) not present in day set: ${invalidSlotIds.join(', ')}`,
      );
    }
  }
}
