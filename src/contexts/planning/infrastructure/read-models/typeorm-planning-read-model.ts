import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, Repository } from 'typeorm';
import { DateTime } from 'luxon';
import { InputDayExternalEntry } from 'src/input-day/entities/input-day-external-entry.entity';
import { InputDay } from 'src/input-day/entities/input-day.entity';
import { InputDayItem } from 'src/input-day/entities/input-day-item.entity';
import { CycleAssignment } from 'src/cycle-assignment/entities/cycle-assignment.entity';
import { Template } from 'src/template/entities/template.entity';
import { TemplateItem } from 'src/template/entities/template-item.entity';
import { DaySet } from 'src/day-set/entities/day-set.entity';
import { Slot } from 'src/slot/entities/slot.entity';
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
import { SlotResolver } from '../../domain/services/slot-resolver';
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

const DAYS_IN_WEEK = 7;

@Injectable()
export class TypeOrmPlanningReadModel implements PlanningReadModelPort {
  private readonly slotResolver = new SlotResolver();
  private readonly nutritionAccumulator = new NutritionAccumulator();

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

  async getInputDay(dateLocal: string, timezone = 'UTC'): Promise<unknown> {
    const normalizedDateLocal = this.validateDateLocal(dateLocal, 'dateLocal');
    return this.buildInputDayResponse(normalizedDateLocal, timezone);
  }

  async getInputWeek(
    startDateLocal: string,
    timezone = 'UTC',
  ): Promise<unknown> {
    const normalizedStartDateLocal = this.validateDateLocal(
      startDateLocal,
      'startDateLocal',
    );
    const start = LocalDate.parse(normalizedStartDateLocal);

    const days = await Promise.all(
      Array.from({ length: DAYS_IN_WEEK }, (_, offset) =>
        this.buildInputDayResponse(start.plusDays(offset).toString(), timezone),
      ),
    );

    return {
      startDateLocal: normalizedStartDateLocal,
      endDateLocal: start.plusDays(DAYS_IN_WEEK - 1).toString(),
      timezone,
      days,
    };
  }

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

    const [inputDays, assignments, monthItems, monthExternalEntries] =
      await Promise.all([
        this.inputDayRepo.find({
          where: {
            dateLocal: Between(startDateLocal, endDateLocal),
          },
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
        }),
        this.findAssignmentsInRange(startDateLocal, endDateLocal),
        this.findItemsInRange(startDateLocal, endDateLocal),
        this.findExternalEntriesInRange(startDateLocal, endDateLocal),
      ]);

    const inputDayByDate = new Map(
      inputDays.map((inputDay) => [inputDay.dateLocal, inputDay] as const),
    );
    const itemsByDate = this.groupItemsByDate(monthItems);
    const externalEntriesByDate =
      this.groupExternalEntriesByDate(monthExternalEntries);

    const days = await Promise.all(
      dateLocals.map((dayLocal) => {
        const assignment = this.findAssignmentForDate(assignments, dayLocal);
        const context = this.buildDayContext(
          dayLocal,
          inputDayByDate.get(dayLocal) ?? null,
          assignment,
        );

        return this.composeInputDayResponse(
          dayLocal,
          timezone,
          context,
          itemsByDate.get(dayLocal) ?? [],
          externalEntriesByDate.get(dayLocal) ?? [],
          { includeTemplateStock: false },
        );
      }),
    );

