import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { InputDayItem } from './entities/input-day-item.entity';
import { InputDay } from './entities/input-day.entity';
import { CycleAssignment } from 'src/cycle-assignment/entities/cycle-assignment.entity';
import { Product } from 'src/product/entities/product.entity';
import { Slot } from 'src/slot/entities/slot.entity';
import { DateTime } from 'luxon';
import { CreateInputDayItemDto } from './dto/create-input-day-item.dto';
import { CreateInputDayItemsDto } from './dto/create-input-day-items.dto';
import { UpdateInputDayItemDto } from './dto/update-input-day-item.dto';
import { DaySet } from 'src/day-set/entities/day-set.entity';
import { NutritionValue } from 'src/nutrition-value/entities/nutrition-value.entity';
import { NutritionKey } from 'src/nutrition-value/enums/nutrition-key.enum';
import { NutritionReference } from 'src/nutrition-value/enums/nutrition-reference.enum';
import { NutritionUnit } from 'src/nutrition-value/enums/nutrition-unit.enum';

type MacroTotals = {
  proteins: number;
  carbs: number;
  lipids: number;
};

type SlotDescriptor = {
  slotId: number | null;
  slotKey: string;
  title: string;
  sortOrder: number;
  targets: MacroTotals | null;
};

type InputDayItemSummary = {
  id: number;
  productId: number;
  productName: string;
  qty: number;
  insertedAt: string;
  macros: MacroTotals;
};

type InputDayItemsBySlotEntry = {
  slot: SlotDescriptor;
  items: InputDayItemSummary[];
};

type DayContext = {
  assignment: CycleAssignment | null;
  daySet: DaySet | null;
  dayIndex: number | null;
  slots: SlotDescriptor[];
};

const DEFAULT_SLOTS: SlotDescriptor[] = [
  { slotId: null, slotKey: 'morning', title: 'Matin', sortOrder: 0, targets: null },
  { slotId: null, slotKey: 'noon', title: 'Midi', sortOrder: 1, targets: null },
  { slotId: null, slotKey: 'evening', title: 'Soir', sortOrder: 2, targets: null },
];

@Injectable()
export class InputDayService {
  constructor(
    @InjectRepository(InputDay)
    private readonly inputDayRepo: Repository<InputDay>,

    @InjectRepository(InputDayItem)
    private readonly inputDayItemRepo: Repository<InputDayItem>,

    @InjectRepository(CycleAssignment)
    private readonly assignmentRepo: Repository<CycleAssignment>,

    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,
  ) {}

