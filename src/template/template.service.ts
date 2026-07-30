import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Template } from './entities/template.entity';
import { TemplateItem } from './entities/template-item.entity';
import { CreateTemplateDto } from './dto/create-template.dto';
import { UpdateTemplateDto } from './dto/update-template.dto';
import { CreateTemplateItemDto } from './dto/create-template-item.dto';
import { UpdateTemplateItemDto } from './dto/update-template-item.dto';
import { Product } from 'src/product/entities/product.entity';
import { Slot } from 'src/slot/entities/slot.entity';
import { Inventory } from 'src/inventory/entities/inventory.entity';
import { InventoryProduct } from 'src/inventory/entities/inventory-product.entity';
import { ProductQuantityInputUnit } from 'src/product/enums/product-quantity-input-unit.enum';
import { QuantityUnit } from 'src/product/enums/quantity-unit.enum';
import { computeQtyNormalized } from 'src/product/product-quantity.util';
import { DaySet } from 'src/day-set/entities/day-set.entity';
import { TemplateAggregate } from 'src/contexts/planning/domain/aggregates/template.aggregate';
import {
  NutritionAccumulator,
  NutritionTotals,
} from 'src/contexts/planning/domain/services/nutrition-accumulator';
import { MealPrepService } from 'src/meal-prep/meal-prep.service';
import {
  buildSlotDescriptor,
  NutritionSlotDescriptor as SlotDescriptor,
  resolveStoredSlotKey,
} from 'src/contexts/planning/domain/services/slot-resolver';
import {
  parsePositiveInt,
  parsePositiveNumber,
  parseRequiredString,
} from 'src/shared/validation/request-value.util';

type TemplateStockByInventory = {
  inventoryId: number;
  inventoryName: string;
  qtyAvailableNormalized: number;
  enoughStock: boolean;
};

type ResolvedProductRequirement = {
  product: Product;
  qtyNormalized: number;
};

type ResolvedTemplateItemRequirement = {
  item: TemplateItem;
  qtyNormalized: number;
  requirements: Map<number, ResolvedProductRequirement>;
};

type ProductAvailability = {
  totalAvailableNormalized: number;
  qtyAvailableByInventoryId: Map<number, number>;
};

type TemplateStockContext = {
  inventories: Inventory[];
  availabilityByProductId: Map<number, ProductAvailability>;
};

type TemplateItemResponse = {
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
  preferredTime: string;
  nutritionValue: NutritionTotals;
  stockAvailability: {
    enoughStock: boolean;
    totalAvailableNormalized: number;
    requestedQtyNormalized: number;
  };
  stockByInventory: TemplateStockByInventory[];
  resolvedProducts: Array<{
    productId: number;
    productName: string;
    qty: number;
    qtyUnit: ProductQuantityInputUnit | null;
    qtyNormalized: number | null;
    product: Product;
  }>;
};

@Injectable()
export class TemplateService {
  /** Reuses the planning domain's canonical nutrition conversion and aggregation rules. */
  private readonly nutritionAccumulator = new NutritionAccumulator();

  /** Initializes repositories and meal-preparation resolution dependencies. */
  constructor(
    @InjectRepository(Template)
    private readonly templateRepo: Repository<Template>,

    @InjectRepository(TemplateItem)
    private readonly templateItemRepo: Repository<TemplateItem>,

    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,

    @InjectRepository(Slot)
    private readonly slotRepo: Repository<Slot>,

    @InjectRepository(Inventory)
    private readonly inventoryRepo: Repository<Inventory>,

    @InjectRepository(InventoryProduct)
    private readonly inventoryProductRepo: Repository<InventoryProduct>,

    @InjectRepository(DaySet)
    private readonly daySetRepo: Repository<DaySet>,

    private readonly mealPrepService: MealPrepService,
  ) {}

  /** Creates a template with a validated title and returns its API projection. */
  async create(dto: CreateTemplateDto) {
    const template = this.templateRepo.create({
      title: parseRequiredString(dto.title, 'title'),
    });
    const saved = await this.templateRepo.save(template);
    return this.buildTemplateResponse(saved, null);
  }

