import { Injectable, NotFoundException } from '@nestjs/common';
import { CreateDaySetDto } from './dto/create-day-set.dto';
import { UpdateDaySetDto } from './dto/update-day-set.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { DaySet } from './entities/day-set.entity';
import { Slot } from 'src/slot/entities/slot.entity';
import { Template } from 'src/template/entities/template.entity';

@Injectable()
export class DaySetService {
  /** Initializes the repositories used to persist day sets and their relations. */
  constructor(
    @InjectRepository(DaySet)
    private readonly daySetRepo: Repository<DaySet>,

    @InjectRepository(Slot)
    private readonly slotRepo: Repository<Slot>,

    @InjectRepository(Template)
    private readonly templateRepo: Repository<Template>,
  ) {}

  /** Creates a day set after resolving its optional slots and template. */
  async create(createDaySetDto: CreateDaySetDto): Promise<DaySet> {
    const { slotIds, templateId, ...payload } = createDaySetDto;
    const slots = slotIds?.length
      ? await this.getSlotsByIdsOrFail(slotIds)
      : [];
    const template =
      typeof templateId === 'number'
        ? await this.getTemplateByIdOrFail(templateId)
        : null;
    const daySet = this.daySetRepo.create({
      ...payload,
      slots,
      template,
      templateId: template?.id ?? null,
    });
    return this.daySetRepo.save(daySet);
  }

  /** Returns every day set with the relations configured by the entity metadata. */
  findAll(): Promise<DaySet[]> {
    return this.daySetRepo.find();
  }

  /** Returns one day set or raises a not-found error for an unknown identifier. */
  async findOne(id: number): Promise<DaySet> {
    const daySet = await this.daySetRepo.findOne({ where: { id } });
    if (!daySet) {
      throw new NotFoundException(`DaySet with id ${id} not found`);
    }
    return daySet;
  }

  /** Applies a partial day-set update while preserving omitted associations. */
  async update(id: number, updateDaySetDto: UpdateDaySetDto): Promise<DaySet> {
    const daySet = await this.findOne(id);
    const { slotIds, templateId, ...payload } = updateDaySetDto;
    Object.assign(daySet, payload);
    if (slotIds) {
      daySet.slots = await this.getSlotsByIdsOrFail(slotIds);
    }
    if (Object.hasOwn(updateDaySetDto, 'templateId')) {
      daySet.template =
        typeof templateId === 'number'
          ? await this.getTemplateByIdOrFail(templateId)
          : null;
      daySet.templateId = daySet.template?.id ?? null;
    }
    return this.daySetRepo.save(daySet);
  }

  /** Deletes a day set and reports when the requested identifier does not exist. */
  async remove(id: number): Promise<void> {
    const result = await this.daySetRepo.delete(id);
    if (result.affected === 0) {
      throw new NotFoundException(`DaySet with id ${id} not found`);
    }
  }

  /** Resolves unique slot identifiers in display order and rejects missing slots. */
  private async getSlotsByIdsOrFail(slotIds: number[]): Promise<Slot[]> {
    if (slotIds.length === 0) {
      return [];
    }

    const uniqueIds = Array.from(new Set(slotIds));
    const slots = await this.slotRepo.find({
      where: { id: In(uniqueIds) },
      order: { sortOrder: 'ASC', id: 'ASC' },
    });

    if (slots.length !== uniqueIds.length) {
      const foundIds = new Set(
        slots.map(
          /** Extracts each resolved slot identifier for the missing-id check. */
          (slot) => slot.id,
        ),
      );
      const missingIds = uniqueIds.filter(
        /** Retains only requested identifiers that were not returned by the query. */
        (id) => !foundIds.has(id),
      );
      throw new NotFoundException(
        `Slot(s) with id(s) ${missingIds.join(', ')} not found`,
      );
    }

    return slots;
  }

  /** Loads a template with the item-slot data exposed through a day set. */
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
}
