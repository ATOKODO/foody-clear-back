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

type NutritionTotals = Record<string, number>;
type NutritionTotalsOrStatus = Record<string, number | string>;

type SlotDescriptor = {
  slotId: number | null;
  slotKey: string;
  title: string;
  sortOrder: number;
  startTime: string | null;
  endTime: string | null;
  nutritionValue: NutritionTotals | null;
};

type InputDayItemSummary = {
  id: number;
  slotId: number | null;
  slotKey: string;
  productId: number;
  productName: string;
  qty: number;
  insertedAt: string;
  nutritionValue: NutritionTotals;
};

type DayContext = {
  assignment: CycleAssignment | null;
  daySet: DaySet | null;
  dayIndex: number | null;
  slots: SlotDescriptor[];
};

const INCOMPLETE_NUTRITION_VALUE = 'donnee incomplete';

const NUTRITION_KEY_TO_RESPONSE_KEY: Record<NutritionKey, string> = {
  [NutritionKey.ENERGY_KCAL]: 'energyKcal',
  [NutritionKey.ENERGY_KJ]: 'energyKj',
  [NutritionKey.FAT]: 'lipids',
  [NutritionKey.SATURATED_FAT]: 'saturatedFats',
  [NutritionKey.CARBOHYDRATE]: 'carbs',
  [NutritionKey.SUGARS]: 'sugars',
  [NutritionKey.PROTEIN]: 'proteins',
  [NutritionKey.FIBER]: 'fiber',
  [NutritionKey.SALT]: 'salt',
};

const NUTRITION_RESPONSE_KEY_ORDER = [
  'energyKcal',
  'energyKj',
  'proteins',
  'carbs',
  'lipids',
  'saturatedFats',
  'sugars',
  'fiber',
  'salt',
];

const MASS_NUTRITION_KEYS = new Set<NutritionKey>([
  NutritionKey.FAT,
  NutritionKey.SATURATED_FAT,
  NutritionKey.CARBOHYDRATE,
  NutritionKey.SUGARS,
  NutritionKey.PROTEIN,
  NutritionKey.FIBER,
  NutritionKey.SALT,
]);