  /** Lists template projections while batching shared stock lookups across templates. */
  async findAll() {
    const templates = await this.loadTemplates();
    const requirementsByTemplate = await Promise.all(
      templates.map(
        /** Resolves every template's items concurrently before shared stock loading. */
        (template) => this.resolveTemplateItemRequirements(template),
      ),
    );
    const stockContext = await this.loadTemplateStockContext(
      requirementsByTemplate.flat(),
    );

    return templates.map(
      /** Builds each response from its matching requirements and shared stock context. */
      (template, index) =>
        this.buildTemplateResponsePayload(
          template,
          null,
          requirementsByTemplate[index],
          stockContext,
        ),
    );
  }

  /** Returns one template and optionally compares it with a valid day set. */
  async findOne(id: number, compareDaySetId?: number) {
    const template = await this.findTemplateOrFail(id);
    const compareDaySet =
      typeof compareDaySetId === 'number' &&
      Number.isInteger(compareDaySetId) &&
      compareDaySetId > 0
        ? await this.findDaySetOrFail(compareDaySetId)
        : null;

    return this.buildTemplateResponse(template, compareDaySet);
  }

  /** Updates mutable template fields and returns the refreshed projection. */
  async update(id: number, dto: UpdateTemplateDto) {
    const template = await this.findTemplateOrFail(id);
    if (Object.hasOwn(dto, 'title')) {
      template.title = parseRequiredString(dto.title, 'title');
    }
    const saved = await this.templateRepo.save(template);
    return this.buildTemplateResponse(saved, null);
  }

  /** Deletes a template or reports that the requested identifier is unknown. */
  async remove(id: number): Promise<void> {
    const result = await this.templateRepo.delete(id);
    if (result.affected === 0) {
      throw new NotFoundException(`Template with id ${id} not found`);
    }
  }

  /** Adds a validated product, dish, or meal item to a template. */
  async createItem(templateId: number, dto: CreateTemplateItemDto) {
    const template = await this.findTemplateOrFail(templateId);
    const item = await this.buildTemplateItem(template, dto);
    await this.templateItemRepo.save(item);
    return this.findOne(templateId);
  }

  /** Updates a template item while enforcing ownership and type invariants. */
  async updateItem(
    templateId: number,
    itemId: number,
    dto: UpdateTemplateItemDto,
  ) {
    await this.findTemplateOrFail(templateId);
    const item = await this.findTemplateItemOrFail(itemId);
    this.assertTemplateItemBelongsToTemplate(item, templateId);

    this.updateTemplateItemQuantity(item, dto);
    await this.updateTemplateItemType(item, dto);
    await this.updateTemplateItemSlot(item, dto);

    if (Object.hasOwn(dto, 'slotKey')) {
      item.slotKey = this.parseNullableString(dto.slotKey, 'slotKey');
    }

    if (Object.hasOwn(dto, 'preferredTime')) {
      item.preferredTime = this.parsePreferredTime(dto.preferredTime);
    }

    await this.templateItemRepo.save(item);
    return this.findOne(templateId);
  }

  /** Applies quantity fields that were explicitly supplied by an item update. */
  private updateTemplateItemQuantity(
    item: TemplateItem,
    dto: UpdateTemplateItemDto,
  ): void {
    if (Object.hasOwn(dto, 'qty')) {
      item.qty = parsePositiveNumber(dto.qty, 'qty');
    }

    if (Object.hasOwn(dto, 'qtyUnit')) {
      item.qtyUnit =
        dto.qtyUnit == null ? null : this.parseQtyUnit(dto.qtyUnit, 'qtyUnit');
    }
  }

  /** Routes an item update to the resolver for its resulting item type. */
  private async updateTemplateItemType(
    item: TemplateItem,
    dto: UpdateTemplateItemDto,
  ): Promise<void> {
    const nextItemType = Object.hasOwn(dto, 'itemType')
      ? this.parseItemType(dto.itemType, 'itemType')
      : item.itemType;
    item.itemType = nextItemType;

    if (nextItemType === 'product') {
      await this.updateProductTemplateItem(item, dto);
      return;
    }

    if (nextItemType === 'dish') {
      await this.updateDishTemplateItem(item, dto);
      return;
    }

    await this.updateMealTemplateItem(item, dto);
  }

