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
import { NutritionValue } from 'src/nutrition-value/entities/nutrition-value.entity';
import { NutritionKey } from 'src/nutrition-value/enums/nutrition-key.enum';
import { NutritionReference } from 'src/nutrition-value/enums/nutrition-reference.enum';
import { NutritionUnit } from 'src/nutrition-value/enums/nutrition-unit.enum';
import { ProductQuantityInputUnit } from 'src/product/enums/product-quantity-input-unit.enum';
import { QuantityUnit } from 'src/product/enums/quantity-unit.enum';
import { computeQtyNormalized as computeProductQtyNormalized } from 'src/product/product-quantity.util';
import { DaySet } from 'src/day-set/entities/day-set.entity';
import { TemplateAggregate } from 'src/contexts/planning/domain/aggregates/template.aggregate';
import { MealPrepService } from 'src/meal-prep/meal-prep.service';

type NutritionTotals = Record<string, number>;
type NutritionTotalsOrStatus = Record<string, number | string>;
type TemplateTargetSource = 'daySet' | 'none';

type SlotDescriptor = {
  slotId: number | null;
  slotKey: string;
  title: string;
  sortOrder: number;
  startTime: string | null;
  endTime: string | null;
  nutritionValue: NutritionTotals | null;
};

type TemplateStockByInventory = {
  inventoryId: number;
  inventoryName: string;
  qtyAvailableNormalized: number;
  enoughStock: boolean;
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

const MASS_NUTRITION_FACTORS: Partial<Record<NutritionUnit, number>> = {
  [NutritionUnit.G]: 1,
  [NutritionUnit.MG]: 1 / 1000,
};

const NUTRITION_CONVERSION_FACTORS: Partial<
  Record<NutritionKey, Partial<Record<NutritionUnit, number>>>
> = {
  [NutritionKey.ENERGY_KCAL]: {
    [NutritionUnit.KCAL]: 1,
    [NutritionUnit.KJ]: 1 / 4.184,
  },
  [NutritionKey.ENERGY_KJ]: {
    [NutritionUnit.KJ]: 1,
    [NutritionUnit.KCAL]: 4.184,
  },
  [NutritionKey.FAT]: MASS_NUTRITION_FACTORS,
  [NutritionKey.SATURATED_FAT]: MASS_NUTRITION_FACTORS,
  [NutritionKey.CARBOHYDRATE]: MASS_NUTRITION_FACTORS,
  [NutritionKey.SUGARS]: MASS_NUTRITION_FACTORS,
  [NutritionKey.PROTEIN]: MASS_NUTRITION_FACTORS,
  [NutritionKey.FIBER]: MASS_NUTRITION_FACTORS,
  [NutritionKey.SALT]: MASS_NUTRITION_FACTORS,
};

const NUTRITION_REFERENCE_DIVISORS: Record<NutritionReference, number> = {
  [NutritionReference.PER_100G]: 100,
  [NutritionReference.PER_100ML]: 100,
};

@Injectable()
export class TemplateService {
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

  async create(dto: CreateTemplateDto) {
    const template = this.templateRepo.create({
      title: this.parseRequiredString(dto.title, 'title'),
    });
    const saved = await this.templateRepo.save(template);
    return this.buildTemplateResponse(saved, null);
  }

  async findAll() {
    const templates = await this.loadTemplates();

    return Promise.all(
      templates.map((template) => this.buildTemplateResponse(template, null)),
    );
  }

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

  async update(id: number, dto: UpdateTemplateDto) {
    const template = await this.findTemplateOrFail(id);
    if (Object.hasOwn(dto, 'title')) {
      template.title = this.parseRequiredString(dto.title, 'title');
    }
    const saved = await this.templateRepo.save(template);
    return this.buildTemplateResponse(saved, null);
  }

  async remove(id: number): Promise<void> {
    const result = await this.templateRepo.delete(id);
    if (result.affected === 0) {
      throw new NotFoundException(`Template with id ${id} not found`);
    }
  }

  async createItem(templateId: number, dto: CreateTemplateItemDto) {
    const template = await this.findTemplateOrFail(templateId);
    const item = await this.buildTemplateItem(template, dto);
    await this.templateItemRepo.save(item);
    return this.findOne(templateId);
  }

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

  private updateTemplateItemQuantity(
    item: TemplateItem,
    dto: UpdateTemplateItemDto,
  ): void {
    if (Object.hasOwn(dto, 'qty')) {
      item.qty = this.parsePositiveNumber(dto.qty, 'qty');
    }

    if (Object.hasOwn(dto, 'qtyUnit')) {
      item.qtyUnit =
        dto.qtyUnit == null ? null : this.parseQtyUnit(dto.qtyUnit, 'qtyUnit');
    }
  }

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

  private async updateProductTemplateItem(
    item: TemplateItem,
    dto: UpdateTemplateItemDto,
  ): Promise<void> {
    const productId = Object.hasOwn(dto, 'productId')
      ? this.parsePositiveInt(dto.productId, 'productId')
      : (item.productId ?? item.product?.id);
    if (!productId) {
      throw new BadRequestException(
        'productId is required for product template items',
      );
    }

    item.product = await this.findProductById(productId);
    item.productId = item.product.id;
    item.dish = null;
    item.dishId = null;
    item.meal = null;
    item.mealId = null;
    const qtyUnit = item.qtyUnit ?? this.getDefaultInputUnit(item.product);
    item.qtyUnit = qtyUnit;
    item.qtyNormalized = this.computeQtyNormalized(
      item.product,
      item.qty,
      qtyUnit,
    );
  }

  private async updateDishTemplateItem(
    item: TemplateItem,
    dto: UpdateTemplateItemDto,
  ): Promise<void> {
    const dishId = Object.hasOwn(dto, 'dishId')
      ? this.parsePositiveInt(dto.dishId, 'dishId')
      : (item.dishId ?? item.dish?.id);
    if (!dishId) {
      throw new BadRequestException(
        'dishId is required for dish template items',
      );
    }

    item.dish = await this.mealPrepService.findDishEntityOrFail(dishId);
    item.dishId = item.dish.id;
    item.product = null;
    item.productId = null;
    item.meal = null;
    item.mealId = null;
    item.qtyNormalized = item.qty;
  }

  private async updateMealTemplateItem(
    item: TemplateItem,
    dto: UpdateTemplateItemDto,
  ): Promise<void> {
    const mealId = Object.hasOwn(dto, 'mealId')
      ? this.parsePositiveInt(dto.mealId, 'mealId')
      : (item.mealId ?? item.meal?.id);
    if (!mealId) {
      throw new BadRequestException(
        'mealId is required for meal template items',
      );
    }

    item.meal = await this.mealPrepService.findMealEntityOrFail(mealId);
    item.mealId = item.meal.id;
    item.product = null;
    item.productId = null;
    item.dish = null;
    item.dishId = null;
    item.qtyNormalized = item.qty;
  }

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

    item.slot = await this.findSlotById(
      this.parsePositiveInt(dto.slotId, 'slotId'),
    );
    if (!Object.hasOwn(dto, 'slotKey')) {
      item.slotKey = item.slot.key;
    }
  }

  async removeItem(templateId: number, itemId: number) {
    await this.findTemplateOrFail(templateId);
    const item = await this.findTemplateItemOrFail(itemId);
    this.assertTemplateItemBelongsToTemplate(item, templateId);
    await this.templateItemRepo.remove(item);
    return this.findOne(templateId);
  }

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

  private async buildTemplateResponse(
    template: Template,
    compareDaySet: DaySet | null,
  ) {
    const comparisonTargets = compareDaySet
      ? this.asNullableNutritionTotals(
          this.extractNutritionTotals(compareDaySet.nutritionValues),
        )
      : null;
    const slots = this.buildComparisonSlots(template, compareDaySet);
    const slotMap = new Map<
      string,
      { descriptor: SlotDescriptor; items: TemplateItemResponse[] }
    >();

    slots.forEach((slot) => {
      slotMap.set(slot.slotKey, {
        descriptor: slot,
        items: [],
      });
    });

    const itemRequirements = await Promise.all(
      (template.items ?? []).map(async (item) => ({
        item,
        qtyNormalized: this.resolveStoredQtyNormalized(item),
        requirements:
          await this.mealPrepService.resolveTemplateItemRequirements(item),
      })),
    );

    const productIds = Array.from(
      new Set(
        itemRequirements.flatMap(({ requirements }) =>
          Array.from(requirements.keys()),
        ),
      ),
    );
    const [inventories, inventoryProducts] = await Promise.all([
      this.inventoryRepo.find({
        order: { name: 'ASC', id: 'ASC' },
      }),
      productIds.length
        ? this.inventoryProductRepo.find({
            where: { productId: In(productIds) },
          })
        : Promise.resolve([]),
    ]);
    const availabilityByProductId = this.buildAvailabilityByProductId(
      productIds,
      inventories,
      inventoryProducts,
    );

    const items = await Promise.all(
      itemRequirements.map(async ({ item, qtyNormalized, requirements }) => {
        const resolvedProducts =
          await this.mealPrepService.buildResolvedProductPayload(requirements);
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
          slotKey: this.resolveStoredSlotKey(item),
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
      }),
    );

    const totalsBySlot = Array.from(slotMap.values()).map((entry) => {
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
        deltaToTargets: this.computeDeltaToTargets(
          dayAggregation.totals,
          comparisonTargets,
        ),
        incompleteNutritionKeys: dayAggregation.incompleteNutritionKeys,
        targetSource: compareDaySet ? 'daySet' : 'none',
      },
    };
  }

  private buildComparisonSlots(
    template: Template,
    compareDaySet: DaySet | null,
  ): SlotDescriptor[] {
    const descriptors = new Map<string, SlotDescriptor>();

    (compareDaySet?.slots ?? [])
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
      .forEach((slot) => {
        descriptors.set(slot.key, this.buildSlotDescriptor(slot));
      });

    (template.items ?? []).forEach((item, index) => {
      const slotKey = this.resolveStoredSlotKey(item);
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
    });

    return Array.from(descriptors.values()).sort(
      (left, right) =>
        left.sortOrder - right.sortOrder ||
        left.title.localeCompare(right.title, 'fr'),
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

  private buildTemplateItemStock(
    requirements: Map<
      number,
      {
        product: Product;
        qtyNormalized: number;
      }
    >,
    inventories: Inventory[],
    availabilityByProductId: Map<
      number,
      {
        totalAvailableNormalized: number;
        stockByInventory: Array<{
          inventoryId: number;
          inventoryName: string;
          qtyAvailableNormalized: number;
        }>;
      }
    >,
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
      inventories.map((inventory) => [
        inventory.id,
        {
          inventoryId: inventory.id,
          inventoryName: inventory.name,
          qtyAvailableNormalized: 0,
          enoughStock: true,
        },
      ]),
    );

    for (const { product, qtyNormalized } of requirements.values()) {
      const availability = availabilityByProductId.get(product.id);
      const availableQtyNormalized =
        availability?.totalAvailableNormalized ?? 0;
      requestedQtyNormalized += qtyNormalized;
      totalAvailableNormalized += availableQtyNormalized;
      enoughStock =
        enoughStock && availableQtyNormalized + 1e-6 >= qtyNormalized;

      inventories.forEach((inventory) => {
        const current = stockByInventory.get(inventory.id);
        const inventoryStock =
          availability?.stockByInventory.find(
            (entry) => entry.inventoryId === inventory.id,
          ) ?? null;
        const nextAvailable =
          (current?.qtyAvailableNormalized ?? 0) +
          (inventoryStock?.qtyAvailableNormalized ?? 0);

        stockByInventory.set(inventory.id, {
          inventoryId: inventory.id,
          inventoryName: inventory.name,
          qtyAvailableNormalized: this.roundNumber(nextAvailable),
          enoughStock:
            (current?.enoughStock ?? true) &&
            (inventoryStock?.qtyAvailableNormalized ?? 0) + 1e-6 >=
              qtyNormalized,
        });
      });
    }

    return {
      stockAvailability: {
        enoughStock,
        totalAvailableNormalized: this.roundNumber(totalAvailableNormalized),
        requestedQtyNormalized: this.roundNumber(requestedQtyNormalized),
      },
      stockByInventory: Array.from(stockByInventory.values()).sort(
        (left, right) =>
          left.inventoryName.localeCompare(right.inventoryName, 'fr') ||
          left.inventoryId - right.inventoryId,
      ),
    };
  }

  private async buildTemplateItem(
    template: Template,
    dto: CreateTemplateItemDto,
  ): Promise<TemplateItem> {
    const qty = this.parsePositiveNumber(dto.qty, 'qty');
    const slot =
      dto.slotId == null
        ? null
        : await this.findSlotById(this.parsePositiveInt(dto.slotId, 'slotId'));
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
        this.parsePositiveInt(dto.dishId, 'dishId'),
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
        this.parsePositiveInt(dto.mealId, 'mealId'),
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
      this.parsePositiveInt(dto.productId, 'productId'),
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
      qtyNormalized: this.computeQtyNormalized(product, qty, qtyUnit),
    });
  }

  private async findTemplateOrFail(id: number): Promise<Template> {
    const [template] = await this.loadTemplates([id]);

    if (!template) {
      throw new NotFoundException(`Template with id ${id} not found`);
    }

    return template;
  }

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

    const templateIds = templates.map((template) => template.id);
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
    items.forEach((item) => {
      const templateId = item.template?.id;
      if (typeof templateId !== 'number') {
        return;
      }

      const bucket = itemsByTemplateId.get(templateId) ?? [];
      bucket.push(item);
      itemsByTemplateId.set(templateId, bucket);
    });

    templates.forEach((template) => {
      template.items = itemsByTemplateId.get(template.id) ?? [];
    });

    return templates;
  }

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

  private async findProductById(productId: number): Promise<Product> {
    const product = await this.productRepo.findOne({
      where: { id: productId },
    });
    if (!product) {
      throw new NotFoundException(`Product with id ${productId} not found`);
    }
    return product;
  }

  private async findSlotById(slotId: number): Promise<Slot> {
    const slot = await this.slotRepo.findOne({ where: { id: slotId } });
    if (!slot) {
      throw new NotFoundException(`Slot with id ${slotId} not found`);
    }
    return slot;
  }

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

  private assertTemplateMatchesDaySet(
    template: Template,
    daySet: DaySet,
  ): void {
    const invalidSlotIds = TemplateAggregate.getInvalidSlotIds(
      (template.items ?? []).map((item) => item.slot?.id ?? null),
      (daySet.slots ?? []).map((slot) => slot.id),
    );

    if (invalidSlotIds.length > 0) {
      throw new BadRequestException(
        `Template contains slot(s) not present in day set #${daySet.id}: ${invalidSlotIds.join(', ')}`,
      );
    }
  }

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

  private parsePositiveNumber(value: unknown, field: string): number {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      throw new BadRequestException(`${field} must be a number > 0`);
    }

    return parsed;
  }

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

  private resolveStoredQtyNormalized(item: TemplateItem): number {
    if (item.qtyNormalized != null) {
      return item.qtyNormalized;
    }

    if (item.product) {
      const fallbackUnit =
        item.qtyUnit ?? this.getDefaultInputUnit(item.product);
      return this.computeQtyNormalized(item.product, item.qty, fallbackUnit);
    }

    return item.qty;
  }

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

  private resolveTemplateItemDisplayName(item: TemplateItem): string {
    return (
      item.product?.name ??
      item.dish?.name ??
      item.meal?.name ??
      'Element sans nom'
    );
  }

  private computeRequirementsNutritionValue(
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

    return this.roundNutritionTotals(totals);
  }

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

  private resolveStoredSlotKey(
    item: Pick<TemplateItem, 'slot' | 'slotKey'>,
  ): string | null {
    const resolved = item.slot?.key ?? item.slotKey ?? null;
    return resolved?.trim().length ? resolved.trim() : null;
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
    if (nutritionKey == null || unit == null) {
      return null;
    }

    const factor = NUTRITION_CONVERSION_FACTORS[nutritionKey]?.[unit];
    return factor == null ? null : amount * factor;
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
    return NUTRITION_REFERENCE_DIVISORS[reference];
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
}