const DEFAULT_SLOTS: SlotDescriptor[] = [
  {
    slotId: null,
    slotKey: 'morning',
    title: 'Matin',
    sortOrder: 0,
    startTime: null,
    endTime: null,
    nutritionValue: null,
  },
  {
    slotId: null,
    slotKey: 'noon',
    title: 'Midi',
    sortOrder: 1,
    startTime: null,
    endTime: null,
    nutritionValue: null,
  },
  {
    slotId: null,
    slotKey: 'evening',
    title: 'Soir',
    sortOrder: 2,
    startTime: null,
    endTime: null,
    nutritionValue: null,
  },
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

    const flattenedItems: InputDayItemSummary[] = [];

    items.forEach((item) => {
      const slotKey = item.slot?.key ?? item.slotKey ?? 'unknown';
      const descriptor: SlotDescriptor = item.slot
        ? this.buildSlotDescriptor(item.slot)
        : this.resolveFallbackSlot(slotKey);

      if (!slotMap.has(slotKey)) {
        slotMap.set(slotKey, { descriptor, items: [] });
      }

      const nutritionValue = this.computeItemNutritionValue(item.product, item.qty);
      const summary: InputDayItemSummary = {
        id: item.id,
        slotId: item.slot?.id ?? null,
        slotKey,
        productId: item.product.id,
        productName: item.product.name,
        qty: item.qty,
        insertedAt:
          item.insertedAt instanceof Date
            ? item.insertedAt.toISOString()
            : String(item.insertedAt),
        nutritionValue,
      };

      slotMap.get(slotKey)?.items.push(summary);
      flattenedItems.push(summary);
    });

    const sortedSlotEntries = Array.from(slotMap.values()).sort(
      (a, b) =>
        a.descriptor.sortOrder - b.descriptor.sortOrder ||
        a.descriptor.title.localeCompare(b.descriptor.title),
    );

    const daySetTargets = context.daySet
      ? this.asNullableNutritionTotals(this.extractNutritionTotals(context.daySet.nutritionValues))
      : null;
    const dayTargetKeys = daySetTargets ? Object.keys(daySetTargets) : [];

    const totalsBySlot = sortedSlotEntries.map((entry) => {
      const slotTargets = entry.descriptor.nutritionValue;
      const slotAggregation = this.aggregateNutrition(
        entry.items,
        slotTargets ? Object.keys(slotTargets) : [],
      );

      return {
        slot: entry.descriptor,
        ...slotAggregation.totals,
        targets: slotTargets,
        deltaToTargets: this.computeDeltaToTargets(slotAggregation.totals, slotTargets),
        incompleteNutritionKeys: slotAggregation.incompleteNutritionKeys,
      };
    });

    const dayAggregation = this.aggregateNutrition(flattenedItems, dayTargetKeys);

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
            nutritionValue: daySetTargets,
            slots: context.slots,
          }
        : null,
      items: flattenedItems,
      totalsMacros: {
        bySlot: totalsBySlot,
        dayTotal: dayAggregation.totals,
        targets: daySetTargets,
        deltaToTargets: this.computeDeltaToTargets(dayAggregation.totals, daySetTargets),
        incompleteNutritionKeys: dayAggregation.incompleteNutritionKeys,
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
        slots: DEFAULT_SLOTS.map((slot) => ({ ...slot })),
      };
    }

    const dayIndex = this.computeDayIndex(assignment.startDateLocal, dateLocal);
    const orderedDaySets = this.getOrderedCycleDaySets(
      assignment.cycle.daySets,
      assignment.cycle.daySetOrder,
    );
    const activeDaySet =
      orderedDaySets.length > 0 ? orderedDaySets[dayIndex % orderedDaySets.length] : null;
    const activeDaySetSlots = activeDaySet?.slots ?? [];

    const slots = activeDaySet
      ? [...activeDaySetSlots]
          .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
          .map((slot) => this.buildSlotDescriptor(slot))
      : DEFAULT_SLOTS.map((slot) => ({ ...slot }));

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
      return [];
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
      return { ...defaultSlot };
    }

    return {
      slotId: null,
      slotKey,
      title: slotKey,
      sortOrder: 9999,
      startTime: null,
      endTime: null,
      nutritionValue: null,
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

  private buildSlotDescriptor(slot: Slot): SlotDescriptor {
    return {
      slotId: slot.id,
      slotKey: slot.key,
      title: slot.title,
      sortOrder: slot.sortOrder,
      startTime: slot.startTime ?? null,
      endTime: slot.endTime ?? null,
      nutritionValue: this.asNullableNutritionTotals(
        this.extractNutritionTotals(slot.nutritionValues),
      ),
    };
  }

  private computeItemNutritionValue(product: Product, qty: number): NutritionTotals {
    const values = product.nutritionValues ?? [];
    const totals: NutritionTotals = {};

    values.forEach((nv) => {
      const key = this.toNutritionResponseKey(nv.nutritionKey);
      if (!key) {
        return;
      }

      const amount = this.computeScaledAmount(nv, qty);
      const normalized = this.normalizeNutritionAmount(amount, nv.unit, nv.nutritionKey);
      if (normalized === null) {
        return;
      }

      totals[key] = (totals[key] ?? 0) + normalized;
    });

    return this.roundNutritionTotals(totals);
  }

  private extractNutritionTotals(values: NutritionValue[] | null | undefined): NutritionTotals {
    const totals: NutritionTotals = {};

    (values ?? []).forEach((nv) => {
      const key = this.toNutritionResponseKey(nv.nutritionKey);
      if (!key) {
        return;
      }

      const normalized = this.normalizeNutritionAmount(nv.amount, nv.unit, nv.nutritionKey);
      if (normalized === null) {
        return;
      }

      totals[key] = (totals[key] ?? 0) + normalized;
    });

    return this.roundNutritionTotals(totals);
  }

  private aggregateNutrition(
    items: InputDayItemSummary[],
    seedKeys: string[] = [],
  ): { totals: NutritionTotalsOrStatus; incompleteNutritionKeys: string[] } {
    const keySet = new Set<string>(seedKeys);
    items.forEach((item) => {
      Object.keys(item.nutritionValue).forEach((key) => keySet.add(key));
    });

    const orderedKeys = this.sortNutritionResponseKeys(keySet);
    const totals: NutritionTotalsOrStatus = {};
    const incompleteNutritionKeys: string[] = [];

    if (items.length === 0) {
      orderedKeys.forEach((key) => {
        totals[key] = 0;
      });
      return { totals, incompleteNutritionKeys };
    }

    orderedKeys.forEach((key) => {
      let presentCount = 0;
      let sum = 0;

      items.forEach((item) => {
        const value = item.nutritionValue[key];
        if (typeof value === 'number') {
          presentCount += 1;
          sum += value;
        }
      });

      if (presentCount === items.length) {
        totals[key] = this.roundNumber(sum);
        return;
      }

      totals[key] = INCOMPLETE_NUTRITION_VALUE;
      incompleteNutritionKeys.push(key);
    });

    return {
      totals,
      incompleteNutritionKeys,
    };
  }

  private computeDeltaToTargets(
    totals: NutritionTotalsOrStatus,
    targets: NutritionTotals | null,
  ): NutritionTotalsOrStatus | null {
    if (!targets) {
      return null;
    }

    const deltas: NutritionTotalsOrStatus = {};
    const orderedTargetKeys = this.sortNutritionResponseKeys(Object.keys(targets));

    orderedTargetKeys.forEach((key) => {
      const current = totals[key];
      if (typeof current !== 'number') {
        deltas[key] = INCOMPLETE_NUTRITION_VALUE;
        return;
      }

      deltas[key] = this.roundNumber(current - targets[key]);
    });

    return deltas;
  }

  private toNutritionResponseKey(nutritionKey: NutritionKey | null | undefined): string | null {
    if (!nutritionKey) {
      return null;
    }

    return NUTRITION_KEY_TO_RESPONSE_KEY[nutritionKey] ?? this.toLowerCamelCase(nutritionKey);
  }

  private toLowerCamelCase(value: string): string {
    return value
      .toLowerCase()
      .replace(/_([a-z0-9])/g, (_, character: string) => character.toUpperCase());
  }

  private normalizeNutritionAmount(
    amount: number,
    unit: NutritionUnit | null | undefined,
    nutritionKey: NutritionKey | null | undefined,
  ): number | null {
    if (!nutritionKey || !unit) {
      return null;
    }

    if (MASS_NUTRITION_KEYS.has(nutritionKey)) {
      if (unit === NutritionUnit.G) {
        return amount;
      }

      if (unit === NutritionUnit.MG) {
        return amount / 1000;
      }

      return null;
    }

    if (nutritionKey === NutritionKey.ENERGY_KCAL) {
      if (unit === NutritionUnit.KCAL) {
        return amount;
      }

      if (unit === NutritionUnit.KJ) {
        return amount / 4.184;
      }

      return null;
    }

    if (nutritionKey === NutritionKey.ENERGY_KJ) {
      if (unit === NutritionUnit.KJ) {
        return amount;
      }

      if (unit === NutritionUnit.KCAL) {
        return amount * 4.184;
      }

      return null;
    }

    return null;
  }

  private sortNutritionResponseKeys(keys: Iterable<string>): string[] {
    return Array.from(new Set(keys)).sort((a, b) => {
      const aIndex = NUTRITION_RESPONSE_KEY_ORDER.indexOf(a);
      const bIndex = NUTRITION_RESPONSE_KEY_ORDER.indexOf(b);
      const normalizedAIndex = aIndex === -1 ? Number.MAX_SAFE_INTEGER : aIndex;
      const normalizedBIndex = bIndex === -1 ? Number.MAX_SAFE_INTEGER : bIndex;

      if (normalizedAIndex !== normalizedBIndex) {
        return normalizedAIndex - normalizedBIndex;
      }

      return a.localeCompare(b);
    });
  }

  private asNullableNutritionTotals(totals: NutritionTotals): NutritionTotals | null {
    return Object.keys(totals).length === 0 ? null : totals;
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

  private roundNutritionTotals(totals: NutritionTotals): NutritionTotals {
    return Object.entries(totals).reduce<NutritionTotals>((acc, [key, value]) => {
      acc[key] = this.roundNumber(value);
      return acc;
    }, {});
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