  async getInputDay(dateLocal: string, timezone = 'UTC') {
    const normalizedDateLocal = this.validateDateLocal(dateLocal, 'dateLocal');
    const context = await this.getDayContext(normalizedDateLocal);

    const allItems = await this.inputDayItemRepo
      .createQueryBuilder('item')
      .leftJoinAndSelect('item.inputDay', 'inputDay')
      .leftJoinAndSelect('item.slot', 'slot')
      .leftJoinAndSelect('slot.nutritionValues', 'slotNutritionValues')
      .leftJoinAndSelect('item.product', 'product')
      .leftJoinAndSelect('product.nutritionValues', 'nutritionValues')
      .where('inputDay.dateLocal = :dateLocal', { dateLocal: normalizedDateLocal })
      .orderBy('item.id', 'ASC')
      .getMany();

    const items = this.filterItemsByContext(allItems, context);
    const slotMap = new Map<string, { descriptor: SlotDescriptor; items: InputDayItemSummary[] }>();

    context.slots.forEach((slot) => {
      slotMap.set(slot.slotKey, {
        descriptor: slot,
        items: [],
      });
    });

    items.forEach((item) => {
      const slotKey = item.slot?.key ?? item.slotKey ?? 'unknown';
      const descriptor: SlotDescriptor = item.slot
        ? {
            slotId: item.slot.id,
            slotKey: item.slot.key,
            title: item.slot.title,
            sortOrder: item.slot.sortOrder,
            targets: this.extractMacroTotals(item.slot.nutritionValues),
          }
        : this.resolveFallbackSlot(slotKey);

      if (!slotMap.has(slotKey)) {
        slotMap.set(slotKey, { descriptor, items: [] });
      }

      const macros = this.computeItemMacros(item.product, item.qty);
      slotMap.get(slotKey)?.items.push({
        id: item.id,
        productId: item.product.id,
        productName: item.product.name,
        qty: item.qty,
        insertedAt:
          item.insertedAt instanceof Date
            ? item.insertedAt.toISOString()
            : String(item.insertedAt),
        macros,
      });
    });

    const itemsBySlot: InputDayItemsBySlotEntry[] = Array.from(slotMap.values())
      .sort(
        (a, b) =>
          a.descriptor.sortOrder - b.descriptor.sortOrder ||
          a.descriptor.title.localeCompare(b.descriptor.title),
      )
      .map((entry) => ({
        slot: entry.descriptor,
        items: entry.items,
      }));

    const resolvedSlots = itemsBySlot.map((entry) => entry.slot);

    const itemsByKey = itemsBySlot.reduce<Record<string, InputDayItemsBySlotEntry>>(
      (acc, entry) => {
        acc[entry.slot.slotKey] = entry;
        return acc;
      },
      {},
    );

    const totalsBySlot = itemsBySlot.map((entry) => {
      const totals = entry.items.reduce<MacroTotals>(
        (acc, item) => ({
          proteins: acc.proteins + item.macros.proteins,
          carbs: acc.carbs + item.macros.carbs,
          lipids: acc.lipids + item.macros.lipids,
        }),
        { proteins: 0, carbs: 0, lipids: 0 },
      );

      return {
        slot: entry.slot,
        ...this.roundMacroTotals(totals),
        targets: entry.slot.targets,
        deltaToTargets: entry.slot.targets
          ? {
              proteins: this.roundNumber(totals.proteins - entry.slot.targets.proteins),
              carbs: this.roundNumber(totals.carbs - entry.slot.targets.carbs),
              lipids: this.roundNumber(totals.lipids - entry.slot.targets.lipids),
            }
          : null,
      };
    });

    const dayTotal = this.roundMacroTotals(
      totalsBySlot.reduce<MacroTotals>(
        (acc, slotTotals) => ({
          proteins: acc.proteins + slotTotals.proteins,
          carbs: acc.carbs + slotTotals.carbs,
          lipids: acc.lipids + slotTotals.lipids,
        }),
        { proteins: 0, carbs: 0, lipids: 0 },
      ),
    );

    const targets = context.daySet
      ? this.extractMacroTotals(context.daySet.nutritionValues)
      : null;

    return {
      dateLocal: normalizedDateLocal,
      timezone,
      assignment: context.assignment
        ? {
            id: context.assignment.id,
            cycleId: context.assignment.cycle.id,
            cycleTitle: context.assignment.cycle.title,
            startDateLocal: context.assignment.startDateLocal,
            endDateLocal: context.assignment.endDateLocal,
            dayIndex: context.dayIndex,
          }
        : null,
      daySet: context.daySet
        ? {
            id: context.daySet.id,
            title: context.daySet.title,
            targets,
            slots: resolvedSlots,
          }
        : null,
      slots: resolvedSlots,
      itemsBySlot,
      itemsByKey,
      totalsMacros: {
        bySlot: totalsBySlot,
        dayTotal,
        targets,
        deltaToTargets: targets
          ? {
              proteins: this.roundNumber(dayTotal.proteins - targets.proteins),
              carbs: this.roundNumber(dayTotal.carbs - targets.carbs),
              lipids: this.roundNumber(dayTotal.lipids - targets.lipids),
            }
          : null,
      },
    };
  }

