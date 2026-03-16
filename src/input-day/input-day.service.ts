import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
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
import { Inventory } from 'src/inventory/entities/inventory.entity';
import { InventoryProduct } from 'src/inventory/entities/inventory-product.entity';
import { Template } from 'src/template/entities/template.entity';
import { TemplateItem } from 'src/template/entities/template-item.entity';
import {
  CYCLE_DEFAULT_DAY_SET_ID,
  resolveCycleDaySetTimeline,
} from 'src/cycle/cycle-day-set-order.util';
import {
  clampNearZero,
  computeQtyNormalized as computeProductQtyNormalized,
  hasEnoughStock,
  isNearZero,
  toProductUnits as toInventoryProductUnits,
} from 'src/product/product-quantity.util';
import { SetInputDayTemplateDto } from './dto/set-input-day-template.dto';
import { ConvertTemplateItemDto } from './dto/convert-template-item.dto';

type NutritionTotals = Record<string, number>;
type NutritionTotalsOrStatus = Record<string, number | string>;
type DayTargetSource = 'daySet' | 'cycle' | 'none';
type TemplateAssociationSource = 'manual' | 'daySet' | 'none';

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
  slotId: number | null;
  slotKey: string | null;
  qty: number;
  qtyUnit: ProductQuantityInputUnit | null;
  qtyNormalized: number;
  insertedAt: string;
  occurredAt: string;
  templateItemId: number | null;
  nutritionValue: NutritionTotals;
};

type TemplateItemStockByInventory = {
  inventoryId: number;
  inventoryName: string;
  qtyAvailableNormalized: number;
  enoughStock: boolean;
};

type InputDayTemplateItemSummary = {
  id: number;
  productId: number;
  productName: string;
  qty: number;
  qtyUnit: ProductQuantityInputUnit | null;
  qtyNormalized: number;
  slotId: number | null;
  slotKey: string | null;
  status: 'pending' | 'converted';
  convertedItemId: number | null;
  stockAvailability: {
    enoughStock: boolean;
    totalAvailableNormalized: number;
    requestedQtyNormalized: number;
  };
  stockByInventory: TemplateItemStockByInventory[];
  nutritionValue: NutritionTotals;
};

type ParsedSlotInput = {
  hasSlotId: boolean;
  slotId: number | null;
  hasSlotKey: boolean;
  slotKey: string | null;
};