  /** Resolves a product item and recomputes its normalized quantity. */
  private async updateProductTemplateItem(
    item: TemplateItem,
    dto: UpdateTemplateItemDto,
  ): Promise<void> {
    const productId = Object.hasOwn(dto, 'productId')
      ? parsePositiveInt(dto.productId, 'productId')
      : (item.productId ?? item.product?.id);
    if (!productId) {
      throw new BadRequestException(
        'productId is required for product template items',
      );
    }

    item.product = await this.findProductById(productId);
    item.productId = item.product.id;
    this.clearUnselectedItemRelations(item, 'product');
    const qtyUnit = item.qtyUnit ?? this.getDefaultInputUnit(item.product);
    item.qtyUnit = qtyUnit;
    item.qtyNormalized = computeQtyNormalized(item.product, item.qty, qtyUnit);
  }

  /** Resolves a dish item and removes mutually exclusive product and meal links. */
  private async updateDishTemplateItem(
    item: TemplateItem,
    dto: UpdateTemplateItemDto,
  ): Promise<void> {
    const dishId = Object.hasOwn(dto, 'dishId')
      ? parsePositiveInt(dto.dishId, 'dishId')
      : (item.dishId ?? item.dish?.id);
    if (!dishId) {
      throw new BadRequestException(
        'dishId is required for dish template items',
      );
    }

    item.dish = await this.mealPrepService.findDishEntityOrFail(dishId);
    item.dishId = item.dish.id;
    this.clearUnselectedItemRelations(item, 'dish');
    item.qtyNormalized = item.qty;
  }

  /** Resolves a meal item and removes mutually exclusive product and dish links. */
  private async updateMealTemplateItem(
    item: TemplateItem,
    dto: UpdateTemplateItemDto,
  ): Promise<void> {
    const mealId = Object.hasOwn(dto, 'mealId')
      ? parsePositiveInt(dto.mealId, 'mealId')
      : (item.mealId ?? item.meal?.id);
    if (!mealId) {
      throw new BadRequestException(
        'mealId is required for meal template items',
      );
    }

    item.meal = await this.mealPrepService.findMealEntityOrFail(mealId);
    item.mealId = item.meal.id;
    this.clearUnselectedItemRelations(item, 'meal');
    item.qtyNormalized = item.qty;
  }

  /** Clears entity relations that are incompatible with the selected item type. */
  private clearUnselectedItemRelations(
    item: TemplateItem,
    selectedType: TemplateItemResponse['itemType'],
  ): void {
    if (selectedType !== 'product') {
      item.product = null;
      item.productId = null;
    }
    if (selectedType !== 'dish') {
      item.dish = null;
      item.dishId = null;
    }
    if (selectedType !== 'meal') {
      item.meal = null;
      item.mealId = null;
    }
  }

  /** Updates an item's optional slot and derives its key when none is supplied. */
  private async updateTemplateItemSlot(
    item: TemplateItem,
    dto: UpdateTemplateItemDto,
  ): Promise<void> {
    if (!Object.hasOwn(dto, 'slotId')) {
      return;
    }

    if (dto.slotId == null) {
      item.slot = null;
      if (!Object.hasOwn(dto, 'slotKey')) {
        item.slotKey = null;
      }
      return;
    }

    item.slot = await this.findSlotById(parsePositiveInt(dto.slotId, 'slotId'));
    if (!Object.hasOwn(dto, 'slotKey')) {
      item.slotKey = item.slot.key;
    }
  }

  /** Removes an item that belongs to the requested template. */
  async removeItem(templateId: number, itemId: number) {
    await this.findTemplateOrFail(templateId);
    const item = await this.findTemplateItemOrFail(itemId);
    this.assertTemplateItemBelongsToTemplate(item, templateId);
    await this.templateItemRepo.remove(item);
    return this.findOne(templateId);
  }

  /** Ensures a template references only slots available in the supplied day set. */
  async ensureTemplateSlotsMatchDaySet(
    templateId: number,
    daySet: DaySet | null,
  ): Promise<void> {
    if (!daySet) {
      return;
    }

    const template = await this.findTemplateOrFail(templateId);
    this.assertTemplateMatchesDaySet(template, daySet);
  }

