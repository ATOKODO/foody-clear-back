import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Product } from 'src/product/entities/product.entity';
import { ProductQuantityInputUnit } from 'src/product/enums/product-quantity-input-unit.enum';
import { QuantityUnit } from 'src/product/enums/quantity-unit.enum';
import { NutritionKey } from 'src/nutrition-value/enums/nutrition-key.enum';
import { NutritionReference } from 'src/nutrition-value/enums/nutrition-reference.enum';
import { NutritionUnit } from 'src/nutrition-value/enums/nutrition-unit.enum';
import { Slot } from 'src/slot/entities/slot.entity';
import { Template } from './entities/template.entity';
import { TemplateItem } from './entities/template-item.entity';
import { TemplateService } from './template.service';

describe('TemplateService', () => {
  let service: TemplateService;
  let templateRepo: Record<string, jest.Mock>;
  let templateItemRepo: Record<string, jest.Mock>;
  let productRepo: Record<string, jest.Mock>;
  let slotRepo: Record<string, jest.Mock>;
  let inventoryRepo: Record<string, jest.Mock>;
  let inventoryProductRepo: Record<string, jest.Mock>;
  let daySetRepo: Record<string, jest.Mock>;
  let mealPrepService: Record<string, jest.Mock>;
  let query: Record<string, jest.Mock>;

  const product = (overrides: Partial<Product> = {}) =>
    ({
      id: 1,
      name: 'Rice',
      quantityUnit: QuantityUnit.G,
      quantityNormalized: 100,
      nutritionValues: [
        {
          nutritionKey: NutritionKey.PROTEIN,
          amount: 8,
          unit: NutritionUnit.G,
          reference: NutritionReference.PER_100G,
        },
      ],
      ...overrides,
    }) as Product;

  const slot = (overrides: Partial<Slot> = {}) =>
    ({
      id: 4,
      key: 'lunch',
      title: 'Lunch',
      sortOrder: 2,
      startTime: '12:00:00',
      endTime: '14:00:00',
      nutritionValues: [
        {
          nutritionKey: NutritionKey.PROTEIN,
          amount: 20,
          unit: NutritionUnit.G,
          reference: NutritionReference.PER_100G,
        },
      ],
      ...overrides,
    }) as Slot;

  const templateItem = (overrides: Partial<TemplateItem> = {}) =>
    ({
      id: 11,
      template: { id: 1 },
      itemType: 'product',
      product: product(),
      productId: 1,
      dish: null,
      dishId: null,
      meal: null,
      mealId: null,
      qty: 2,
      qtyUnit: ProductQuantityInputUnit.G,
      qtyNormalized: 2,
      slot: slot(),
      slotKey: 'lunch',
      preferredTime: '12:30:00',
      ...overrides,
    }) as TemplateItem;

  const template = (overrides: Partial<Template> = {}) => ({
    id: 1,
    title: 'Week',
    items: [templateItem()],
    ...overrides,
  });

  const setupTemplateQuery = (templates: Template[] = [template()]) => {
    query.getMany.mockResolvedValue(templates);
    templateItemRepo.find.mockResolvedValue(
      templates.flatMap((current) => current.items ?? []),
    );
  };

  beforeEach(() => {
    jest.clearAllMocks();
    query = {
      select: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getMany: jest.fn(),
    };
    templateRepo = {
      createQueryBuilder: jest.fn().mockReturnValue(query),
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => value),
      delete: jest.fn(),
    };
    templateItemRepo = {
      find: jest.fn(),
      findOne: jest.fn(),
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => value),
      remove: jest.fn(),
    };
    productRepo = { findOne: jest.fn() };
    slotRepo = { findOne: jest.fn() };
    inventoryRepo = {
      find: jest.fn().mockResolvedValue([{ id: 1, name: 'Home' }]),
    };
    inventoryProductRepo = {
      find: jest
        .fn()
        .mockResolvedValue([
          { productId: 1, inventoryId: 1, qtyOnHandNormalized: 10 },
        ]),
    };
    daySetRepo = { findOne: jest.fn() };
    mealPrepService = {
      findDishEntityOrFail: jest.fn(),
      findMealEntityOrFail: jest.fn(),
      resolveTemplateItemRequirements: jest.fn(async (item) =>
        item.product
          ? new Map([
              [
                item.product.id,
                {
                  product: item.product,
                  qtyNormalized: item.qtyNormalized ?? item.qty,
                },
              ],
            ])
          : new Map(),
      ),
      buildResolvedProductPayload: jest.fn((requirements) =>
        Array.from(requirements.values()).map(
          ({ product: currentProduct, qtyNormalized }) => ({
            productId: currentProduct.id,
            productName: currentProduct.name,
            qty: qtyNormalized,
            qtyUnit: ProductQuantityInputUnit.G,
            qtyNormalized,
            product: currentProduct,
          }),
        ),
      ),
    };
    setupTemplateQuery();
    productRepo.findOne.mockResolvedValue(product());
    slotRepo.findOne.mockResolvedValue(slot());
    daySetRepo.findOne.mockResolvedValue({
      id: 2,
      title: 'Day set',
      slots: [slot()],
      nutritionValues: [],
    });
    service = new TemplateService(
      templateRepo as never,
      templateItemRepo as never,
      productRepo as never,
      slotRepo as never,
      inventoryRepo as never,
      inventoryProductRepo as never,
      daySetRepo as never,
      mealPrepService as never,
    );
  });

  it('creates, lists, fetches, updates, and deletes templates', async () => {
    const created = template({ id: 9, title: 'New', items: [] });
    templateRepo.save.mockResolvedValue(created);
    await expect(service.create({ title: '  New ' } as any)).resolves.toEqual(
      expect.objectContaining({ title: 'New', id: 9 }),
    );

    setupTemplateQuery([template()]);
    await expect(service.findAll()).resolves.toEqual([
      expect.objectContaining({ id: 1, title: 'Week' }),
    ]);
    await expect(service.findOne(1)).resolves.toEqual(
      expect.objectContaining({ id: 1, title: 'Week' }),
    );
    await expect(service.findOne(1, 2)).resolves.toEqual(
      expect.objectContaining({
        comparisonDaySet: expect.objectContaining({ id: 2 }),
      }),
    );

    const loaded = template();
    setupTemplateQuery([loaded]);
    templateRepo.save.mockResolvedValue(loaded);
    await expect(
      service.update(1, { title: '  Updated ' } as any),
    ).resolves.toEqual(expect.objectContaining({ title: 'Updated' }));
    expect(loaded.title).toBe('Updated');
    await expect(service.update(1, {} as any)).resolves.toBeDefined();

    templateRepo.delete.mockResolvedValue({ affected: 1 });
    await expect(service.remove(1)).resolves.toBeUndefined();
    templateRepo.delete.mockResolvedValue({ affected: 0 });
    await expect(service.remove(1)).rejects.toThrow(NotFoundException);
    query.getMany.mockResolvedValue([]);
    await expect(service.findOne(99)).rejects.toThrow(NotFoundException);
    daySetRepo.findOne.mockResolvedValue(null);
    await expect(service.findOne(1, 99)).rejects.toThrow(NotFoundException);
  });

  it('creates each template item type and resolves slots and times', async () => {
    const current = template({ items: [] });
    setupTemplateQuery([current]);
    const dish = { id: 20, name: 'Soup', items: [] };
    const meal = { id: 30, name: 'Dinner', items: [] };
    mealPrepService.findDishEntityOrFail.mockResolvedValue(dish);
    mealPrepService.findMealEntityOrFail.mockResolvedValue(meal);

    await expect(
      service.createItem(1, {
        itemType: 'product',
        productId: 1,
        qty: 2,
        slotId: 4,
        preferredTime: '12:30',
      } as any),
    ).resolves.toBeDefined();
    expect(templateItemRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        itemType: 'product',
        qtyNormalized: 2,
        slotKey: 'lunch',
      }),
    );

    setupTemplateQuery([current]);
    await expect(
      service.createItem(1, {
        itemType: 'dish',
        dishId: 20,
        qty: 1,
        qtyUnit: ProductQuantityInputUnit.UNIT,
        slotKey: '  dinner ',
      } as any),
    ).resolves.toBeDefined();
    expect(templateItemRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        itemType: 'dish',
        dishId: 20,
        slotKey: 'dinner',
      }),
    );

    setupTemplateQuery([current]);
    await expect(
      service.createItem(1, {
        itemType: 'meal',
        mealId: 30,
        qty: 2,
      } as any),
    ).resolves.toBeDefined();
    expect(templateItemRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        itemType: 'meal',
        mealId: 30,
        qtyNormalized: 2,
      }),
    );

    await expect(
      service.createItem(1, {
        itemType: 'product',
        qty: 0,
        productId: 1,
      } as any),
    ).rejects.toThrow(BadRequestException);
    productRepo.findOne.mockResolvedValue(null);
    await expect(
      service.createItem(1, {
        itemType: 'product',
        qty: 1,
        productId: 99,
      } as any),
    ).rejects.toThrow(NotFoundException);
    await expect(
      service.createItem(1, {
        itemType: 'product',
        qty: 1,
        productId: 99,
      } as any),
    ).rejects.toThrow(NotFoundException);
    slotRepo.findOne.mockResolvedValue(null);
    await expect(
      service.createItem(1, {
        itemType: 'product',
        qty: 1,
        productId: 1,
        slotId: 99,
      } as any),
    ).rejects.toThrow(NotFoundException);
  });

  it('updates item quantity, type, slots, and preferred time', async () => {
    const current = template();
    const item = templateItem();
    setupTemplateQuery([current]);
    templateItemRepo.findOne.mockResolvedValue(item);
    const dish = { id: 20, name: 'Soup', items: [] };
    const meal = { id: 30, name: 'Dinner', items: [] };
    mealPrepService.findDishEntityOrFail.mockResolvedValue(dish);
    mealPrepService.findMealEntityOrFail.mockResolvedValue(meal);

    await expect(
      service.updateItem(1, 11, {
        qty: 3,
        qtyUnit: ProductQuantityInputUnit.G,
        itemType: 'product',
        productId: 1,
        slotId: null,
        slotKey: '  custom ',
        preferredTime: '08:10:15',
      } as any),
    ).resolves.toBeDefined();
    expect(item).toEqual(
      expect.objectContaining({
        itemType: 'product',
        qty: 3,
        productId: 1,
        slot: null,
        slotKey: 'custom',
        preferredTime: '08:10:15',
      }),
    );

    setupTemplateQuery([current]);
    templateItemRepo.findOne.mockResolvedValue(item);
    await service.updateItem(1, 11, {
      itemType: 'dish',
      dishId: 20,
      slotId: 4,
    } as any);
    expect(item).toEqual(
      expect.objectContaining({ itemType: 'dish', dishId: 20, slot: slot() }),
    );

    setupTemplateQuery([current]);
    templateItemRepo.findOne.mockResolvedValue(item);
    await service.updateItem(1, 11, { itemType: 'meal', mealId: 30 } as any);
    expect(item).toEqual(
      expect.objectContaining({ itemType: 'meal', mealId: 30, meal }),
    );

    setupTemplateQuery([current]);
    templateItemRepo.findOne.mockResolvedValue(item);
    await expect(service.removeItem(1, 11)).resolves.toBeDefined();
    expect(templateItemRepo.remove).toHaveBeenCalledWith(item);

    templateItemRepo.findOne.mockResolvedValue({
      ...item,
      template: { id: 99 },
    });
    await expect(service.removeItem(1, 11)).rejects.toThrow(NotFoundException);
    templateItemRepo.findOne.mockResolvedValue(null);
    await expect(service.updateItem(1, 99, {} as any)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('checks template slots against a day set', async () => {
    await expect(
      service.ensureTemplateSlotsMatchDaySet(1, null),
    ).resolves.toBeUndefined();
    await expect(
      service.ensureTemplateSlotsMatchDaySet(1, {
        id: 2,
        slots: [slot()],
      } as any),
    ).resolves.toBeUndefined();
    await expect(
      service.ensureTemplateSlotsMatchDaySet(1, {
        id: 2,
        slots: [],
      } as any),
    ).rejects.toThrow(BadRequestException);
  });

  it('aggregates nutrition and stock availability for a template response', async () => {
    const current = template({
      items: [
        templateItem(),
        templateItem({
          id: 12,
          product: null,
          productId: null,
          dish: { id: 20, name: 'Soup', items: [] } as any,
          dishId: 20,
          itemType: 'dish',
          slot: null,
          slotKey: 'breakfast',
          nutritionValue: undefined,
        } as any),
      ],
    });
    setupTemplateQuery([current]);
    mealPrepService.resolveTemplateItemRequirements
      .mockImplementationOnce(
        async () => new Map([[1, { product: product(), qtyNormalized: 50 }]]),
      )
      .mockImplementationOnce(
        async () => new Map([[1, { product: product(), qtyNormalized: 100 }]]),
      );
    mealPrepService.buildResolvedProductPayload.mockImplementation(
      (requirements) =>
        Array.from(requirements.values()).map(
          ({ product: currentProduct, qtyNormalized }) => ({
            productId: currentProduct.id,
            productName: currentProduct.name,
            qty: qtyNormalized,
            qtyUnit: ProductQuantityInputUnit.G,
            qtyNormalized,
            product: currentProduct,
          }),
        ),
    );
    inventoryProductRepo.find.mockResolvedValue([
      { productId: 1, inventoryId: 1, qtyOnHandNormalized: 80 },
    ]);
    const response = await service.findOne(1, 2);
    expect(response).toEqual(
      expect.objectContaining({
        items: expect.arrayContaining([
          expect.objectContaining({
            displayName: 'Rice',
            stockAvailability: expect.objectContaining({ enoughStock: true }),
          }),
          expect.objectContaining({
            displayName: 'Soup',
            slotKey: 'breakfast',
          }),
        ]),
        totalsMacros: expect.objectContaining({ targetSource: 'daySet' }),
      }),
    );
  });

  it('covers validation, nutrition conversion, and helper edge cases', async () => {
    const helpers = service as any;
    expect(helpers.parseItemType(undefined, 'type')).toBe('product');
    expect(helpers.parseItemType('meal', 'type')).toBe('meal');
    expect(() => helpers.parseItemType('bad', 'type')).toThrow(
      BadRequestException,
    );
    expect(helpers.parseRequiredString('  ok ', 'value')).toBe('ok');
    expect(() => helpers.parseRequiredString('', 'value')).toThrow(
      BadRequestException,
    );
    expect(() => helpers.parseRequiredString(1, 'value')).toThrow(
      BadRequestException,
    );
    expect(helpers.parsePositiveInt('2', 'id')).toBe(2);
    expect(() => helpers.parsePositiveInt(0, 'id')).toThrow(
      BadRequestException,
    );
    expect(helpers.parsePositiveNumber('2.5', 'qty')).toBe(2.5);
    expect(() => helpers.parsePositiveNumber(0, 'qty')).toThrow(
      BadRequestException,
    );
    expect(helpers.parseNullableString(null, 'key')).toBeNull();
    expect(helpers.parseNullableString('  key ', 'key')).toBe('key');
    expect(helpers.parseNullableString(' ', 'key')).toBeNull();
    expect(() => helpers.parseNullableString(1, 'key')).toThrow(
      BadRequestException,
    );
    expect(helpers.parseQtyUnit(ProductQuantityInputUnit.G, 'unit')).toBe(
      ProductQuantityInputUnit.G,
    );
    expect(() => helpers.parseQtyUnit('invalid', 'unit')).toThrow(
      BadRequestException,
    );
    expect(helpers.parsePreferredTime(undefined)).toBe('06:00:00');
    expect(helpers.parsePreferredTime(' 12:15 ')).toBe('12:15:00');
    expect(() => helpers.parsePreferredTime('25:00')).toThrow(
      BadRequestException,
    );
    expect(
      helpers.resolveStoredSlotKey({ slot: null, slotKey: ' lunch ' }),
    ).toBe('lunch');
    expect(
      helpers.resolveStoredSlotKey({ slot: null, slotKey: ' ' }),
    ).toBeNull();
    expect(
      helpers.resolveTemplateItemDisplayName({
        product: null,
        dish: null,
        meal: null,
      }),
    ).toBe('Element sans nom');

    const nutritionValues = [
      {
        nutritionKey: NutritionKey.PROTEIN,
        amount: 10,
        unit: NutritionUnit.G,
        reference: NutritionReference.PER_100G,
      },
      {
        nutritionKey: NutritionKey.ENERGY_KCAL,
        amount: 100,
        unit: NutritionUnit.KCAL,
        reference: NutritionReference.PER_100G,
      },
      {
        nutritionKey: NutritionKey.ENERGY_KJ,
        amount: 418.4,
        unit: NutritionUnit.KJ,
        reference: NutritionReference.PER_100G,
      },
      {
        nutritionKey: NutritionKey.FAT,
        amount: 1000,
        unit: NutritionUnit.MG,
        reference: NutritionReference.PER_100G,
      },
      {
        nutritionKey: null,
        amount: 1,
        unit: NutritionUnit.G,
        reference: NutritionReference.PER_100G,
      },
      {
        nutritionKey: NutritionKey.SALT,
        amount: 1,
        unit: null,
        reference: NutritionReference.PER_100G,
      },
    ];
    expect(helpers.extractNutritionTotals(nutritionValues)).toEqual(
      expect.objectContaining({
        proteins: 10,
        energyKcal: 100,
        energyKj: 418.4,
        lipids: 1,
      }),
    );
    expect(helpers.computeItemNutritionValue(product(), 50)).toEqual(
      expect.objectContaining({ proteins: 4 }),
    );
    expect(
      helpers.computeRequirementsNutritionValue(
        new Map([[1, { product: product(), qtyNormalized: 50 }]]),
      ),
    ).toEqual(expect.objectContaining({ proteins: 4 }));

    expect(helpers.aggregateNutrition([], ['proteins'])).toEqual({
      totals: { proteins: 0 },
      incompleteNutritionKeys: [],
    });
    expect(
      helpers.aggregateNutrition([
        { nutritionValue: { proteins: 2 } },
        { nutritionValue: {} },
      ]),
    ).toEqual(
      expect.objectContaining({
        totals: { proteins: 'donnee incomplete' },
        incompleteNutritionKeys: ['proteins'],
      }),
    );
    expect(
      helpers.computeDeltaToTargets(
        { proteins: 'donnee incomplete' },
        { proteins: 10 },
      ),
    ).toEqual({ proteins: 'donnee incomplete' });
    expect(
      helpers.computeDeltaToTargets({ proteins: 12 }, { proteins: 10 }),
    ).toEqual({ proteins: 2 });
    expect(helpers.computeDeltaToTargets({}, null)).toBeNull();
    expect(helpers.toNutritionResponseKey('CUSTOM_KEY')).toBe('customKey');
    expect(helpers.toNutritionResponseKey(null)).toBeNull();
    expect(
      helpers.sortNutritionResponseKeys(['z', 'proteins', 'energyKcal', 'z']),
    ).toEqual(['energyKcal', 'proteins', 'z']);
    expect(helpers.asNullableNutritionTotals({})).toBeNull();
    expect(helpers.asNullableNutritionTotals({ proteins: 1 })).toEqual({
      proteins: 1,
    });
    expect(
      helpers.computeScaledAmount(
        { amount: 10, reference: NutritionReference.PER_100G },
        2,
      ),
    ).toBe(0.2);
    expect(helpers.getReferenceDivisor(NutritionReference.PER_100ML)).toBe(100);
    await expect(
      helpers.updateProductTemplateItem(
        { qty: 1, qtyUnit: ProductQuantityInputUnit.G, product: null },
        {},
      ),
    ).rejects.toThrow(BadRequestException);
    await expect(
      helpers.updateDishTemplateItem({ qty: 1, dish: null }, {}),
    ).rejects.toThrow(BadRequestException);
    await expect(
      helpers.updateMealTemplateItem({ qty: 1, meal: null }, {}),
    ).rejects.toThrow(BadRequestException);
    const slotlessItem = { slot: slot(), slotKey: 'lunch' } as any;
    await helpers.updateTemplateItemSlot(slotlessItem, { slotId: null });
    expect(slotlessItem).toEqual(
      expect.objectContaining({ slot: null, slotKey: null }),
    );
    expect(
      helpers.resolveStoredQtyNormalized({
        product: product({ quantityUnit: QuantityUnit.G }),
        qty: 2,
        qtyUnit: null,
        qtyNormalized: null,
      }),
    ).toBe(2);
    expect(() => helpers.parsePreferredTime(123)).toThrow(BadRequestException);
  });
});
