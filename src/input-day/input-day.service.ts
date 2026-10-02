import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { InputDayExternalEntry } from './entities/input-day-external-entry.entity';
import { InputDayItem } from './entities/input-day-item.entity';
import { InputDay } from './entities/input-day.entity';
import { Product } from 'src/product/entities/product.entity';
import { Slot } from 'src/slot/entities/slot.entity';
import { DateTime } from 'luxon';
import { CreateExternalMealEntryDto } from './dto/create-external-meal-entry.dto';
import { CreateInputDayItemDto } from './dto/create-input-day-item.dto';
import { CreateInputDayItemsDto } from './dto/create-input-day-items.dto';
import { UpdateExternalMealEntryDto } from './dto/update-external-meal-entry.dto';
import { UpdateInputDayItemDto } from './dto/update-input-day-item.dto';
import { ProductQuantityInputUnit } from 'src/product/enums/product-quantity-input-unit.enum';
import { Inventory } from 'src/inventory/entities/inventory.entity';
import { Template } from 'src/template/entities/template.entity';
import { TemplateItem } from 'src/template/entities/template-item.entity';
import { SetInputDayTemplateDto } from './dto/set-input-day-template.dto';
import { ConvertTemplateItemDto } from './dto/convert-template-item.dto';
import { ExternalMealEntryPaymentStatus } from './enums/external-meal-entry-payment-status.enum';
import { CLOCK, Clock } from 'src/shared/kernel/clock';
import {
  TransactionContext,
  UNIT_OF_WORK,
  UnitOfWork,
} from 'src/shared/kernel/unit-of-work';
import {
  asTypeOrmEntityManager,
  TypeOrmTransactionContext,
} from 'src/shared/infrastructure/typeorm/typeorm-transaction-context';
import { TypeOrmPlanningReadModel } from 'src/contexts/planning/infrastructure/read-models/typeorm-planning-read-model';
import {
  CATALOG_PRODUCT_PORT,
  CatalogProductPort,
  CatalogProductRecord,
} from 'src/contexts/planning/application/ports/catalog-product.port';
import { InputDayCommandsPort } from 'src/contexts/planning/application/ports/input-day-commands.port';
import {
  INVENTORY_STOCK_PORT,
  InventoryStockPort,
} from 'src/contexts/planning/application/ports/inventory-stock.port';
import { QuantityNormalizer } from 'src/contexts/planning/domain/services/quantity-normalizer';
import { TemplateAggregate } from 'src/contexts/planning/domain/aggregates/template.aggregate';
import { InputDayAggregate } from 'src/contexts/planning/domain/aggregates/input-day.aggregate';
import {
  resolveOccurrenceDate,
  resolveStoredSlotKey,
} from 'src/contexts/planning/domain/services/slot-resolver';
import {
  parsePositiveInt,
  parsePositiveNumber,
  parseRequiredString,
  validateDateLocal,
} from 'src/shared/validation/request-value.util';
import { MealPrepService } from 'src/meal-prep/meal-prep.service';

type ParsedSlotInput = {
  hasSlotId: boolean;
  slotId: number | null;
  hasSlotKey: boolean;
  slotKey: string | null;
};

type DayContext = {
  daySet: {
    slots?: Slot[];
  } | null;
  template: Template | null;
};

const DAYS_IN_WEEK = 7;
const EXTERNAL_PAYMENT_STATUSES = Object.values(ExternalMealEntryPaymentStatus);
const EXTERNAL_PAYMENT_STATUS_OPTIONS = EXTERNAL_PAYMENT_STATUSES.join(', ');
const PRODUCT_QUANTITY_INPUT_UNITS = Object.values(ProductQuantityInputUnit);
const PRODUCT_QUANTITY_INPUT_UNIT_OPTIONS =
  PRODUCT_QUANTITY_INPUT_UNITS.join(', ');

@Injectable()
export class InputDayService implements InputDayCommandsPort {
  /** Creates the input-day command service with its persistence and domain ports. */
  constructor(
    @Inject(CLOCK)
    private readonly clock: Clock,

    @Inject(UNIT_OF_WORK)
    private readonly unitOfWork: UnitOfWork,

    @Inject(CATALOG_PRODUCT_PORT)
    private readonly catalogProductPort: CatalogProductPort,

    @Inject(INVENTORY_STOCK_PORT)
    private readonly inventoryStockPort: InventoryStockPort,

    private readonly planningReadModel: TypeOrmPlanningReadModel,

    @InjectRepository(InputDay)
    private readonly inputDayRepo: Repository<InputDay>,

    @InjectRepository(InputDayItem)
    private readonly inputDayItemRepo: Repository<InputDayItem>,

    @InjectRepository(InputDayExternalEntry)
    private readonly externalEntryRepo: Repository<InputDayExternalEntry>,

    @InjectRepository(Template)
    private readonly templateRepo: Repository<Template>,

    @InjectRepository(TemplateItem)
    private readonly templateItemRepo: Repository<TemplateItem>,

    private readonly mealPrepService: MealPrepService,
  ) {}

  /** Returns the planning summary for one validated local date. */
  async getInputDay(dateLocal: string, timezone = 'UTC') {
    const normalizedDateLocal = validateDateLocal(dateLocal, 'dateLocal');
    return this.buildInputDayResponse(normalizedDateLocal, timezone);
  }