  /** Builds one complete template response with freshly loaded stock data. */
  private async buildTemplateResponse(
    template: Template,
    compareDaySet: DaySet | null,
  ) {
    const itemRequirements =
      await this.resolveTemplateItemRequirements(template);
    const stockContext = await this.loadTemplateStockContext(itemRequirements);

    return this.buildTemplateResponsePayload(
      template,
      compareDaySet,
      itemRequirements,
      stockContext,
    );
  }

  /** Resolves normalized product requirements for every item in a template. */
  private resolveTemplateItemRequirements(
    template: Template,
  ): Promise<ResolvedTemplateItemRequirement[]> {
    return Promise.all(
      (template.items ?? []).map(
        /** Resolves one template item into normalized product requirements. */
        async (item) => ({
          item,
          qtyNormalized: this.resolveStoredQtyNormalized(item),
          requirements:
            await this.mealPrepService.resolveTemplateItemRequirements(item),
        }),
      ),
    );
  }

  /** Loads inventory availability once for a group of resolved template items. */
  private async loadTemplateStockContext(
    itemRequirements: ResolvedTemplateItemRequirement[],
  ): Promise<TemplateStockContext> {
    if (itemRequirements.length === 0) {
      return {
        inventories: [],
        availabilityByProductId: new Map(),
      };
    }

    const productIds = Array.from(
      new Set(
        itemRequirements.flatMap(
          /** Extracts product identifiers from one item's resolved requirements. */
          ({ requirements }) => Array.from(requirements.keys()),
        ),
      ),
    );
    const [inventories, inventoryProducts] = await Promise.all([
      this.inventoryRepo.find({
        order: { name: 'ASC', id: 'ASC' },
      }),
      productIds.length > 0
        ? this.inventoryProductRepo.find({
            where: { productId: In(productIds) },
          })
        : Promise.resolve([]),
    ]);

    return {
      inventories,
      availabilityByProductId: this.buildAvailabilityByProductId(
        productIds,
        inventories,
        inventoryProducts,
      ),
    };
  }

  /** Assembles a template projection from pre-resolved items and shared stock data. */
  private buildTemplateResponsePayload(
    template: Template,
    compareDaySet: DaySet | null,
    itemRequirements: ResolvedTemplateItemRequirement[],
    stockContext: TemplateStockContext,
  ) {
    const { inventories, availabilityByProductId } = stockContext;
    const comparisonTargets = compareDaySet
      ? this.nutritionAccumulator.asNullableNutritionTotals(
          this.nutritionAccumulator.extractNutritionTotals(
            compareDaySet.nutritionValues,
          ),
        )
      : null;
    const slots = this.buildComparisonSlots(template, compareDaySet);
    const slotMap = new Map<
      string,
      { descriptor: SlotDescriptor; items: TemplateItemResponse[] }
    >();

    slots.forEach(
      /** Initializes an aggregation bucket for one comparison slot. */
      (slot) => {
        slotMap.set(slot.slotKey, {
          descriptor: slot,
          items: [],
        });
      },
    );

    const items = itemRequirements.map(
      /** Builds one item projection and attaches it to its matching slot bucket. */
      ({ item, qtyNormalized, requirements }) => {
        const resolvedProducts =
          this.mealPrepService.buildResolvedProductPayload(requirements);
        const stock = this.buildTemplateItemStock(
          requirements,
          inventories,
          availabilityByProductId,
        );
        const summary: TemplateItemResponse = {
          id: item.id,
          itemType: item.itemType ?? 'product',
          productId: item.product?.id ?? null,
          productName:
            item.product?.name ??
            item.dish?.name ??
            item.meal?.name ??
            'Element sans nom',
          dishId: item.dish?.id ?? null,
          dishName: item.dish?.name ?? null,
          mealId: item.meal?.id ?? null,
          mealName: item.meal?.name ?? null,
          displayName: this.resolveTemplateItemDisplayName(item),
          qty: item.qty,
          qtyUnit: item.qtyUnit ?? null,
          qtyNormalized,
          slotId: item.slot?.id ?? null,
          slotKey: resolveStoredSlotKey(item),
          preferredTime: item.preferredTime || '06:00:00',
          nutritionValue: this.computeRequirementsNutritionValue(requirements),
          stockAvailability: stock.stockAvailability,
          stockByInventory: stock.stockByInventory,
          resolvedProducts,
        };

        const matchingSlot = summary.slotKey
          ? (slotMap.get(summary.slotKey)?.descriptor ?? null)
          : null;
        if (matchingSlot) {
          slotMap.get(matchingSlot.slotKey)?.items.push(summary);
        }

        return summary;
      },
    );

    const totalsBySlot = Array.from(slotMap.values()).map(
      /** Aggregates nutrition totals and target deltas for one slot bucket. */
      (entry) => {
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
      },
    );

    const dayAggregation = this.nutritionAccumulator.aggregateNutrition(
      items,
      comparisonTargets ? Object.keys(comparisonTargets) : [],
    );

    return {
      id: template.id,
      title: template.title,
      items,
      comparisonDaySet: compareDaySet
        ? {
            id: compareDaySet.id,
            title: compareDaySet.title,
            nutritionValue: comparisonTargets,
            slots,
          }
        : null,
      totalsMacros: {
        bySlot: totalsBySlot,
        dayTotal: dayAggregation.totals,
        targets: comparisonTargets,
        deltaToTargets: this.nutritionAccumulator.computeDeltaToTargets(
          dayAggregation.totals,
          comparisonTargets,
        ),
        incompleteNutritionKeys: dayAggregation.incompleteNutritionKeys,
        targetSource: compareDaySet ? 'daySet' : 'none',
      },
    };
  }

