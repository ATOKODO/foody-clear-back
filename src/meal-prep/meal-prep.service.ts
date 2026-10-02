import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Inventory } from 'src/inventory/entities/inventory.entity';
import { InventoryProduct } from 'src/inventory/entities/inventory-product.entity';
import { Product } from 'src/product/entities/product.entity';
import { ProductQuantityInputUnit } from 'src/product/enums/product-quantity-input-unit.enum';
import {
  computeQtyNormalized,
  toProductUnits,
} from 'src/product/product-quantity.util';
import { ShoppingListService } from 'src/shopping-list/shopping-list.service';
import { CreateMealPrepShoppingListDto } from './dto/create-meal-prep-shopping-list.dto';
import {
  CreatePreparedDishDto,
  PreparedDishItemInputDto,
} from './dto/create-prepared-dish.dto';
import {
  CreatePreparedMealDto,
  PreparedMealItemInputDto,
} from './dto/create-prepared-meal.dto';
import { UpdatePreparedDishDto } from './dto/update-prepared-dish.dto';
import { UpdatePreparedMealDto } from './dto/update-prepared-meal.dto';
import { PreparedDish } from './entities/prepared-dish.entity';
import { PreparedDishItem } from './entities/prepared-dish-item.entity';
import { PreparedMeal } from './entities/prepared-meal.entity';
import { PreparedMealItem } from './entities/prepared-meal-item.entity';

type ResolvedProductRequirement = {
  product: Product;
  qtyNormalized: number;
};

type StockAvailabilityContext = {
  inventories: Inventory[];
  stockByProductId: Map<number, Map<number, number>>;
};

const MASS_QUANTITY_UNITS = new Set(['mg', 'g', 'kg']);
const VOLUME_QUANTITY_UNITS = new Set(['ml', 'l']);

@Injectable()
export class MealPrepService {
  /**
   * Creates the service with repositories for recipes, stock, and shopping lists.
   */
  constructor(
    @InjectRepository(PreparedDish)
    private readonly preparedDishRepo: Repository<PreparedDish>,

    @InjectRepository(PreparedDishItem)
    private readonly preparedDishItemRepo: Repository<PreparedDishItem>,

    @InjectRepository(PreparedMeal)
    private readonly preparedMealRepo: Repository<PreparedMeal>,

    @InjectRepository(PreparedMealItem)
    private readonly preparedMealItemRepo: Repository<PreparedMealItem>,

    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,

    @InjectRepository(Inventory)
    private readonly inventoryRepo: Repository<Inventory>,

    @InjectRepository(InventoryProduct)
    private readonly inventoryProductRepo: Repository<InventoryProduct>,

    private readonly shoppingListService: ShoppingListService,
  ) {}

  /**
   * Lists hydrated dishes while sharing one stock snapshot across all responses.
   */
  async findAllDishes() {
    const dishes = await this.preparedDishRepo.find({
      relations: {
        items: {
          product: {
            nutritionValues: true,
          },
        },
      },
      order: { updatedAt: 'DESC', id: 'DESC' },
    });

    if (!dishes.length) {
      return [];
    }

    const requirementsByDish = await Promise.all(
      dishes.map(
        /** Resolves each hydrated dish without issuing another entity query. */
        (dish) => this.resolveDishRequirements(dish, 1),
      ),
    );
    const stockContext = await this.loadStockAvailabilityContext(
      this.collectProductIds(requirementsByDish),
    );

    return dishes.map(
      /** Formats each dish against the shared stock snapshot. */
      (dish, index) =>
        this.formatDishResponse(dish, requirementsByDish[index], stockContext),
    );
  }

  /**
   * Validates and creates a prepared dish with normalized product quantities.
   */
  async createDish(dto: CreatePreparedDishDto) {
    const dish = this.preparedDishRepo.create({
      name: this.parseRequiredString(dto.name, 'name'),
      items: await this.buildDishItems(dto.items ?? []),
    });

    const saved = await this.preparedDishRepo.save(dish);
    return this.findDishOrFail(saved.id);
  }