  /** Returns seven consecutive input-day summaries from a validated start date. */
  async getInputWeek(startDateLocal: string, timezone = 'UTC') {
    const normalizedStartDateLocal = validateDateLocal(
      startDateLocal,
      'startDateLocal',
    );
    const start = DateTime.fromISO(normalizedStartDateLocal).startOf('day');

    const days = await this.buildInputDayRange(start, DAYS_IN_WEEK, timezone);

    return {
      startDateLocal: normalizedStartDateLocal,
      endDateLocal: start
        .plus({ days: DAYS_IN_WEEK - 1 })
        .toFormat('yyyy-LL-dd'),
      timezone,
      days,
    };
  }

  /** Returns every input-day summary in the month containing the given date. */
  async getInputMonth(dateLocal: string, timezone = 'UTC') {
    const normalizedDateLocal = validateDateLocal(dateLocal, 'dateLocal');
    const monthStart = DateTime.fromISO(normalizedDateLocal).startOf('month');
    const daysInMonth = monthStart.daysInMonth ?? 0;

    const days = await this.buildInputDayRange(
      monthStart,
      daysInMonth,
      timezone,
    );

    return {
      startDateLocal: monthStart.toFormat('yyyy-LL-dd'),
      endDateLocal: monthStart.endOf('month').toFormat('yyyy-LL-dd'),
      timezone,
      days,
    };
  }

  /** Assigns or clears the manual template for a local date. */
  async setTemplate(dateLocal: string, dto: SetInputDayTemplateDto) {
    const normalizedDateLocal = validateDateLocal(dateLocal, 'dateLocal');

    await this.unitOfWork.execute(
      /** Applies the template assignment atomically. */
      async (transactionContext) => {
        const manager = this.getManager(transactionContext);
        const inputDay = await this.getOrCreateInputDay(
          normalizedDateLocal,
          manager,
        );
        const templateId = this.hasOwn(dto, 'templateId')
          ? this.parseNullablePositiveInt(dto.templateId, 'templateId')
          : null;
        const dayContext = await this.getDayContext(normalizedDateLocal);

        if (templateId === null) {
          const aggregateState = InputDayAggregate.assignManualTemplate(null);
          inputDay.manualTemplate = null;
          inputDay.manualTemplateId = aggregateState.manualTemplateId;
          await manager.getRepository(InputDay).save(inputDay);
          return;
        }

        const template = await this.findTemplateById(templateId, manager);
        this.assertTemplateMatchesContext(template, dayContext);
        const aggregateState = InputDayAggregate.assignManualTemplate(
          template.id,
        );
        inputDay.manualTemplate = template;
        inputDay.manualTemplateId = aggregateState.manualTemplateId;
        await manager.getRepository(InputDay).save(inputDay);
      },
    );

    return this.buildInputDayResponse(normalizedDateLocal, 'UTC');
  }

  /** Converts one active template item into inventory-backed input-day items. */
  async convertTemplateItem(
    dateLocal: string,
    templateItemId: number,
    dto: ConvertTemplateItemDto,
  ) {
    const normalizedDateLocal = validateDateLocal(dateLocal, 'dateLocal');
    const inventoryIds = this.resolveInventoryIds(dto);

    await this.unitOfWork.execute(
      /** Converts all resolved product requirements in one transaction. */
      async (transactionContext) => {
        const manager = this.getManager(transactionContext);
        const dayContext = await this.getDayContext(normalizedDateLocal);
        if (!dayContext.template) {
          throw new NotFoundException(
            `No template is associated with input day ${normalizedDateLocal}`,
          );
        }

        const templateItem = await this.findTemplateItemById(
          templateItemId,
          manager,
        );
        if (templateItem.template?.id !== dayContext.template.id) {
          throw new NotFoundException(
            `TemplateItem #${templateItemId} does not belong to the active template`,
          );
        }

        const existingConvertedItem = await manager
          .getRepository(InputDayItem)
          .createQueryBuilder('item')
          .leftJoinAndSelect('item.inputDay', 'inputDay')
          .where('inputDay.dateLocal = :dateLocal', {
            dateLocal: normalizedDateLocal,
          })
          .andWhere('item.templateItemId = :templateItemId', { templateItemId })
          .getOne();

        if (existingConvertedItem) {
          return;
        }

        const resolveInputDay = this.createInputDayResolver(
          normalizedDateLocal,
          manager,
        );

        const resolvedSlot = this.resolveTemplateSlotForContext(
          templateItem,
          dayContext,
        );
        const resolvedSlotKey = this.resolveTemplateSlotKeyForContext(
          templateItem,
          dayContext,
          resolvedSlot,
        );
        const occurredAt = this.buildTemplateOccurredAt(
          normalizedDateLocal,
          templateItem,
          resolvedSlot,
        );

        if ((templateItem.itemType ?? 'product') === 'product') {
          const slotInput = {
            productId: templateItem.product!.id,
            inventoryIds,
            qty: templateItem.qty,
            ...(templateItem.qtyUnit ? { qtyUnit: templateItem.qtyUnit } : {}),
            ...(resolvedSlot?.id ? { slotId: resolvedSlot.id } : {}),
            ...(resolvedSlotKey ? { slotKey: resolvedSlotKey } : {}),
          } as CreateInputDayItemDto;

          await this.createItemForContext(
            manager,
            normalizedDateLocal,
            dayContext,
            slotInput,
            {
              templateItem,
              occurredAt,
              resolveInputDay,
            },
          );
          return;
        }

        const requirements =
          await this.mealPrepService.resolveTemplateItemRequirements(
            templateItem,
          );
        for (const { product, qtyNormalized } of requirements.values()) {
          const qtyUnit = this.getDefaultInputUnit(product.quantityUnit);
          const slotInput = {
            productId: product.id,
            inventoryIds,
            qty:
              qtyUnit === ProductQuantityInputUnit.UNIT
                ? this.toProductUnits(product, qtyNormalized)
                : qtyNormalized,
            qtyUnit,
            ...(resolvedSlot?.id ? { slotId: resolvedSlot.id } : {}),
            ...(resolvedSlotKey ? { slotKey: resolvedSlotKey } : {}),
          } as CreateInputDayItemDto;

          await this.createItemForContext(
            manager,
            normalizedDateLocal,
            dayContext,
            slotInput,
            {
              templateItem,
              occurredAt,
              resolveInputDay,
            },
          );
        }
      },
    );

    return this.buildInputDayResponse(normalizedDateLocal, 'UTC');
  }