  /** Merges day-set slots with additional slots referenced only by template items. */
  private buildComparisonSlots(
    template: Template,
    compareDaySet: DaySet | null,
  ): SlotDescriptor[] {
    const descriptors = new Map<string, SlotDescriptor>();

    (compareDaySet?.slots ?? [])
      .slice()
      .sort(
        /** Orders day-set slots by configured position and stable identifier. */
        (a, b) => a.sortOrder - b.sortOrder || a.id - b.id,
      )
      .forEach(
        /** Adds one day-set slot descriptor to the keyed collection. */
        (slot) => {
          descriptors.set(
            slot.key,
            buildSlotDescriptor(slot, this.nutritionAccumulator),
          );
        },
      );

    (template.items ?? []).forEach(
      /** Adds a fallback descriptor when an item's slot is absent from the day set. */
      (item, index) => {
        const slotKey = resolveStoredSlotKey(item);
        if (!slotKey || descriptors.has(slotKey)) {
          return;
        }

        descriptors.set(slotKey, {
          slotId: item.slot?.id ?? null,
          slotKey,
          title: item.slot?.title ?? slotKey,
          sortOrder: item.slot?.sortOrder ?? 1000 + index,
          startTime: item.slot?.startTime ?? null,
          endTime: item.slot?.endTime ?? null,
          nutritionValue: null,
        });
      },
    );

    return Array.from(descriptors.values()).sort(
      /** Produces stable response ordering for merged slot descriptors. */
      (left, right) =>
        left.sortOrder - right.sortOrder ||
        left.title.localeCompare(right.title, 'fr'),
    );
  }

  /** Indexes normalized inventory availability by product and inventory identifiers. */
  private buildAvailabilityByProductId(
    productIds: number[],
    inventories: Inventory[],
    inventoryProducts: InventoryProduct[],
  ): Map<number, ProductAvailability> {
    const inventoryProductsByProductId = new Map<number, Map<number, number>>();

    inventoryProducts.forEach(
      /** Indexes one stock row under its product and inventory identifiers. */
      (inventoryProduct) => {
        const byInventory =
          inventoryProductsByProductId.get(inventoryProduct.productId) ??
          new Map<number, number>();
        byInventory.set(
          inventoryProduct.inventoryId,
          this.roundNumber(inventoryProduct.qtyOnHandNormalized ?? 0),
        );
        inventoryProductsByProductId.set(
          inventoryProduct.productId,
          byInventory,
        );
      },
    );

    return new Map(
      productIds.map(
        /** Builds aggregate and indexed availability for one required product. */
        (productId) => {
          const qtyByInventory =
            inventoryProductsByProductId.get(productId) ??
            new Map<number, number>();
          const totalAvailableNormalized = this.roundNumber(
            inventories.reduce(
              /** Sums this product's indexed availability across inventories. */
              (sum, inventory) => sum + (qtyByInventory.get(inventory.id) ?? 0),
              0,
            ),
          );

          return [
            productId,
            {
              totalAvailableNormalized,
              qtyAvailableByInventoryId: qtyByInventory,
            },
          ] as const;
        },
      ),
    );
  }