  async createItem(dateLocal: string, dto: CreateInputDayItemDto): Promise<InputDayItem> {
    const normalizedDateLocal = this.validateDateLocal(dateLocal, 'dateLocal');
    const context = await this.getDayContext(normalizedDateLocal);
    return this.createItemForContext(normalizedDateLocal, context, dto);
  }

  async createItems(
    dateLocal: string,
    dto: CreateInputDayItemsDto,
  ): Promise<InputDayItem[]> {
    const normalizedDateLocal = this.validateDateLocal(dateLocal, 'dateLocal');
    const context = await this.getDayContext(normalizedDateLocal);
    const createdItems: InputDayItem[] = [];

    for (const itemDto of dto.items) {
      const created = await this.createItemForContext(normalizedDateLocal, context, itemDto);
      createdItems.push(created);
    }

    return createdItems;
  }

  async updateItemQty(
    dateLocal: string,
    itemId: number,
    dto: UpdateInputDayItemDto,
  ): Promise<InputDayItem> {
    const normalizedDateLocal = this.validateDateLocal(dateLocal, 'dateLocal');
    const item = await this.findItemOrFail(itemId);
    this.assertItemDate(item, normalizedDateLocal);
    await this.assertItemSlotMatchesDayContext(normalizedDateLocal, item);

    if (dto.qty <= 0) {
      throw new BadRequestException('qty must be greater than 0');
    }

    item.qty = dto.qty;
    return this.inputDayItemRepo.save(item);
  }

  async removeItem(dateLocal: string, itemId: number): Promise<void> {
    const normalizedDateLocal = this.validateDateLocal(dateLocal, 'dateLocal');
    const item = await this.findItemOrFail(itemId);
    this.assertItemDate(item, normalizedDateLocal);
    await this.assertItemSlotMatchesDayContext(normalizedDateLocal, item);
    await this.inputDayItemRepo.remove(item);
  }

  private async getDayContext(dateLocal: string): Promise<DayContext> {
    const assignment = await this.assignmentRepo
      .createQueryBuilder('assignment')
      .leftJoinAndSelect('assignment.cycle', 'cycle')
      .leftJoinAndSelect('cycle.nutritionValues', 'cycleNutritionValues')
      .leftJoinAndSelect('cycle.daySets', 'daySet')
      .leftJoinAndSelect('daySet.nutritionValues', 'daySetNutritionValues')
      .leftJoinAndSelect('daySet.slots', 'slot')
      .leftJoinAndSelect('slot.nutritionValues', 'slotNutritionValues')
      .where('assignment.startDateLocal <= :dateLocal', { dateLocal })
      .andWhere('assignment.endDateLocal >= :dateLocal', { dateLocal })
      .orderBy('assignment.startDateLocal', 'DESC')
      .addOrderBy('assignment.id', 'DESC')
      .getOne();

    if (!assignment) {
      return {
        assignment: null,
        daySet: null,
        dayIndex: null,
        slots: [...DEFAULT_SLOTS],
      };
    }

    const dayIndex = this.computeDayIndex(assignment.startDateLocal, dateLocal);
    const orderedDaySets = this.getOrderedCycleDaySets(assignment.cycle.daySets, assignment.cycle.daySetOrder);
    const activeDaySet =
      orderedDaySets.length > 0 ? orderedDaySets[dayIndex % orderedDaySets.length] : null;
    const activeDaySetSlots = activeDaySet?.slots ?? [];
    const slots = activeDaySet
      ? activeDaySetSlots.length > 0
        ? [...activeDaySetSlots]
            .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
            .map<SlotDescriptor>((slot) => ({
              slotId: slot.id,
              slotKey: slot.key,
              title: slot.title,
              sortOrder: slot.sortOrder,
              targets: this.extractMacroTotals(slot.nutritionValues),
            }))
        : [...DEFAULT_SLOTS]
      : [...DEFAULT_SLOTS];

    return {
      assignment,
      daySet: activeDaySet,
      dayIndex,
      slots,
    };
  }