  /** Creates one inventory-backed item for a validated local date. */
  async createItem(
    dateLocal: string,
    dto: CreateInputDayItemDto,
  ): Promise<InputDayItem> {
    const normalizedDateLocal = validateDateLocal(dateLocal, 'dateLocal');
    const context = await this.getDayContext(normalizedDateLocal);
    return this.unitOfWork.execute(
      /** Creates the item and consumes its stock atomically. */
      (transactionContext) =>
        this.createItemForContext(
          this.getManager(transactionContext),
          normalizedDateLocal,
          context,
          dto,
        ),
    );
  }

  /** Creates a batch of items atomically while reusing the same input-day row. */
  async createItems(
    dateLocal: string,
    dto: CreateInputDayItemsDto,
  ): Promise<InputDayItem[]> {
    const normalizedDateLocal = validateDateLocal(dateLocal, 'dateLocal');
    const context = await this.getDayContext(normalizedDateLocal);
    return this.unitOfWork.execute(
      /** Persists the batch and its stock movements in one transaction. */
      async (transactionContext) => {
        const manager = this.getManager(transactionContext);
        const createdItems: InputDayItem[] = [];
        const resolveInputDay = this.createInputDayResolver(
          normalizedDateLocal,
          manager,
        );

        for (const itemDto of dto.items) {
          const created = await this.createItemForContext(
            manager,
            normalizedDateLocal,
            context,
            itemDto,
            { resolveInputDay },
          );
          createdItems.push(created);
        }

        return createdItems;
      },
    );
  }

  /** Updates an item and reconciles its inventory stock atomically. */
  async updateItem(
    dateLocal: string,
    itemId: number,
    dto: UpdateInputDayItemDto,
  ): Promise<InputDayItem> {
    const normalizedDateLocal = validateDateLocal(dateLocal, 'dateLocal');
    return this.unitOfWork.execute(
      /** Updates the item and its stock movements in one transaction. */
      async (transactionContext) => {
        const manager = this.getManager(transactionContext);
        const typeOrmContext = this.toTransactionContext(manager);
        const item = await this.findItemOrFail(itemId, manager, true);
        this.assertItemDate(item, normalizedDateLocal);

        const nextDateLocal = this.hasOwn(dto, 'dateLocal')
          ? validateDateLocal(
              parseRequiredString(dto.dateLocal, 'dateLocal'),
              'dateLocal',
            )
          : normalizedDateLocal;
        const nextContext = await this.getDayContext(nextDateLocal);

        const nextProductId = this.hasOwn(dto, 'productId')
          ? parsePositiveInt(dto.productId, 'productId')
          : item.product.id;
        const nextProduct =
          nextProductId === item.product.id
            ? this.toCatalogProductRecord(item.product)
            : await this.catalogProductPort.findById(
                nextProductId,
                typeOrmContext,
              );

        const currentInventoryId =
          item.inventoryId ?? item.inventory?.id ?? null;
        let nextInventoryIds: number[];
        if (
          this.hasOwn(dto, 'inventoryIds') ||
          this.hasOwn(dto, 'inventoryId')
        ) {
          nextInventoryIds = this.resolveInventoryIds(dto);
        } else if (currentInventoryId === null) {
          nextInventoryIds = [];
        } else {
          nextInventoryIds = item.inventoryAllocations?.length
            ? item.inventoryAllocations.map(
                (allocation) => allocation.inventoryId,
              )
            : [currentInventoryId];
        }

        if (!nextInventoryIds.length) {
          throw new BadRequestException(
            `InputDayItem #${item.id} has no linked inventory; provide inventoryIds to update it`,
          );
        }
        const inventoriesById = await this.findInventoriesByIds(
          manager,
          nextInventoryIds,
        );

        const nextQty = this.hasOwn(dto, 'qty')
          ? parsePositiveNumber(dto.qty, 'qty')
          : item.qty;
        const nextQtyUnit = this.hasOwn(dto, 'qtyUnit')
          ? this.parseQtyUnit(dto.qtyUnit, 'qtyUnit')
          : (item.qtyUnit ??
            this.getDefaultInputUnit(nextProduct.quantityUnit));
        const nextQtyNormalized = this.computeQtyNormalized(
          nextProduct,
          nextQty,
          nextQtyUnit,
        );
        await this.restoreItemStock(typeOrmContext, item);

        const nextAllocations = await this.inventoryStockPort.consumeBest(
          typeOrmContext,
          {
            inventoryIds: nextInventoryIds,
            preferredInventoryId:
              currentInventoryId !== null &&
              nextInventoryIds.includes(currentInventoryId)
                ? currentInventoryId
                : null,
            productId: nextProduct.id,
            productQuantityNormalized: nextProduct.quantityNormalized,
            qtyNormalized: nextQtyNormalized,
          },
        );
        const nextInventoryId = nextAllocations[0]?.inventoryId;
        const nextInventory = inventoriesById.get(nextInventoryId) ?? null;
        if (!nextInventory) {
          throw new NotFoundException(
            `Inventory with id ${nextInventoryId} not found`,
          );
        }

        const slotSelection = await this.resolveSlotSelection(
          manager,
          nextContext,
          this.parseSlotInput(dto),
          item,
        );
        const nextOccurredAt = this.hasOwn(dto, 'occurredAt')
          ? this.parseNullableDateTime(dto.occurredAt, 'occurredAt')
          : resolveOccurrenceDate(item);

        item.inputDay =
          nextDateLocal === normalizedDateLocal
            ? item.inputDay
            : await this.getOrCreateInputDay(nextDateLocal, manager);
        item.product = { id: nextProduct.id } as Product;
        item.inventory = nextInventory;
        item.inventoryId = nextInventoryId;
        item.inventoryAllocations = nextAllocations;
        item.qty = nextQty;
        item.qtyUnit = nextQtyUnit;
        item.qtyNormalized = nextQtyNormalized;
        item.slot = slotSelection.slot;
        item.slotKey = slotSelection.slotKey;
        item.occurredAt = nextOccurredAt;

        const savedItem = await manager.getRepository(InputDayItem).save(item);
        return this.findItemOrFail(savedItem.id, manager);
      },
    );
  }