  /** Computes aggregate and per-inventory stock coverage for one template item. */
  private buildTemplateItemStock(
    requirements: Map<number, ResolvedProductRequirement>,
    inventories: Inventory[],
    availabilityByProductId: Map<number, ProductAvailability>,
  ): {
    stockAvailability: TemplateItemResponse['stockAvailability'];
    stockByInventory: TemplateStockByInventory[];
  } {
    let enoughStock = true;
    let requestedQtyNormalized = 0;
    let totalAvailableNormalized = 0;
    const stockByInventory = new Map<
      number,
      {
        inventoryId: number;
        inventoryName: string;
        qtyAvailableNormalized: number;
        enoughStock: boolean;
      }
    >(
      inventories.map(
        /** Initializes one per-inventory accumulator for the item. */
        (inventory) => [
          inventory.id,
          {
            inventoryId: inventory.id,
            inventoryName: inventory.name,
            qtyAvailableNormalized: 0,
            enoughStock: true,
          },
        ],
      ),
    );

    for (const { product, qtyNormalized } of requirements.values()) {
      const availability = availabilityByProductId.get(product.id);
      const availableQtyNormalized =
        availability?.totalAvailableNormalized ?? 0;
      requestedQtyNormalized += qtyNormalized;
      totalAvailableNormalized += availableQtyNormalized;
      enoughStock =
        enoughStock && availableQtyNormalized + 1e-6 >= qtyNormalized;

      inventories.forEach(
        /** Accumulates this product's quantity and coverage into one inventory. */
        (inventory) => {
          const current = stockByInventory.get(inventory.id);
          const inventoryQtyAvailable =
            availability?.qtyAvailableByInventoryId.get(inventory.id) ?? 0;
          const nextAvailable =
            (current?.qtyAvailableNormalized ?? 0) + inventoryQtyAvailable;

          stockByInventory.set(inventory.id, {
            inventoryId: inventory.id,
            inventoryName: inventory.name,
            qtyAvailableNormalized: this.roundNumber(nextAvailable),
            enoughStock:
              (current?.enoughStock ?? true) &&
              inventoryQtyAvailable + 1e-6 >= qtyNormalized,
          });
        },
      );
    }

    return {
      stockAvailability: {
        enoughStock,
        totalAvailableNormalized: this.roundNumber(totalAvailableNormalized),
        requestedQtyNormalized: this.roundNumber(requestedQtyNormalized),
      },
      stockByInventory: Array.from(stockByInventory.values()).sort(
        /** Keeps inventory stock output stable by name and identifier. */
        (left, right) =>
          left.inventoryName.localeCompare(right.inventoryName, 'fr') ||
          left.inventoryId - right.inventoryId,
      ),
    };
  }

  /** Builds a new type-safe template item with all exclusive relations set. */
  private async buildTemplateItem(
    template: Template,
    dto: CreateTemplateItemDto,
  ): Promise<TemplateItem> {
    const qty = parsePositiveNumber(dto.qty, 'qty');
    const slot =
      dto.slotId == null
        ? null
        : await this.findSlotById(parsePositiveInt(dto.slotId, 'slotId'));
    const itemType = this.parseItemType(dto.itemType, 'itemType');
    const base = {
      template,
      itemType,
      qty,
      slot,
      slotKey: Object.hasOwn(dto, 'slotKey')
        ? this.parseNullableString(dto.slotKey, 'slotKey')
        : (slot?.key ?? null),
      preferredTime: this.parsePreferredTime(dto.preferredTime),
    };

    if (itemType === 'dish') {
      const dish = await this.mealPrepService.findDishEntityOrFail(
        parsePositiveInt(dto.dishId, 'dishId'),
      );
      return this.templateItemRepo.create({
        ...base,
        product: null,
        productId: null,
        dish,
        dishId: dish.id,
        meal: null,
        mealId: null,
        qtyUnit:
          dto.qtyUnit == null
            ? null
            : this.parseQtyUnit(dto.qtyUnit, 'qtyUnit'),
        qtyNormalized: qty,
      });
    }

    if (itemType === 'meal') {
      const meal = await this.mealPrepService.findMealEntityOrFail(
        parsePositiveInt(dto.mealId, 'mealId'),
      );
      return this.templateItemRepo.create({
        ...base,
        product: null,
        productId: null,
        dish: null,
        dishId: null,
        meal,
        mealId: meal.id,
        qtyUnit:
          dto.qtyUnit == null
            ? null
            : this.parseQtyUnit(dto.qtyUnit, 'qtyUnit'),
        qtyNormalized: qty,
      });
    }

    const product = await this.findProductById(
      parsePositiveInt(dto.productId, 'productId'),
    );
    const qtyUnit =
      dto.qtyUnit == null
        ? this.getDefaultInputUnit(product)
        : this.parseQtyUnit(dto.qtyUnit, 'qtyUnit');

    return this.templateItemRepo.create({
      ...base,
      product,
      productId: product.id,
      dish: null,
      dishId: null,
      meal: null,
      mealId: null,
      qtyUnit,
      qtyNormalized: computeQtyNormalized(product, qty, qtyUnit),
    });
  }

