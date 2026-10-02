import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, Repository, SelectQueryBuilder } from 'typeorm';
import { DateTime } from 'luxon';
import { InputDayExternalEntry } from 'src/input-day/entities/input-day-external-entry.entity';
import { InputDay } from 'src/input-day/entities/input-day.entity';
import { InputDayItem } from 'src/input-day/entities/input-day-item.entity';
import { CycleAssignment } from 'src/cycle-assignment/entities/cycle-assignment.entity';
import { Template } from 'src/template/entities/template.entity';
import { TemplateItem } from 'src/template/entities/template-item.entity';
import { DaySet } from 'src/day-set/entities/day-set.entity';
import {
  INVENTORY_STOCK_PORT,
  InventoryDescriptor,
  InventoryStockPort,
  ProductStockAvailability,
} from '../../application/ports/inventory-stock.port';
import {
  PLANNING_READ_MODEL_PORT,
  PlanningReadModelPort,
} from '../../application/ports/planning-read-model.port';
import {
  buildSlotDescriptor,
  NutritionSlotDescriptor as SlotDescriptor,
  resolveOccurrenceDate,
  resolveStoredSlotKey,
  SlotResolver,
} from '../../domain/services/slot-resolver';
import {
  NutritionAccumulator,
  NutritionTotals,
} from '../../domain/services/nutrition-accumulator';
import { QuantityNormalizer } from '../../domain/services/quantity-normalizer';
import { LocalDate } from '../../domain/value-objects/local-date';
import { CycleAggregate } from '../../domain/aggregates/cycle.aggregate';
import { MealPrepService } from 'src/meal-prep/meal-prep.service';

type DayTargetSource = 'daySet' | 'cycle' | 'none';
type TemplateAssociationSource = 'manual' | 'daySet' | 'cycle' | 'none';

type InputDayItemSummary = {
  id: number;
  productId: number;
  productName: string;
  inventoryId: number | null;
  inventoryAllocations?: { inventoryId: number; qtyNormalized: number }[];
  slotId: number | null;
  slotKey: string | null;
  qty: number;
  qtyUnit: string | null;
  qtyNormalized: number;
  insertedAt: string;
  occurredAt: string;
  templateItemId: number | null;
  nutritionValue: NutritionTotals;
};

type InputDayExternalEntrySummary = {
  id: number;
  dateLocal: string;
  name: string;
  paymentStatus: string;
  priceAmount: number | null;
  insertedAt: string;
  occurredAt: string;
  slotId: number | null;
  slotKey: string | null;
  restaurantName: string | null;
  note: string | null;
  nutritionValue: NutritionTotals;
};

type NutritionEntrySummary = {
  nutritionValue: NutritionTotals;
  slotKey: string | null;
};