  /** Removes an item group and restores every associated stock movement. */
  async removeItem(dateLocal: string, itemId: number): Promise<void> {
    const normalizedDateLocal = validateDateLocal(dateLocal, 'dateLocal');
    await this.unitOfWork.execute(
      /** Restores stock and deletes the item rows atomically. */
      async (transactionContext) => {
        const manager = this.getManager(transactionContext);
        const item = await this.findItemOrFail(itemId, manager, true);
        this.assertItemDate(item, normalizedDateLocal);

        const itemsToRemove = item.templateItemId
          ? await manager.getRepository(InputDayItem).find({
              where: {
                templateItemId: item.templateItemId,
                inputDay: { dateLocal: normalizedDateLocal },
              },
              relations: {
                product: true,
              },
              loadEagerRelations: false,
            })
          : [item];

        for (const currentItem of itemsToRemove) {
          await this.restoreItemStock(transactionContext, currentItem);
        }

        await manager.getRepository(InputDayItem).remove(itemsToRemove);
      },
    );
  }

  /** Creates a restaurant or other external meal entry for a local date. */
  async createExternalEntry(
    dateLocal: string,
    dto: CreateExternalMealEntryDto,
  ): Promise<InputDayExternalEntry> {
    const normalizedDateLocal = validateDateLocal(dateLocal, 'dateLocal');
    const context = await this.getDayContext(normalizedDateLocal);

    return this.unitOfWork.execute(
      /** Persists the external entry atomically. */
      async (transactionContext) => {
        const manager = this.getManager(transactionContext);
        const inputDay = await this.getOrCreateInputDay(
          normalizedDateLocal,
          manager,
        );
        const entry = await this.buildExternalEntryForContext(
          manager,
          inputDay,
          context,
          dto,
        );
        const saved = await manager
          .getRepository(InputDayExternalEntry)
          .save(entry);
        return this.findExternalEntryOrFail(saved.id, manager);
      },
    );
  }

  /** Updates an external meal entry while preserving its date ownership rules. */
  async updateExternalEntry(
    dateLocal: string,
    entryId: number,
    dto: UpdateExternalMealEntryDto,
  ): Promise<InputDayExternalEntry> {
    const normalizedDateLocal = validateDateLocal(dateLocal, 'dateLocal');

    return this.unitOfWork.execute(
      /** Locks and updates the external entry atomically. */
      async (transactionContext) => {
        const manager = this.getManager(transactionContext);
        const entry = await this.findExternalEntryOrFail(
          entryId,
          manager,
          true,
        );
        this.assertExternalEntryDate(entry, normalizedDateLocal);

        const nextDateLocal =
          this.hasOwn(dto, 'dateLocal') && dto.dateLocal
            ? validateDateLocal(
                parseRequiredString(dto.dateLocal, 'dateLocal'),
                'dateLocal',
              )
            : normalizedDateLocal;
        const nextContext = await this.getDayContext(nextDateLocal);
        const nextInputDay =
          nextDateLocal === normalizedDateLocal
            ? entry.inputDay
            : await this.getOrCreateInputDay(nextDateLocal, manager);
        const updated = await this.buildExternalEntryForContext(
          manager,
          nextInputDay,
          nextContext,
          dto,
          entry,
        );
        const saved = await manager
          .getRepository(InputDayExternalEntry)
          .save(updated);
        return this.findExternalEntryOrFail(saved.id, manager);
      },
    );
  }

  /** Deletes an external meal entry belonging to the requested local date. */
  async removeExternalEntry(dateLocal: string, entryId: number): Promise<void> {
    const normalizedDateLocal = validateDateLocal(dateLocal, 'dateLocal');

    await this.unitOfWork.execute(
      /** Locks and removes the external entry atomically. */
      async (transactionContext) => {
        const manager = this.getManager(transactionContext);
        const entry = await this.findExternalEntryOrFail(
          entryId,
          manager,
          true,
        );
        this.assertExternalEntryDate(entry, normalizedDateLocal);
        await manager.getRepository(InputDayExternalEntry).remove(entry);
      },
    );
  }