  /** Loads a template projection source or raises a not-found error. */
  private async findTemplateOrFail(id: number): Promise<Template> {
    const [template] = await this.loadTemplates([id]);

    if (!template) {
      throw new NotFoundException(`Template with id ${id} not found`);
    }

    return template;
  }

  /** Loads templates and attaches their items with a fixed two-query strategy. */
  private async loadTemplates(ids?: number[]): Promise<Template[]> {
    const templateQuery = this.templateRepo
      .createQueryBuilder('template')
      .select(['template.id', 'template.title'])
      .orderBy('template.id', 'ASC');

    if (ids?.length) {
      templateQuery.where('template.id IN (:...ids)', { ids });
    }

    const templates = await templateQuery.getMany();
    if (!templates.length) {
      return [];
    }

    const templateIds = templates.map(
      /** Extracts identifiers for the batched template-item query. */
      (template) => template.id,
    );
    const items = await this.templateItemRepo.find({
      where: {
        template: {
          id: In(templateIds),
        },
      },
      relations: {
        template: true,
      },
      order: { id: 'ASC' },
    });

    const itemsByTemplateId = new Map<number, TemplateItem[]>();
    items.forEach(
      /** Groups one loaded item under its owning template identifier. */
      (item) => {
        const templateId = item.template?.id;
        if (typeof templateId !== 'number') {
          return;
        }

        const bucket = itemsByTemplateId.get(templateId) ?? [];
        bucket.push(item);
        itemsByTemplateId.set(templateId, bucket);
      },
    );

    templates.forEach(
      /** Attaches each grouped item array to its template entity. */
      (template) => {
        template.items = itemsByTemplateId.get(template.id) ?? [];
      },
    );

    return templates;
  }

