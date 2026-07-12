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

@Injectable()
export class MealPrepService {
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

    return Promise.all(dishes.map((dish) => this.buildDishResponse(dish)));
  }

  async createDish(dto: CreatePreparedDishDto) {
    const dish = this.preparedDishRepo.create({
      name: this.parseRequiredString(dto.name, 'name'),
      items: await this.buildDishItems(dto.items ?? []),
    });

    const saved = await this.preparedDishRepo.save(dish);
    return this.findDishOrFail(saved.id);
  }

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

  async removeDish(id: number): Promise<void> {
    const result = await this.preparedDishRepo.delete(id);
    if (!result.affected) {
      throw new NotFoundException(`PreparedDish with id ${id} not found`);
    }
  }

  async createShoppingListFromDish(
    id: number,
    dto: CreateMealPrepShoppingListDto,
  ) {
    const dish = await this.findPreparedDishEntityOrFail(id);
    const requirements = await this.resolveDishRequirements(dish, 1);

    return this.shoppingListService.create({
      name: dto.name?.trim() || `${dish.name} - achats`,
      items: Array.from(requirements.values()).map(
        ({ product, qtyNormalized }) => ({
          productId: product.id,
          qty: Math.max(1, Math.ceil(toProductUnits(product, qtyNormalized))),
          qtyUnit: ProductQuantityInputUnit.UNIT,
        }),
      ),
    });
  }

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

    return Promise.all(meals.map((meal) => this.buildMealResponse(meal)));
  }

  async createMeal(dto: CreatePreparedMealDto) {
    const meal = this.preparedMealRepo.create({
      name: this.parseRequiredString(dto.name, 'name'),
      items: await this.buildMealItems(dto.items ?? []),
    });

    const saved = await this.preparedMealRepo.save(meal);
    return this.findMealOrFail(saved.id);
  }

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

  async removeMeal(id: number): Promise<void> {
    const result = await this.preparedMealRepo.delete(id);
    if (!result.affected) {
      throw new NotFoundException(`PreparedMeal with id ${id} not found`);
    }
  }

  async createShoppingListFromMeal(
    id: number,
    dto: CreateMealPrepShoppingListDto,
  ) {
    const meal = await this.findPreparedMealEntityOrFail(id);
    const requirements = await this.resolveMealRequirements(meal, 1);

    return this.shoppingListService.create({
      name: dto.name?.trim() || `${meal.name} - achats`,
      items: Array.from(requirements.values()).map(
        ({ product, qtyNormalized }) => ({
          productId: product.id,
          qty: Math.max(1, Math.ceil(toProductUnits(product, qtyNormalized))),
          qtyUnit: ProductQuantityInputUnit.UNIT,
        }),
      ),
    });
  }

  async findDishOrFail(id: number) {
    return this.buildDishResponse(await this.findPreparedDishEntityOrFail(id));
  }

  async findDishEntityOrFail(id: number) {
    return this.findPreparedDishEntityOrFail(id);
  }

  async findMealOrFail(id: number) {
    return this.buildMealResponse(await this.findPreparedMealEntityOrFail(id));
  }

  async findMealEntityOrFail(id: number) {
    return this.findPreparedMealEntityOrFail(id);
  }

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

  async buildResolvedProductPayload(
    requirements: Map<number, ResolvedProductRequirement>,
  ) {
    return Array.from(requirements.values())
      .sort((left, right) =>
        left.product.name.localeCompare(right.product.name, 'fr'),
      )
      .map(({ product, qtyNormalized }) => {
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
      });
  }

  async buildAggregateAvailability(
    requirements: Map<number, ResolvedProductRequirement>,
  ) {
    const productIds = Array.from(requirements.keys());
    const inventories = await this.inventoryRepo.find({
      order: { name: 'ASC', id: 'ASC' },
    });
    const inventoryProducts = productIds.length
      ? await this.inventoryProductRepo.find({
          where: { productId: In(productIds) },
          relations: { inventory: true },
        })
      : [];

    const stockByProductId = new Map<number, Map<number, number>>();
    productIds.forEach((productId) =>
      stockByProductId.set(productId, new Map()),
    );
    inventoryProducts.forEach((entry) => {
      const inventoryMap =
        stockByProductId.get(entry.productId) ?? new Map<number, number>();
      inventoryMap.set(
        entry.inventory.id,
        (inventoryMap.get(entry.inventory.id) ?? 0) +
          (entry.qtyOnHandNormalized ?? 0),
      );
      stockByProductId.set(entry.productId, inventoryMap);
    });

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
      const availableQtyNormalized = Array.from(
        productStockMap.values(),
      ).reduce((sum, value) => sum + value, 0);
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

    const stockByInventory = inventories.map((inventory) => {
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
        qtyAvailableNormalized: this.roundNumber(inventoryTotalAvailable),
        enoughStock: inventoryEnoughStock,
      };
    });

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

  private async buildDishResponse(dish: PreparedDish) {
    const hydratedDish = await this.findPreparedDishEntityOrFail(dish.id);
    const requirements = await this.resolveDishRequirements(hydratedDish, 1);
    const resolvedProducts =
      await this.buildResolvedProductPayload(requirements);
    const stock = await this.buildAggregateAvailability(requirements);

    return {
      id: hydratedDish.id,
      name: hydratedDish.name,
      items: hydratedDish.items,
      resolvedProducts,
      availability: stock.availability,
      createdAt: hydratedDish.createdAt,
      updatedAt: hydratedDish.updatedAt,
    };
  }

  private async buildMealResponse(meal: PreparedMeal) {
    const hydratedMeal = await this.findPreparedMealEntityOrFail(meal.id);
    const requirements = await this.resolveMealRequirements(hydratedMeal, 1);
    const resolvedProducts =
      await this.buildResolvedProductPayload(requirements);
    const stock = await this.buildAggregateAvailability(requirements);

    return {
      id: hydratedMeal.id,
      name: hydratedMeal.name,
      items: hydratedMeal.items,
      resolvedProducts,
      availability: stock.availability,
      createdAt: hydratedMeal.createdAt,
      updatedAt: hydratedMeal.updatedAt,
    };
  }

  private async buildDishItems(items: PreparedDishItemInputDto[]) {
    const normalizedItems = items.filter(
      (item) => item && Number(item.qty) > 0,
    );
    if (!normalizedItems.length) {
      throw new BadRequestException(
        'Prepared dish requires at least one product',
      );
    }

    const products = await this.getProductsByIdsOrFail(
      normalizedItems.map((item) => item.productId),
    );
    const productById = new Map(
      products.map((product) => [product.id, product]),
    );

    return normalizedItems.map((item) => {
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
    });
  }

  private async buildMealItems(items: PreparedMealItemInputDto[]) {
    const normalizedItems = items.filter(
      (item) => item && Number(item.qty) > 0,
    );
    if (!normalizedItems.length) {
      throw new BadRequestException('Prepared meal requires at least one line');
    }

    const productIds = normalizedItems
      .filter(
        (item) =>
          item.itemType === 'product' && typeof item.productId === 'number',
      )
      .map((item) => item.productId as number);
    const dishIds = normalizedItems
      .filter(
        (item) => item.itemType === 'dish' && typeof item.dishId === 'number',
      )
      .map((item) => item.dishId as number);

    const [products, dishes] = await Promise.all([
      productIds.length
        ? this.getProductsByIdsOrFail(productIds)
        : Promise.resolve([]),
      dishIds.length
        ? this.findPreparedDishesByIdsOrFail(dishIds)
        : Promise.resolve([]),
    ]);
    const productById = new Map(
      products.map((product) => [product.id, product]),
    );
    const dishById = new Map(dishes.map((dish) => [dish.id, dish]));

    return normalizedItems.map((item) => {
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
    });
  }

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
        nested.forEach(({ product, qtyNormalized }) =>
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

  private appendRequirement(
    target: Map<number, ResolvedProductRequirement>,
    product: Product,
    qtyNormalized: number,
  ) {
    const current = target.get(product.id);
    target.set(product.id, {
      product,
      qtyNormalized: (current?.qtyNormalized ?? 0) + qtyNormalized,
    });
  }

  private hasHydratedDishItems(dish: PreparedDish | null | undefined): boolean {
    return (
      Array.isArray(dish?.items) && dish.items.every((item) => !!item.product)
    );
  }

  private hasHydratedMealItems(meal: PreparedMeal | null | undefined): boolean {
    return (
      Array.isArray(meal?.items) &&
      meal.items.every((item) =>
        item.itemType === 'dish' ? !!item.dish : !!item.product,
      )
    );
  }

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

  private async findPreparedDishesByIdsOrFail(ids: number[]) {
    const uniqueIds = Array.from(new Set(ids));
    const dishes = await this.preparedDishRepo.find({
      where: { id: In(uniqueIds) },
      relations: {
        items: {
          product: true,
        },
      },
    });
    const foundIds = new Set(dishes.map((dish) => dish.id));
    const missing = uniqueIds.filter((id) => !foundIds.has(id));
    if (missing.length) {
      throw new NotFoundException(
        `PreparedDish with id ${missing.join(', ')} not found`,
      );
    }
    return dishes;
  }

  private async getProductsByIdsOrFail(ids: number[]) {
    const uniqueIds = Array.from(new Set(ids));
    const products = await this.productRepo.find({
      where: { id: In(uniqueIds) },
    });
    const foundIds = new Set(products.map((product) => product.id));
    const missing = uniqueIds.filter((id) => !foundIds.has(id));
    if (missing.length) {
      throw new NotFoundException(
        `Product with id ${missing.join(', ')} not found`,
      );
    }
    return products;
  }

  private parseRequiredString(value: unknown, field: string): string {
    if (typeof value !== 'string' || value.trim() === '') {
      throw new BadRequestException(`${field} must be a non-empty string`);
    }

    return value.trim();
  }

  private getDefaultInputUnit(quantityUnit: string | null) {
    if (
      quantityUnit === 'mg' ||
      quantityUnit === 'g' ||
      quantityUnit === 'kg'
    ) {
      return ProductQuantityInputUnit.G;
    }

    if (quantityUnit === 'ml' || quantityUnit === 'l') {
      return ProductQuantityInputUnit.ML;
    }

    return ProductQuantityInputUnit.UNIT;
  }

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

  private roundNumber(value: number) {
    return Math.round(value * 100) / 100;
  }
}