type DayContext = {
  inputDay: InputDay | null;
  assignment: CycleAssignment | null;
  daySet: DaySet | null;
  dayIndex: number | null;
  slots: SlotDescriptor[];
  cycleTargets: NutritionTotals | null;
  template: Template | null;
  templateSource: TemplateAssociationSource;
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

    @InjectRepository(Inventory)
    private readonly inventoryRepo: Repository<Inventory>,

    @InjectRepository(InventoryProduct)
    private readonly inventoryProductRepo: Repository<InventoryProduct>,

    @InjectRepository(Template)
    private readonly templateRepo: Repository<Template>,

    @InjectRepository(TemplateItem)
    private readonly templateItemRepo: Repository<TemplateItem>,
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
      endDateLocal: start
        .plus({ days: DAYS_IN_WEEK - 1 })
        .toFormat('yyyy-LL-dd'),
      timezone,
      days,
    };
  }

  async getInputMonth(dateLocal: string, timezone = 'UTC') {
    const normalizedDateLocal = this.validateDateLocal(dateLocal, 'dateLocal');
    const monthStart = DateTime.fromISO(normalizedDateLocal).startOf('month');
    const daysInMonth = monthStart.daysInMonth ?? 0;

    const days = await Promise.all(
      Array.from({ length: daysInMonth }, (_, offset) =>
        this.buildInputDayResponse(
          monthStart.plus({ days: offset }).toFormat('yyyy-LL-dd'),
          timezone,
        ),
      ),
    );

    return {
      startDateLocal: monthStart.toFormat('yyyy-LL-dd'),
      endDateLocal: monthStart.endOf('month').toFormat('yyyy-LL-dd'),
      timezone,
      days,
    };
  }

  async setTemplate(dateLocal: string, dto: SetInputDayTemplateDto) {
    const normalizedDateLocal = this.validateDateLocal(dateLocal, 'dateLocal');

    await this.dataSource.transaction(async (manager) => {
      const inputDay = await this.getOrCreateInputDay(normalizedDateLocal, manager);
      const templateId = this.hasOwn(dto, 'templateId')
        ? this.parseNullablePositiveInt(dto.templateId, 'templateId')
        : null;
      const context = await this.getDayContext(normalizedDateLocal);

      if (templateId === null) {
        inputDay.manualTemplate = null;
        inputDay.manualTemplateId = null;
        await manager.getRepository(InputDay).save(inputDay);
        return;
      }

      const template = await this.findTemplateById(templateId, manager);
      this.assertTemplateMatchesContext(template, context);
      inputDay.manualTemplate = template;
      inputDay.manualTemplateId = template.id;
      await manager.getRepository(InputDay).save(inputDay);
    });

    return this.buildInputDayResponse(normalizedDateLocal, 'UTC');
  }

  async convertTemplateItem(
    dateLocal: string,
    templateItemId: number,
    dto: ConvertTemplateItemDto,
  ) {
    const normalizedDateLocal = this.validateDateLocal(dateLocal, 'dateLocal');
    const inventoryId = this.parsePositiveInt(dto.inventoryId, 'inventoryId');

    await this.dataSource.transaction(async (manager) => {
      const context = await this.getDayContext(normalizedDateLocal);
      if (!context.template) {
        throw new NotFoundException(
          `No template is associated with input day ${normalizedDateLocal}`,
        );
      }

      const templateItem = await this.findTemplateItemById(templateItemId, manager);
      if (templateItem.template?.id !== context.template.id) {
        throw new NotFoundException(
          `TemplateItem #${templateItemId} does not belong to the active template`,
        );
      }

      const existingConvertedItem = await manager
        .getRepository(InputDayItem)
        .createQueryBuilder('item')
        .leftJoinAndSelect('item.inputDay', 'inputDay')
        .where('inputDay.dateLocal = :dateLocal', { dateLocal: normalizedDateLocal })
        .andWhere('item.templateItemId = :templateItemId', { templateItemId })
        .getOne();

      if (existingConvertedItem) {
        return;
      }

      const inventoryProduct = await this.getLockedInventoryProduct(
        manager,
        inventoryId,
        templateItem.product.id,
      );
      const qtyNormalized = this.resolveStoredTemplateQtyNormalized(templateItem);
      if (!hasEnoughStock(inventoryProduct.qtyOnHandNormalized, qtyNormalized)) {
        throw new BadRequestException(
          `Not enough stock in inventory #${inventoryId} for product #${templateItem.product.id}`,
        );
      }

      const slotInput = {
        productId: templateItem.product.id,
        inventoryId,
        qty: templateItem.qty,
        ...(templateItem.qtyUnit ? { qtyUnit: templateItem.qtyUnit } : {}),
        ...(templateItem.slot?.id ? { slotId: templateItem.slot.id } : {}),
        ...(templateItem.slotKey ? { slotKey: templateItem.slotKey } : {}),
      } as CreateInputDayItemDto;

      await this.createItemForContext(
        manager,
        normalizedDateLocal,
        context,
        slotInput,
        {
          templateItem,
          occurredAt: this.buildTemplateOccurredAt(normalizedDateLocal, templateItem),
        },
      );
    });

    return this.buildInputDayResponse(normalizedDateLocal, 'UTC');
  }

  async createItem(
    dateLocal: string,
    dto: CreateInputDayItemDto,
  ): Promise<InputDayItem> {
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

  async updateItem(
    dateLocal: string,
    itemId: number,
    dto: UpdateInputDayItemDto,
  ): Promise<InputDayItem> {
    const normalizedDateLocal = this.validateDateLocal(dateLocal, 'dateLocal');
    return this.dataSource.transaction(async (manager) => {
      const item = await this.findItemOrFail(itemId, manager, true);
      this.assertItemDate(item, normalizedDateLocal);

      const nextDateLocal = this.hasOwn(dto, 'dateLocal')
        ? this.validateDateLocal(
            this.parseRequiredString(dto.dateLocal, 'dateLocal'),
            'dateLocal',
          )
        : normalizedDateLocal;
      const nextContext = await this.getDayContext(nextDateLocal);

      const nextProductId = this.hasOwn(dto, 'productId')
        ? this.parsePositiveInt(dto.productId, 'productId')
        : item.product.id;
      const nextProduct =
        nextProductId === item.product.id
          ? item.product
          : await this.findProductById(manager, nextProductId);

      const currentInventoryId = item.inventoryId ?? item.inventory?.id ?? null;
      const nextInventoryId = this.hasOwn(dto, 'inventoryId')
        ? this.parseNullablePositiveInt(dto.inventoryId, 'inventoryId')
        : currentInventoryId;

      if (!nextInventoryId) {
        throw new BadRequestException(
          `InputDayItem #${item.id} has no linked inventory; provide inventoryId to update it`,
        );
      }

      const nextInventory =
        currentInventoryId === nextInventoryId &&
        item.inventory?.id === nextInventoryId
          ? item.inventory
          : await this.findInventoryById(manager, nextInventoryId);

      const nextQty = this.hasOwn(dto, 'qty')
        ? this.parsePositiveNumber(dto.qty, 'qty')
        : item.qty;
      const nextQtyUnit = this.hasOwn(dto, 'qtyUnit')
        ? this.parseQtyUnit(dto.qtyUnit, 'qtyUnit')
        : item.qtyUnit ?? this.getDefaultInputUnit(nextProduct);
      const nextQtyNormalized = this.computeQtyNormalized(
        nextProduct,
        nextQty,
        nextQtyUnit,
      );

      await this.reconcileItemStockUpdate(manager, item, {
        inventoryId: nextInventoryId,
        product: nextProduct,
        qtyNormalized: nextQtyNormalized,
      });

      const slotSelection = await this.resolveSlotSelection(
        manager,
        nextContext,
        this.parseSlotInput(dto),
        item,
      );
      const nextOccurredAt = this.hasOwn(dto, 'occurredAt')
        ? this.parseNullableDateTime(dto.occurredAt, 'occurredAt')
        : item.occurredAt ?? item.insertedAt;

      item.inputDay =
        nextDateLocal === normalizedDateLocal
          ? item.inputDay
          : await this.getOrCreateInputDay(nextDateLocal, manager);
      item.product = nextProduct;
      item.inventory = nextInventory;
      item.inventoryId = nextInventoryId;
      item.qty = nextQty;
      item.qtyUnit = nextQtyUnit;
      item.qtyNormalized = nextQtyNormalized;
      item.slot = slotSelection.slot;
      item.slotKey = slotSelection.slotKey;
      item.occurredAt = nextOccurredAt;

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
        stockRow.qtyOnHandNormalized = clampNearZero(
          stockRow.qtyOnHandNormalized + qtyNormalized,
        );
        stockRow.qtyOnHandInUnits = clampNearZero(
          stockRow.qtyOnHandInUnits +
            this.toProductUnits(item.product, qtyNormalized),
        );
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
      .leftJoinAndSelect('item.slot', 'slot')
      .leftJoinAndSelect('item.product', 'product')
      .leftJoinAndSelect('product.nutritionValues', 'nutritionValues')
      .leftJoinAndSelect('item.inventory', 'inventory')
      .leftJoinAndSelect('item.templateItem', 'templateItem')
      .where('inputDay.dateLocal = :dateLocal', { dateLocal })
      .orderBy('item.id', 'ASC')
      .getMany();

    const items = this.filterItemsByContext(allItems);
    const orderedSlots = [...context.slots].sort(
      (a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title),
    );
    const slotMap = new Map<
      string,
      { descriptor: SlotDescriptor; items: InputDayItemSummary[] }
    >();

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
      const occurredAtIso = this.resolveOccurredAt(item).toISOString();
      const qtyNormalized = this.resolveStoredQtyNormalized(item);
      const nutritionValue = this.computeItemNutritionValue(
        item.product,
        qtyNormalized,
      );
      const resolvedSlotKey = this.resolveStoredSlotKey(item);
      const summary: InputDayItemSummary = {
        id: item.id,
        productId: item.product.id,
        productName: item.product.name,
        inventoryId: item.inventoryId ?? item.inventory?.id ?? null,
        slotId: item.slot?.id ?? null,
        slotKey: resolvedSlotKey,
        qty: item.qty,
        qtyUnit: item.qtyUnit ?? null,
        qtyNormalized,
        insertedAt: insertedAtIso,
        occurredAt: occurredAtIso,
        templateItemId: item.templateItemId ?? item.templateItem?.id ?? null,
        nutritionValue,
      };

      flattenedItems.push(summary);

      const matchingSlot =
        (resolvedSlotKey ? slotMap.get(resolvedSlotKey)?.descriptor ?? null : null) ??
        this.resolveSlotForDateTime(
          this.resolveOccurredAt(item),
          orderedSlots,
          timezone,
        );
      if (matchingSlot) {
        slotMap.get(matchingSlot.slotKey)?.items.push(summary);
      }
    });

    const sortedSlotEntries = Array.from(slotMap.values());
    const templateItems = await this.buildInputDayTemplateItems(
      context.template,
      items,
    );

    const daySetTargets = context.daySet
      ? this.asNullableNutritionTotals(
          this.extractNutritionTotals(context.daySet.nutritionValues),
        )
      : null;
    const dayTargets = this.resolveDayTargets(context, daySetTargets);
    const dayTargetKeys = dayTargets ? Object.keys(dayTargets) : [];
    const dayTargetSource = this.resolveDayTargetSource(context);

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
        deltaToTargets: this.computeDeltaToTargets(
          slotAggregation.totals,
          slotTargets,
        ),
        incompleteNutritionKeys: slotAggregation.incompleteNutritionKeys,
      };
    });

    const dayAggregation = this.aggregateNutrition(
      flattenedItems,
      dayTargetKeys,
    );
    const pendingTemplateItems = templateItems.filter((item) => item.status === 'pending');
    const projectedItems = [...flattenedItems, ...pendingTemplateItems];
    const projectedTotalsBySlot = sortedSlotEntries.map((entry) => {
      const slotTargets = entry.descriptor.nutritionValue;
      const slotItems = [
        ...entry.items,
        ...pendingTemplateItems.filter(
          (templateItem) => templateItem.slotKey === entry.descriptor.slotKey,
        ),
      ];
      const slotAggregation = this.aggregateNutrition(
        slotItems,
        slotTargets ? Object.keys(slotTargets) : [],
      );

      return {
        slot: entry.descriptor,
        ...slotAggregation.totals,
        targets: slotTargets,
        deltaToTargets: this.computeDeltaToTargets(
          slotAggregation.totals,
          slotTargets,
        ),
        incompleteNutritionKeys: slotAggregation.incompleteNutritionKeys,
      };
    });
    const projectedAggregation = this.aggregateNutrition(projectedItems, dayTargetKeys);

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
      templateAssociation: context.template
        ? {
            source: context.templateSource,
            template: {
              id: context.template.id,
              title: context.template.title,
            },
          }
        : null,
      templateItems,
      items: flattenedItems,
      totalsMacros: {
        bySlot: totalsBySlot,
        dayTotal: dayAggregation.totals,
        targets: dayTargets,
        deltaToTargets: this.computeDeltaToTargets(
          dayAggregation.totals,
          dayTargets,
        ),
        incompleteNutritionKeys: dayAggregation.incompleteNutritionKeys,
        targetSource: dayTargetSource,
      },
      projectedTotalsMacros: context.template
        ? {
            bySlot: projectedTotalsBySlot,
            dayTotal: projectedAggregation.totals,
            targets: dayTargets,
            deltaToTargets: this.computeDeltaToTargets(
              projectedAggregation.totals,
              dayTargets,
            ),
            incompleteNutritionKeys: projectedAggregation.incompleteNutritionKeys,
            targetSource: dayTargetSource,
          }
        : null,
    };
  }

  private async getDayContext(dateLocal: string): Promise<DayContext> {
    const inputDay = await this.inputDayRepo.findOne({
      where: { dateLocal },
      relations: {
        manualTemplate: {
          items: {
            slot: true,
            product: {
              nutritionValues: true,
            },
          },
        },
      },
    });
    const assignment = await this.assignmentRepo
      .createQueryBuilder('assignment')
      .leftJoinAndSelect('assignment.cycle', 'cycle')
      .leftJoinAndSelect('cycle.nutritionValues', 'cycleNutritionValues')
      .leftJoinAndSelect('cycle.daySets', 'daySet')
      .leftJoinAndSelect('daySet.nutritionValues', 'daySetNutritionValues')
      .leftJoinAndSelect('daySet.slots', 'slot')
      .leftJoinAndSelect('slot.nutritionValues', 'slotNutritionValues')
      .leftJoinAndSelect('daySet.template', 'daySetTemplate')
      .leftJoinAndSelect('daySetTemplate.items', 'daySetTemplateItems')
      .leftJoinAndSelect('daySetTemplateItems.slot', 'daySetTemplateItemSlot')
      .leftJoinAndSelect('daySetTemplateItems.product', 'daySetTemplateItemProduct')
      .leftJoinAndSelect(
        'daySetTemplateItemProduct.nutritionValues',
        'daySetTemplateItemNutritionValues',
      )
      .where('assignment.startDateLocal <= :dateLocal', { dateLocal })
      .andWhere('assignment.endDateLocal >= :dateLocal', { dateLocal })
      .orderBy('assignment.startDateLocal', 'DESC')
      .addOrderBy('assignment.id', 'DESC')
      .getOne();

    if (!assignment) {
      const manualTemplate = inputDay?.manualTemplate ?? null;
      return {
        inputDay: inputDay ?? null,
        assignment: null,
        daySet: null,
        dayIndex: null,
        slots: [],
        cycleTargets: null,
        template: manualTemplate,
        templateSource: manualTemplate ? 'manual' : 'none',
      };
    }

    const dayIndex = this.computeDayIndex(assignment.startDateLocal, dateLocal);
    const daySetTimeline = resolveCycleDaySetTimeline(assignment.cycle);
    const activeDaySetId = dayIndex >= 0 ? daySetTimeline[dayIndex] ?? CYCLE_DEFAULT_DAY_SET_ID : CYCLE_DEFAULT_DAY_SET_ID;
    const activeDaySet =
      activeDaySetId > CYCLE_DEFAULT_DAY_SET_ID
        ? assignment.cycle.daySets.find((daySet) => daySet.id === activeDaySetId) ?? null
        : null;
    const activeDaySetSlots = activeDaySet?.slots ?? [];

    const slots = activeDaySet
      ? [...activeDaySetSlots]
          .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
          .map((slot) => this.buildSlotDescriptor(slot))
      : [];

    return {
      inputDay: inputDay ?? null,
      assignment,
      daySet: activeDaySet,
      dayIndex,
      slots,
      cycleTargets: this.resolveCycleTargets(assignment),
      template:
        inputDay?.manualTemplate ??
        activeDaySet?.template ??
        null,
      templateSource: inputDay?.manualTemplate
        ? 'manual'
        : activeDaySet?.template
          ? 'daySet'
          : 'none',
    };
  }

  private resolveCycleTargets(assignment: CycleAssignment | null): NutritionTotals | null {
    if (!assignment) {
      return null;
    }

    return this.asNullableNutritionTotals(
      this.extractNutritionTotals(assignment.cycle.nutritionValues),
    );
  }

  private resolveDayTargets(
    context: Pick<DayContext, 'daySet' | 'cycleTargets'>,
    daySetTargets: NutritionTotals | null,
  ): NutritionTotals | null {
    if (context.daySet) {
      return daySetTargets;
    }

    return context.cycleTargets;
  }

  private resolveDayTargetSource(
    context: Pick<DayContext, 'assignment' | 'daySet'>,
  ): DayTargetSource {
    if (context.daySet) {
      return 'daySet';
    }

    if (context.assignment) {
      return 'cycle';
    }

    return 'none';
  }

  private filterItemsByContext(items: InputDayItem[]): InputDayItem[] {
    return items;
  }

  private async buildInputDayTemplateItems(
    template: Template | null,
    items: InputDayItem[],
  ): Promise<InputDayTemplateItemSummary[]> {
    if (!template) {
      return [];
    }

    const templateItems = template.items ?? [];
    const productIds = Array.from(new Set(templateItems.map((item) => item.product.id)));
    const inventories = await this.inventoryRepo.find({
      order: {
        name: 'ASC',
        id: 'ASC',
      },
    });
    const inventoryProducts =
      productIds.length > 0
        ? await this.inventoryProductRepo.find({
            where: {
              productId: In(productIds),
            },
            relations: {
              inventory: true,
            },
          })
        : [];
    const availabilityByProductId = this.buildAvailabilityByProductId(
      productIds,
      inventories,
      inventoryProducts,
    );
    const convertedItemByTemplateItemId = new Map<number, InputDayItem>();
    items.forEach((item) => {
      const templateItemId = item.templateItemId ?? item.templateItem?.id ?? null;
      if (templateItemId === null || convertedItemByTemplateItemId.has(templateItemId)) {
        return;
      }

      convertedItemByTemplateItemId.set(templateItemId, item);
    });

    return templateItems.map((templateItem) => {
      const qtyNormalized = this.resolveStoredTemplateQtyNormalized(templateItem);
      const stock = availabilityByProductId.get(templateItem.product.id) ?? {
        totalAvailableNormalized: 0,
        stockByInventory: inventories.map((inventory) => ({
          inventoryId: inventory.id,
          inventoryName: inventory.name,
          qtyAvailableNormalized: 0,
        })),
      };
      const convertedItem = convertedItemByTemplateItemId.get(templateItem.id) ?? null;

      return {
        id: templateItem.id,
        productId: templateItem.product.id,
        productName: templateItem.product.name,
        qty: templateItem.qty,
        qtyUnit: templateItem.qtyUnit ?? null,
        qtyNormalized,
        slotId: templateItem.slot?.id ?? null,
        slotKey: this.resolveStoredTemplateSlotKey(templateItem),
        status: convertedItem ? 'converted' : 'pending',
        convertedItemId: convertedItem?.id ?? null,
        stockAvailability: {
          enoughStock: stock.totalAvailableNormalized >= qtyNormalized,
          totalAvailableNormalized: this.roundNumber(stock.totalAvailableNormalized),
          requestedQtyNormalized: this.roundNumber(qtyNormalized),
        },
        stockByInventory: stock.stockByInventory.map((entry) => ({
          ...entry,
          enoughStock: entry.qtyAvailableNormalized >= qtyNormalized,
        })),
        nutritionValue: this.computeItemNutritionValue(
          templateItem.product,
          qtyNormalized,
        ),
      };
    });
  }

  private buildAvailabilityByProductId(
    productIds: number[],
    inventories: Inventory[],
    inventoryProducts: InventoryProduct[],
  ): Map<
    number,
    {
      totalAvailableNormalized: number;
      stockByInventory: Array<{
        inventoryId: number;
        inventoryName: string;
        qtyAvailableNormalized: number;
      }>;
    }
  > {
    const inventoryProductsByProductId = new Map<number, Map<number, number>>();

    inventoryProducts.forEach((inventoryProduct) => {
      const byInventory =
        inventoryProductsByProductId.get(inventoryProduct.productId) ?? new Map<number, number>();
      byInventory.set(
        inventoryProduct.inventoryId,
        this.roundNumber(inventoryProduct.qtyOnHandNormalized ?? 0),
      );
      inventoryProductsByProductId.set(inventoryProduct.productId, byInventory);
    });

    return new Map(
      productIds.map((productId) => {
        const qtyByInventory = inventoryProductsByProductId.get(productId) ?? new Map();
        const stockByInventory = inventories.map((inventory) => ({
          inventoryId: inventory.id,
          inventoryName: inventory.name,
          qtyAvailableNormalized: this.roundNumber(qtyByInventory.get(inventory.id) ?? 0),
        }));

        return [
          productId,
          {
            totalAvailableNormalized: this.roundNumber(
              stockByInventory.reduce((sum, entry) => sum + entry.qtyAvailableNormalized, 0),
            ),
            stockByInventory,
          },
        ] as const;
      }),
    );
  }

  private computeDayIndex(startDateLocal: string, dateLocal: string): number {
    const start = DateTime.fromISO(startDateLocal).startOf('day');
    const target = DateTime.fromISO(dateLocal).startOf('day');
    return Math.floor(target.diff(start, 'days').days);
  }

  private hasOwn(value: object, field: string): boolean {
    return Object.prototype.hasOwnProperty.call(value, field);
  }

  private parseRequiredString(value: unknown, field: string): string {
    if (typeof value !== 'string') {
      throw new BadRequestException(`${field} must be a string`);
    }

    const normalized = value.trim();
    if (!normalized.length) {
      throw new BadRequestException(`${field} must not be empty`);
    }

    return normalized;
  }

  private parsePositiveInt(value: unknown, field: string): number {
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 1) {
      throw new BadRequestException(`${field} must be an integer >= 1`);
    }

    return parsed;
  }

  private parseNullablePositiveInt(
    value: unknown,
    field: string,
  ): number | null {
    if (value == null || value === '') {
      return null;
    }

    return this.parsePositiveInt(value, field);
  }

  private parsePositiveNumber(value: unknown, field: string): number {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      throw new BadRequestException(`${field} must be a number > 0`);
    }

    return parsed;
  }

  private parseQtyUnit(
    value: unknown,
    field: string,
  ): ProductQuantityInputUnit {
    if (
      typeof value !== 'string' ||
      !Object.values(ProductQuantityInputUnit).includes(
        value as ProductQuantityInputUnit,
      )
    ) {
      throw new BadRequestException(
        `${field} must be one of ${Object.values(ProductQuantityInputUnit).join(', ')}`,
      );
    }

    return value as ProductQuantityInputUnit;
  }

  private parseNullableString(value: unknown, field: string): string | null {
    if (value == null) {
      return null;
    }

    if (typeof value !== 'string') {
      throw new BadRequestException(`${field} must be a string`);
    }

    const normalized = value.trim();
    return normalized.length ? normalized : null;
  }

  private parseNullableDateTime(value: unknown, field: string): Date | null {
    if (value == null || value === '') {
      return null;
    }

    if (typeof value !== 'string') {
      throw new BadRequestException(`${field} must be an ISO-8601 string`);
    }

    const normalized = value.trim();
    if (!normalized.length) {
      return null;
    }

    const parsed = DateTime.fromISO(normalized, { setZone: true });
    if (!parsed.isValid) {
      throw new BadRequestException(`${field} must be a valid ISO-8601 date/time`);
    }

    return parsed.toJSDate();
  }

  private validateDateLocal(value: string, field: string): string {
    const dt = DateTime.fromISO(value);
    if (!dt.isValid || value.length !== 10) {
      throw new BadRequestException(
        `${field} must be a local date in YYYY-MM-DD format`,
      );
    }
    return dt.toFormat('yyyy-LL-dd');
  }

  private parseSlotInput(
    dto: Pick<CreateInputDayItemDto | UpdateInputDayItemDto, 'slotId' | 'slotKey'>,
  ): ParsedSlotInput {
    const hasSlotId = this.hasOwn(dto, 'slotId');
    const hasSlotKey = this.hasOwn(dto, 'slotKey');

    return {
      hasSlotId,
      slotId: hasSlotId
        ? this.parseNullablePositiveInt(dto.slotId, 'slotId')
        : null,
      hasSlotKey,
      slotKey: hasSlotKey
        ? this.parseNullableString(dto.slotKey, 'slotKey')
        : null,
    };
  }

  private async resolveSlotSelection(
    manager: EntityManager,
    context: DayContext,
    slotInput: ParsedSlotInput,
    current?: Pick<InputDayItem, 'slot' | 'slotKey'>,
  ): Promise<{ slot: Slot | null; slotKey: string | null }> {
    let slot = current?.slot ?? null;
    let slotKey = current?.slotKey ?? null;

    if (slotInput.hasSlotId) {
      if (slotInput.slotId == null) {
        slot = null;
        if (!slotInput.hasSlotKey) {
          slotKey = null;
        }
      } else {
        slot = await this.findSlotById(manager, slotInput.slotId);
        this.assertSlotMatchesContext(slot.id, context);
        if (!slotInput.hasSlotKey) {
          slotKey = slot.key;
        }
      }
    }

    if (slotInput.hasSlotKey) {
      slotKey = slotInput.slotKey;
    }

    return {
      slot,
      slotKey: slotKey?.length ? slotKey : null,
    };
  }

  private assertSlotMatchesContext(slotId: number, context: DayContext): void {
    if (!context.daySet) {
      return;
    }

    const belongsToActiveDaySet = (context.daySet.slots ?? []).some(
      (candidate) => candidate.id === slotId,
    );
    if (!belongsToActiveDaySet) {
      throw new BadRequestException(
        `slotId ${slotId} does not belong to the active DaySet`,
      );
    }
  }

  private async findProductById(
    manager: EntityManager,
    productId: number,
  ): Promise<Product> {
    const product = await manager
      .getRepository(Product)
      .findOne({ where: { id: productId } });
    if (!product) {
      throw new NotFoundException(`Product with id ${productId} not found`);
    }

    return product;
  }

  private async findTemplateById(
    templateId: number,
    manager?: EntityManager,
  ): Promise<Template> {
    const repo = manager ? manager.getRepository(Template) : this.templateRepo;
    const template = await repo.findOne({
      where: { id: templateId },
      relations: {
        items: {
          slot: true,
          product: {
            nutritionValues: true,
          },
        },
      },
    });
    if (!template) {
      throw new NotFoundException(`Template with id ${templateId} not found`);
    }

    return template;
  }

  private async findTemplateItemById(
    templateItemId: number,
    manager?: EntityManager,
  ): Promise<TemplateItem> {
    const repo = manager ? manager.getRepository(TemplateItem) : this.templateItemRepo;
    const item = await repo.findOne({
      where: { id: templateItemId },
      relations: {
        template: {
          items: true,
        },
        slot: true,
        product: {
          nutritionValues: true,
        },
      },
    });
    if (!item) {
      throw new NotFoundException(`TemplateItem with id ${templateItemId} not found`);
    }

    return item;
  }

  private async findInventoryById(
    manager: EntityManager,
    inventoryId: number,
  ): Promise<Inventory> {
    const inventory = await manager
      .getRepository(Inventory)
      .findOne({ where: { id: inventoryId } });
    if (!inventory) {
      throw new NotFoundException(`Inventory with id ${inventoryId} not found`);
    }

    return inventory;
  }

  private async findSlotById(
    manager: EntityManager,
    slotId: number,
  ): Promise<Slot> {
    const slot = await manager
      .getRepository(Slot)
      .findOne({ where: { id: slotId } });
    if (!slot) {
      throw new NotFoundException(`Slot with id ${slotId} not found`);
    }

    return slot;
  }

  private async createItemForContext(
    manager: EntityManager,
    dateLocal: string,
    context: DayContext,
    dto: CreateInputDayItemDto,
    options?: {
      templateItem?: TemplateItem | null;
      occurredAt?: Date | null;
    },
  ): Promise<InputDayItem> {
    const inputDay = await this.getOrCreateInputDay(dateLocal, manager);
    const productId = this.parsePositiveInt(dto.productId, 'productId');
    const inventoryId = this.parsePositiveInt(dto.inventoryId, 'inventoryId');
    const qty = this.parsePositiveNumber(dto.qty, 'qty');
    const product = await this.findProductById(manager, productId);
    const inventory = await this.findInventoryById(manager, inventoryId);
    const qtyUnit = this.hasOwn(dto, 'qtyUnit')
      ? this.parseQtyUnit(dto.qtyUnit, 'qtyUnit')
      : this.getDefaultInputUnit(product);
    const qtyNormalized = this.computeQtyNormalized(product, qty, qtyUnit);
    const stockRow = await this.getLockedInventoryProduct(
      manager,
      inventory.id,
      product.id,
    );
    if (!hasEnoughStock(stockRow.qtyOnHandNormalized, qtyNormalized)) {
      throw new BadRequestException(
        `Not enough stock in inventory #${inventory.id} for product #${product.id}`,
      );
    }

    const slotSelection = await this.resolveSlotSelection(
      manager,
      context,
      this.parseSlotInput(dto),
    );
    const occurredAt = options?.occurredAt
      ? options.occurredAt
      : this.hasOwn(dto, 'occurredAt')
        ? this.parseNullableDateTime(dto.occurredAt, 'occurredAt') ?? new Date()
        : new Date();

    stockRow.qtyOnHandNormalized = clampNearZero(
      stockRow.qtyOnHandNormalized - qtyNormalized,
    );
    stockRow.qtyOnHandInUnits = clampNearZero(
      stockRow.qtyOnHandInUnits - this.toProductUnits(product, qtyNormalized),
    );
    await manager.getRepository(InventoryProduct).save(stockRow);

    const item = manager.getRepository(InputDayItem).create({
      inputDay,
      product,
      inventory,
      inventoryId: inventory.id,
      qty,
      qtyUnit,
      qtyNormalized,
      slot: slotSelection.slot,
      slotKey: slotSelection.slotKey,
      occurredAt,
      templateItem: options?.templateItem ?? null,
      templateItemId: options?.templateItem?.id ?? null,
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

  private resolveSlotForDateTime(
    value: Date | string,
    slots: SlotDescriptor[],
    timezone: string,
  ): SlotDescriptor | null {
    if (slots.length === 0) {
      return null;
    }

    const parsedDate =
      value instanceof Date ? value : DateTime.fromISO(String(value)).toJSDate();
    let zonedDateTime = DateTime.fromJSDate(parsedDate, {
      zone: 'utc',
    }).setZone(timezone);
    if (!zonedDateTime.isValid) {
      zonedDateTime = DateTime.fromJSDate(parsedDate, { zone: 'utc' });
    }

    const secondsFromMidnight =
      zonedDateTime.hour * 3600 +
      zonedDateTime.minute * 60 +
      zonedDateTime.second;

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
      return (
        secondsFromMidnight >= startSeconds && secondsFromMidnight < endSeconds
      );
    }

    return (
      secondsFromMidnight >= startSeconds || secondsFromMidnight < endSeconds
    );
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
    if (
      quantityUnit === QuantityUnit.MG ||
      quantityUnit === QuantityUnit.G ||
      quantityUnit === QuantityUnit.KG
    ) {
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
    return computeProductQtyNormalized(product, qty, qtyUnit);
  }

  private toProductUnits(product: Product, qtyNormalized: number): number {
    return toInventoryProductUnits(product, qtyNormalized);
  }

  private resolveStoredQtyNormalized(item: InputDayItem): number {
    if (item.qtyNormalized != null) {
      return item.qtyNormalized;
    }

    const fallbackUnit = item.qtyUnit ?? this.getDefaultInputUnit(item.product);
    return this.computeQtyNormalized(item.product, item.qty, fallbackUnit);
  }

  private resolveStoredTemplateQtyNormalized(item: TemplateItem): number {
    if (item.qtyNormalized != null) {
      return item.qtyNormalized;
    }

    const fallbackUnit = item.qtyUnit ?? this.getDefaultInputUnit(item.product);
    return this.computeQtyNormalized(item.product, item.qty, fallbackUnit);
  }

  private resolveOccurredAt(
    item: Pick<InputDayItem, 'occurredAt' | 'insertedAt'>,
  ): Date {
    const value = item.occurredAt ?? item.insertedAt;
    return value instanceof Date ? value : new Date(String(value));
  }

  private resolveStoredSlotKey(
    item: Pick<InputDayItem, 'slot' | 'slotKey'>,
  ): string | null {
    const resolved = item.slot?.key ?? item.slotKey ?? null;
    return resolved?.trim().length ? resolved.trim() : null;
  }

  private resolveStoredTemplateSlotKey(
    item: Pick<TemplateItem, 'slot' | 'slotKey'>,
  ): string | null {
    const resolved = item.slot?.key ?? item.slotKey ?? null;
    return resolved?.trim().length ? resolved.trim() : null;
  }

  private buildTemplateOccurredAt(
    dateLocal: string,
    templateItem: TemplateItem,
  ): Date {
    const slotTime = templateItem.slot?.startTime;
    const iso = slotTime
      ? DateTime.fromISO(`${dateLocal}T${slotTime}`, { zone: 'UTC' })
      : DateTime.fromISO(dateLocal, { zone: 'UTC' }).set({
          hour: 12,
          minute: 0,
          second: 0,
          millisecond: 0,
        });

    return iso.isValid ? iso.toJSDate() : new Date(`${dateLocal}T12:00:00.000Z`);
  }

  private assertTemplateMatchesContext(
    template: Template,
    context: Pick<DayContext, 'daySet'>,
  ): void {
    if (!context.daySet) {
      return;
    }

    const slotIds = new Set((context.daySet.slots ?? []).map((slot) => slot.id));
    const invalidSlotIds = (template.items ?? [])
      .map((item) => item.slot?.id ?? null)
      .filter((slotId): slotId is number => slotId !== null && !slotIds.has(slotId));

    if (invalidSlotIds.length > 0) {
      throw new BadRequestException(
        `Template contains slot(s) not present in active DaySet: ${invalidSlotIds.join(', ')}`,
      );
    }
  }

  private async reconcileItemStockUpdate(
    manager: EntityManager,
    item: InputDayItem,
    nextState: {
      inventoryId: number;
      product: Product;
      qtyNormalized: number;
    },
  ): Promise<void> {
    const currentQtyNormalized = this.resolveStoredQtyNormalized(item);
    const currentInventoryId = item.inventoryId ?? item.inventory?.id ?? null;
    const currentProduct = item.product;
    const targetsSameStock =
      currentInventoryId === nextState.inventoryId &&
      currentProduct.id === nextState.product.id;

    if (targetsSameStock) {
      const deltaNormalized = nextState.qtyNormalized - currentQtyNormalized;

      if (isNearZero(deltaNormalized)) {
        return;
      }

      if (!currentInventoryId) {
        throw new BadRequestException(
          `InputDayItem #${item.id} has no linked inventory to adjust stock`,
        );
      }

      const stockRow = await this.getLockedInventoryProduct(
        manager,
        currentInventoryId,
        currentProduct.id,
      );

      if (
        deltaNormalized > 0 &&
        !hasEnoughStock(stockRow.qtyOnHandNormalized, deltaNormalized)
      ) {
        throw new BadRequestException(
          `Not enough stock in inventory #${currentInventoryId} for product #${currentProduct.id}`,
        );
      }

      stockRow.qtyOnHandNormalized = clampNearZero(
        stockRow.qtyOnHandNormalized - deltaNormalized,
      );
      stockRow.qtyOnHandInUnits = clampNearZero(
        stockRow.qtyOnHandInUnits -
          this.toProductUnits(currentProduct, deltaNormalized),
      );
      await manager.getRepository(InventoryProduct).save(stockRow);
      return;
    }

    if (currentInventoryId) {
      const currentStockRow = await this.getLockedInventoryProduct(
        manager,
        currentInventoryId,
        currentProduct.id,
      );
      currentStockRow.qtyOnHandNormalized = clampNearZero(
        currentStockRow.qtyOnHandNormalized + currentQtyNormalized,
      );
      currentStockRow.qtyOnHandInUnits = clampNearZero(
        currentStockRow.qtyOnHandInUnits +
          this.toProductUnits(currentProduct, currentQtyNormalized),
      );
      await manager.getRepository(InventoryProduct).save(currentStockRow);
    }

    const nextStockRow = await this.getLockedInventoryProduct(
      manager,
      nextState.inventoryId,
      nextState.product.id,
    );
    if (
      !hasEnoughStock(nextStockRow.qtyOnHandNormalized, nextState.qtyNormalized)
    ) {
      throw new BadRequestException(
        `Not enough stock in inventory #${nextState.inventoryId} for product #${nextState.product.id}`,
      );
    }

    nextStockRow.qtyOnHandNormalized = clampNearZero(
      nextStockRow.qtyOnHandNormalized - nextState.qtyNormalized,
    );
    nextStockRow.qtyOnHandInUnits = clampNearZero(
      nextStockRow.qtyOnHandInUnits -
        this.toProductUnits(nextState.product, nextState.qtyNormalized),
    );
    await manager.getRepository(InventoryProduct).save(nextStockRow);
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

  private computeItemNutritionValue(
    product: Product,
    qty: number,
  ): NutritionTotals {
    const values = product.nutritionValues ?? [];
    const totals: NutritionTotals = {};

    values.forEach((nv) => {
      const key = this.toNutritionResponseKey(nv.nutritionKey);
      if (!key) {
        return;
      }

      const amount = this.computeScaledAmount(nv, qty);
      const normalized = this.normalizeNutritionAmount(
        amount,
        nv.unit,
        nv.nutritionKey,
      );
      if (normalized === null) {
        return;
      }

      totals[key] = (totals[key] ?? 0) + normalized;
    });

    return this.roundNutritionTotals(totals);
  }

  private extractNutritionTotals(
    values: NutritionValue[] | null | undefined,
  ): NutritionTotals {
    const totals: NutritionTotals = {};

    (values ?? []).forEach((nv) => {
      const key = this.toNutritionResponseKey(nv.nutritionKey);
      if (!key) {
        return;
      }

      const normalized = this.normalizeNutritionAmount(
        nv.amount,
        nv.unit,
        nv.nutritionKey,
      );
      if (normalized === null) {
        return;
      }

      totals[key] = (totals[key] ?? 0) + normalized;
    });

    return this.roundNutritionTotals(totals);
  }

  private aggregateNutrition(
    items: Array<{ nutritionValue: NutritionTotals }>,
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
    const orderedTargetKeys = this.sortNutritionResponseKeys(
      Object.keys(targets),
    );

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

  private toNutritionResponseKey(
    nutritionKey: NutritionKey | null | undefined,
  ): string | null {
    if (!nutritionKey) {
      return null;
    }

    return (
      NUTRITION_KEY_TO_RESPONSE_KEY[nutritionKey] ??
      this.toLowerCamelCase(nutritionKey)
    );
  }

  private toLowerCamelCase(value: string): string {
    return value
      .toLowerCase()
      .replace(/_([a-z0-9])/g, (_, character: string) =>
        character.toUpperCase(),
      );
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

  private asNullableNutritionTotals(
    totals: NutritionTotals,
  ): NutritionTotals | null {
    return Object.keys(totals).length === 0 ? null : totals;
  }

  private computeScaledAmount(nv: NutritionValue, qty: number): number {
    const divisor = this.getReferenceDivisor(nv.reference);
    return (nv.amount * qty) / divisor;
  }

  private getReferenceDivisor(reference: NutritionReference): number {
    if (
      reference === NutritionReference.PER_100G ||
      reference === NutritionReference.PER_100ML
    ) {
      return 100;
    }
    return 100;
  }

  private roundNutritionTotals(totals: NutritionTotals): NutritionTotals {
    return Object.entries(totals).reduce<NutritionTotals>(
      (acc, [key, value]) => {
        acc[key] = this.roundNumber(value);
        return acc;
      },
      {},
    );
  }

  private roundNumber(value: number): number {
    return Math.round(value * 100) / 100;
  }

  private async findItemOrFail(
    itemId: number,
    manager?: EntityManager,
    withLock = false,
  ): Promise<InputDayItem> {
    const repo = manager
      ? manager.getRepository(InputDayItem)
      : this.inputDayItemRepo;

    const query = repo
      .createQueryBuilder('item')
      .leftJoinAndSelect('item.inputDay', 'inputDay')
      .leftJoinAndSelect('item.slot', 'slot')
      .leftJoinAndSelect('item.product', 'product')
      .leftJoinAndSelect('product.nutritionValues', 'nutritionValues')
      .leftJoinAndSelect('item.inventory', 'inventory')
      .leftJoinAndSelect('item.templateItem', 'templateItem')
      .where('item.id = :itemId', { itemId });

    if (withLock) {
      query.setLock('pessimistic_write', undefined, ['item']);
    }

    const item = await query.getOne();
    if (!item) {
      throw new NotFoundException(`InputDayItem with id ${itemId} not found`);
    }
    return item;
  }

  private assertItemDate(item: InputDayItem, dateLocal: string): void {
    if (item.inputDay?.dateLocal !== dateLocal) {
      throw new NotFoundException(
        `InputDayItem #${item.id} not found for date ${dateLocal}`,
      );
    }
  }

  private async getOrCreateInputDay(
    dateLocal: string,
    manager?: EntityManager,
  ): Promise<InputDay> {
    const repo = manager ? manager.getRepository(InputDay) : this.inputDayRepo;
    const existing = await repo.findOne({ where: { dateLocal } });
    if (existing) {
      return existing;
    }

    const created = repo.create({ dateLocal });
    return repo.save(created);
  }
}
