import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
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
import { QuantityUnit } from 'src/product/enums/quantity-unit.enum';
import { ProductQuantityInputUnit } from 'src/product/enums/product-quantity-input-unit.enum';
import { PortionUnit } from 'src/product/enums/portion-unit.enum';
import { Inventory } from 'src/inventory/entities/inventory.entity';
import { InventoryProduct } from 'src/inventory/entities/inventory-product.entity';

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
  productId: number;
  productName: string;
  inventoryId: number | null;
  qty: number;
  qtyUnit: ProductQuantityInputUnit | null;
  qtyNormalized: number;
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

const MASS_TO_G_FACTOR: Partial<Record<QuantityUnit, number>> = {
  [QuantityUnit.MG]: 0.001,
  [QuantityUnit.G]: 1,
  [QuantityUnit.KG]: 1000,
};

const VOLUME_TO_ML_FACTOR: Partial<Record<QuantityUnit, number>> = {
  [QuantityUnit.ML]: 1,
  [QuantityUnit.L]: 1000,
};

const PORTION_UNITS = new Set<ProductQuantityInputUnit>([
  ProductQuantityInputUnit.SLICE,
  ProductQuantityInputUnit.PIECE,
  ProductQuantityInputUnit.PART,
  ProductQuantityInputUnit.BOTTLE,
  ProductQuantityInputUnit.SERVING,
]);
const DAYS_IN_WEEK = 7;

@Injectable()
export class InputDayService {
  constructor(
    private readonly dataSource: DataSource,

    @InjectRepository(InputDay)
    private readonly inputDayRepo: Repository<InputDay>,

    @InjectRepository(InputDayItem)
    private readonly inputDayItemRepo: Repository<InputDayItem>,

    @InjectRepository(CycleAssignment)
    private readonly assignmentRepo: Repository<CycleAssignment>,
  ) {}

  async getInputDay(dateLocal: string, timezone = 'UTC') {
    const normalizedDateLocal = this.validateDateLocal(dateLocal, 'dateLocal');
    return this.buildInputDayResponse(normalizedDateLocal, timezone);
  }

  async getInputWeek(startDateLocal: string, timezone = 'UTC') {
    const normalizedStartDateLocal = this.validateDateLocal(
      startDateLocal,
      'startDateLocal',
    );
    const start = DateTime.fromISO(normalizedStartDateLocal).startOf('day');

    const days = await Promise.all(
      Array.from({ length: DAYS_IN_WEEK }, (_, offset) =>
        this.buildInputDayResponse(
          start.plus({ days: offset }).toFormat('yyyy-LL-dd'),
          timezone,
        ),
      ),
    );

    return {
      startDateLocal: normalizedStartDateLocal,
      endDateLocal: start.plus({ days: DAYS_IN_WEEK - 1 }).toFormat('yyyy-LL-dd'),
      timezone,
      days,
    };
  }

  async createItem(dateLocal: string, dto: CreateInputDayItemDto): Promise<InputDayItem> {
    const normalizedDateLocal = this.validateDateLocal(dateLocal, 'dateLocal');
    const context = await this.getDayContext(normalizedDateLocal);
    return this.dataSource.transaction((manager) =>
      this.createItemForContext(manager, normalizedDateLocal, context, dto),
    );
  }

  async createItems(
    dateLocal: string,
    dto: CreateInputDayItemsDto,
  ): Promise<InputDayItem[]> {
    const normalizedDateLocal = this.validateDateLocal(dateLocal, 'dateLocal');
    const context = await this.getDayContext(normalizedDateLocal);
    return this.dataSource.transaction(async (manager) => {
      const createdItems: InputDayItem[] = [];

      for (const itemDto of dto.items) {
        const created = await this.createItemForContext(
          manager,
          normalizedDateLocal,
          context,
          itemDto,
        );
        createdItems.push(created);
      }

      return createdItems;
    });
  }