  /** Loads a fully hydrated template item or raises a not-found error. */
  private async findTemplateItemOrFail(itemId: number): Promise<TemplateItem> {
    const item = await this.templateItemRepo.findOne({
      where: { id: itemId },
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
      throw new NotFoundException(`TemplateItem with id ${itemId} not found`);
    }

    return item;
  }

  /** Loads a product required by a template item. */
  private async findProductById(productId: number): Promise<Product> {
    const product = await this.productRepo.findOne({
      where: { id: productId },
    });
    if (!product) {
      throw new NotFoundException(`Product with id ${productId} not found`);
    }
    return product;
  }

  /** Loads a slot required by a template item. */
  private async findSlotById(slotId: number): Promise<Slot> {
    const slot = await this.slotRepo.findOne({ where: { id: slotId } });
    if (!slot) {
      throw new NotFoundException(`Slot with id ${slotId} not found`);
    }
    return slot;
  }

  /** Loads a day set with nutrition targets used for template comparison. */
  private async findDaySetOrFail(id: number): Promise<DaySet> {
    const daySet = await this.daySetRepo.findOne({
      where: { id },
      relations: {
        nutritionValues: true,
        slots: {
          nutritionValues: true,
        },
      },
    });

    if (!daySet) {
      throw new NotFoundException(`DaySet with id ${id} not found`);
    }

    return daySet;
  }

  /** Rejects template slots that are absent from the selected day set. */
  private assertTemplateMatchesDaySet(
    template: Template,
    daySet: DaySet,
  ): void {
    const invalidSlotIds = TemplateAggregate.getInvalidSlotIds(
      (template.items ?? []).map(
        /** Extracts each optional item slot identifier for compatibility checks. */
        (item) => item.slot?.id ?? null,
      ),
      (daySet.slots ?? []).map(
        /** Extracts allowed slot identifiers from the selected day set. */
        (slot) => slot.id,
      ),
    );

    if (invalidSlotIds.length > 0) {
      throw new BadRequestException(
        `Template contains slot(s) not present in day set #${daySet.id}: ${invalidSlotIds.join(', ')}`,
      );
    }
  }

  /** Rejects access to an item through a template that does not own it. */
  private assertTemplateItemBelongsToTemplate(
    item: TemplateItem,
    templateId: number,
  ): void {
    if (item.template?.id !== templateId) {
      throw new NotFoundException(
        `TemplateItem #${item.id} not found for template #${templateId}`,
      );
    }
  }

  /** Parses an optional trimmed string, mapping empty content to null. */
  private parseNullableString(value: unknown, field: string): string | null {
    if (value == null) {
      return null;
    }

    if (typeof value !== 'string') {
      throw new BadRequestException(`${field} must be a string`);
    }

    const normalized = value.trim();
    return normalized.length > 0 ? normalized : null;
  }

  /** Validates a product quantity input unit. */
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

  /** Infers the API input unit that matches a product's normalized unit. */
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

  /** Uses the persisted normalized quantity or derives it for legacy item rows. */
  private resolveStoredQtyNormalized(item: TemplateItem): number {
    if (item.qtyNormalized != null) {
      return item.qtyNormalized;
    }

    if (item.product) {
      const fallbackUnit =
        item.qtyUnit ?? this.getDefaultInputUnit(item.product);
      return computeQtyNormalized(item.product, item.qty, fallbackUnit);
    }

    return item.qty;
  }

  /** Parses a supported template item type, defaulting legacy omissions to product. */
  private parseItemType(
    value: unknown,
    field: string,
  ): 'product' | 'dish' | 'meal' {
    if (value == null) {
      return 'product';
    }

    if (value !== 'product' && value !== 'dish' && value !== 'meal') {
      throw new BadRequestException(
        `${field} must be one of product, dish, meal`,
      );
    }

    return value;
  }

  /** Selects the human-readable name for any supported template item type. */
  private resolveTemplateItemDisplayName(item: TemplateItem): string {
    return (
      item.product?.name ??
      item.dish?.name ??
      item.meal?.name ??
      'Element sans nom'
    );
  }

  /** Aggregates nutrition values across resolved product requirements. */
  private computeRequirementsNutritionValue(
    requirements: Map<number, ResolvedProductRequirement>,
  ): NutritionTotals {
    const totals: NutritionTotals = {};
    requirements.forEach(
      /** Adds the nutrition contribution from one resolved product requirement. */
      ({ product, qtyNormalized }) => {
        const nutritionValue =
          this.nutritionAccumulator.computeItemNutritionValue(
            product.nutritionValues,
            qtyNormalized,
          );
        Object.entries(nutritionValue).forEach(
          /** Adds one nutrition key's value to the running total. */
          ([key, value]) => {
            totals[key] = (totals[key] ?? 0) + value;
          },
        );
      },
    );

    for (const key of Object.keys(totals)) {
      totals[key] = this.roundNumber(totals[key]);
    }

    return totals;
  }

  /** Parses and canonicalizes an optional preferred time to HH:mm:ss. */
  private parsePreferredTime(value: unknown): string {
    let preferredTime: string;
    if (value == null) {
      preferredTime = '06:00';
    } else if (typeof value === 'string') {
      preferredTime = value.trim();
    } else {
      preferredTime = '';
    }
    const match = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/.exec(
      preferredTime,
    );
    if (!match) {
      throw new BadRequestException('preferredTime must use HH:mm or HH:mm:ss');
    }

    return `${match[1]}:${match[2]}:${match[3] ?? '00'}`;
  }

  /** Rounds a numeric response value to two decimal places. */
  private roundNumber(value: number): number {
    return Math.round(value * 100) / 100;
  }
}