  /** Builds and validates an external-entry entity for create or update. */
  private async buildExternalEntryForContext(
    manager: EntityManager,
    inputDay: InputDay,
    context: DayContext,
    dto: CreateExternalMealEntryDto | UpdateExternalMealEntryDto,
    current?: InputDayExternalEntry,
  ): Promise<InputDayExternalEntry> {
    const paymentStatus = this.parseExternalPaymentStatus(
      dto.paymentStatus,
      'paymentStatus',
    );
    const priceAmount =
      paymentStatus === ExternalMealEntryPaymentStatus.PAID
        ? parsePositiveNumber(dto.priceAmount, 'priceAmount')
        : null;
    const nutritionValue = dto.nutritionValue;
    if (!nutritionValue || typeof nutritionValue !== 'object') {
      throw new BadRequestException('nutritionValue is required');
    }

    const slotSelection = await this.resolveSlotSelection(
      manager,
      context,
      this.parseSlotInput(dto),
      current ?? undefined,
    );

    const entry =
      current ?? manager.getRepository(InputDayExternalEntry).create();
    entry.inputDay = inputDay;
    entry.name = parseRequiredString(dto.name, 'name');
    entry.restaurantName = this.parseNullableString(
      dto.restaurantName,
      'restaurantName',
    );
    entry.note = this.parseNullableString(dto.note, 'note');
    entry.paymentStatus = paymentStatus;
    entry.priceAmount = priceAmount;
    entry.energyKcal = this.parseNonNegativeNumber(
      nutritionValue.energyKcal,
      'nutritionValue.energyKcal',
    );
    entry.proteins = this.parseNonNegativeNumber(
      nutritionValue.proteins,
      'nutritionValue.proteins',
    );
    entry.carbs = this.parseNonNegativeNumber(
      nutritionValue.carbs,
      'nutritionValue.carbs',
    );
    entry.lipids = this.parseNonNegativeNumber(
      nutritionValue.lipids,
      'nutritionValue.lipids',
    );
    entry.slot = slotSelection.slot;
    entry.slotId = slotSelection.slot?.id ?? null;
    entry.slotKey = slotSelection.slotKey;
    entry.occurredAt =
      this.parseNullableDateTime(dto.occurredAt, 'occurredAt') ??
      this.clock.now();

    return entry;
  }

  /** Parses and validates an external meal payment status. */
  private parseExternalPaymentStatus(
    value: unknown,
    field: string,
  ): ExternalMealEntryPaymentStatus {
    if (
      typeof value !== 'string' ||
      !EXTERNAL_PAYMENT_STATUSES.includes(
        value as ExternalMealEntryPaymentStatus,
      )
    ) {
      throw new BadRequestException(
        `${field} must be one of ${EXTERNAL_PAYMENT_STATUS_OPTIONS}`,
      );
    }

    return value as ExternalMealEntryPaymentStatus;
  }

  /** Parses a finite number that may be zero but cannot be negative. */
  private parseNonNegativeNumber(value: unknown, field: string): number {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0) {
      throw new BadRequestException(`${field} must be a number >= 0`);
    }