  async updateItemQty(
    dateLocal: string,
    itemId: number,
    dto: UpdateInputDayItemDto,
  ): Promise<InputDayItem> {
    const normalizedDateLocal = this.validateDateLocal(dateLocal, 'dateLocal');
    return this.dataSource.transaction(async (manager) => {
      const item = await this.findItemOrFail(itemId, manager, true);
      this.assertItemDate(item, normalizedDateLocal);

      if (dto.qty <= 0) {
        throw new BadRequestException('qty must be greater than 0');
      }

      const qtyUnit = dto.qtyUnit ?? item.qtyUnit ?? this.getDefaultInputUnit(item.product);
      const nextQtyNormalized = this.computeQtyNormalized(item.product, dto.qty, qtyUnit);
      const currentQtyNormalized = this.resolveStoredQtyNormalized(item);
      const deltaNormalized = nextQtyNormalized - currentQtyNormalized;

      if (Math.abs(deltaNormalized) > 0) {
        if (!item.inventoryId) {
          throw new BadRequestException(
            `InputDayItem #${item.id} has no linked inventory to adjust stock`,
          );
        }

        const stockRow = await this.getLockedInventoryProduct(
          manager,
          item.inventoryId,
          item.product.id,
        );

        if (deltaNormalized > 0 && stockRow.qtyOnHandNormalized < deltaNormalized) {
          throw new BadRequestException(
            `Not enough stock in inventory #${item.inventoryId} for product #${item.product.id}`,
          );
        }

        stockRow.qtyOnHandNormalized -= deltaNormalized;
        stockRow.qtyOnHandInUnits -= this.toProductUnits(item.product, deltaNormalized);
        await manager.getRepository(InventoryProduct).save(stockRow);
      }

      item.qty = dto.qty;
      item.qtyUnit = qtyUnit;
      item.qtyNormalized = nextQtyNormalized;

      return manager.getRepository(InputDayItem).save(item);
    });
  }

  async removeItem(dateLocal: string, itemId: number): Promise<void> {
    const normalizedDateLocal = this.validateDateLocal(dateLocal, 'dateLocal');
    await this.dataSource.transaction(async (manager) => {
      const item = await this.findItemOrFail(itemId, manager, true);
      this.assertItemDate(item, normalizedDateLocal);

      if (item.inventoryId) {
        const stockRow = await this.getLockedInventoryProduct(
          manager,
          item.inventoryId,
          item.product.id,
        );
        const qtyNormalized = this.resolveStoredQtyNormalized(item);
        stockRow.qtyOnHandNormalized += qtyNormalized;
        stockRow.qtyOnHandInUnits += this.toProductUnits(item.product, qtyNormalized);
        await manager.getRepository(InventoryProduct).save(stockRow);
      }

      await manager.getRepository(InputDayItem).remove(item);
    });
  }

