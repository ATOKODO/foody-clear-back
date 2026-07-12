import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ProductQuantityInputUnit } from 'src/product/enums/product-quantity-input-unit.enum';
import { QuantityUnit } from 'src/product/enums/quantity-unit.enum';
import { Product } from 'src/product/entities/product.entity';
import { Inventory } from 'src/inventory/entities/inventory.entity';
import { InventoryProduct } from 'src/inventory/entities/inventory-product.entity';
import { PreparedDish } from './entities/prepared-dish.entity';
import { PreparedDishItem } from './entities/prepared-dish-item.entity';
import { PreparedMeal } from './entities/prepared-meal.entity';
import { PreparedMealItem } from './entities/prepared-meal-item.entity';
import { MealPrepService } from './meal-prep.service';

describe('MealPrepService', () => {
  let service: MealPrepService;
  let preparedDishRepo: Record<string, jest.Mock>;
  let preparedDishItemRepo: Record<string, jest.Mock>;
  let preparedMealRepo: Record<string, jest.Mock>;
  let preparedMealItemRepo: Record<string, jest.Mock>;
  let productRepo: Record<string, jest.Mock>;
  let inventoryRepo: Record<string, jest.Mock>;
  let inventoryProductRepo: Record<string, jest.Mock>;
  let shoppingListService: Record<string, jest.Mock>;

  const massProduct = (overrides: Partial<Product> = {}) =>
    ({
      id: 1,
      name: 'Rice',
      quantityUnit: 'g',
      quantityNormalized: 100,
      portionUnit: null,
      portionQuantityNormalized: null,
      nutritionValues: [],
      ...overrides,
    }) as Product;

  const unitProduct = (overrides: Partial<Product> = {}) =>
    massProduct({
      id: 2,
      name: 'Egg',
      quantityUnit: QuantityUnit.UNIT,
      quantityNormalized: 60,
      ...overrides,
    });

  const dish = (overrides: Partial<PreparedDish> = {}) =>
    ({
      id: 10,
      name: 'Rice bowl',
      items: [
        {
          id: 100,
          product: massProduct(),
          productId: 1,
          qty: 100,
          qtyUnit: ProductQuantityInputUnit.G,
          qtyNormalized: 100,
        },
      ],
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-02T00:00:00.000Z'),
      ...overrides,
    }) as PreparedDish;

  const meal = (overrides: Partial<PreparedMeal> = {}) =>
    ({
      id: 20,
      name: 'Dinner',
      items: [
        {
          id: 200,
          itemType: 'product',
          product: unitProduct(),
          productId: 2,
          dish: null,
          dishId: null,
          qty: 2,
          qtyUnit: ProductQuantityInputUnit.UNIT,
          qtyNormalized: 120,
        },
        {
          id: 201,
          itemType: 'dish',
          product: null,
          productId: null,
          dish: dish(),
          dishId: 10,
          qty: 2,
          qtyUnit: ProductQuantityInputUnit.UNIT,
          qtyNormalized: 2,
        },
      ],
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-02T00:00:00.000Z'),
      ...overrides,
    }) as PreparedMeal;

  beforeEach(() => {
    jest.clearAllMocks();
    preparedDishRepo = {
      find: jest.fn(),
      findOne: jest.fn(),
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => ({ id: 10, ...value })),
      delete: jest.fn(),
    };
    preparedDishItemRepo = {
      create: jest.fn((value) => value),
      delete: jest.fn(),
    };
    preparedMealRepo = {
      find: jest.fn(),
      findOne: jest.fn(),
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => ({ id: 20, ...value })),
      delete: jest.fn(),
    };
    preparedMealItemRepo = {
      create: jest.fn((value) => value),
      delete: jest.fn(),
    };
    productRepo = { find: jest.fn() };
    inventoryRepo = { find: jest.fn().mockResolvedValue([{ id: 1, name: 'Home' }]) };
    inventoryProductRepo = { find: jest.fn().mockResolvedValue([]) };
    shoppingListService = { create: jest.fn(async (value) => value) };

    service = new MealPrepService(
      preparedDishRepo as never,
      preparedDishItemRepo as never,
      preparedMealRepo as never,
      preparedMealItemRepo as never,
      productRepo as never,
      inventoryRepo as never,
      inventoryProductRepo as never,
      shoppingListService as never,
    );
  });

  it('creates, reads, updates, and deletes dishes', async () => {
    const hydrated = dish();
    preparedDishRepo.find.mockResolvedValue([hydrated]);
    preparedDishRepo.findOne.mockResolvedValue(hydrated);
    productRepo.find.mockResolvedValue([massProduct()]);
    await expect(service.findAllDishes()).resolves.toEqual([
      expect.objectContaining({ id: 10, name: 'Rice bowl' }),
    ]);

    preparedDishRepo.save.mockResolvedValue({ id: 10 });
    await expect(
      service.createDish({
        name: '  Bowl ',
        items: [{ productId: 1, qty: 2, qtyUnit: ProductQuantityInputUnit.UNIT }],
      } as any),
    ).resolves.toEqual(expect.objectContaining({ id: 10 }));
    expect(preparedDishRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Bowl' }),
    );
    expect(preparedDishItemRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({ productId: 1, qtyNormalized: 200 }),
    );

    preparedDishRepo.findOne.mockResolvedValue(hydrated);
    await expect(
      service.updateDish(10, {
        name: '  Updated bowl ',
        items: [{ productId: 1, qty: 50, qtyUnit: ProductQuantityInputUnit.G }],
      } as any),
    ).resolves.toEqual(expect.objectContaining({ id: 10 }));
    expect(hydrated.name).toBe('Updated bowl');
    expect(preparedDishItemRepo.delete).toHaveBeenCalledWith({ dishId: 10 });

    preparedDishRepo.delete.mockResolvedValue({ affected: 1 });
    await expect(service.removeDish(10)).resolves.toBeUndefined();
    preparedDishRepo.delete.mockResolvedValue({ affected: 0 });
    await expect(service.removeDish(10)).rejects.toThrow(NotFoundException);
  });

  it('creates, reads, updates, and deletes meals with product and dish lines', async () => {
    const hydrated = meal();
    preparedMealRepo.find.mockResolvedValue([hydrated]);
    preparedMealRepo.findOne.mockResolvedValue(hydrated);
    productRepo.find.mockResolvedValue([unitProduct()]);
    preparedDishRepo.find.mockResolvedValue([dish()]);
    await expect(service.findAllMeals()).resolves.toEqual([
      expect.objectContaining({ id: 20, name: 'Dinner' }),
    ]);

    preparedMealRepo.save.mockResolvedValue({ id: 20 });
    await expect(
      service.createMeal({
        name: ' Dinner ',
        items: [
          { itemType: 'product', productId: 2, qty: 2 },
          { itemType: 'dish', dishId: 10, qty: 1 },
        ],
      } as any),
    ).resolves.toEqual(expect.objectContaining({ id: 20 }));
    expect(preparedMealItemRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({ itemType: 'dish', dishId: 10 }),
    );

    await expect(
      service.updateMeal(20, {
        name: '  Updated dinner ',
        items: [{ itemType: 'product', productId: 2, qty: 1 }],
      } as any),
    ).resolves.toEqual(expect.objectContaining({ id: 20 }));
    expect(hydrated.name).toBe('Updated dinner');
    expect(preparedMealItemRepo.delete).toHaveBeenCalledWith({ mealId: 20 });

    preparedMealRepo.delete.mockResolvedValue({ affected: 1 });
    await expect(service.removeMeal(20)).resolves.toBeUndefined();
    preparedMealRepo.delete.mockResolvedValue({ affected: 0 });
    await expect(service.removeMeal(20)).rejects.toThrow(NotFoundException);
  });

  it('resolves requirements and builds deterministic product payloads', async () => {
    const product = massProduct({ id: 3, name: 'A product' });
    const requirements = await service.resolveTemplateItemRequirements({
      itemType: 'product',
      qty: 2,
      qtyUnit: ProductQuantityInputUnit.G,
      product,
    });
    expect(requirements.get(3)).toEqual({ product, qtyNormalized: 2 });

    const dishRequirements = await service.resolveTemplateItemRequirements({
      itemType: 'dish',
      qty: 2,
      dish: dish({ items: [{ ...dish().items[0], product }] as any }),
    });
    expect(dishRequirements.get(3)?.qtyNormalized).toBe(200);

    const mealRequirements = await service.resolveTemplateItemRequirements({
      itemType: 'meal',
      qty: 3,
      meal: meal(),
    });
    expect(mealRequirements.get(1)?.qtyNormalized).toBe(600);
    expect(mealRequirements.get(2)?.qtyNormalized).toBe(360);

    await expect(
      service.resolveTemplateItemRequirements({ itemType: 'dish', qty: 1 }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.resolveTemplateItemRequirements({ itemType: 'meal', qty: 1 }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.resolveTemplateItemRequirements({ itemType: 'product', qty: 1 }),
    ).rejects.toThrow(BadRequestException);

    const payload = await service.buildResolvedProductPayload(
      new Map([
        [2, { product: unitProduct(), qtyNormalized: 120 }],
        [1, { product: massProduct(), qtyNormalized: 50 }],
      ]) as any,
    );
    expect(payload.map((item) => item.productName)).toEqual(['Egg', 'Rice']);
    expect(payload[0].qty).toBe(2);
    expect(payload[1].qtyNormalized).toBe(50);
  });

  it('calculates aggregate availability per product and inventory', async () => {
    inventoryRepo.find.mockResolvedValue([
      { id: 1, name: 'Home' },
      { id: 2, name: 'Office' },
    ]);
    inventoryProductRepo.find.mockResolvedValue([
      {
        productId: 1,
        qtyOnHandNormalized: 80,
        inventory: { id: 1, name: 'Home' },
      },
      {
        productId: 1,
        qtyOnHandNormalized: 50,
        inventory: { id: 2, name: 'Office' },
      },
      {
        productId: 2,
        qtyOnHandNormalized: 0,
        inventory: { id: 1, name: 'Home' },
      },
    ]);
    const result = await service.buildAggregateAvailability(
      new Map([
        [1, { product: massProduct(), qtyNormalized: 100 }],
        [2, { product: unitProduct(), qtyNormalized: 1 }],
      ]) as any,
    );
    expect(result.availability).toEqual(
      expect.objectContaining({ isInStock: false, maxPreparations: 0 }),
    );
    expect(result.availability.missingProducts).toHaveLength(1);
    expect(result.stockByInventory).toEqual([
      expect.objectContaining({ inventoryId: 1, qtyAvailableNormalized: 80 }),
      expect.objectContaining({ inventoryId: 2, qtyAvailableNormalized: 50 }),
    ]);
    await expect(service.buildAggregateAvailability(new Map() as any)).resolves.toEqual(
      expect.objectContaining({
        availability: expect.objectContaining({ isInStock: true, maxPreparations: 0 }),
      }),
    );
  });

  it('builds shopping lists from dishes and meals', async () => {
    const currentDish = dish();
    const currentMeal = meal();
    preparedDishRepo.findOne.mockResolvedValue(currentDish);
    preparedMealRepo.findOne.mockResolvedValue(currentMeal);
    await expect(
      service.createShoppingListFromDish(10, { name: '  Dish buys ' } as any),
    ).resolves.toEqual(
      expect.objectContaining({ name: 'Dish buys', items: [expect.objectContaining({ productId: 1, qty: 1 })] }),
    );
    await expect(
      service.createShoppingListFromMeal(20, {} as any),
    ).resolves.toEqual(
      expect.objectContaining({
        name: 'Dinner - achats',
        items: expect.arrayContaining([
          expect.objectContaining({ productId: 1 }),
          expect.objectContaining({ productId: 2 }),
        ]),
      }),
    );
    expect(shoppingListService.create).toHaveBeenCalledTimes(2);
    await expect(service.findDishOrFail(10)).resolves.toEqual(
      expect.objectContaining({ id: 10 }),
    );
    await expect(service.findDishEntityOrFail(10)).resolves.toBe(currentDish);
    await expect(service.findMealOrFail(20)).resolves.toEqual(
      expect.objectContaining({ id: 20 }),
    );
    await expect(service.findMealEntityOrFail(20)).resolves.toBe(currentMeal);
  });

  it('rejects malformed dish and meal inputs and missing relations', async () => {
    productRepo.find.mockResolvedValue([massProduct()]);
    await expect(
      service.createDish({ name: 'bad', items: [] } as any),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.createDish({ name: 'bad', items: [{ productId: 99, qty: 1 }] } as any),
    ).rejects.toThrow(NotFoundException);
    await expect(
      service.createMeal({ name: 'bad', items: [] } as any),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.createMeal({ name: 'bad', items: [{ itemType: 'product', qty: 1 }] } as any),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.createMeal({ name: 'bad', items: [{ itemType: 'dish', qty: 1 }] } as any),
    ).rejects.toThrow(BadRequestException);

    productRepo.find.mockResolvedValue([]);
    await expect(
      service.createMeal({ name: 'bad', items: [{ itemType: 'product', productId: 99, qty: 1 }] } as any),
    ).rejects.toThrow(NotFoundException);
    preparedDishRepo.find.mockResolvedValue([]);
    await expect(
      service.createMeal({ name: 'bad', items: [{ itemType: 'dish', dishId: 99, qty: 1 }] } as any),
    ).rejects.toThrow(NotFoundException);

    preparedDishRepo.findOne.mockResolvedValue(null);
    await expect(service.findDishEntityOrFail(999)).rejects.toThrow(NotFoundException);
    preparedMealRepo.findOne.mockResolvedValue(null);
    await expect(service.findMealEntityOrFail(999)).rejects.toThrow(NotFoundException);

    const missingDishMeal = meal({
      items: [{ id: 1, itemType: 'dish', qty: 1, dish: null }] as any,
    });
    preparedMealRepo.findOne.mockResolvedValue(missingDishMeal);
    await expect(
      service.resolveTemplateItemRequirements({
        itemType: 'meal',
        qty: 1,
        meal: missingDishMeal,
      }),
    ).rejects.toThrow(BadRequestException);
    const missingProductMeal = meal({
      items: [{ id: 1, itemType: 'product', qty: 1, product: null }] as any,
    });
    preparedMealRepo.findOne.mockResolvedValue(missingProductMeal);
    await expect(
      service.resolveTemplateItemRequirements({
        itemType: 'meal',
        qty: 1,
        meal: missingProductMeal,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('covers missing mapped products and volume default units', async () => {
    jest
      .spyOn(service as any, 'getProductsByIdsOrFail')
      .mockResolvedValue([massProduct({ id: 2 })]);
    await expect(
      (service as any).buildDishItems([{ productId: 1, qty: 1 }]),
    ).rejects.toThrow(NotFoundException);

    (service as any).getProductsByIdsOrFail.mockResolvedValue([]);
    await expect(
      (service as any).buildMealItems([{ itemType: 'product', productId: 1, qty: 1 }]),
    ).rejects.toThrow(NotFoundException);

    jest
      .spyOn(service as any, 'findPreparedDishesByIdsOrFail')
      .mockResolvedValue([]);
    await expect(
      (service as any).buildMealItems([{ itemType: 'dish', dishId: 1, qty: 1 }]),
    ).rejects.toThrow(NotFoundException);

    expect((service as any).getDefaultInputUnit('ml')).toBe(ProductQuantityInputUnit.ML);
  });
});
