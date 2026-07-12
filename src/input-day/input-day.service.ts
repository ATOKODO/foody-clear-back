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
import { CycleAssignment } from 'src/cycle-assignment/entities/cycle-assignment.entity';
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
import { InventoryProduct } from 'src/inventory/entities/inventory-product.entity';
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
import {
  NutritionAccumulator,
  NutritionTotals,
} from 'src/contexts/planning/domain/services/nutrition-accumulator';
import { SlotResolver } from 'src/contexts/planning/domain/services/slot-resolver';
import { LocalDate } from 'src/contexts/planning/domain/value-objects/local-date';
import { TemplateAggregate } from 'src/contexts/planning/domain/aggregates/template.aggregate';
import { InputDayAggregate } from 'src/contexts/planning/domain/aggregates/input-day.aggregate';
import { MealPrepService } from 'src/meal-prep/meal-prep.service';

type NutritionTotalsOrStatus = Record<string, number | string>;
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
  itemType: 'product' | 'dish' | 'meal';
  productId: number | null;
  productName: string;
  dishId: number | null;
  dishName: string | null;
  mealId: number | null;
  mealName: string | null;
  displayName: string;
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
  resolvedProducts?: Array<{
    productId: number;
    productName: string;
    qty: number;
    qtyUnit: ProductQuantityInputUnit | null;
    qtyNormalized: number | null;
    product: Product;
  }>;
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
  daySet: {
    id: number;
    title: string;
    slots?: Slot[];
    nutritionValues: unknown[];
    template?: Template | null;
  } | null;
  dayIndex: number | null;
  slots: SlotDescriptor[];
  cycleTargets: NutritionTotals | null;
  template: Template | null;
  templateSource: TemplateAssociationSource;
};

const DAYS_IN_WEEK = 7;

@Injectable()
export class InputDayService implements InputDayCommandsPort {
  private readonly nutritionAccumulator = new NutritionAccumulator();
  private readonly slotResolver = new SlotResolver();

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

    private readonly mealPrepService: MealPrepService,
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

    await this.unitOfWork.execute(async (transactionContext) => {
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
    });