  private getOrderedCycleDaySets(daySets: DaySet[], daySetOrder: number[]): DaySet[] {
    const byId = new Map(daySets.map((daySet) => [daySet.id, daySet]));
    const ordered: DaySet[] = [];
    const seen = new Set<number>();

    (daySetOrder ?? []).forEach((id) => {
      const daySet = byId.get(id);
      if (daySet && !seen.has(id)) {
        ordered.push(daySet);
        seen.add(id);
      }
    });

    daySets
      .filter((daySet) => !seen.has(daySet.id))
      .sort((a, b) => a.id - b.id)
      .forEach((daySet) => ordered.push(daySet));

    return ordered;
  }

  private filterItemsByContext(items: InputDayItem[], context: DayContext): InputDayItem[] {
    if (!context.daySet) {
      return items.filter((item) => !item.slot);
    }

    const allowedSlotIds = new Set((context.daySet.slots ?? []).map((slot) => slot.id));
    if (allowedSlotIds.size === 0) {
      return items;
    }

    return items.filter((item) => item.slot && allowedSlotIds.has(item.slot.id));
  }

  private computeDayIndex(startDateLocal: string, dateLocal: string): number {
    const start = DateTime.fromISO(startDateLocal).startOf('day');
    const target = DateTime.fromISO(dateLocal).startOf('day');
    return Math.floor(target.diff(start, 'days').days);
  }

  private validateDateLocal(value: string, field: string): string {
    const dt = DateTime.fromISO(value);
    if (!dt.isValid || value.length !== 10) {
      throw new BadRequestException(`${field} must be a local date in YYYY-MM-DD format`);
    }
    return dt.toFormat('yyyy-LL-dd');
  }

  private resolveFallbackSlot(slotKey: string): SlotDescriptor {
    const defaultSlot = DEFAULT_SLOTS.find((slot) => slot.slotKey === slotKey);
    if (defaultSlot) {
      return defaultSlot;
    }

    return {
      slotId: null,
      slotKey,
      title: slotKey,
      sortOrder: 9999,
      targets: null,
    };
  }

  private async createItemForContext(
    dateLocal: string,
    context: DayContext,
    dto: CreateInputDayItemDto,
  ): Promise<InputDayItem> {
    const inputDay = await this.getOrCreateInputDay(dateLocal);
    const product = await this.productRepo.findOne({ where: { id: dto.productId } });
    if (!product) {
      throw new NotFoundException(`Product with id ${dto.productId} not found`);
    }

    if (dto.qty <= 0) {
      throw new BadRequestException('qty must be greater than 0');
    }

    if (context.daySet) {
      if (!dto.slotId) {
        throw new BadRequestException('slotId is required when a DaySet is active');
      }

      const matchingSlot = context.daySet.slots?.find((slot) => slot.id === dto.slotId);
      if (!matchingSlot) {
        throw new BadRequestException(
          `slotId ${dto.slotId} does not belong to the active DaySet`,
        );
      }

      const item = this.inputDayItemRepo.create({
        inputDay,
        product,
        qty: dto.qty,
        slot: matchingSlot,
        slotKey: null,
      });
      return this.inputDayItemRepo.save(item);
    }

    const slotKey = dto.slotKey?.trim();
    if (!slotKey) {
      throw new BadRequestException('slotKey is required when no DaySet is active');
    }

    const item = this.inputDayItemRepo.create({
      inputDay,
      product,
      qty: dto.qty,
      slot: null,
      slotKey,
    });
    return this.inputDayItemRepo.save(item);
  }

  private computeItemMacros(product: Product, qty: number): MacroTotals {
    const values = product.nutritionValues ?? [];
    return this.roundMacroTotals(
      values.reduce<MacroTotals>(
        (acc, nv) => {
          const amount = this.computeScaledAmount(nv, qty);

          if (nv.nutritionKey === NutritionKey.PROTEIN) {
            acc.proteins += this.toGrams(amount, nv.unit);
          } else if (nv.nutritionKey === NutritionKey.CARBOHYDRATE) {
            acc.carbs += this.toGrams(amount, nv.unit);
          } else if (nv.nutritionKey === NutritionKey.FAT) {
            acc.lipids += this.toGrams(amount, nv.unit);
          }

          return acc;
        },
        { proteins: 0, carbs: 0, lipids: 0 },
      ),
    );
  }