  /**
   * Applies optional name and item replacements to an existing prepared dish.
   */
  async updateDish(id: number, dto: UpdatePreparedDishDto) {
    const dish = await this.findPreparedDishEntityOrFail(id);

    if (Object.hasOwn(dto, 'name')) {
      dish.name = this.parseRequiredString(dto.name, 'name');
    }

    if (Object.hasOwn(dto, 'items')) {
      await this.preparedDishItemRepo.delete({ dishId: dish.id });
      dish.items = await this.buildDishItems(dto.items ?? []);
    }

    await this.preparedDishRepo.save(dish);
    return this.findDishOrFail(id);
  }

  /**
   * Deletes a prepared dish or reports an unknown identifier.
   */
  async removeDish(id: number): Promise<void> {
    const result = await this.preparedDishRepo.delete(id);
    if (!result.affected) {
      throw new NotFoundException(`PreparedDish with id ${id} not found`);
    }
  }

  /**
   * Converts a dish's resolved ingredients into a compatible shopping list.
   */
  async createShoppingListFromDish(
    id: number,
    dto: CreateMealPrepShoppingListDto,
  ) {
    const dish = await this.findPreparedDishEntityOrFail(id);
    const requirements = await this.resolveDishRequirements(dish, 1);

    return this.createShoppingListFromRequirements(
      dto.name?.trim() || `${dish.name} - achats`,
      requirements,
    );
  }