    return this.buildInputDayResponse(normalizedDateLocal, 'UTC');
  }

  async convertTemplateItem(
    dateLocal: string,
    templateItemId: number,
    dto: ConvertTemplateItemDto,
  ) {
    const normalizedDateLocal = this.validateDateLocal(dateLocal, 'dateLocal');
    const inventoryIds = this.resolveInventoryIds(dto);

    await this.unitOfWork.execute(async (transactionContext) => {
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
          qty: this.toProductUnits(product, qtyNormalized),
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
          },
        );
      }
    });

    return this.buildInputDayResponse(normalizedDateLocal, 'UTC');
  }

  async createItem(
    dateLocal: string,
    dto: CreateInputDayItemDto,
  ): Promise<InputDayItem> {
    const normalizedDateLocal = this.validateDateLocal(dateLocal, 'dateLocal');
    const context = await this.getDayContext(normalizedDateLocal);
    return this.unitOfWork.execute((transactionContext) =>
      this.createItemForContext(
        this.getManager(transactionContext),
        normalizedDateLocal,
        context,
        dto,
      ),
    );
  }

  async createItems(
    dateLocal: string,
    dto: CreateInputDayItemsDto,
  ): Promise<InputDayItem[]> {
    const normalizedDateLocal = this.validateDateLocal(dateLocal, 'dateLocal');
    const context = await this.getDayContext(normalizedDateLocal);
    return this.unitOfWork.execute(async (transactionContext) => {
      const manager = this.getManager(transactionContext);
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
    return this.unitOfWork.execute(async (transactionContext) => {
      const manager = this.getManager(transactionContext);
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
          ? this.toCatalogProductRecord(item.product)
          : await this.catalogProductPort.findById(
              nextProductId,
              this.toTransactionContext(manager),
            );

      const currentInventoryId = item.inventoryId ?? item.inventory?.id ?? null;
      let nextInventoryIds: number[];
      if (this.hasOwn(dto, 'inventoryIds') || this.hasOwn(dto, 'inventoryId')) {
        nextInventoryIds = this.resolveInventoryIds(dto);
      } else if (currentInventoryId === null) {
        nextInventoryIds = [];
      } else {
        nextInventoryIds = [currentInventoryId];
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
        ? this.parsePositiveNumber(dto.qty, 'qty')
        : item.qty;
      const nextQtyUnit = this.hasOwn(dto, 'qtyUnit')
        ? this.parseQtyUnit(dto.qtyUnit, 'qtyUnit')
        : (item.qtyUnit ?? this.getDefaultInputUnit(nextProduct.quantityUnit));
      const nextQtyNormalized = this.computeQtyNormalized(
        nextProduct,
        nextQty,
        nextQtyUnit,
      );
      if (currentInventoryId) {
        await this.inventoryStockPort.restore(
          this.toTransactionContext(manager),
          {
            inventoryId: currentInventoryId,
            productId: item.product.id,
            productQuantityNormalized: item.product.quantityNormalized ?? null,
            qtyNormalized: this.resolveStoredQtyNormalized(item),
          },
        );
      }

      const nextInventoryId = await this.inventoryStockPort.consumeBest(
        this.toTransactionContext(manager),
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
        : (item.occurredAt ?? item.insertedAt);

      item.inputDay =
        nextDateLocal === normalizedDateLocal
          ? item.inputDay
          : await this.getOrCreateInputDay(nextDateLocal, manager);
      item.product = { id: nextProduct.id } as Product;
      item.inventory = nextInventory;
      item.inventoryId = nextInventoryId;
      item.qty = nextQty;
      item.qtyUnit = nextQtyUnit;
      item.qtyNormalized = nextQtyNormalized;
      item.slot = slotSelection.slot;
      item.slotKey = slotSelection.slotKey;
      item.occurredAt = nextOccurredAt;

      const savedItem = await manager.getRepository(InputDayItem).save(item);
      return this.findItemOrFail(savedItem.id, manager);
    });
  }

  async removeItem(dateLocal: string, itemId: number): Promise<void> {
    const normalizedDateLocal = this.validateDateLocal(dateLocal, 'dateLocal');
    await this.unitOfWork.execute(async (transactionContext) => {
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
              inputDay: true,
              product: true,
              inventory: true,
              templateItem: true,
            },
          })
        : [item];

      for (const currentItem of itemsToRemove) {
        if (currentItem.inventoryId) {
          const qtyNormalized = this.resolveStoredQtyNormalized(currentItem);
          await this.inventoryStockPort.restore(transactionContext, {
            inventoryId: currentItem.inventoryId,
            productId: currentItem.product.id,
            productQuantityNormalized:
              currentItem.product.quantityNormalized ?? null,
            qtyNormalized,
          });
        }
      }

      await manager.getRepository(InputDayItem).remove(itemsToRemove);
    });
  }

  async createExternalEntry(
    dateLocal: string,
    dto: CreateExternalMealEntryDto,
  ): Promise<InputDayExternalEntry> {
    const normalizedDateLocal = this.validateDateLocal(dateLocal, 'dateLocal');
    const context = await this.getDayContext(normalizedDateLocal);

    return this.unitOfWork.execute(async (transactionContext) => {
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
    });
  }

  async updateExternalEntry(
    dateLocal: string,
    entryId: number,
    dto: UpdateExternalMealEntryDto,
  ): Promise<InputDayExternalEntry> {
    const normalizedDateLocal = this.validateDateLocal(dateLocal, 'dateLocal');

    return this.unitOfWork.execute(async (transactionContext) => {
      const manager = this.getManager(transactionContext);
      const entry = await this.findExternalEntryOrFail(entryId, manager, true);
      this.assertExternalEntryDate(entry, normalizedDateLocal);

      const nextDateLocal =
        this.hasOwn(dto, 'dateLocal') && dto.dateLocal
          ? this.validateDateLocal(
              this.parseRequiredString(dto.dateLocal, 'dateLocal'),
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
    });
  }

  async removeExternalEntry(dateLocal: string, entryId: number): Promise<void> {
    const normalizedDateLocal = this.validateDateLocal(dateLocal, 'dateLocal');

    await this.unitOfWork.execute(async (transactionContext) => {
      const manager = this.getManager(transactionContext);
      const entry = await this.findExternalEntryOrFail(entryId, manager, true);
      this.assertExternalEntryDate(entry, normalizedDateLocal);
      await manager.getRepository(InputDayExternalEntry).remove(entry);
    });
  }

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
        ? this.parsePositiveNumber(dto.priceAmount, 'priceAmount')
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
    entry.name = this.parseRequiredString(dto.name, 'name');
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

  private parseExternalPaymentStatus(
    value: unknown,
    field: string,
  ): ExternalMealEntryPaymentStatus {
    if (
      typeof value !== 'string' ||
      !Object.values(ExternalMealEntryPaymentStatus).includes(
        value as ExternalMealEntryPaymentStatus,
      )
    ) {
      throw new BadRequestException(
        `${field} must be one of ${Object.values(ExternalMealEntryPaymentStatus).join(', ')}`,
      );
    }

    return value as ExternalMealEntryPaymentStatus;
  }

  private parseNonNegativeNumber(value: unknown, field: string): number {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0) {
      throw new BadRequestException(`${field} must be a number >= 0`);
    }

    return parsed;
  }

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

  private async buildInputDayResponse(dateLocal: string, timezone: string) {
    return this.planningReadModel.getInputDay(dateLocal, timezone);
  }

  private async getDayContext(dateLocal: string): Promise<DayContext> {
    return this.planningReadModel.getDayContext(dateLocal);
  }

  private resolveCycleTargets(
    assignment: CycleAssignment | null,
  ): NutritionTotals | null {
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
        const [resolvedProducts, stock] = await Promise.all([
          this.mealPrepService.buildResolvedProductPayload(requirements),
          this.mealPrepService.buildAggregateAvailability(requirements),
        ]);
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
            this.computeResolvedTemplateNutritionValue(requirements),
          resolvedProducts,
        };
      }),
    );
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
        inventoryProductsByProductId.get(inventoryProduct.productId) ??
        new Map<number, number>();
      byInventory.set(
        inventoryProduct.inventoryId,
        this.roundNumber(inventoryProduct.qtyOnHandNormalized ?? 0),
      );
      inventoryProductsByProductId.set(inventoryProduct.productId, byInventory);
    });

    return new Map(
      productIds.map((productId) => {
        const qtyByInventory =
          inventoryProductsByProductId.get(productId) ?? new Map();
        const stockByInventory = inventories.map((inventory) => ({
          inventoryId: inventory.id,
          inventoryName: inventory.name,
          qtyAvailableNormalized: this.roundNumber(
            qtyByInventory.get(inventory.id) ?? 0,
          ),
        }));

        return [
          productId,
          {
            totalAvailableNormalized: this.roundNumber(
              stockByInventory.reduce(
                (sum, entry) => sum + entry.qtyAvailableNormalized,
                0,
              ),
            ),
            stockByInventory,
          },
        ] as const;
      }),
    );
  }

  private computeDayIndex(startDateLocal: string, dateLocal: string): number {
    const start = LocalDate.parse(startDateLocal);
    const target = LocalDate.parse(dateLocal);
    return target.diffInDays(start);
  }

  private hasOwn(value: object, field: string): boolean {
    return Object.hasOwn(value, field);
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
      throw new BadRequestException(
        `${field} must be a valid ISO-8601 date/time`,
      );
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

  private resolveInventoryIds(
    dto: Pick<
      CreateInputDayItemDto | UpdateInputDayItemDto | ConvertTemplateItemDto,
      'inventoryIds' | 'inventoryId'
    >,
  ): number[] {
    const inventoryIds = Array.isArray(dto.inventoryIds)
      ? dto.inventoryIds.map((inventoryId, index) =>
          this.parsePositiveInt(inventoryId, `inventoryIds[${index}]`),
        )
      : [];

    if (inventoryIds.length === 0 && dto.inventoryId != null) {
      inventoryIds.push(this.parsePositiveInt(dto.inventoryId, 'inventoryId'));
    }

    const uniqueInventoryIds = Array.from(new Set(inventoryIds));
    if (!uniqueInventoryIds.length) {
      throw new BadRequestException(
        'inventoryIds must contain at least one inventory',
      );
    }

    return uniqueInventoryIds;
  }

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
  ): Promise<CatalogProductRecord> {
    return this.catalogProductPort.findById(
      productId,
      this.toTransactionContext(manager),
    );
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
    const repo = manager
      ? manager.getRepository(TemplateItem)
      : this.templateItemRepo;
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

  private async findInventoriesByIds(
    manager: EntityManager,
    inventoryIds: number[],
  ): Promise<Map<number, Inventory>> {
    const uniqueInventoryIds = Array.from(new Set(inventoryIds));
    const inventories = await manager.getRepository(Inventory).find({
      where: {
        id: In(uniqueInventoryIds),
      },
    });
    const inventoriesById = new Map(
      inventories.map((inventory) => [inventory.id, inventory] as const),
    );
    const missingInventoryIds = uniqueInventoryIds.filter(
      (inventoryId) => !inventoriesById.has(inventoryId),
    );
    if (missingInventoryIds.length > 0) {
      throw new NotFoundException(
        `Inventory with id ${missingInventoryIds.join(', ')} not found`,
      );
    }

    return inventoriesById;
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
    const inventoryIds = this.resolveInventoryIds(dto);
    const qty = this.parsePositiveNumber(dto.qty, 'qty');
    const product = await this.findProductById(manager, productId);
    const inventoriesById = await this.findInventoriesByIds(
      manager,
      inventoryIds,
    );
    const qtyUnit = this.hasOwn(dto, 'qtyUnit')
      ? this.parseQtyUnit(dto.qtyUnit, 'qtyUnit')
      : this.getDefaultInputUnit(product.quantityUnit);
    const qtyNormalized = this.computeQtyNormalized(product, qty, qtyUnit);
    const inventoryId = await this.inventoryStockPort.consumeBest(
      this.toTransactionContext(manager),
      {
        inventoryIds,
        productId: product.id,
        productQuantityNormalized: product.quantityNormalized,
        qtyNormalized,
      },
    );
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

  private resolveSlotForDateTime(
    value: Date | string,
    slots: SlotDescriptor[],
    timezone: string,
  ): SlotDescriptor | null {
    return this.slotResolver.resolveForDateTime(value, slots, timezone);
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

  private getDefaultInputUnit(
    quantityUnit: string | null,
  ): ProductQuantityInputUnit {
    return QuantityNormalizer.defaultInputUnit(
      quantityUnit,
    ) as ProductQuantityInputUnit;
  }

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

  private resolveStoredTemplateQtyNormalized(item: TemplateItem): number {
    if (item.qtyNormalized != null) {
      return item.qtyNormalized;
    }

    if (!item.product) {
      return item.qty;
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

  private computeResolvedTemplateNutritionValue(
    requirements: Map<number, { product: Product; qtyNormalized: number }>,
  ): NutritionTotals {
    const totals: NutritionTotals = {};
    requirements.forEach(({ product, qtyNormalized }) => {
      const nutritionValue = this.computeItemNutritionValue(
        product,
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

  private resolveTemplateSlotKeyForContext(
    templateItem: TemplateItem,
    context: Pick<DayContext, 'daySet'>,
    resolvedSlot: Slot | null,
  ): string | null {
    if (context.daySet) {
      return resolvedSlot?.key ?? null;
    }

    return resolvedSlot?.key ?? this.resolveStoredTemplateSlotKey(templateItem);
  }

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
        activeSlots.find((slot) => slot.id === storedSlot.id) ?? null;
      if (matchingSlotId) {
        return matchingSlotId;
      }
    }

    const slotKey = this.resolveStoredTemplateSlotKey(templateItem);
    if (slotKey) {
      const matchingSlotKey =
        activeSlots.find((slot) => slot.key === slotKey) ?? null;
      if (matchingSlotKey) {
        return matchingSlotKey;
      }
    }

    return null;
  }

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

  private assertTemplateMatchesContext(
    template: Template,
    context: Pick<DayContext, 'daySet'>,
  ): void {
    if (!context.daySet) {
      return;
    }

    const invalidSlotIds = TemplateAggregate.getInvalidSlotIds(
      (template.items ?? []).map((item) => item.slot?.id ?? null),
      (context.daySet.slots ?? []).map((slot) => slot.id),
    );

    if (invalidSlotIds.length > 0) {
      throw new BadRequestException(
        `Template contains slot(s) not present in active DaySet: ${invalidSlotIds.join(', ')}`,
      );
    }
  }

  private async reconcileItemStockUpdate(
    transactionContext: TypeOrmTransactionContext,
    item: InputDayItem,
    nextState: {
      inventoryId: number;
      product: CatalogProductRecord;
      qtyNormalized: number;
    },
  ): Promise<void> {
    const currentQtyNormalized = this.resolveStoredQtyNormalized(item);
    const currentInventoryId = item.inventoryId ?? item.inventory?.id ?? null;
    const currentProduct = this.toCatalogProductRecord(item.product);
    const targetsSameStock =
      currentInventoryId === nextState.inventoryId &&
      currentProduct.id === nextState.product.id;

    if (targetsSameStock) {
      const deltaNormalized = nextState.qtyNormalized - currentQtyNormalized;

      if (QuantityNormalizer.isNearZero(deltaNormalized)) {
        return;
      }

      if (!currentInventoryId) {
        throw new BadRequestException(
          `InputDayItem #${item.id} has no linked inventory to adjust stock`,
        );
      }

      if (deltaNormalized > 0) {
        await this.inventoryStockPort.consume(transactionContext, {
          inventoryId: currentInventoryId,
          productId: currentProduct.id,
          productQuantityNormalized: currentProduct.quantityNormalized,
          qtyNormalized: deltaNormalized,
        });
        return;
      }

      await this.inventoryStockPort.restore(transactionContext, {
        inventoryId: currentInventoryId,
        productId: currentProduct.id,
        productQuantityNormalized: currentProduct.quantityNormalized,
        qtyNormalized: Math.abs(deltaNormalized),
      });
      return;
    }

    if (currentInventoryId) {
      await this.inventoryStockPort.restore(transactionContext, {
        inventoryId: currentInventoryId,
        productId: currentProduct.id,
        productQuantityNormalized: currentProduct.quantityNormalized,
        qtyNormalized: currentQtyNormalized,
      });
    }

    await this.inventoryStockPort.consume(transactionContext, {
      inventoryId: nextState.inventoryId,
      productId: nextState.product.id,
      productQuantityNormalized: nextState.product.quantityNormalized,
      qtyNormalized: nextState.qtyNormalized,
    });
  }

  private computeItemNutritionValue(
    product: Product,
    qty: number,
  ): NutritionTotals {
    return this.nutritionAccumulator.computeItemNutritionValue(
      product.nutritionValues,
      qty,
    );
  }

  private extractNutritionTotals(
    values:
      | Array<{
          nutritionKey: any;
          amount: number;
          unit: any;
          reference: any;
        }>
      | null
      | undefined,
  ): NutritionTotals {
    return this.nutritionAccumulator.extractNutritionTotals(values);
  }

  private aggregateNutrition(
    items: Array<{ nutritionValue: NutritionTotals }>,
    seedKeys: string[] = [],
  ): { totals: NutritionTotalsOrStatus; incompleteNutritionKeys: string[] } {
    return this.nutritionAccumulator.aggregateNutrition(items, seedKeys);
  }

  private computeDeltaToTargets(
    totals: NutritionTotalsOrStatus,
    targets: NutritionTotals | null,
  ): NutritionTotalsOrStatus | null {
    return this.nutritionAccumulator.computeDeltaToTargets(totals, targets);
  }

  private asNullableNutritionTotals(
    totals: NutritionTotals,
  ): NutritionTotals | null {
    return this.nutritionAccumulator.asNullableNutritionTotals(totals);
  }

  private roundNumber(value: number): number {
    return Math.round(value * 100) / 100;
  }

  private getManager(context: TransactionContext): EntityManager {
    return asTypeOrmEntityManager(context);
  }

  private toTransactionContext(
    manager: EntityManager,
  ): TypeOrmTransactionContext {
    return new TypeOrmTransactionContext(manager);
  }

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
      nutritionValues: (product.nutritionValues ?? []).map((value) => ({
        id: value.id,
        nutritionKey: value.nutritionKey ?? null,
        amount: value.amount,
        unit: value.unit ?? null,
        reference: value.reference,
      })),
    };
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