type InputDayTemplateItemSummary = {
  id: number;
  itemType: 'product' | 'dish' | 'meal';
  productId: number | null;
  productName: string;
  dishId: number | null;
  dishName: string | null;
  mealId: number | null;
  mealName: string | null;
  displayName: string;
  qty: number;
  qtyUnit: string | null;
  qtyNormalized: number;
  slotId: number | null;
  slotKey: string | null;
  preferredTime: string;
  status: 'pending' | 'converted';
  convertedItemId: number | null;
  stockAvailability: {
    enoughStock: boolean;
    totalAvailableNormalized: number;
    requestedQtyNormalized: number;
  };
  stockByInventory: Array<{
    inventoryId: number;
    inventoryName: string;
    qtyAvailableNormalized: number;
    enoughStock: boolean;
    productStocks?: {
      productId: number;
      requestedQtyNormalized: number;
      qtyAvailableNormalized: number;
    }[];
  }>;
  nutritionValue: NutritionTotals;
  resolvedProducts: Array<{
    productId: number;
    productName: string;
    qty: number;
    qtyUnit: string | null;
    qtyNormalized: number | null;
    product: unknown;
  }>;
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

type TemplateItemRequirements = Awaited<
  ReturnType<MealPrepService['resolveTemplateItemRequirements']>
>;

type TemplateStockContext = {
  availabilityByProductId: Map<number, ProductStockAvailability>;
  inventories: InventoryDescriptor[];
};

const DAYS_IN_WEEK = 7;
const STOCK_COMPARISON_EPSILON = 1e-6;

@Injectable()
export class TypeOrmPlanningReadModel implements PlanningReadModelPort {
  private readonly slotResolver = new SlotResolver();
  private readonly nutritionAccumulator = new NutritionAccumulator();

  /** Creates the planning read model with its repositories and enrichment services. */
  constructor(
    @InjectRepository(InputDay)
    private readonly inputDayRepo: Repository<InputDay>,

    @InjectRepository(InputDayItem)
    private readonly inputDayItemRepo: Repository<InputDayItem>,

    @InjectRepository(InputDayExternalEntry)
    private readonly externalEntryRepo: Repository<InputDayExternalEntry>,

    @InjectRepository(CycleAssignment)
    private readonly assignmentRepo: Repository<CycleAssignment>,

    @InjectRepository(Template)
    private readonly templateRepo: Repository<Template>,

    @Inject(INVENTORY_STOCK_PORT)
    private readonly inventoryStockPort: InventoryStockPort,

    private readonly mealPrepService: MealPrepService,
  ) {}

  /** Returns the complete planning projection for one validated local date. */
  async getInputDay(dateLocal: string, timezone = 'UTC'): Promise<unknown> {
    const normalizedDateLocal = this.validateDateLocal(dateLocal, 'dateLocal');
    return this.buildInputDayResponse(normalizedDateLocal, timezone);
  }

  /** Returns seven consecutive planning projections from a validated start date. */
  async getInputWeek(
    startDateLocal: string,
    timezone = 'UTC',
  ): Promise<unknown> {
    const normalizedStartDateLocal = this.validateDateLocal(
      startDateLocal,
      'startDateLocal',
    );
    const start = LocalDate.parse(normalizedStartDateLocal);

    const dateLocals = Array.from({ length: DAYS_IN_WEEK }, (_, offset) =>
      start.plusDays(offset).toString(),
    );
    const days = await this.buildInputDayRangeResponses(
      dateLocals,
      timezone,
      true,
    );

    return {
      startDateLocal: normalizedStartDateLocal,
      endDateLocal: start.plusDays(DAYS_IN_WEEK - 1).toString(),
      timezone,
      days,
    };
  }

  /** Returns every planning projection in the month containing a local date. */
  async getInputMonth(dateLocal: string, timezone = 'UTC'): Promise<unknown> {
    const normalizedDateLocal = this.validateDateLocal(dateLocal, 'dateLocal');
    const monthStart = DateTime.fromISO(normalizedDateLocal).startOf('month');
    const monthEnd = monthStart.endOf('month');
    const startDateLocal = monthStart.toFormat('yyyy-LL-dd');
    const endDateLocal = monthEnd.toFormat('yyyy-LL-dd');
    const daysInMonth = monthStart.daysInMonth ?? 0;
    const dateLocals = Array.from({ length: daysInMonth }, (_, offset) =>
      monthStart.plus({ days: offset }).toFormat('yyyy-LL-dd'),
    );

    const days = await this.buildInputDayRangeResponses(
      dateLocals,
      timezone,
      false,
    );

    return {
      startDateLocal,
      endDateLocal,
      timezone,
      days,
    };
  }

  /** Loads the input-day and active assignment needed to resolve one day context. */
  async getDayContext(dateLocal: string): Promise<DayContext> {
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
    const assignment = await this.createAssignmentContextQuery()
      .where('assignment.startDateLocal <= :dateLocal', { dateLocal })
      .andWhere('assignment.endDateLocal >= :dateLocal', { dateLocal })
      .orderBy('assignment.startDateLocal', 'DESC')
      .addOrderBy('assignment.id', 'DESC')
      .getOne();

    return this.buildDayContext(dateLocal, inputDay ?? null, assignment);
  }

  /** Builds ordered day responses after loading all entities for the range in batches. */
  private async buildInputDayRangeResponses(
    dateLocals: string[],
    timezone: string,
    includeTemplateStock: boolean,
  ): Promise<unknown[]> {
    if (!dateLocals.length) {
      return [];
    }

    const fromDateLocal = dateLocals[0];
    const toDateLocal = dateLocals[dateLocals.length - 1];
    const [inputDays, assignments, items, externalEntries] = await Promise.all([
      this.inputDayRepo.find({
        where: { dateLocal: Between(fromDateLocal, toDateLocal) },
        relations: {
          manualTemplate: {
            items: {
              slot: true,
              product: { nutritionValues: true },
            },
          },
        },
      }),
      this.findAssignmentsInRange(fromDateLocal, toDateLocal),
      this.findItemsInRange(fromDateLocal, toDateLocal),
      this.findExternalEntriesInRange(fromDateLocal, toDateLocal),
    ]);

    const inputDayByDate = new Map(
      inputDays.map((inputDay) => [inputDay.dateLocal, inputDay] as const),
    );
    const itemsByDate = this.groupItemsByDate(items);
    const externalEntriesByDate =
      this.groupExternalEntriesByDate(externalEntries);

    return Promise.all(
      dateLocals.map((dateLocal) => {
        const context = this.buildDayContext(
          dateLocal,
          inputDayByDate.get(dateLocal) ?? null,
          this.findAssignmentForDate(assignments, dateLocal),
        );

        return this.composeInputDayResponse(
          dateLocal,
          timezone,
          context,
          itemsByDate.get(dateLocal) ?? [],
          externalEntriesByDate.get(dateLocal) ?? [],
          { includeTemplateStock },
        );
      }),
    );
  }

  /** Resolves active day-set, slots, targets, and template precedence for a date. */
  private buildDayContext(
    dateLocal: string,
    inputDay: InputDay | null,
    assignment: CycleAssignment | null,
  ): DayContext {
    if (!assignment) {
      const manualTemplate = inputDay?.manualTemplate ?? null;
      return {
        inputDay,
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
    const activeDaySetId = CycleAggregate.resolveActiveDaySetId(
      {
        durationDays: assignment.cycle.durationDays ?? null,
        durationCount: assignment.cycle.durationCount,
        durationType: String(assignment.cycle.durationType),
        daySetOrder: assignment.cycle.daySetOrder,
        daySets: assignment.cycle.daySets ?? [],
      },
      dayIndex,
    );
    const activeDaySet =
      activeDaySetId > CycleAggregate.defaultDaySetId
        ? (assignment.cycle.daySets.find(
            (daySet) => daySet.id === activeDaySetId,
          ) ?? null)
        : null;
    const contextSlots = activeDaySet?.slots ?? assignment.cycle.slots ?? [];
    const slots = [...contextSlots]
      .sort(
        (left, right) => left.sortOrder - right.sortOrder || left.id - right.id,
      )
      .map((slot) => buildSlotDescriptor(slot, this.nutritionAccumulator));

    const cycleDefaultTemplate =
      activeDaySet === null ? (assignment.cycle.defaultTemplate ?? null) : null;
    const template =
      inputDay?.manualTemplate ??
      activeDaySet?.template ??
      cycleDefaultTemplate;
    const templateSource = this.resolveTemplateSource(
      inputDay?.manualTemplate,
      activeDaySet?.template,
      cycleDefaultTemplate,
    );

    return {
      inputDay,
      assignment,
      daySet: activeDaySet,
      dayIndex,
      slots,
      cycleTargets: this.resolveCycleTargets(assignment),
      template,
      templateSource,
    };
  }

  /** Loads and composes one day without the range batching used by week and month views. */
  private async buildInputDayResponse(dateLocal: string, timezone: string) {
    const context = await this.getDayContext(dateLocal);

    const [allItems, externalEntries] = await Promise.all([
      this.createInputDayItemQuery()
        .where('inputDay.dateLocal = :dateLocal', { dateLocal })
        .orderBy('item.id', 'ASC')
        .getMany(),
      this.createExternalEntryQuery()
        .where('inputDay.dateLocal = :dateLocal', { dateLocal })
        .orderBy('entry.id', 'ASC')
        .getMany(),
    ]);

    return this.composeInputDayResponse(
      dateLocal,
      timezone,
      context,
      allItems,
      externalEntries,
    );
  }

  /** Creates the shared hydrated assignment query used by point and range reads. */
  private createAssignmentContextQuery(): SelectQueryBuilder<CycleAssignment> {
    return this.assignmentRepo
      .createQueryBuilder('assignment')
      .leftJoinAndSelect('assignment.cycle', 'cycle')
      .leftJoinAndSelect('cycle.nutritionValues', 'cycleNutritionValues')
      .leftJoinAndSelect('cycle.slots', 'cycleDefaultSlot')
      .leftJoinAndSelect(
        'cycleDefaultSlot.nutritionValues',
        'cycleDefaultSlotNutritionValues',
      )
      .leftJoinAndSelect('cycle.defaultTemplate', 'cycleDefaultTemplate')
      .leftJoinAndSelect('cycle.daySets', 'daySet')
      .leftJoinAndSelect('daySet.nutritionValues', 'daySetNutritionValues')
      .leftJoinAndSelect('daySet.slots', 'slot')
      .leftJoinAndSelect('slot.nutritionValues', 'slotNutritionValues')
      .leftJoinAndSelect('daySet.template', 'daySetTemplate');
  }

  /** Creates the shared hydrated item query used by point and range reads. */
  private createInputDayItemQuery(): SelectQueryBuilder<InputDayItem> {
    return this.inputDayItemRepo
      .createQueryBuilder('item')
      .leftJoinAndSelect('item.inputDay', 'inputDay')
      .leftJoinAndSelect('item.slot', 'slot')
      .leftJoinAndSelect('item.product', 'product')
      .leftJoinAndSelect('product.nutritionValues', 'nutritionValues')
      .leftJoinAndSelect('item.inventory', 'inventory')
      .leftJoinAndSelect('item.templateItem', 'templateItem');
  }

  /** Creates the shared hydrated external-entry query used by point and range reads. */
  private createExternalEntryQuery(): SelectQueryBuilder<InputDayExternalEntry> {
    return this.externalEntryRepo
      .createQueryBuilder('entry')
      .leftJoinAndSelect('entry.inputDay', 'inputDay')
      .leftJoinAndSelect('entry.slot', 'slot');
  }

  /** Loads every assignment overlapping an inclusive local-date range. */
  private async findAssignmentsInRange(
    fromDateLocal: string,
    toDateLocal: string,
  ): Promise<CycleAssignment[]> {
    return this.createAssignmentContextQuery()
      .where('assignment.startDateLocal <= :toDateLocal', { toDateLocal })
      .andWhere('assignment.endDateLocal >= :fromDateLocal', {
        fromDateLocal,
      })
      .orderBy('assignment.startDateLocal', 'DESC')
      .addOrderBy('assignment.id', 'DESC')
      .getMany();
  }

  /** Selects the highest-priority overlapping assignment for one date. */
  private findAssignmentForDate(
    assignments: CycleAssignment[],
    dateLocal: string,
  ): CycleAssignment | null {
    return (
      assignments.find(
        (assignment) =>
          assignment.startDateLocal <= dateLocal &&
          assignment.endDateLocal >= dateLocal,
      ) ?? null
    );
  }

  /** Loads hydrated input items in an inclusive local-date range. */
  private async findItemsInRange(
    fromDateLocal: string,
    toDateLocal: string,
  ): Promise<InputDayItem[]> {
    return this.createInputDayItemQuery()
      .where('inputDay.dateLocal >= :fromDateLocal', { fromDateLocal })
      .andWhere('inputDay.dateLocal <= :toDateLocal', { toDateLocal })
      .orderBy('inputDay.dateLocal', 'ASC')
      .addOrderBy('item.id', 'ASC')
      .getMany();
  }

  /** Groups hydrated input items by their owning local date. */
  private groupItemsByDate(items: InputDayItem[]): Map<string, InputDayItem[]> {
    const itemsByDate = new Map<string, InputDayItem[]>();

    items.forEach((item) => {
      const dateLocal = item.inputDay?.dateLocal;
      if (!dateLocal) {
        return;
      }

      const dateItems = itemsByDate.get(dateLocal) ?? [];
      dateItems.push(item);
      itemsByDate.set(dateLocal, dateItems);
    });

    return itemsByDate;
  }

  /** Loads external entries in an inclusive local-date range. */
  private async findExternalEntriesInRange(
    fromDateLocal: string,
    toDateLocal: string,
  ): Promise<InputDayExternalEntry[]> {
    return this.createExternalEntryQuery()
      .where('inputDay.dateLocal >= :fromDateLocal', { fromDateLocal })
      .andWhere('inputDay.dateLocal <= :toDateLocal', { toDateLocal })
      .orderBy('inputDay.dateLocal', 'ASC')
      .addOrderBy('entry.id', 'ASC')
      .getMany();
  }

  /** Groups external entries by their owning local date. */
  private groupExternalEntriesByDate(
    entries: InputDayExternalEntry[],
  ): Map<string, InputDayExternalEntry[]> {
    const entriesByDate = new Map<string, InputDayExternalEntry[]>();

    entries.forEach((entry) => {
      const dateLocal = entry.inputDay?.dateLocal;
      if (!dateLocal) {
        return;
      }

      const dateEntries = entriesByDate.get(dateLocal) ?? [];
      dateEntries.push(entry);
      entriesByDate.set(dateLocal, dateEntries);
    });

    return entriesByDate;
  }

  /** Composes the stable day response from its context and hydrated entries. */
  private async composeInputDayResponse(
    dateLocal: string,
    timezone: string,
    context: DayContext,
    allItems: InputDayItem[],
    externalEntries: InputDayExternalEntry[] = [],
    options: { includeTemplateStock?: boolean } = {},
  ) {
    const orderedSlots = [...context.slots].sort(
      (left, right) =>
        left.sortOrder - right.sortOrder ||
        left.title.localeCompare(right.title),
    );
    const slotMap = new Map<
      string,
      { descriptor: SlotDescriptor; items: NutritionEntrySummary[] }
    >();
    orderedSlots.forEach((slot) => {
      slotMap.set(slot.slotKey, {
        descriptor: slot,
        items: [],
      });
    });

    const flattenedItems: InputDayItemSummary[] = [];
    allItems.forEach((item) => {
      const qtyNormalized = this.resolveStoredQtyNormalized(item);
      const occurredAt = resolveOccurrenceDate(item);
      const resolvedSlotKey = resolveStoredSlotKey(item);
      const summary: InputDayItemSummary = {
        id: item.id,
        productId: item.product.id,
        productName: item.product.name,
        inventoryId: item.inventoryId ?? item.inventory?.id ?? null,
        inventoryAllocations: item.inventoryAllocations ?? undefined,
        slotId: item.slot?.id ?? null,
        slotKey: resolvedSlotKey,
        qty: item.qty,
        qtyUnit: item.qtyUnit ?? null,
        qtyNormalized,
        insertedAt: this.resolveDateToIsoString(item.insertedAt),
        occurredAt: occurredAt.toISOString(),
        templateItemId: item.templateItemId ?? item.templateItem?.id ?? null,
        nutritionValue: this.nutritionAccumulator.computeItemNutritionValue(
          item.product.nutritionValues,
          qtyNormalized,
        ),
      };

      flattenedItems.push(summary);

      const matchingSlot =
        (resolvedSlotKey
          ? (slotMap.get(resolvedSlotKey)?.descriptor ?? null)
          : null) ??
        this.slotResolver.resolveForDateTime(
          occurredAt,
          orderedSlots,
          timezone,
        );
      if (matchingSlot) {
        slotMap.get(matchingSlot.slotKey)?.items.push(summary);
      }
    });

    const flattenedExternalEntries = externalEntries.map((entry) =>
      this.buildExternalEntrySummary(entry),
    );
    flattenedExternalEntries.forEach((entry) => {
      const matchingSlot =
        (entry.slotKey
          ? (slotMap.get(entry.slotKey)?.descriptor ?? null)
          : null) ??
        this.slotResolver.resolveForDateTime(
          new Date(entry.occurredAt),
          orderedSlots,
          timezone,
        );
      if (matchingSlot) {
        slotMap.get(matchingSlot.slotKey)?.items.push(entry);
      }
    });

    const templateItems = await this.buildInputDayTemplateItems(
      context.template,
      allItems,
      { includeStock: options?.includeTemplateStock ?? true },
    );
    const pendingTemplateItems = templateItems.filter(
      (item) => item.status === 'pending',
    );
    const pendingTemplateItemsBySlot = new Map<
      string,
      InputDayTemplateItemSummary[]
    >();
    pendingTemplateItems.forEach((item) => {
      if (!item.slotKey) {
        return;
      }

      const slotItems = pendingTemplateItemsBySlot.get(item.slotKey) ?? [];
      slotItems.push(item);
      pendingTemplateItemsBySlot.set(item.slotKey, slotItems);
    });
    const daySetTargets = context.daySet
      ? this.nutritionAccumulator.asNullableNutritionTotals(
          this.nutritionAccumulator.extractNutritionTotals(
            context.daySet.nutritionValues,
          ),
        )
      : null;
    const dayTargets = this.resolveDayTargets(context, daySetTargets);
    const dayTargetKeys = dayTargets ? Object.keys(dayTargets) : [];
    const dayTargetSource = this.resolveDayTargetSource(context);

    const totalsBySlot = Array.from(slotMap.values()).map((entry) => {
      const slotTargets = entry.descriptor.nutritionValue;
      const slotAggregation = this.nutritionAccumulator.aggregateNutrition(
        entry.items,
        slotTargets ? Object.keys(slotTargets) : [],
      );

      return {
        slot: entry.descriptor,
        ...slotAggregation.totals,
        targets: slotTargets,
        deltaToTargets: this.nutritionAccumulator.computeDeltaToTargets(
          slotAggregation.totals,
          slotTargets,
        ),
        incompleteNutritionKeys: slotAggregation.incompleteNutritionKeys,
      };
    });

    const enteredItems = [...flattenedItems, ...flattenedExternalEntries];
    const dayAggregation = this.nutritionAccumulator.aggregateNutrition(
      enteredItems,
      dayTargetKeys,
    );
    const projectedItems = [...enteredItems, ...pendingTemplateItems];
    const projectedTotalsBySlot = Array.from(slotMap.values()).map((entry) => {
      const slotTargets = entry.descriptor.nutritionValue;
      const slotItems = [
        ...entry.items,
        ...(pendingTemplateItemsBySlot.get(entry.descriptor.slotKey) ?? []),
      ];
      const slotAggregation = this.nutritionAccumulator.aggregateNutrition(
        slotItems,
        slotTargets ? Object.keys(slotTargets) : [],
      );

      return {
        slot: entry.descriptor,
        ...slotAggregation.totals,
        targets: slotTargets,
        deltaToTargets: this.nutritionAccumulator.computeDeltaToTargets(
          slotAggregation.totals,
          slotTargets,
        ),
        incompleteNutritionKeys: slotAggregation.incompleteNutritionKeys,
      };
    });
    const projectedAggregation = this.nutritionAccumulator.aggregateNutrition(
      projectedItems,
      dayTargetKeys,
    );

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
      externalEntries: flattenedExternalEntries,
      totalsMacros: {
        bySlot: totalsBySlot,
        dayTotal: dayAggregation.totals,
        targets: dayTargets,
        deltaToTargets: this.nutritionAccumulator.computeDeltaToTargets(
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
            deltaToTargets: this.nutritionAccumulator.computeDeltaToTargets(
              projectedAggregation.totals,
              dayTargets,
            ),
            incompleteNutritionKeys:
              projectedAggregation.incompleteNutritionKeys,
            targetSource: dayTargetSource,
          }
        : null,
    };
  }

  /** Converts one external entry to the stable planning response shape. */
  private buildExternalEntrySummary(
    entry: InputDayExternalEntry,
  ): InputDayExternalEntrySummary {
    const dateLocal = entry.inputDay?.dateLocal ?? '';
    return {
      id: entry.id,
      dateLocal,
      name: entry.name,
      paymentStatus: entry.paymentStatus,
      priceAmount: entry.priceAmount,
      insertedAt: this.resolveDateToIsoString(entry.insertedAt),
      occurredAt: this.resolveDateToIsoString(entry.occurredAt),
      slotId: entry.slot?.id ?? entry.slotId ?? null,
      slotKey: resolveStoredSlotKey(entry),
      restaurantName: entry.restaurantName,
      note: entry.note,
      nutritionValue: {
        energyKcal: this.roundNumber(entry.energyKcal),
        proteins: this.roundNumber(entry.proteins),
        carbs: this.roundNumber(entry.carbs),
        lipids: this.roundNumber(entry.lipids),
      },
    };
  }

  /** Resolves template precedence without changing the exposed source labels. */
  private resolveTemplateSource(
    manualTemplate: Template | null | undefined,
    daySetTemplate: Template | null | undefined,
    cycleDefaultTemplate: Template | null | undefined,
  ): TemplateAssociationSource {
    if (manualTemplate) {
      return 'manual';
    }
    if (daySetTemplate) {
      return 'daySet';
    }
    if (cycleDefaultTemplate) {
      return 'cycle';
    }
    return 'none';
  }

  /** Builds template-item projections while sharing one batched stock snapshot. */
  private async buildInputDayTemplateItems(
    template: Template | null,
    items: InputDayItem[],
    options?: { includeStock: boolean },
  ): Promise<InputDayTemplateItemSummary[]> {
    if (!template) {
      return [];
    }

    const hydratedTemplate = await this.loadTemplateItems(template);
    const templateItems = hydratedTemplate.items ?? [];
    const includeStock = options?.includeStock ?? true;
    const convertedItemByTemplateItemId = new Map<number, InputDayItem>();
    items.forEach((item) => {
      const templateItemId =
        item.templateItemId ?? item.templateItem?.id ?? null;
      if (
        templateItemId === null ||
        convertedItemByTemplateItemId.has(templateItemId)
      ) {
        return;
      }

      convertedItemByTemplateItemId.set(templateItemId, item);
    });

    const requirementsByTemplateItem = await Promise.all(
      templateItems.map((templateItem) =>
        this.mealPrepService.resolveTemplateItemRequirements(templateItem),
      ),
    );
    const stockContext =
      includeStock && requirementsByTemplateItem.length
        ? await this.loadTemplateStockContext(requirementsByTemplateItem)
        : null;

    return templateItems.map((templateItem, index) => {
      const requirements = requirementsByTemplateItem[index];
      const requestedQtyNormalized = Array.from(requirements.values()).reduce(
        (sum, requirement) => sum + requirement.qtyNormalized,
        0,
      );
      const stock = stockContext
        ? this.computeAggregateTemplateStockSummary(requirements, stockContext)
        : {
            stockAvailability: {
              enoughStock: requirements.size === 0,
              totalAvailableNormalized: 0,
              requestedQtyNormalized,
            },
            stockByInventory: [],
          };
      const convertedItem =
        convertedItemByTemplateItemId.get(templateItem.id) ?? null;
      const displayName =
        templateItem.product?.name ??
        templateItem.dish?.name ??
        templateItem.meal?.name ??
        'Element sans nom';

      return {
        id: templateItem.id,
        itemType: templateItem.itemType ?? 'product',
        productId: templateItem.product?.id ?? null,
        productName: displayName,
        dishId: templateItem.dish?.id ?? null,
        dishName: templateItem.dish?.name ?? null,
        mealId: templateItem.meal?.id ?? null,
        mealName: templateItem.meal?.name ?? null,
        displayName,
        qty: templateItem.qty,
        qtyUnit: templateItem.qtyUnit ?? null,
        qtyNormalized: this.resolveStoredTemplateQtyNormalized(templateItem),
        slotId: templateItem.slot?.id ?? null,
        slotKey: resolveStoredSlotKey(templateItem),
        preferredTime: templateItem.preferredTime || '06:00:00',
        status: convertedItem ? 'converted' : 'pending',
        convertedItemId: convertedItem?.id ?? null,
        stockAvailability: stock.stockAvailability,
        stockByInventory: stock.stockByInventory,
        nutritionValue:
          this.computeResolvedRequirementsNutritionValue(requirements),
        resolvedProducts:
          this.mealPrepService.buildResolvedProductPayload(requirements),
      };
    });
  }

  /** Loads one availability snapshot for every product used by template items. */
  private async loadTemplateStockContext(
    requirementsByTemplateItem: TemplateItemRequirements[],
  ): Promise<TemplateStockContext> {
    const productIds = new Set<number>();
    requirementsByTemplateItem.forEach((requirements) => {
      requirements.forEach((_requirement, productId) => {
        productIds.add(productId);
      });
    });

    const availability = productIds.size
      ? await this.inventoryStockPort.getAvailability(Array.from(productIds))
      : [];
    const availabilityByProductId = new Map(
      availability.map((stock) => [stock.productId, stock] as const),
    );
    const inventoryById = new Map<number, InventoryDescriptor>();
    availability.forEach((stock) => {
      stock.stockByInventory.forEach((entry) => {
        if (!inventoryById.has(entry.inventoryId)) {
          inventoryById.set(entry.inventoryId, {
            inventoryId: entry.inventoryId,
            inventoryName: entry.inventoryName,
          });
        }
      });
    });
    const inventories = productIds.size
      ? Array.from(inventoryById.values())
      : await this.inventoryStockPort.listInventories();

    return { availabilityByProductId, inventories };
  }

  /** Aggregates multi-product stock into the existing template-item stock shape. */
  private computeAggregateTemplateStockSummary(
    requirements: TemplateItemRequirements,
    context: TemplateStockContext,
  ): Pick<
    InputDayTemplateItemSummary,
    'stockAvailability' | 'stockByInventory'
  > {
    let enoughStock = true;
    let requestedQtyNormalized = 0;
    let totalAvailableNormalized = 0;
    const inventoryTotals = new Map<number, number>();
    const inventoryHasEnoughStock = new Map<number, boolean>();
    context.inventories.forEach((inventory) => {
      inventoryTotals.set(inventory.inventoryId, 0);
      inventoryHasEnoughStock.set(inventory.inventoryId, true);
    });

    requirements.forEach((requirement, productId) => {
      const stock = context.availabilityByProductId.get(productId);
      const totalAvailable = stock?.totalAvailableNormalized ?? 0;
      const stockByInventory = new Map(
        (stock?.stockByInventory ?? []).map(
          (entry) => [entry.inventoryId, entry.qtyAvailableNormalized] as const,
        ),
      );

      requestedQtyNormalized += requirement.qtyNormalized;
      totalAvailableNormalized += totalAvailable;
      enoughStock =
        enoughStock &&
        totalAvailable + STOCK_COMPARISON_EPSILON >= requirement.qtyNormalized;

      context.inventories.forEach((inventory) => {
        const available = stockByInventory.get(inventory.inventoryId) ?? 0;
        inventoryTotals.set(
          inventory.inventoryId,
          (inventoryTotals.get(inventory.inventoryId) ?? 0) + available,
        );
        inventoryHasEnoughStock.set(
          inventory.inventoryId,
          (inventoryHasEnoughStock.get(inventory.inventoryId) ?? true) &&
            available + STOCK_COMPARISON_EPSILON >= requirement.qtyNormalized,
        );
      });
    });

    return {
      stockAvailability: {
        enoughStock,
        totalAvailableNormalized: this.roundNumber(totalAvailableNormalized),
        requestedQtyNormalized: this.roundNumber(requestedQtyNormalized),
      },
      stockByInventory: context.inventories.map((inventory) => ({
        ...inventory,
        productStocks: Array.from(requirements.entries()).map(
          ([productId, requirement]) => ({
            productId,
            requestedQtyNormalized: this.roundNumber(requirement.qtyNormalized),
            qtyAvailableNormalized: this.roundNumber(
              context.availabilityByProductId
                .get(productId)
                ?.stockByInventory.find(
                  (stock) => stock.inventoryId === inventory.inventoryId,
                )?.qtyAvailableNormalized ?? 0,
            ),
          }),
        ),
        qtyAvailableNormalized: this.roundNumber(
          inventoryTotals.get(inventory.inventoryId) ?? 0,
        ),
        enoughStock: inventoryHasEnoughStock.get(inventory.inventoryId) ?? true,
      })),
    };
  }

  /** Returns a template unchanged when all nested nutrition relations are loaded. */
  private async loadTemplateItems(template: Template): Promise<Template> {
    if (this.hasHydratedTemplateItems(template)) {
      return template;
    }

    return (
      (await this.templateRepo.findOne({
        where: { id: template.id },
        relations: {
          items: {
            slot: true,
            product: {
              nutritionValues: true,
            },
            dish: {
              items: {
                product: {
                  nutritionValues: true,
                },
              },
            },
            meal: {
              items: {
                product: {
                  nutritionValues: true,
                },
                dish: {
                  items: {
                    product: {
                      nutritionValues: true,
                    },
                  },
                },
              },
            },
          },
        },
      })) ?? template
    );
  }

  /** Checks whether every template branch needed for nutrition is hydrated. */
  private hasHydratedTemplateItems(template: Template): boolean {
    if (!Array.isArray(template.items)) {
      return false;
    }

    return template.items.every((item) => {
      if (item.itemType === 'dish') {
        return this.hasHydratedDish(item.dish);
      }
      if (item.itemType === 'meal') {
        return this.hasHydratedMeal(item.meal);
      }
      return Array.isArray(item.product?.nutritionValues);
    });
  }

  /** Checks whether a prepared dish contains hydrated product nutrition. */
  private hasHydratedDish(dish: TemplateItem['dish']): boolean {
    return (
      Array.isArray(dish?.items) &&
      dish.items.every((item) => Array.isArray(item.product?.nutritionValues))
    );
  }

  /** Checks whether a prepared meal and any nested dishes are hydrated. */
  private hasHydratedMeal(meal: TemplateItem['meal']): boolean {
    return (
      Array.isArray(meal?.items) &&
      meal.items.every((item) =>
        item.itemType === 'dish'
          ? this.hasHydratedDish(item.dish)
          : Array.isArray(item.product?.nutritionValues),
      )
    );
  }

  /** Computes nutrition totals from a template item's resolved products. */
  private computeResolvedRequirementsNutritionValue(
    requirements: Map<
      number,
      { product: { nutritionValues?: unknown[] }; qtyNormalized: number }
    >,
  ): NutritionTotals {
    const totals: NutritionTotals = {};
    requirements.forEach(({ product, qtyNormalized }) => {
      const nutritionValue =
        this.nutritionAccumulator.computeItemNutritionValue(
          (product.nutritionValues ?? []) as never[],
          qtyNormalized,
        );
      Object.entries(nutritionValue).forEach(([key, value]) => {
        totals[key] = (totals[key] ?? 0) + value;
      });
    });

    return Object.fromEntries(
      Object.entries(totals).map(([key, value]) => [
        key,
        this.roundNumber(value),
      ]),
    );
  }

  /** Extracts nullable cycle-level nutrition targets from an assignment. */
  private resolveCycleTargets(
    assignment: CycleAssignment | null,
  ): NutritionTotals | null {
    if (!assignment) {
      return null;
    }

    return this.nutritionAccumulator.asNullableNutritionTotals(
      this.nutritionAccumulator.extractNutritionTotals(
        assignment.cycle.nutritionValues,
      ),
    );
  }

  /** Selects day-set targets when active, otherwise cycle targets. */
  private resolveDayTargets(
    context: Pick<DayContext, 'daySet' | 'cycleTargets'>,
    daySetTargets: NutritionTotals | null,
  ): NutritionTotals | null {
    if (context.daySet) {
      return daySetTargets;
    }

    return context.cycleTargets;
  }

  /** Reports which planning level supplied the active daily targets. */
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

  /** Uses a stored normalized quantity or derives it from product metadata. */
  private resolveStoredQtyNormalized(item: InputDayItem): number {
    if (item.qtyNormalized != null) {
      return item.qtyNormalized;
    }

    return QuantityNormalizer.computeQtyNormalized(
      {
        id: item.product.id,
        quantityNormalized: item.product.quantityNormalized ?? null,
        portionCount: item.product.portionCount ?? null,
        portionUnit: item.product.portionUnit ?? null,
        portionQuantityNormalized:
          item.product.portionQuantityNormalized ?? null,
      },
      item.qty,
      item.qtyUnit ??
        QuantityNormalizer.defaultInputUnit(item.product.quantityUnit ?? null),
    );
  }

  /** Uses a stored template quantity or derives it for product-backed items. */
  private resolveStoredTemplateQtyNormalized(item: TemplateItem): number {
    if (item.qtyNormalized != null) {
      return item.qtyNormalized;
    }

    if (!item.product) {
      return item.qty;
    }

    return QuantityNormalizer.computeQtyNormalized(
      {
        id: item.product.id,
        quantityNormalized: item.product.quantityNormalized ?? null,
        portionCount: item.product.portionCount ?? null,
        portionUnit: item.product.portionUnit ?? null,
        portionQuantityNormalized:
          item.product.portionQuantityNormalized ?? null,
      },
      item.qty,
      item.qtyUnit ??
        QuantityNormalizer.defaultInputUnit(item.product.quantityUnit ?? null),
    );
  }

  /** Serializes dates while tolerating already-serialized persistence values. */
  private resolveDateToIsoString(value: Date): string {
    return value instanceof Date ? value.toISOString() : String(value);
  }

  /** Computes a zero-based day offset from an assignment start date. */
  private computeDayIndex(startDateLocal: string, dateLocal: string): number {
    const start = LocalDate.parse(startDateLocal);
    const target = LocalDate.parse(dateLocal);
    return target.diffInDays(start);
  }

  /** Validates and canonicalizes a local date or raises the public API error. */
  private validateDateLocal(value: string, field: string): string {
    try {
      return LocalDate.parse(value).toString();
    } catch {
      throw new BadRequestException(
        `${field} must be a local date in YYYY-MM-DD format`,
      );
    }
  }

  /** Rounds response numbers to two decimal places. */
  private roundNumber(value: number): number {
    return Math.round(value * 100) / 100;
  }
}

export const planningReadModelProvider = {
  provide: PLANNING_READ_MODEL_PORT,
  useExisting: TypeOrmPlanningReadModel,
};