  /**
   * Lists hydrated meals while sharing one stock snapshot across all responses.
   */
  async findAllMeals() {
    const meals = await this.preparedMealRepo.find({
      relations: {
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
      order: { updatedAt: 'DESC', id: 'DESC' },
    });

    if (!meals.length) {
      return [];
    }

    const requirementsByMeal = await Promise.all(
      meals.map(
        /** Resolves each hydrated meal without issuing another entity query. */
        (meal) => this.resolveMealRequirements(meal, 1),
      ),
    );
    const stockContext = await this.loadStockAvailabilityContext(
      this.collectProductIds(requirementsByMeal),
    );

    return meals.map(
      /** Formats each meal against the shared stock snapshot. */
      (meal, index) =>
        this.formatMealResponse(meal, requirementsByMeal[index], stockContext),
    );
  }

  /**
   * Validates and creates a prepared meal from product and dish lines.
   */
  async createMeal(dto: CreatePreparedMealDto) {
    const meal = this.preparedMealRepo.create({
      name: this.parseRequiredString(dto.name, 'name'),
      items: await this.buildMealItems(dto.items ?? []),
    });

    const saved = await this.preparedMealRepo.save(meal);
    return this.findMealOrFail(saved.id);
  }

  /**
   * Applies optional name and line replacements to an existing prepared meal.
   */
  async updateMeal(id: number, dto: UpdatePreparedMealDto) {
    const meal = await this.findPreparedMealEntityOrFail(id);

    if (Object.hasOwn(dto, 'name')) {
      meal.name = this.parseRequiredString(dto.name, 'name');
    }

    if (Object.hasOwn(dto, 'items')) {
      await this.preparedMealItemRepo.delete({ mealId: meal.id });
      meal.items = await this.buildMealItems(dto.items ?? []);
    }

    await this.preparedMealRepo.save(meal);
    return this.findMealOrFail(id);
  }

  /**
   * Deletes a prepared meal or reports an unknown identifier.
   */
  async removeMeal(id: number): Promise<void> {
    const result = await this.preparedMealRepo.delete(id);
    if (!result.affected) {
      throw new NotFoundException(`PreparedMeal with id ${id} not found`);
    }
  }

  /**
   * Converts a meal's expanded ingredients into a compatible shopping list.
   */
  async createShoppingListFromMeal(
    id: number,
    dto: CreateMealPrepShoppingListDto,
  ) {
    const meal = await this.findPreparedMealEntityOrFail(id);
    const requirements = await this.resolveMealRequirements(meal, 1);

    return this.createShoppingListFromRequirements(
      dto.name?.trim() || `${meal.name} - achats`,
      requirements,
    );
  }

  /**
   * Returns one dish in the enriched API response format.
   */
  async findDishOrFail(id: number) {
    return this.buildDishResponse(await this.findPreparedDishEntityOrFail(id));
  }

  /**
   * Returns one hydrated dish entity for internal service composition.
   */
  async findDishEntityOrFail(id: number) {
    return this.findPreparedDishEntityOrFail(id);
  }

  /**
   * Returns one meal in the enriched API response format.
   */
  async findMealOrFail(id: number) {
    return this.buildMealResponse(await this.findPreparedMealEntityOrFail(id));
  }

  /**
   * Returns one hydrated meal entity for internal service composition.
   */
  async findMealEntityOrFail(id: number) {
    return this.findPreparedMealEntityOrFail(id);
  }

  /**
   * Expands a product, dish, or meal template line into product requirements.
   */
  async resolveTemplateItemRequirements(item: {
    itemType?: string | null;
    qty: number;
    qtyUnit?: ProductQuantityInputUnit | null;
    product?: Product | null;
    dish?: PreparedDish | null;
    meal?: PreparedMeal | null;
  }): Promise<Map<number, ResolvedProductRequirement>> {
    const itemType = item.itemType ?? 'product';

    if (itemType === 'dish') {
      if (!item.dish) {
        throw new BadRequestException(
          'Template dish item is missing dish relation',
        );
      }
      return this.resolveDishRequirements(item.dish, item.qty);
    }

    if (itemType === 'meal') {
      if (!item.meal) {
        throw new BadRequestException(
          'Template meal item is missing meal relation',
        );
      }
      return this.resolveMealRequirements(item.meal, item.qty);
    }

    if (!item.product) {
      throw new BadRequestException(
        'Template product item is missing product relation',
      );
    }

    const qtyUnit =
      item.qtyUnit ?? this.getDefaultInputUnit(item.product.quantityUnit);
    const qtyNormalized = computeQtyNormalized(item.product, item.qty, qtyUnit);
    return new Map([
      [item.product.id, { product: item.product, qtyNormalized }],
    ]);
  }

  /**
   * Converts normalized requirements into the stable product payload exposed by the API.
   */
  buildResolvedProductPayload(
    requirements: Map<number, ResolvedProductRequirement>,
  ) {
    return Array.from(requirements.values())
      .sort(
        /** Keeps product output deterministic using the existing French collation. */
        (left, right) =>
          left.product.name.localeCompare(right.product.name, 'fr'),
      )
      .map(
        /** Converts one normalized requirement to its public product payload. */
        ({ product, qtyNormalized }) => {
          const qtyUnit = this.getDefaultInputUnit(product.quantityUnit);
          return {
            productId: product.id,
            productName: product.name,
            qty: this.roundNumber(
              this.denormalizeQty(product, qtyNormalized, qtyUnit),
            ),
            qtyUnit,
            qtyNormalized: this.roundNumber(qtyNormalized),
            product,
          };
        },
      );
  }

  /**
   * Loads a stock snapshot and computes aggregate availability for requirements.
   */
  async buildAggregateAvailability(
    requirements: Map<number, ResolvedProductRequirement>,
  ) {
    const stockContext = await this.loadStockAvailabilityContext(
      requirements.keys(),
    );
    return this.calculateAggregateAvailability(requirements, stockContext);
  }

  /**
   * Loads only the stock columns needed to evaluate availability for unique products.
   */
  private async loadStockAvailabilityContext(
    productIds: Iterable<number>,
  ): Promise<StockAvailabilityContext> {
    const uniqueProductIds = Array.from(new Set(productIds));
    const [inventories, inventoryProducts] = await Promise.all([
      this.inventoryRepo.find({
        select: { id: true, name: true },
        order: { name: 'ASC', id: 'ASC' },
      }),
      uniqueProductIds.length
        ? this.inventoryProductRepo.find({
            where: { productId: In(uniqueProductIds) },
            select: {
              id: true,
              inventoryId: true,
              productId: true,
              qtyOnHandNormalized: true,
            },
            loadEagerRelations: false,
          })
        : Promise.resolve([] as InventoryProduct[]),
    ]);

    const stockByProductId = new Map<number, Map<number, number>>();
    for (const entry of inventoryProducts) {
      // The relation fallback keeps compatibility with already-hydrated callers and tests.
      const inventoryId = entry.inventoryId ?? entry.inventory?.id;
      if (inventoryId == null) {
        continue;
      }
      const inventoryMap =
        stockByProductId.get(entry.productId) ?? new Map<number, number>();
      inventoryMap.set(
        inventoryId,
        (inventoryMap.get(inventoryId) ?? 0) + (entry.qtyOnHandNormalized ?? 0),
      );
      stockByProductId.set(entry.productId, inventoryMap);
    }

    return { inventories, stockByProductId };
  }

  /**
   * Collects unique product identifiers from multiple requirement maps.
   */
  private collectProductIds(
    requirementMaps: Array<Map<number, ResolvedProductRequirement>>,
  ): number[] {
    const productIds = new Set<number>();
    for (const requirements of requirementMaps) {
      for (const productId of requirements.keys()) {
        productIds.add(productId);
      }
    }
    return Array.from(productIds);
  }

  /**
   * Computes aggregate and per-inventory availability from a reusable stock snapshot.
   */
  private calculateAggregateAvailability(
    requirements: Map<number, ResolvedProductRequirement>,
    stockContext: StockAvailabilityContext,
  ) {
    const { inventories, stockByProductId } = stockContext;

    let enoughStock = true;
    let requestedQtyNormalized = 0;
    let totalAvailableNormalized = 0;
    let maxPreparations = Number.POSITIVE_INFINITY;
    const missingProducts: Array<{
      productId: number;
      productName: string;
      requiredQtyNormalized: number;
      availableQtyNormalized: number;
      missingQtyNormalized: number;
    }> = [];

    for (const { product, qtyNormalized } of requirements.values()) {
      const productStockMap =
        stockByProductId.get(product.id) ?? new Map<number, number>();
      let availableQtyNormalized = 0;
      for (const value of productStockMap.values()) {
        availableQtyNormalized += value;
      }
      requestedQtyNormalized += qtyNormalized;
      totalAvailableNormalized += availableQtyNormalized;
      enoughStock =
        enoughStock && availableQtyNormalized + 1e-6 >= qtyNormalized;
      const productMax =
        qtyNormalized > 0
          ? Math.floor((availableQtyNormalized + 1e-6) / qtyNormalized)
          : 0;
      maxPreparations = Math.min(maxPreparations, productMax);
      if (availableQtyNormalized + 1e-6 < qtyNormalized) {
        missingProducts.push({
          productId: product.id,
          productName: product.name,
          requiredQtyNormalized: this.roundNumber(qtyNormalized),
          availableQtyNormalized: this.roundNumber(availableQtyNormalized),
          missingQtyNormalized: this.roundNumber(
            qtyNormalized - availableQtyNormalized,
          ),
        });
      }
    }

    if (!Number.isFinite(maxPreparations)) {
      maxPreparations = 0;
    }

    const stockByInventory = inventories.map(
      /** Summarizes the same requirements within one inventory. */
      (inventory) => {
        let inventoryEnoughStock = true;
        let inventoryTotalAvailable = 0;
        for (const { product, qtyNormalized } of requirements.values()) {
          const available =
            stockByProductId.get(product.id)?.get(inventory.id) ?? 0;
          inventoryTotalAvailable += available;
          inventoryEnoughStock =
            inventoryEnoughStock && available + 1e-6 >= qtyNormalized;
        }

        return {
          inventoryId: inventory.id,
          inventoryName: inventory.name,
          productStocks: Array.from(requirements.entries()).map(
            ([productId, requirement]) => ({
              productId,
              requestedQtyNormalized: this.roundNumber(
                requirement.qtyNormalized,
              ),
              qtyAvailableNormalized: this.roundNumber(
                stockByProductId.get(productId)?.get(inventory.id) ?? 0,
              ),
            }),
          ),
          qtyAvailableNormalized: this.roundNumber(inventoryTotalAvailable),
          enoughStock: inventoryEnoughStock,
        };
      },
    );

    return {
      availability: {
        isInStock: enoughStock,
        maxPreparations,
        missingProducts,
      },
      stockAvailability: {
        enoughStock,
        totalAvailableNormalized: this.roundNumber(totalAvailableNormalized),
        requestedQtyNormalized: this.roundNumber(requestedQtyNormalized),
      },
      stockByInventory,
    };
  }

  /**
   * Enriches one dish while reusing hydrated relations and a single stock query set.
   */
  private async buildDishResponse(dish: PreparedDish) {
    const hydratedDish = this.hasHydratedDishItems(dish)
      ? dish
      : await this.findPreparedDishEntityOrFail(dish.id);
    const requirements = await this.resolveDishRequirements(hydratedDish, 1);
    const stockContext = await this.loadStockAvailabilityContext(
      requirements.keys(),
    );
    return this.formatDishResponse(hydratedDish, requirements, stockContext);
  }

  /**
   * Formats an enriched dish response without performing additional I/O.
   */
  private formatDishResponse(
    dish: PreparedDish,
    requirements: Map<number, ResolvedProductRequirement>,
    stockContext: StockAvailabilityContext,
  ) {
    const resolvedProducts = this.buildResolvedProductPayload(requirements);
    const stock = this.calculateAggregateAvailability(
      requirements,
      stockContext,
    );
    return {
      id: dish.id,
      name: dish.name,
      items: dish.items,
      resolvedProducts,
      availability: stock.availability,
      createdAt: dish.createdAt,
      updatedAt: dish.updatedAt,
    };
  }

  /**
   * Enriches one meal while reusing hydrated relations and a single stock query set.
   */
  private async buildMealResponse(meal: PreparedMeal) {
    const hydratedMeal = this.hasHydratedMealItems(meal)
      ? meal
      : await this.findPreparedMealEntityOrFail(meal.id);
    const requirements = await this.resolveMealRequirements(hydratedMeal, 1);
    const stockContext = await this.loadStockAvailabilityContext(
      requirements.keys(),
    );
    return this.formatMealResponse(hydratedMeal, requirements, stockContext);
  }

  /**
   * Formats an enriched meal response without performing additional I/O.
   */
  private formatMealResponse(
    meal: PreparedMeal,
    requirements: Map<number, ResolvedProductRequirement>,
    stockContext: StockAvailabilityContext,
  ) {
    const resolvedProducts = this.buildResolvedProductPayload(requirements);
    const stock = this.calculateAggregateAvailability(
      requirements,
      stockContext,
    );
    return {
      id: meal.id,
      name: meal.name,
      items: meal.items,
      resolvedProducts,
      availability: stock.availability,
      createdAt: meal.createdAt,
      updatedAt: meal.updatedAt,
    };
  }

  /**
   * Creates a shopping list payload from aggregated normalized requirements.
   */
  private createShoppingListFromRequirements(
    name: string,
    requirements: Map<number, ResolvedProductRequirement>,
  ) {
    return this.shoppingListService.create({
      name,
      items: Array.from(requirements.values()).map(
        /** Converts each requirement to whole purchasable product units. */
        ({ product, qtyNormalized }) => ({
          productId: product.id,
          qty: Math.max(1, Math.ceil(toProductUnits(product, qtyNormalized))),
          qtyUnit: ProductQuantityInputUnit.UNIT,
        }),
      ),
    });
  }

  /**
   * Validates dish lines, resolves products once, and builds normalized entities.
   */
  private async buildDishItems(items: PreparedDishItemInputDto[]) {
    const normalizedItems = items.filter(
      /** Keeps only DTO lines with a positive numeric quantity. */
      (item) => item && Number(item.qty) > 0,
    );
    if (!normalizedItems.length) {
      throw new BadRequestException(
        'Prepared dish requires at least one product',
      );
    }

    const products = await this.getProductsByIdsOrFail(
      normalizedItems.map(
        /** Selects the product identifier needed for the batch query. */
        (item) => item.productId,
      ),
    );
    const productById = new Map(
      products.map(
        /** Indexes loaded products for constant-time line resolution. */
        (product) => [product.id, product],
      ),
    );

    return normalizedItems.map(
      /** Builds one persisted dish item with a normalized quantity. */
      (item) => {
        const product = productById.get(item.productId);
        if (!product) {
          throw new NotFoundException(
            `Product with id ${item.productId} not found`,
          );
        }
        const qtyUnit =
          item.qtyUnit ?? this.getDefaultInputUnit(product.quantityUnit);
        return this.preparedDishItemRepo.create({
          productId: product.id,
          product,
          qty: item.qty,
          qtyUnit,
          qtyNormalized: computeQtyNormalized(product, item.qty, qtyUnit),
        });
      },
    );
  }

  /**
   * Validates mixed meal lines and resolves all referenced products and dishes in batches.
   */
  private async buildMealItems(items: PreparedMealItemInputDto[]) {
    const normalizedItems = items.filter(
      /** Keeps only DTO lines with a positive numeric quantity. */
      (item) => item && Number(item.qty) > 0,
    );
    if (!normalizedItems.length) {
      throw new BadRequestException('Prepared meal requires at least one line');
    }

    const productIds = normalizedItems
      .filter(
        /** Selects valid product-backed lines for batch loading. */
        (item) =>
          item.itemType === 'product' && typeof item.productId === 'number',
      )
      .map(
        /** Extracts a validated product identifier. */
        (item) => item.productId as number,
      );
    const dishIds = normalizedItems
      .filter(
        /** Selects valid dish-backed lines for batch loading. */
        (item) => item.itemType === 'dish' && typeof item.dishId === 'number',
      )
      .map(
        /** Extracts a validated dish identifier. */
        (item) => item.dishId as number,
      );

    const [products, dishes] = await Promise.all([
      productIds.length
        ? this.getProductsByIdsOrFail(productIds)
        : Promise.resolve([]),
      dishIds.length
        ? this.findPreparedDishesByIdsOrFail(dishIds)
        : Promise.resolve([]),
    ]);
    const productById = new Map(
      products.map(
        /** Indexes loaded products for constant-time line resolution. */
        (product) => [product.id, product],
      ),
    );
    const dishById = new Map(
      dishes.map(
        /** Indexes loaded dishes for constant-time line resolution. */
        (dish) => [dish.id, dish],
      ),
    );

    return normalizedItems.map(
      /** Builds the correct persisted entity shape for one mixed meal line. */
      (item) => {
        if (item.itemType === 'product') {
          if (typeof item.productId !== 'number') {
            throw new BadRequestException(
              'Prepared meal product item requires productId',
            );
          }
          const product = productById.get(item.productId);
          if (!product) {
            throw new NotFoundException(
              `Product with id ${item.productId} not found`,
            );
          }
          const qtyUnit =
            item.qtyUnit ?? this.getDefaultInputUnit(product.quantityUnit);
          return this.preparedMealItemRepo.create({
            itemType: 'product',
            productId: product.id,
            product,
            dishId: null,
            dish: null,
            qty: item.qty,
            qtyUnit,
            qtyNormalized: computeQtyNormalized(product, item.qty, qtyUnit),
          });
        }

        if (typeof item.dishId !== 'number') {
          throw new BadRequestException(
            'Prepared meal dish item requires dishId',
          );
        }
        const dish = dishById.get(item.dishId);
        if (!dish) {
          throw new NotFoundException(
            `PreparedDish with id ${item.dishId} not found`,
          );
        }
        return this.preparedMealItemRepo.create({
          itemType: 'dish',
          productId: null,
          product: null,
          dishId: dish.id,
          dish,
          qty: item.qty,
          qtyUnit: item.qtyUnit ?? ProductQuantityInputUnit.UNIT,
          qtyNormalized: item.qty,
        });
      },
    );
  }

  /**
   * Expands a dish into aggregated product requirements at the requested multiplier.
   */
  private async resolveDishRequirements(
    dish: PreparedDish,
    multiplier: number,
  ): Promise<Map<number, ResolvedProductRequirement>> {
    const hydratedDish = this.hasHydratedDishItems(dish)
      ? dish
      : await this.findPreparedDishEntityOrFail(dish.id);
    const requirements = new Map<number, ResolvedProductRequirement>();

    for (const item of hydratedDish.items ?? []) {
      if (!item.product) {
        continue;
      }
      const qtyUnit =
        item.qtyUnit ?? this.getDefaultInputUnit(item.product.quantityUnit);
      const qtyNormalized =
        (item.qtyNormalized ??
          computeQtyNormalized(item.product, item.qty, qtyUnit)) * multiplier;
      this.appendRequirement(requirements, item.product, qtyNormalized);
    }

    return requirements;
  }

  /**
   * Recursively expands meal product and dish lines into product requirements.
   */
  private async resolveMealRequirements(
    meal: PreparedMeal,
    multiplier: number,
  ): Promise<Map<number, ResolvedProductRequirement>> {
    const hydratedMeal = this.hasHydratedMealItems(meal)
      ? meal
      : await this.findPreparedMealEntityOrFail(meal.id);
    const requirements = new Map<number, ResolvedProductRequirement>();

    for (const item of hydratedMeal.items ?? []) {
      if (item.itemType === 'dish') {
        if (!item.dish) {
          throw new BadRequestException(
            `PreparedMealItem #${item.id} is missing dish relation`,
          );
        }
        const nested = await this.resolveDishRequirements(
          item.dish,
          item.qty * multiplier,
        );
        nested.forEach(
          /** Merges each nested dish requirement into the parent meal. */
          ({ product, qtyNormalized }) =>
            this.appendRequirement(requirements, product, qtyNormalized),
        );
        continue;
      }

      if (!item.product) {
        throw new BadRequestException(
          `PreparedMealItem #${item.id} is missing product relation`,
        );
      }
      const qtyUnit =
        item.qtyUnit ?? this.getDefaultInputUnit(item.product.quantityUnit);
      const qtyNormalized =
        (item.qtyNormalized ??
          computeQtyNormalized(item.product, item.qty, qtyUnit)) * multiplier;
      this.appendRequirement(requirements, item.product, qtyNormalized);
    }

    return requirements;
  }

  /**
   * Adds a normalized product quantity to an aggregation map.
   */
  private appendRequirement(
    target: Map<number, ResolvedProductRequirement>,
    product: Product,
    qtyNormalized: number,
  ): void {
    const current = target.get(product.id);
    target.set(product.id, {
      product,
      qtyNormalized: (current?.qtyNormalized ?? 0) + qtyNormalized,
    });
  }

  /**
   * Checks whether every dish line already includes its product relation.
   */
  private hasHydratedDishItems(dish: PreparedDish | null | undefined): boolean {
    return (
      Array.isArray(dish?.items) &&
      dish.items.every(
        /** Confirms that a dish line already contains its required product. */
        (item) => !!item.product,
      )
    );
  }

  /**
   * Checks whether every meal line already includes its required nested relation.
   */
  private hasHydratedMealItems(meal: PreparedMeal | null | undefined): boolean {
    return (
      Array.isArray(meal?.items) &&
      meal.items.every(
        /** Confirms that each meal line has the relation matching its type. */
        (item) => (item.itemType === 'dish' ? !!item.dish : !!item.product),
      )
    );
  }

  /**
   * Loads one dish with the relations required for calculation and API output.
   */
  private async findPreparedDishEntityOrFail(id: number) {
    const dish = await this.preparedDishRepo.findOne({
      where: { id },
      relations: {
        items: {
          product: {
            nutritionValues: true,
          },
        },
      },
    });
    if (!dish) {
      throw new NotFoundException(`PreparedDish with id ${id} not found`);
    }
    return dish;
  }

  /**
   * Loads one meal with nested dishes and products required for expansion.
   */
  private async findPreparedMealEntityOrFail(id: number) {
    const meal = await this.preparedMealRepo.findOne({
      where: { id },
      relations: {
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
    });
    if (!meal) {
      throw new NotFoundException(`PreparedMeal with id ${id} not found`);
    }
    return meal;
  }

  /**
   * Validates dish identifiers using a lightweight batch query.
   */
  private async findPreparedDishesByIdsOrFail(ids: number[]) {
    const uniqueIds = Array.from(new Set(ids));
    const dishes = await this.preparedDishRepo.find({
      where: { id: In(uniqueIds) },
      select: { id: true },
      loadEagerRelations: false,
    });
    const foundIds = new Set(
      dishes.map(
        /** Indexes each loaded dish identifier for validation. */
        (dish) => dish.id,
      ),
    );
    const missing = uniqueIds.filter(
      /** Retains requested dish identifiers absent from the query result. */
      (id) => !foundIds.has(id),
    );
    if (missing.length) {
      throw new NotFoundException(
        `PreparedDish with id ${missing.join(', ')} not found`,
      );
    }
    return dishes;
  }

  /**
   * Loads calculation fields for unique products and reports all missing identifiers.
   */
  private async getProductsByIdsOrFail(ids: number[]) {
    const uniqueIds = Array.from(new Set(ids));
    const products = await this.productRepo.find({
      where: { id: In(uniqueIds) },
      select: {
        id: true,
        name: true,
        quantityUnit: true,
        quantityNormalized: true,
        portionCount: true,
        portionUnit: true,
        portionQuantityNormalized: true,
      },
      loadEagerRelations: false,
    });
    const foundIds = new Set(
      products.map(
        /** Indexes each loaded product identifier for validation. */
        (product) => product.id,
      ),
    );
    const missing = uniqueIds.filter(
      /** Retains requested product identifiers absent from the query result. */
      (id) => !foundIds.has(id),
    );
    if (missing.length) {
      throw new NotFoundException(
        `Product with id ${missing.join(', ')} not found`,
      );
    }
    return products;
  }

  /**
   * Trims a required text field and rejects empty or non-string values.
   */
  private parseRequiredString(value: unknown, field: string): string {
    if (typeof value !== 'string' || value.trim() === '') {
      throw new BadRequestException(`${field} must be a non-empty string`);
    }

    return value.trim();
  }

  /**
   * Selects the API input unit that matches a product's normalized quantity family.
   */
  private getDefaultInputUnit(quantityUnit: string | null) {
    if (quantityUnit && MASS_QUANTITY_UNITS.has(quantityUnit)) {
      return ProductQuantityInputUnit.G;
    }

    if (quantityUnit && VOLUME_QUANTITY_UNITS.has(quantityUnit)) {
      return ProductQuantityInputUnit.ML;
    }

    return ProductQuantityInputUnit.UNIT;
  }

  /**
   * Converts normalized stock back to the response unit selected for a product.
   */
  private denormalizeQty(
    product: Product,
    qtyNormalized: number,
    qtyUnit: ProductQuantityInputUnit,
  ) {
    if (qtyUnit === ProductQuantityInputUnit.G) {
      return qtyNormalized;
    }
    if (qtyUnit === ProductQuantityInputUnit.ML) {
      return qtyNormalized;
    }
    return toProductUnits(product, qtyNormalized);
  }

  /**
   * Rounds calculated quantities to the two decimals exposed by the API.
   */
  private roundNumber(value: number): number {
    return Math.round(value * 100) / 100;
  }
}