  private async buildInputDayResponse(dateLocal: string, timezone: string) {
    const context = await this.getDayContext(dateLocal);

    const allItems = await this.inputDayItemRepo
      .createQueryBuilder('item')
      .leftJoinAndSelect('item.inputDay', 'inputDay')
      .leftJoinAndSelect('item.product', 'product')
      .leftJoinAndSelect('product.nutritionValues', 'nutritionValues')
      .where('inputDay.dateLocal = :dateLocal', { dateLocal })
      .orderBy('item.id', 'ASC')
      .getMany();

    const items = this.filterItemsByContext(allItems);
    const orderedSlots = [...context.slots].sort(
      (a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title),
    );
    const slotMap = new Map<string, { descriptor: SlotDescriptor; items: InputDayItemSummary[] }>();

    orderedSlots.forEach((slot) => {
      slotMap.set(slot.slotKey, {
        descriptor: slot,
        items: [],
      });
    });

    const flattenedItems: InputDayItemSummary[] = [];

    items.forEach((item) => {
      const insertedAtIso =
        item.insertedAt instanceof Date
          ? item.insertedAt.toISOString()
          : String(item.insertedAt);
      const qtyNormalized = this.resolveStoredQtyNormalized(item);
      const nutritionValue = this.computeItemNutritionValue(item.product, qtyNormalized);
      const summary: InputDayItemSummary = {
        id: item.id,
        productId: item.product.id,
        productName: item.product.name,
        inventoryId: item.inventoryId ?? item.inventory?.id ?? null,
        qty: item.qty,
        qtyUnit: item.qtyUnit ?? null,
        qtyNormalized,
        insertedAt: insertedAtIso,
        nutritionValue,
      };

      flattenedItems.push(summary);

      const matchingSlot = this.resolveSlotForInsertedAt(item.insertedAt, orderedSlots, timezone);
      if (matchingSlot) {
        slotMap.get(matchingSlot.slotKey)?.items.push(summary);
      }
    });

    const sortedSlotEntries = Array.from(slotMap.values());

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
      dateLocal,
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
        slots: [],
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
      : [];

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

  private filterItemsByContext(items: InputDayItem[]): InputDayItem[] {
    return items;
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

  private async createItemForContext(
    manager: EntityManager,
    dateLocal: string,
    context: DayContext,
    dto: CreateInputDayItemDto,
  ): Promise<InputDayItem> {
    const inputDay = await this.getOrCreateInputDay(dateLocal, manager);
    const product = await manager.getRepository(Product).findOne({ where: { id: dto.productId } });
    if (!product) {
      throw new NotFoundException(`Product with id ${dto.productId} not found`);
    }

    const inventory = await manager.getRepository(Inventory).findOne({
      where: { id: dto.inventoryId },
    });
    if (!inventory) {
      throw new NotFoundException(`Inventory with id ${dto.inventoryId} not found`);
    }

    if (dto.qty <= 0) {
      throw new BadRequestException('qty must be greater than 0');
    }

    const qtyUnit = dto.qtyUnit ?? this.getDefaultInputUnit(product);
    const qtyNormalized = this.computeQtyNormalized(product, dto.qty, qtyUnit);
    const stockRow = await this.getLockedInventoryProduct(manager, inventory.id, product.id);
    if (stockRow.qtyOnHandNormalized < qtyNormalized) {
      throw new BadRequestException(
        `Not enough stock in inventory #${inventory.id} for product #${product.id}`,
      );
    }

    let selectedSlot: Slot | null = null;
    if (dto.slotId) {
      const slot = await manager.getRepository(Slot).findOne({ where: { id: dto.slotId } });
      if (!slot) {
        throw new NotFoundException(`Slot with id ${dto.slotId} not found`);
      }

      if (context.daySet) {
        const belongsToActiveDaySet = (context.daySet.slots ?? []).some(
          (candidate) => candidate.id === dto.slotId,
        );
        if (!belongsToActiveDaySet) {
          throw new BadRequestException(
            `slotId ${dto.slotId} does not belong to the active DaySet`,
          );
        }
      }

      selectedSlot = slot;
    }

    const slotKey = dto.slotKey?.trim() ?? null;

    stockRow.qtyOnHandNormalized -= qtyNormalized;
    stockRow.qtyOnHandInUnits -= this.toProductUnits(product, qtyNormalized);
    await manager.getRepository(InventoryProduct).save(stockRow);

    const item = manager.getRepository(InputDayItem).create({
      inputDay,
      product,
      inventory,
      inventoryId: inventory.id,
      qty: dto.qty,
      qtyUnit,
      qtyNormalized,
      slot: selectedSlot,
      slotKey: slotKey?.length ? slotKey : null,
    });
    return manager.getRepository(InputDayItem).save(item);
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

  private resolveSlotForInsertedAt(
    insertedAt: Date | string,
    slots: SlotDescriptor[],
    timezone: string,
  ): SlotDescriptor | null {
    if (slots.length === 0) {
      return null;
    }

    const parsedDate =
      insertedAt instanceof Date ? insertedAt : DateTime.fromISO(String(insertedAt)).toJSDate();
    let zonedDateTime = DateTime.fromJSDate(parsedDate, { zone: 'utc' }).setZone(timezone);
    if (!zonedDateTime.isValid) {
      zonedDateTime = DateTime.fromJSDate(parsedDate, { zone: 'utc' });
    }

    const secondsFromMidnight =
      zonedDateTime.hour * 3600 + zonedDateTime.minute * 60 + zonedDateTime.second;

    return (
      slots.find((slot) =>
        this.isInSlotWindow(secondsFromMidnight, slot.startTime, slot.endTime),
      ) ?? null
    );
  }

  private isInSlotWindow(
    secondsFromMidnight: number,
    startTime: string | null,
    endTime: string | null,
  ): boolean {
    if (!startTime || !endTime) {
      return false;
    }

    const startSeconds = this.parseTimeToSeconds(startTime);
    const endSeconds = this.parseTimeToSeconds(endTime);
    if (startSeconds === null || endSeconds === null) {
      return false;
    }

    if (startSeconds === endSeconds) {
      return true;
    }

    if (startSeconds < endSeconds) {
      return secondsFromMidnight >= startSeconds && secondsFromMidnight < endSeconds;
    }

    return secondsFromMidnight >= startSeconds || secondsFromMidnight < endSeconds;
  }

  private parseTimeToSeconds(value: string): number | null {
    const parts = value.split(':');
    if (parts.length < 2) {
      return null;
    }

    const hours = Number(parts[0]);
    const minutes = Number(parts[1]);
    const seconds = Number((parts[2] ?? '0').split('.')[0]);
    if (
      Number.isNaN(hours) ||
      Number.isNaN(minutes) ||
      Number.isNaN(seconds) ||
      hours < 0 ||
      hours > 23 ||
      minutes < 0 ||
      minutes > 59 ||
      seconds < 0 ||
      seconds > 59
    ) {
      return null;
    }

    return hours * 3600 + minutes * 60 + seconds;
  }

  private getDefaultInputUnit(product: Product): ProductQuantityInputUnit {
    const quantityUnit = product.quantityUnit;
    if (quantityUnit === QuantityUnit.MG || quantityUnit === QuantityUnit.G || quantityUnit === QuantityUnit.KG) {
      return ProductQuantityInputUnit.G;
    }

    if (quantityUnit === QuantityUnit.ML || quantityUnit === QuantityUnit.L) {
      return ProductQuantityInputUnit.ML;
    }

    return ProductQuantityInputUnit.UNIT;
  }

  private computeQtyNormalized(
    product: Product,
    qty: number,
    qtyUnit: ProductQuantityInputUnit,
  ): number {
    if (qty <= 0) {
      throw new BadRequestException('qty must be greater than 0');
    }

    if (qtyUnit === ProductQuantityInputUnit.MG) {
      return qty * MASS_TO_G_FACTOR[QuantityUnit.MG]!;
    }

    if (qtyUnit === ProductQuantityInputUnit.G) {
      return qty * MASS_TO_G_FACTOR[QuantityUnit.G]!;
    }

    if (qtyUnit === ProductQuantityInputUnit.KG) {
      return qty * MASS_TO_G_FACTOR[QuantityUnit.KG]!;
    }

    if (qtyUnit === ProductQuantityInputUnit.ML) {
      return qty * VOLUME_TO_ML_FACTOR[QuantityUnit.ML]!;
    }

    if (qtyUnit === ProductQuantityInputUnit.L) {
      return qty * VOLUME_TO_ML_FACTOR[QuantityUnit.L]!;
    }

    if (
      qtyUnit === ProductQuantityInputUnit.UNIT ||
      qtyUnit === ProductQuantityInputUnit.PACK
    ) {
      if (product.quantityNormalized == null || product.quantityNormalized <= 0) {
        throw new BadRequestException(
          `Product #${product.id} has no valid quantityNormalized for unit conversion`,
        );
      }
      return qty * product.quantityNormalized;
    }

    if (PORTION_UNITS.has(qtyUnit)) {
      const productPortionUnit = product.portionUnit as PortionUnit | null | undefined;
      if (!productPortionUnit || productPortionUnit !== (qtyUnit as unknown as PortionUnit)) {
        throw new BadRequestException(
          `Product #${product.id} does not support portion unit ${qtyUnit}`,
        );
      }

      const normalizedPerPortion =
        product.portionQuantityNormalized ??
        (product.portionCount && product.quantityNormalized
          ? product.quantityNormalized / product.portionCount
          : null);

      if (!normalizedPerPortion || normalizedPerPortion <= 0) {
        throw new BadRequestException(
          `Product #${product.id} has no valid portionQuantityNormalized`,
        );
      }

      return qty * normalizedPerPortion;
    }

    throw new BadRequestException(`Unsupported qtyUnit: ${qtyUnit}`);
  }

  private toProductUnits(product: Product, qtyNormalized: number): number {
    if (!qtyNormalized) {
      return 0;
    }

    if (product.quantityNormalized == null || product.quantityNormalized <= 0) {
      throw new BadRequestException(
        `Product #${product.id} has no valid quantityNormalized for stock conversion`,
      );
    }

    return qtyNormalized / product.quantityNormalized;
  }

  private resolveStoredQtyNormalized(item: InputDayItem): number {
    if (item.qtyNormalized != null) {
      return item.qtyNormalized;
    }

    const fallbackUnit = item.qtyUnit ?? this.getDefaultInputUnit(item.product);
    return this.computeQtyNormalized(item.product, item.qty, fallbackUnit);
  }

  private async getLockedInventoryProduct(
    manager: EntityManager,
    inventoryId: number,
    productId: number,
  ): Promise<InventoryProduct> {
    const stockRow = await manager
      .getRepository(InventoryProduct)
      .createQueryBuilder('inventoryProduct')
      .setLock('pessimistic_write')
      .where('inventoryProduct.inventoryId = :inventoryId', { inventoryId })
      .andWhere('inventoryProduct.productId = :productId', { productId })
      .getOne();

    if (!stockRow) {
      throw new BadRequestException(
        `Product #${productId} is not stocked in inventory #${inventoryId}`,
      );
    }

    return stockRow;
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

  private async findItemOrFail(
    itemId: number,
    manager?: EntityManager,
    withLock = false,
  ): Promise<InputDayItem> {
    const repo = manager ? manager.getRepository(InputDayItem) : this.inputDayItemRepo;

    const query = repo
      .createQueryBuilder('item')
      .leftJoinAndSelect('item.inputDay', 'inputDay')
      .leftJoinAndSelect('item.slot', 'slot')
      .leftJoinAndSelect('item.product', 'product')
      .leftJoinAndSelect('product.nutritionValues', 'nutritionValues')
      .leftJoinAndSelect('item.inventory', 'inventory')
      .where('item.id = :itemId', { itemId });

    if (withLock) {
      query.setLock('pessimistic_write');
    }

    const item = await query.getOne();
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

  private async getOrCreateInputDay(dateLocal: string, manager?: EntityManager): Promise<InputDay> {
    const repo = manager ? manager.getRepository(InputDay) : this.inputDayRepo;
    const existing = await repo.findOne({ where: { dateLocal } });
    if (existing) {
      return existing;
    }

    const created = repo.create({ dateLocal });
    return repo.save(created);
  }

}