  private extractMacroTotals(values: NutritionValue[] | null | undefined): MacroTotals {
    return this.roundMacroTotals(
      (values ?? []).reduce<MacroTotals>(
        (acc, nv) => {
          if (nv.nutritionKey === NutritionKey.PROTEIN) {
            acc.proteins += this.toGrams(nv.amount, nv.unit);
          } else if (nv.nutritionKey === NutritionKey.CARBOHYDRATE) {
            acc.carbs += this.toGrams(nv.amount, nv.unit);
          } else if (nv.nutritionKey === NutritionKey.FAT) {
            acc.lipids += this.toGrams(nv.amount, nv.unit);
          }
          return acc;
        },
        { proteins: 0, carbs: 0, lipids: 0 },
      ),
    );
  }

  private computeScaledAmount(nv: NutritionValue, qty: number): number {
    const divisor = this.getReferenceDivisor(nv.reference);
    return (nv.amount * qty) / divisor;
  }

  private getReferenceDivisor(reference: NutritionReference): number {
    if (reference === NutritionReference.PER_100G || reference === NutritionReference.PER_100ML) {
      return 100;
    }
    return 100;
  }

  private toGrams(amount: number, unit: NutritionUnit): number {
    if (unit === NutritionUnit.G) {
      return amount;
    }

    if (unit === NutritionUnit.MG) {
      return amount / 1000;
    }

    return 0;
  }

  private roundMacroTotals(totals: MacroTotals): MacroTotals {
    return {
      proteins: this.roundNumber(totals.proteins),
      carbs: this.roundNumber(totals.carbs),
      lipids: this.roundNumber(totals.lipids),
    };
  }

  private roundNumber(value: number): number {
    return Math.round(value * 100) / 100;
  }

  private async findItemOrFail(itemId: number): Promise<InputDayItem> {
    const item = await this.inputDayItemRepo.findOne({
      where: { id: itemId },
      relations: ['inputDay', 'slot', 'product', 'product.nutritionValues'],
    });
    if (!item) {
      throw new NotFoundException(`InputDayItem with id ${itemId} not found`);
    }
    return item;
  }

  private assertItemDate(item: InputDayItem, dateLocal: string): void {
    if (item.inputDay?.dateLocal !== dateLocal) {
      throw new NotFoundException(`InputDayItem #${item.id} not found for date ${dateLocal}`);
    }
  }

  private async getOrCreateInputDay(dateLocal: string): Promise<InputDay> {
    const existing = await this.inputDayRepo.findOne({ where: { dateLocal } });
    if (existing) {
      return existing;
    }

    const created = this.inputDayRepo.create({ dateLocal });
    return this.inputDayRepo.save(created);
  }

  private async assertItemSlotMatchesDayContext(
    dateLocal: string,
    item: InputDayItem,
  ): Promise<void> {
    const context = await this.getDayContext(dateLocal);
    if (!context.daySet) {
      if (item.slot) {
        throw new BadRequestException(
          `InputDayItem #${item.id} has slotId but no DaySet is active on ${dateLocal}`,
        );
      }
      return;
    }

    if (!item.slot) {
      throw new BadRequestException(
        `InputDayItem #${item.id} has no slotId while a DaySet is active on ${dateLocal}`,
      );
    }

    const allowedSlotIds = new Set((context.daySet.slots ?? []).map((slot) => slot.id));
    if (allowedSlotIds.size === 0) {
      return;
    }

    if (!allowedSlotIds.has(item.slot.id)) {
      throw new BadRequestException(
        `InputDayItem #${item.id} slotId ${item.slot.id} does not belong to active DaySet`,
      );
    }
  }
}