    return {
      startDateLocal,
      endDateLocal,
      timezone,
      days,
    };
  }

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
    const assignment = await this.assignmentRepo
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
      .leftJoinAndSelect('daySet.template', 'daySetTemplate')
      .where('assignment.startDateLocal <= :dateLocal', { dateLocal })
      .andWhere('assignment.endDateLocal >= :dateLocal', { dateLocal })
      .orderBy('assignment.startDateLocal', 'DESC')
      .addOrderBy('assignment.id', 'DESC')
      .getOne();

    return this.buildDayContext(dateLocal, inputDay ?? null, assignment);
  }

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
      .map((slot) => this.buildSlotDescriptor(slot));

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

  private async buildInputDayResponse(dateLocal: string, timezone: string) {
    const context = await this.getDayContext(dateLocal);

    const [allItems, externalEntries] = await Promise.all([
      this.inputDayItemRepo
        .createQueryBuilder('item')
        .leftJoinAndSelect('item.inputDay', 'inputDay')
        .leftJoinAndSelect('item.slot', 'slot')
        .leftJoinAndSelect('item.product', 'product')
        .leftJoinAndSelect('product.nutritionValues', 'nutritionValues')
        .leftJoinAndSelect('item.inventory', 'inventory')
        .leftJoinAndSelect('item.templateItem', 'templateItem')
        .where('inputDay.dateLocal = :dateLocal', { dateLocal })
        .orderBy('item.id', 'ASC')
        .getMany(),
      this.externalEntryRepo
        .createQueryBuilder('entry')
        .leftJoinAndSelect('entry.inputDay', 'inputDay')
        .leftJoinAndSelect('entry.slot', 'slot')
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

  private async findAssignmentsInRange(
    fromDateLocal: string,
    toDateLocal: string,
  ): Promise<CycleAssignment[]> {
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
      .leftJoinAndSelect('daySet.template', 'daySetTemplate')
      .where('assignment.startDateLocal <= :toDateLocal', { toDateLocal })
      .andWhere('assignment.endDateLocal >= :fromDateLocal', {
        fromDateLocal,
      })
      .orderBy('assignment.startDateLocal', 'DESC')
      .addOrderBy('assignment.id', 'DESC')
      .getMany();
  }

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

  private async findItemsInRange(
    fromDateLocal: string,
    toDateLocal: string,
  ): Promise<InputDayItem[]> {
    return this.inputDayItemRepo
      .createQueryBuilder('item')
      .leftJoinAndSelect('item.inputDay', 'inputDay')
      .leftJoinAndSelect('item.slot', 'slot')
      .leftJoinAndSelect('item.product', 'product')
      .leftJoinAndSelect('product.nutritionValues', 'nutritionValues')
      .leftJoinAndSelect('item.inventory', 'inventory')
      .leftJoinAndSelect('item.templateItem', 'templateItem')
      .where('inputDay.dateLocal >= :fromDateLocal', { fromDateLocal })
      .andWhere('inputDay.dateLocal <= :toDateLocal', { toDateLocal })
      .orderBy('inputDay.dateLocal', 'ASC')
      .addOrderBy('item.id', 'ASC')
      .getMany();
  }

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

  private async findExternalEntriesInRange(
    fromDateLocal: string,
    toDateLocal: string,
  ): Promise<InputDayExternalEntry[]> {
    return this.externalEntryRepo
      .createQueryBuilder('entry')
      .leftJoinAndSelect('entry.inputDay', 'inputDay')
      .leftJoinAndSelect('entry.slot', 'slot')
      .where('inputDay.dateLocal >= :fromDateLocal', { fromDateLocal })
      .andWhere('inputDay.dateLocal <= :toDateLocal', { toDateLocal })
      .orderBy('inputDay.dateLocal', 'ASC')
      .addOrderBy('entry.id', 'ASC')
      .getMany();
  }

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
      const occurredAt = this.resolveOccurredAt(item);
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
        ...pendingTemplateItems.filter(
          (templateItem) => templateItem.slotKey === entry.descriptor.slotKey,
        ),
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
      slotKey: this.resolveStoredExternalSlotKey(entry),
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

    return Promise.all(
      templateItems.map(async (templateItem) => {
        const qtyNormalized =
          this.resolveStoredTemplateQtyNormalized(templateItem);
        const requirements =
          await this.mealPrepService.resolveTemplateItemRequirements(
            templateItem,
          );
        const requestedQtyNormalized = Array.from(requirements.values()).reduce(
          (sum, requirement) => sum + requirement.qtyNormalized,
          0,
        );
        const resolvedProducts =
          this.mealPrepService.buildResolvedProductPayload(requirements);
        const stock = includeStock
          ? await this.mealPrepService.buildAggregateAvailability(requirements)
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

        return {
          id: templateItem.id,
          itemType: templateItem.itemType ?? 'product',
          productId: templateItem.product?.id ?? null,
          productName:
            templateItem.product?.name ??
            templateItem.dish?.name ??
            templateItem.meal?.name ??
            'Element sans nom',
          dishId: templateItem.dish?.id ?? null,
          dishName: templateItem.dish?.name ?? null,
          mealId: templateItem.meal?.id ?? null,
          mealName: templateItem.meal?.name ?? null,
          displayName:
            templateItem.product?.name ??
            templateItem.dish?.name ??
            templateItem.meal?.name ??
            'Element sans nom',
          qty: templateItem.qty,
          qtyUnit: templateItem.qtyUnit ?? null,
          qtyNormalized,
          slotId: templateItem.slot?.id ?? null,
          slotKey: this.resolveStoredTemplateSlotKey(templateItem),
          preferredTime: templateItem.preferredTime || '06:00:00',
          status: convertedItem ? 'converted' : 'pending',
          convertedItemId: convertedItem?.id ?? null,
          stockAvailability: stock.stockAvailability,
          stockByInventory: stock.stockByInventory,
          nutritionValue:
            this.computeResolvedRequirementsNutritionValue(requirements),
          resolvedProducts,
        };
      }),
    );
  }

  private async loadTemplateItems(template: Template): Promise<Template> {
    const hasLoadedItems = (template.items ?? []).every(
      (item) => item.product?.nutritionValues,
    );
    if (hasLoadedItems && Array.isArray(template.items)) {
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

  private buildEmptyAvailability(
    productId: number,
    inventories: InventoryDescriptor[],
  ): ProductStockAvailability {
    return {
      productId,
      totalAvailableNormalized: 0,
      stockByInventory: inventories.map((inventory) => ({
        inventoryId: inventory.inventoryId,
        inventoryName: inventory.inventoryName,
        qtyAvailableNormalized: 0,
      })),
    };
  }

  private buildTemplateStockSummary(
    qtyNormalized: number,
    stock: ProductStockAvailability,
  ): Pick<
    InputDayTemplateItemSummary,
    'stockAvailability' | 'stockByInventory'
  > {
    return {
      stockAvailability: {
        enoughStock: stock.totalAvailableNormalized >= qtyNormalized,
        totalAvailableNormalized: this.roundNumber(
          stock.totalAvailableNormalized,
        ),
        requestedQtyNormalized: this.roundNumber(qtyNormalized),
      },
      stockByInventory: stock.stockByInventory.map((entry) => ({
        ...entry,
        enoughStock: entry.qtyAvailableNormalized >= qtyNormalized,
      })),
    };
  }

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

  private buildSlotDescriptor(slot: Slot): SlotDescriptor {
    return {
      slotId: slot.id,
      slotKey: slot.key,
      title: slot.title,
      sortOrder: slot.sortOrder,
      startTime: slot.startTime ?? null,
      endTime: slot.endTime ?? null,
      nutritionValue: this.nutritionAccumulator.asNullableNutritionTotals(
        this.nutritionAccumulator.extractNutritionTotals(slot.nutritionValues),
      ),
    };
  }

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

  private resolveStoredExternalSlotKey(
    entry: Pick<InputDayExternalEntry, 'slot' | 'slotKey'>,
  ): string | null {
    const resolved = entry.slot?.key ?? entry.slotKey ?? null;
    return resolved?.trim().length ? resolved.trim() : null;
  }

  private resolveDateToIsoString(value: Date): string {
    return value instanceof Date ? value.toISOString() : String(value);
  }

  private computeDayIndex(startDateLocal: string, dateLocal: string): number {
    const start = LocalDate.parse(startDateLocal);
    const target = LocalDate.parse(dateLocal);
    return target.diffInDays(start);
  }

  private validateDateLocal(value: string, field: string): string {
    try {
      return LocalDate.parse(value).toString();
    } catch {
      throw new BadRequestException(
        `${field} must be a local date in YYYY-MM-DD format`,
      );
    }
  }

  private roundNumber(value: number): number {
    return Math.round(value * 100) / 100;
  }
}

export const planningReadModelProvider = {
  provide: PLANNING_READ_MODEL_PORT,
  useExisting: TypeOrmPlanningReadModel,
};