    return parsed;
  }

  /** Loads an external entry with required relations and an optional row lock. */
  private async findExternalEntryOrFail(
    entryId: number,
    manager?: EntityManager,
    withLock = false,
  ): Promise<InputDayExternalEntry> {
    const repo = manager
      ? manager.getRepository(InputDayExternalEntry)
      : this.externalEntryRepo;
    const query = repo
      .createQueryBuilder('entry')
      .leftJoinAndSelect('entry.inputDay', 'inputDay')
      .leftJoinAndSelect('entry.slot', 'slot')
      .where('entry.id = :entryId', { entryId });

    if (withLock) {
      query.setLock('pessimistic_write', undefined, ['entry']);
    }

    const entry = await query.getOne();
    if (!entry) {
      throw new NotFoundException(
        `InputDayExternalEntry with id ${entryId} not found`,
      );
    }

    return entry;
  }

  /** Verifies that an external entry belongs to the requested local date. */
  private assertExternalEntryDate(
    entry: InputDayExternalEntry,
    dateLocal: string,
  ): void {
    if (entry.inputDay?.dateLocal !== dateLocal) {
      throw new NotFoundException(
        `InputDayExternalEntry #${entry.id} not found for date ${dateLocal}`,
      );
    }
  }

  /** Delegates construction of a single input-day response to the read model. */
  private async buildInputDayResponse(dateLocal: string, timezone: string) {
    return this.planningReadModel.getInputDay(dateLocal, timezone);
  }

  /** Builds an ordered range of input-day responses from a starting date. */
  private buildInputDayRange(
    start: DateTime,
    dayCount: number,
    timezone: string,
  ): Promise<unknown[]> {
    return Promise.all(
      Array.from(
        { length: dayCount },
        /** Resolves the response for one offset while preserving date order. */
        (_, offset) =>
          this.buildInputDayResponse(
            start.plus({ days: offset }).toFormat('yyyy-LL-dd'),
            timezone,
          ),
      ),
    );
  }

  /** Loads the active day set and template needed by input-day commands. */
  private async getDayContext(dateLocal: string): Promise<DayContext> {
    return this.planningReadModel.getDayContext(dateLocal);
  }

  /** Checks whether an object defines a field, including undefined values. */
  private hasOwn(value: object, field: string): boolean {
    return (
      Object.hasOwn(value, field) &&
      (value as Record<string, unknown>)[field] !== undefined
    );
  }

  /** Parses an optional positive identifier, returning null for blank input. */
  private parseNullablePositiveInt(
    value: unknown,
    field: string,
  ): number | null {
    if (value == null || value === '') {
      return null;
    }

    return parsePositiveInt(value, field);
  }

  /** Parses a supported product quantity input unit. */
  private parseQtyUnit(
    value: unknown,
    field: string,
  ): ProductQuantityInputUnit {
    if (
      typeof value !== 'string' ||
      !PRODUCT_QUANTITY_INPUT_UNITS.includes(value as ProductQuantityInputUnit)
    ) {
      throw new BadRequestException(
        `${field} must be one of ${PRODUCT_QUANTITY_INPUT_UNIT_OPTIONS}`,
      );
    }

    return value as ProductQuantityInputUnit;
  }

  /** Parses an optional trimmed string, normalizing blank values to null. */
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

  /** Parses an optional ISO-8601 date-time into a JavaScript Date. */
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
      throw new BadRequestException(
        `${field} must be a valid ISO-8601 date/time`,
      );
    }

    return parsed.toJSDate();
  }

  /** Resolves, validates, and de-duplicates legacy or list inventory inputs. */
  private resolveInventoryIds(
    dto: Pick<
      CreateInputDayItemDto | UpdateInputDayItemDto | ConvertTemplateItemDto,
      'inventoryIds' | 'inventoryId'
    >,
  ): number[] {
    const inventoryIds = Array.isArray(dto.inventoryIds)
      ? dto.inventoryIds.map(
          /** Validates one inventory identifier with its input index. */
          (inventoryId, index) =>
            parsePositiveInt(inventoryId, `inventoryIds[${index}]`),
        )
      : [];

    if (inventoryIds.length === 0 && dto.inventoryId != null) {
      inventoryIds.push(parsePositiveInt(dto.inventoryId, 'inventoryId'));
    }

    const uniqueInventoryIds = Array.from(new Set(inventoryIds));
    if (!uniqueInventoryIds.length) {
      throw new BadRequestException(
        'inventoryIds must contain at least one inventory',
      );
    }

    return uniqueInventoryIds;
  }

  /** Records which slot fields were supplied and parses their values. */
  private parseSlotInput(
    dto: Pick<
      CreateInputDayItemDto | UpdateInputDayItemDto,
      'slotId' | 'slotKey'
    >,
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

  /** Resolves an explicit or existing slot selection within the day context. */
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

  /** Ensures a selected slot belongs to the active day set when one exists. */
  private assertSlotMatchesContext(slotId: number, context: DayContext): void {
    if (!context.daySet) {
      return;
    }

    const belongsToActiveDaySet = (context.daySet.slots ?? []).some(
      /** Matches the requested slot identifier against an active slot. */
      (candidate) => candidate.id === slotId,
    );
    if (!belongsToActiveDaySet) {
      throw new BadRequestException(
        `slotId ${slotId} does not belong to the active DaySet`,
      );
    }
  }

  /** Loads one catalog product through the planning product port. */
  private async findProductById(
    manager: EntityManager,
    productId: number,
  ): Promise<CatalogProductRecord> {
    return this.catalogProductPort.findById(
      productId,
      this.toTransactionContext(manager),
    );
  }

  /** Loads a template and only the slot relations needed for validation. */
  private async findTemplateById(
    templateId: number,
    manager?: EntityManager,
  ): Promise<Template> {
    const repo = manager ? manager.getRepository(Template) : this.templateRepo;
    const template = await repo.findOne({
      where: { id: templateId },
      loadEagerRelations: false,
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

  /** Loads a template item with the product graph required for conversion. */
  private async findTemplateItemById(
    templateItemId: number,
    manager?: EntityManager,
  ): Promise<TemplateItem> {
    const repo = manager
      ? manager.getRepository(TemplateItem)
      : this.templateItemRepo;
    const item = await repo.findOne({
      where: { id: templateItemId },
      loadEagerRelations: false,
      relations: {
        template: true,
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
    });
    if (!item) {
      throw new NotFoundException(
        `TemplateItem with id ${templateItemId} not found`,
      );
    }

    return item;
  }

  /** Loads one inventory or raises a not-found error. */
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

  /** Loads all requested inventories once and reports every missing id. */
  private async findInventoriesByIds(
    manager: EntityManager,
    inventoryIds: number[],
  ): Promise<Map<number, Inventory>> {
    const uniqueInventoryIds = Array.from(new Set(inventoryIds));
    if (uniqueInventoryIds.length === 1) {
      const inventory = await this.findInventoryById(
        manager,
        uniqueInventoryIds[0],
      );
      return new Map([[inventory.id, inventory]]);
    }

    const inventories = await manager.getRepository(Inventory).find({
      where: {
        id: In(uniqueInventoryIds),
      },
    });
    const inventoriesById = new Map(
      inventories.map(
        /** Indexes a loaded inventory by id for constant-time lookup. */
        (inventory) => [inventory.id, inventory] as const,
      ),
    );
    const missingInventoryIds = uniqueInventoryIds.filter(
      /** Retains identifiers that were not returned by the repository. */
      (inventoryId) => !inventoriesById.has(inventoryId),
    );
    if (missingInventoryIds.length > 0) {
      throw new NotFoundException(
        `Inventory with id ${missingInventoryIds.join(', ')} not found`,
      );
    }

    return inventoriesById;
  }

  /** Loads one slot or raises a not-found error. */
  private async findSlotById(
    manager: EntityManager,
    slotId: number,
  ): Promise<Slot> {
    const slot = await manager
      .getRepository(Slot)
      .findOne({ where: { id: slotId }, loadEagerRelations: false });
    if (!slot) {
      throw new NotFoundException(`Slot with id ${slotId} not found`);
    }

    return slot;
  }

  /** Creates an item in an existing context and consumes the selected stock. */
  private async createItemForContext(
    manager: EntityManager,
    dateLocal: string,
    context: DayContext,
    dto: CreateInputDayItemDto,
    options?: {
      templateItem?: TemplateItem | null;
      occurredAt?: Date | null;
      resolveInputDay?: /** Resolves the shared input-day row on demand. */ () => Promise<InputDay>;
    },
  ): Promise<InputDayItem> {
    const inputDay =
      (await options?.resolveInputDay?.()) ??
      (await this.getOrCreateInputDay(dateLocal, manager));
    const productId = parsePositiveInt(dto.productId, 'productId');
    const inventoryIds = this.resolveInventoryIds(dto);
    const qty = parsePositiveNumber(dto.qty, 'qty');
    const product = await this.findProductById(manager, productId);
    const inventoriesById = await this.findInventoriesByIds(
      manager,
      inventoryIds,
    );
    const qtyUnit = this.hasOwn(dto, 'qtyUnit')
      ? this.parseQtyUnit(dto.qtyUnit, 'qtyUnit')
      : this.getDefaultInputUnit(product.quantityUnit);
    const qtyNormalized = this.computeQtyNormalized(product, qty, qtyUnit);
    const typeOrmContext = this.toTransactionContext(manager);
    const inventoryAllocations = await this.inventoryStockPort.consumeBest(
      typeOrmContext,
      {
        inventoryIds,
        productId: product.id,
        productQuantityNormalized: product.quantityNormalized,
        qtyNormalized,
      },
    );
    const inventoryId = inventoryAllocations[0]?.inventoryId;
    const inventory = inventoriesById.get(inventoryId) ?? null;
    if (!inventory) {
      throw new NotFoundException(`Inventory with id ${inventoryId} not found`);
    }

    const slotSelection = await this.resolveSlotSelection(
      manager,
      context,
      this.parseSlotInput(dto),
    );
    let occurredAt: Date;
    if (options?.occurredAt) {
      occurredAt = options.occurredAt;
    } else if (this.hasOwn(dto, 'occurredAt')) {
      occurredAt =
        this.parseNullableDateTime(dto.occurredAt, 'occurredAt') ??
        this.clock.now();
    } else {
      occurredAt = this.clock.now();
    }

    const item = manager.getRepository(InputDayItem).create({
      inputDay,
      product: { id: product.id } as Product,
      inventory,
      inventoryId: inventory.id,
      inventoryAllocations,
      qty,
      qtyUnit,
      qtyNormalized,
      slot: slotSelection.slot,
      slotKey: slotSelection.slotKey,
      occurredAt,
      templateItem: options?.templateItem ?? null,
      templateItemId: options?.templateItem?.id ?? null,
    });
    const savedItem = await manager.getRepository(InputDayItem).save(item);
    return this.findItemOrFail(savedItem.id, manager);
  }

  /** Restores the exact sources of a split consumption, including legacy single-source items. */
  private async restoreItemStock(
    context: TransactionContext,
    item: InputDayItem,
  ): Promise<void> {
    const legacyInventoryId = item.inventoryId ?? item.inventory?.id ?? null;
    const allocations = item.inventoryAllocations?.length
      ? item.inventoryAllocations
      : legacyInventoryId === null
        ? []
        : [
            {
              inventoryId: legacyInventoryId,
              qtyNormalized: this.resolveStoredQtyNormalized(item),
            },
          ];
    for (const allocation of [...allocations].sort(
      (left, right) => left.inventoryId - right.inventoryId,
    )) {
      await this.inventoryStockPort.restore(context, {
        inventoryId: allocation.inventoryId,
        productId: item.product.id,
        productQuantityNormalized: item.product.quantityNormalized ?? null,
        qtyNormalized: allocation.qtyNormalized,
      });
    }
  }

  /** Selects the default user-facing input unit for a product quantity unit. */
  private getDefaultInputUnit(
    quantityUnit: string | null,
  ): ProductQuantityInputUnit {
    return QuantityNormalizer.defaultInputUnit(
      quantityUnit,
    ) as ProductQuantityInputUnit;
  }

  /** Normalizes a product quantity and maps domain errors to HTTP errors. */
  private computeQtyNormalized(
    product: Pick<
      CatalogProductRecord,
      | 'id'
      | 'quantityNormalized'
      | 'portionCount'
      | 'portionUnit'
      | 'portionQuantityNormalized'
    >,
    qty: number,
    qtyUnit: ProductQuantityInputUnit,
  ): number {
    try {
      return QuantityNormalizer.computeQtyNormalized(product, qty, qtyUnit);
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error ? error.message : 'Unable to normalize quantity',
      );
    }
  }

  /** Converts a normalized quantity to product units with HTTP-safe errors. */
  private toProductUnits(
    product: Pick<CatalogProductRecord, 'id' | 'quantityNormalized'>,
    qtyNormalized: number,
  ): number {
    try {
      return QuantityNormalizer.toProductUnits(product, qtyNormalized);
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error
          ? error.message
          : 'Unable to convert product quantity',
      );
    }
  }

  /** Uses stored normalized item quantity or reconstructs it for legacy rows. */
  private resolveStoredQtyNormalized(item: InputDayItem): number {
    if (item.qtyNormalized != null) {
      return item.qtyNormalized;
    }

    const fallbackUnit =
      item.qtyUnit ??
      this.getDefaultInputUnit(item.product.quantityUnit ?? null);
    return this.computeQtyNormalized(
      this.toCatalogProductRecord(item.product),
      item.qty,
      fallbackUnit,
    );
  }

  /** Resolves the slot key allowed by the active day-set context. */
  private resolveTemplateSlotKeyForContext(
    templateItem: TemplateItem,
    context: Pick<DayContext, 'daySet'>,
    resolvedSlot: Slot | null,
  ): string | null {
    if (context.daySet) {
      return resolvedSlot?.key ?? null;
    }

    return resolvedSlot?.key ?? resolveStoredSlotKey(templateItem);
  }

  /** Resolves a template slot directly or remaps it to an active day-set slot. */
  private resolveTemplateSlotForContext(
    templateItem: TemplateItem,
    context: Pick<DayContext, 'daySet'>,
  ): Slot | null {
    const storedSlot = templateItem.slot ?? null;
    if (!context.daySet) {
      return storedSlot;
    }

    const activeSlots = context.daySet.slots ?? [];
    if (activeSlots.length === 0) {
      return null;
    }

    if (storedSlot) {
      const matchingSlotId =
        activeSlots.find(
          /** Finds the same persisted slot in the active day set. */
          (slot) => slot.id === storedSlot.id,
        ) ?? null;
      if (matchingSlotId) {
        return matchingSlotId;
      }
    }

    const slotKey = resolveStoredSlotKey(templateItem);
    if (slotKey) {
      const matchingSlotKey =
        activeSlots.find(
          /** Finds an active slot that shares the stored template key. */
          (slot) => slot.key === slotKey,
        ) ?? null;
      if (matchingSlotKey) {
        return matchingSlotKey;
      }
    }

    return null;
  }

  /** Builds the UTC occurrence time for a converted template item. */
  private buildTemplateOccurredAt(
    dateLocal: string,
    templateItem: TemplateItem,
    resolvedSlot: Slot | null = templateItem.slot ?? null,
  ): Date {
    const preferredTime = templateItem.preferredTime || '06:00:00';
    const occurrenceTime = resolvedSlot?.startTime || preferredTime;
    const iso = DateTime.fromISO(`${dateLocal}T${occurrenceTime}`, {
      zone: 'UTC',
    });

    return iso.isValid
      ? iso.toJSDate()
      : new Date(`${dateLocal}T06:00:00.000Z`);
  }

  /** Ensures every template slot is available in the active day set. */
  private assertTemplateMatchesContext(
    template: Template,
    context: Pick<DayContext, 'daySet'>,
  ): void {
    if (!context.daySet) {
      return;
    }

    const invalidSlotIds = TemplateAggregate.getInvalidSlotIds(
      (template.items ?? []).map(
        /** Extracts a template item's optional slot identifier. */
        (item) => item.slot?.id ?? null,
      ),
      (context.daySet.slots ?? []).map(
        /** Extracts an active day-set slot identifier. */
        (slot) => slot.id,
      ),
    );

    if (invalidSlotIds.length > 0) {
      throw new BadRequestException(
        `Template contains slot(s) not present in active DaySet: ${invalidSlotIds.join(', ')}`,
      );
    }
  }

  /** Extracts the TypeORM entity manager from a unit-of-work context. */
  private getManager(context: TransactionContext): EntityManager {
    return asTypeOrmEntityManager(context);
  }

  /** Wraps an entity manager in the planning transaction context. */
  private toTransactionContext(
    manager: EntityManager,
  ): TypeOrmTransactionContext {
    return new TypeOrmTransactionContext(manager);
  }

  /** Projects a product entity into the catalog port's record shape. */
  private toCatalogProductRecord(
    product: Pick<
      Product,
      | 'id'
      | 'name'
      | 'quantityNormalized'
      | 'quantityUnit'
      | 'portionCount'
      | 'portionUnit'
      | 'portionQuantityNormalized'
      | 'nutritionValues'
    >,
  ): CatalogProductRecord {
    return {
      id: product.id,
      name: product.name,
      quantityNormalized: product.quantityNormalized ?? null,
      quantityUnit: product.quantityUnit ?? null,
      portionCount: product.portionCount ?? null,
      portionUnit: product.portionUnit ?? null,
      portionQuantityNormalized: product.portionQuantityNormalized ?? null,
      nutritionValues: (product.nutritionValues ?? []).map(
        /** Copies one nutrition entity without exposing persistence behavior. */
        (value) => ({
          id: value.id,
          nutritionKey: value.nutritionKey ?? null,
          amount: value.amount,
          unit: value.unit ?? null,
          reference: value.reference,
        }),
      ),
    };
  }

  /** Loads an item with API relations and an optional write lock. */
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

  /** Verifies that an item belongs to the requested local date. */
  private assertItemDate(item: InputDayItem, dateLocal: string): void {
    if (item.inputDay?.dateLocal !== dateLocal) {
      throw new NotFoundException(
        `InputDayItem #${item.id} not found for date ${dateLocal}`,
      );
    }
  }

  /** Creates a lazy, request-scoped resolver that caches one input-day lookup. */
  private createInputDayResolver(
    dateLocal: string,
    manager: EntityManager,
  ): /** Resolves the cached input-day row for one operation. */ () => Promise<InputDay> {
    let inputDayPromise: Promise<InputDay> | undefined;

    return (
      /** Loads the input-day row once when the first batch item needs it. */
      () => {
        inputDayPromise ??= this.getOrCreateInputDay(dateLocal, manager);
        return inputDayPromise;
      }
    );
  }

  /** Returns the input-day row for a date, creating it when absent. */
  private async getOrCreateInputDay(
    dateLocal: string,
    manager?: EntityManager,
  ): Promise<InputDay> {
    const repo = manager ? manager.getRepository(InputDay) : this.inputDayRepo;
    const existing = await repo.findOne({
      where: { dateLocal },
      loadEagerRelations: false,
    });
    if (existing) {
      return existing;
    }

    await repo.upsert({ dateLocal }, ['dateLocal']);
    return repo.findOneOrFail({
      where: { dateLocal },
      loadEagerRelations: false,
    });
  }
}
