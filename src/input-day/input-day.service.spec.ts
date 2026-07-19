import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Product } from 'src/product/entities/product.entity';
import { NutritionKey } from 'src/nutrition-value/enums/nutrition-key.enum';
import { NutritionReference } from 'src/nutrition-value/enums/nutrition-reference.enum';
import { NutritionUnit } from 'src/nutrition-value/enums/nutrition-unit.enum';
import { PortionUnit } from 'src/product/enums/portion-unit.enum';
import { ProductQuantityInputUnit } from 'src/product/enums/product-quantity-input-unit.enum';
import { QuantityUnit } from 'src/product/enums/quantity-unit.enum';
import { ExternalMealEntryPaymentStatus } from './enums/external-meal-entry-payment-status.enum';
import { InputDayService } from './input-day.service';
import { TypeOrmPlanningReadModel } from 'src/contexts/planning/infrastructure/read-models/typeorm-planning-read-model';
import { TypeOrmTransactionContext } from 'src/shared/infrastructure/typeorm/typeorm-transaction-context';

function createAssignmentQueryBuilder(assignment: unknown) {
  return {
    leftJoinAndSelect: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    addOrderBy: jest.fn().mockReturnThis(),
    getOne: jest.fn().mockResolvedValue(assignment),
  };
}

function createItemsQueryBuilder(items: unknown[] = []) {
  return {
    leftJoinAndSelect: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    getMany: jest.fn().mockResolvedValue(items),
  };
}

function createInputDayQueryBuilder(items: unknown[] = []) {
  return {
    leftJoinAndSelect: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    addOrderBy: jest.fn().mockReturnThis(),
    getMany: jest.fn().mockResolvedValue(items),
  };
}

function nutritionValue(nutritionKey: NutritionKey, amount: number) {
  return {
    nutritionKey,
    amount,
    unit: NutritionUnit.G,
    reference: NutritionReference.PER_100G,
  };
}

describe('InputDayService', () => {
  let service: InputDayService;

  const buildProduct = (overrides: Partial<Product> = {}): Product =>
    ({
      id: 10,
      quantityNormalized: 200,
      portionUnit: PortionUnit.SLICE,
      portionQuantityNormalized: 50,
      portionCount: 4,
      ...overrides,
    }) as Product;

  beforeEach(() => {
    service = createService();
  });

  it('should resolve no slot when the active DaySet has no slots', () => {
    const resolved = (service as any).resolveTemplateSlotForContext(
      {
        slot: { id: 1, key: 'morning', startTime: null },
        slotKey: 'morning',
      },
      {
        daySet: {
          slots: [],
        },
      },
    );

    expect(resolved).toBeNull();
  });

  it('should resolve no slot when the template slot is absent from the active DaySet', () => {
    const resolved = (service as any).resolveTemplateSlotForContext(
      {
        slot: { id: 2, key: 'noon', startTime: '12:00:00' },
        slotKey: 'noon',
      },
      {
        daySet: {
          slots: [{ id: 11, key: 'breakfast', startTime: '08:00:00' }],
        },
      },
    );

    expect(resolved).toBeNull();
  });

  it('should not keep the template slot key when the active DaySet has no matching slot', () => {
    const slotKey = (service as any).resolveTemplateSlotKeyForContext(
      {
        slot: { id: 2, key: 'noon', startTime: '12:00:00' },
        slotKey: 'noon',
      },
      {
        daySet: {
          slots: [{ id: 11, key: 'breakfast', startTime: '08:00:00' }],
        },
      },
      null,
    );

    expect(slotKey).toBeNull();
  });

  it('should remap a template slot to the active DaySet slot by key', () => {
    const resolved = (service as any).resolveTemplateSlotForContext(
      {
        slot: { id: 1, key: 'breakfast', startTime: '07:00:00' },
        slotKey: null,
      },
      {
        daySet: {
          slots: [{ id: 11, key: 'breakfast', startTime: '08:00:00' }],
        },
      },
    );

    expect(resolved).toEqual({
      id: 11,
      key: 'breakfast',
      startTime: '08:00:00',
    });
  });

  it('should use the preferred time when converting a template item without a slot', () => {
    const occurredAt = (service as any).buildTemplateOccurredAt(
      '2026-02-17',
      { preferredTime: '06:30:00', slot: null },
      null,
    );

    expect(occurredAt.toISOString()).toBe('2026-02-17T06:30:00.000Z');
  });

  it('should default converted slotless template items to 06:00', () => {
    const occurredAt = (service as any).buildTemplateOccurredAt(
      '2026-02-17',
      { preferredTime: null, slot: null },
      null,
    );

    expect(occurredAt.toISOString()).toBe('2026-02-17T06:00:00.000Z');
  });

  it('should keep portion conversion working with stored portionQuantityNormalized', () => {
    const qtyNormalized = (service as any).computeQtyNormalized(
      buildProduct(),
      2,
      ProductQuantityInputUnit.SLICE,
    );

    expect(qtyNormalized).toBe(100);
  });

  it('should keep portion conversion working with the portionCount fallback', () => {
    const qtyNormalized = (service as any).computeQtyNormalized(
      buildProduct({
        portionQuantityNormalized: null,
      }),
      2,
      ProductQuantityInputUnit.SLICE,
    );

    expect(qtyNormalized).toBe(100);
  });

  it('should build the full month response from the provided date and timezone', async () => {
    const buildInputDayResponse = jest
      .spyOn(service as any, 'buildInputDayResponse')
      .mockImplementation(async (dateLocal: string, timezone: string) => ({
        dateLocal,
        timezone,
        assignment: null,
        daySet: null,
        items: [],
        totalsMacros: null,
      }));

    const response = (await service.getInputMonth(
      '2026-02-18',
      'Europe/Paris',
    )) as {
      startDateLocal: string;
      endDateLocal: string;
      timezone: string;
      days: Array<{ dateLocal: string }>;
    };

    expect(response.startDateLocal).toBe('2026-02-01');
    expect(response.endDateLocal).toBe('2026-02-28');
    expect(response.timezone).toBe('Europe/Paris');
    expect(response.days).toHaveLength(28);
    expect(response.days[0].dateLocal).toBe('2026-02-01');
    expect(response.days[27].dateLocal).toBe('2026-02-28');
    expect(buildInputDayResponse).toHaveBeenNthCalledWith(
      1,
      '2026-02-01',
      'Europe/Paris',
    );
    expect(buildInputDayResponse).toHaveBeenNthCalledWith(
      28,
      '2026-02-28',
      'Europe/Paris',
    );
  });

  it('should fall back to insertedAt when occurredAt is missing', () => {
    const insertedAt = new Date('2026-03-07T08:30:00.000Z');

    const resolved = (service as any).resolveOccurredAt({
      occurredAt: null,
      insertedAt,
    });

    expect(resolved).toEqual(insertedAt);
  });

  it('should prefer the linked slot key over the raw slotKey override', () => {
    const slotKey = (service as any).resolveStoredSlotKey({
      slot: { key: 'breakfast' },
      slotKey: 'legacy-slot',
    });

    expect(slotKey).toBe('breakfast');
  });

  it('should resolve slots from the business datetime', () => {
    const resolved = (service as any).resolveSlotForDateTime(
      new Date('2026-03-07T08:30:00.000Z'),
      [
        {
          slotId: 1,
          slotKey: 'breakfast',
          title: 'Breakfast',
          sortOrder: 1,
          startTime: '07:00:00',
          endTime: '10:00:00',
          nutritionValue: null,
        },
        {
          slotId: 2,
          slotKey: 'lunch',
          title: 'Lunch',
          sortOrder: 2,
          startTime: '12:00:00',
          endTime: '14:00:00',
          nutritionValue: null,
        },
      ],
      'UTC',
    );

    expect(resolved?.slotKey).toBe('breakfast');
  });

  it('should lock only the base item row when loading an item for update', async () => {
    const query = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      setLock: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue({ id: 6 }),
    };
    const repo = {
      createQueryBuilder: jest.fn().mockReturnValue(query),
    };
    const manager = {
      getRepository: jest.fn().mockReturnValue(repo),
    };

    const result = await (service as any).findItemOrFail(6, manager, true);

    expect(result).toEqual({ id: 6 });
    expect(query.setLock).toHaveBeenCalledWith('pessimistic_write', undefined, [
      'item',
    ]);
  });

  it('should return no active day set when the timeline slot is the cycle default', async () => {
    const assignmentQuery = createAssignmentQueryBuilder({
      id: 1,
      startDateLocal: '2026-03-01',
      endDateLocal: '2026-03-07',
      cycle: {
        durationDays: 7,
        nutritionValues: [
          nutritionValue(NutritionKey.PROTEIN, 180),
          nutritionValue(NutritionKey.CARBOHYDRATE, 120),
          nutritionValue(NutritionKey.FAT, 60),
        ],
        daySetOrder: [0, 2, 0, 1, 0, 0, 0],
        slots: [
          {
            id: 11,
            key: 'breakfast',
            title: 'Petit dejeuner',
            sortOrder: 1,
            startTime: '07:00:00',
            endTime: '09:00:00',
            nutritionValues: [],
          },
        ],
        daySets: [
          {
            id: 1,
            title: 'Repos',
            nutritionValues: [],
            slots: [],
          },
          {
            id: 2,
            title: 'Training',
            nutritionValues: [],
            slots: [],
          },
        ],
      },
    });

    service = createService({
      assignmentRepo: {
        createQueryBuilder: jest.fn().mockReturnValue(assignmentQuery),
      },
    });

    const context = await (service as any).getDayContext('2026-03-03');

    expect(context.dayIndex).toBe(2);
    expect(context.daySet).toBeNull();
    expect(context.slots).toEqual([
      {
        slotId: 11,
        slotKey: 'breakfast',
        title: 'Petit dejeuner',
        sortOrder: 1,
        startTime: '07:00:00',
        endTime: '09:00:00',
        nutritionValue: null,
      },
    ]);
    expect(context.cycleTargets).toEqual({
      proteins: 180,
      carbs: 120,
      lipids: 60,
    });
  });

  it('should resolve the active day set from the mixed timeline', async () => {
    const assignmentQuery = createAssignmentQueryBuilder({
      id: 2,
      startDateLocal: '2026-03-01',
      endDateLocal: '2026-03-07',
      cycle: {
        durationDays: 7,
        nutritionValues: [
          nutritionValue(NutritionKey.PROTEIN, 180),
          nutritionValue(NutritionKey.CARBOHYDRATE, 120),
          nutritionValue(NutritionKey.FAT, 60),
        ],
        daySetOrder: [0, 2, 0, 1, 0, 0, 0],
        slots: [
          {
            id: 11,
            key: 'breakfast',
            title: 'Petit dejeuner',
            sortOrder: 1,
            startTime: '07:00:00',
            endTime: '09:00:00',
            nutritionValues: [],
          },
        ],
        daySets: [
          {
            id: 1,
            title: 'Repos',
            nutritionValues: [nutritionValue(NutritionKey.PROTEIN, 140)],
            slots: [
              {
                id: 21,
                key: 'lunch',
                title: 'Dejeuner',
                sortOrder: 2,
                startTime: '12:00:00',
                endTime: '14:00:00',
                nutritionValues: [],
              },
            ],
          },
          {
            id: 2,
            title: 'Training',
            nutritionValues: [nutritionValue(NutritionKey.PROTEIN, 190)],
            slots: [],
          },
        ],
      },
    });

    service = createService({
      assignmentRepo: {
        createQueryBuilder: jest.fn().mockReturnValue(assignmentQuery),
      },
    });

    const context = await (service as any).getDayContext('2026-03-04');

    expect(context.dayIndex).toBe(3);
    expect(context.daySet).not.toBeNull();
    expect(context.daySet?.id).toBe(1);
    expect(
      context.slots.map((slot: { slotId: number | null }) => slot.slotId),
    ).toEqual([21]);
    expect(context.cycleTargets).toEqual({
      proteins: 180,
      carbs: 120,
      lipids: 60,
    });
  });

  it('should return cycle targets when no day set is active for the current day', async () => {
    service = createService({
      inputDayItemRepo: {
        createQueryBuilder: jest
          .fn()
          .mockReturnValue(createItemsQueryBuilder()),
      },
    });

    jest
      .spyOn((service as any).planningReadModel, 'getDayContext')
      .mockResolvedValue({
        assignment: {
          id: 7,
          startDateLocal: '2026-03-01',
          endDateLocal: '2026-03-07',
          cycle: {
            id: 4,
            title: 'Seche',
          },
        },
        daySet: null,
        dayIndex: 4,
        slots: [],
        cycleTargets: {
          proteins: 180,
          carbs: 120,
          lipids: 60,
        },
      });

    const response = await (service as any).buildInputDayResponse(
      '2026-03-05',
      'UTC',
    );

    expect(response.daySet).toBeNull();
    expect(response.totalsMacros.bySlot).toEqual([]);
    expect(response.totalsMacros.targets).toEqual({
      proteins: 180,
      carbs: 120,
      lipids: 60,
    });
    expect(response.totalsMacros.targetSource).toBe('cycle');
  });

  it('should keep day set targets and slots when a day set is active', async () => {
    service = createService({
      inputDayItemRepo: {
        createQueryBuilder: jest
          .fn()
          .mockReturnValue(createItemsQueryBuilder()),
      },
    });

    jest
      .spyOn((service as any).planningReadModel, 'getDayContext')
      .mockResolvedValue({
        assignment: {
          id: 8,
          startDateLocal: '2026-03-01',
          endDateLocal: '2026-03-07',
          cycle: {
            id: 5,
            title: 'Masse',
          },
        },
        daySet: {
          id: 3,
          title: 'Training',
          nutritionValues: [
            nutritionValue(NutritionKey.PROTEIN, 150),
            nutritionValue(NutritionKey.CARBOHYDRATE, 130),
            nutritionValue(NutritionKey.FAT, 55),
          ],
        },
        dayIndex: 1,
        slots: [
          {
            slotId: 11,
            slotKey: 'breakfast',
            title: 'Breakfast',
            sortOrder: 1,
            startTime: '08:00:00',
            endTime: '09:00:00',
            nutritionValue: {
              proteins: 50,
            },
          },
        ],
        cycleTargets: {
          proteins: 180,
          carbs: 120,
          lipids: 60,
        },
      });

    const response = await (service as any).buildInputDayResponse(
      '2026-03-02',
      'UTC',
    );

    expect(response.daySet).toEqual({
      id: 3,
      title: 'Training',
      nutritionValue: {
        proteins: 150,
        carbs: 130,
        lipids: 55,
      },
      slots: [
        {
          slotId: 11,
          slotKey: 'breakfast',
          title: 'Breakfast',
          sortOrder: 1,
          startTime: '08:00:00',
          endTime: '09:00:00',
          nutritionValue: {
            proteins: 50,
          },
        },
      ],
    });
    expect(response.totalsMacros.targets).toEqual({
      proteins: 150,
      carbs: 130,
      lipids: 55,
    });
    expect(response.totalsMacros.targetSource).toBe('daySet');
    expect(response.totalsMacros.bySlot).toHaveLength(1);
  });

  it('should choose one persisted inventory from inventoryIds when creating an item', async () => {
    const inputDayRepo = {
      findOne: jest.fn().mockResolvedValue({ id: 12, dateLocal: '2026-02-16' }),
    };
    const inputDayItemRepo = {
      create: jest.fn((value) => value),
      save: jest.fn().mockResolvedValue({ id: 44 }),
    };
    const inventoryRepo = {
      find: jest.fn().mockResolvedValue([
        { id: 4, name: 'Main' },
        { id: 5, name: 'Backup' },
      ]),
    };
    const manager = {
      getRepository: jest.fn((entity: { name?: string }) => {
        if (entity?.name === 'InputDay') {
          return inputDayRepo;
        }
        if (entity?.name === 'InputDayItem') {
          return inputDayItemRepo;
        }
        if (entity?.name === 'Inventory') {
          return inventoryRepo;
        }
        throw new Error(`Unexpected repository ${entity?.name}`);
      }),
    };
    const consumeBest = jest.fn().mockResolvedValue(5);

    service = createService({
      unitOfWork: {
        execute: jest.fn(async (work: (context: unknown) => unknown) =>
          work(new TypeOrmTransactionContext(manager as never)),
        ),
      },
      catalogProductPort: {
        findById: jest.fn().mockResolvedValue({
          id: 10,
          name: 'Chicken',
          quantityNormalized: 200,
          quantityUnit: 'g',
          portionCount: 4,
          portionUnit: PortionUnit.SLICE,
          portionQuantityNormalized: 50,
          nutritionValues: [],
        }),
      },
      inventoryStockPort: {
        consumeBest,
      },
    });
    jest
      .spyOn((service as any).planningReadModel, 'getDayContext')
      .mockResolvedValue({
        inputDay: null,
        assignment: null,
        daySet: null,
        dayIndex: null,
        slots: [],
        cycleTargets: null,
        template: null,
        templateSource: 'none',
      });
    jest
      .spyOn(service as any, 'findItemOrFail')
      .mockResolvedValue({ id: 44, inventoryId: 5 });

    const created = await service.createItem('2026-02-16', {
      productId: 10,
      inventoryIds: [4, 5],
      qty: 120,
      qtyUnit: ProductQuantityInputUnit.G,
    });

    expect(consumeBest).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        inventoryIds: [4, 5],
        productId: 10,
      }),
    );
    expect(inputDayItemRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        inventoryId: 5,
      }),
    );
    expect(created).toEqual({ id: 44, inventoryId: 5 });
  });

  it('should keep the current inventory as preferred during update when it is still allowed', async () => {
    const item = {
      id: 44,
      inputDay: { id: 12, dateLocal: '2026-02-16' },
      product: buildProduct({
        id: 10,
        name: 'Chicken',
        quantityUnit: QuantityUnit.G,
        nutritionValues: [],
      }),
      inventoryId: 4,
      inventory: { id: 4, name: 'Main' },
      qty: 120,
      qtyUnit: ProductQuantityInputUnit.G,
      qtyNormalized: 120,
      slot: null,
      slotKey: null,
      occurredAt: new Date('2026-02-16T08:15:00.000Z'),
      insertedAt: new Date('2026-02-16T08:20:00.000Z'),
      templateItem: null,
    };
    const query = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      setLock: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(item),
    };
    const inputDayItemRepo = {
      createQueryBuilder: jest.fn().mockReturnValue(query),
      save: jest.fn().mockImplementation(async (value) => value),
    };
    const inventoryRepo = {
      find: jest.fn().mockResolvedValue([
        { id: 4, name: 'Main' },
        { id: 5, name: 'Backup' },
      ]),
    };
    const manager = {
      getRepository: jest.fn((entity: { name?: string }) => {
        if (entity?.name === 'InputDayItem') {
          return inputDayItemRepo;
        }
        if (entity?.name === 'Inventory') {
          return inventoryRepo;
        }
        if (entity?.name === 'Slot') {
          return { findOne: jest.fn() };
        }
        if (entity?.name === 'InputDay') {
          return { findOne: jest.fn() };
        }
        throw new Error(`Unexpected repository ${entity?.name}`);
      }),
    };
    const restore = jest.fn().mockResolvedValue(undefined);
    const consumeBest = jest.fn().mockResolvedValue(4);

    service = createService({
      unitOfWork: {
        execute: jest.fn(async (work: (context: unknown) => unknown) =>
          work(new TypeOrmTransactionContext(manager as never)),
        ),
      },
      inventoryStockPort: {
        restore,
        consumeBest,
      },
    });
    jest
      .spyOn((service as any).planningReadModel, 'getDayContext')
      .mockResolvedValue({
        inputDay: item.inputDay,
        assignment: null,
        daySet: null,
        dayIndex: null,
        slots: [],
        cycleTargets: null,
        template: null,
        templateSource: 'none',
      });

    const updated = await service.updateItem('2026-02-16', 44, {
      inventoryIds: [4, 5],
      productId: 10,
      qty: 100,
      qtyUnit: ProductQuantityInputUnit.G,
    });

    expect(restore).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        inventoryId: 4,
        productId: 10,
      }),
    );
    expect(consumeBest).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        inventoryIds: [4, 5],
        preferredInventoryId: 4,
        productId: 10,
      }),
    );
    expect(updated.inventoryId).toBe(4);
  });

  it('should cover day range reads and manual template assignment', async () => {
    const buildResponse = jest
      .spyOn(service as any, 'buildInputDayResponse')
      .mockImplementation(async (dateLocal: string, timezone: string) => ({
        dateLocal,
        timezone,
      }));

    await expect(service.getInputDay('2026-02-01', 'UTC')).resolves.toEqual({
      dateLocal: '2026-02-01',
      timezone: 'UTC',
    });
    await expect(
      service.getInputWeek('2026-02-01', 'Europe/Paris'),
    ).resolves.toEqual(
      expect.objectContaining({
        startDateLocal: '2026-02-01',
        endDateLocal: '2026-02-07',
        days: expect.arrayContaining([
          { dateLocal: '2026-02-07', timezone: 'Europe/Paris' },
        ]),
      }),
    );
    expect(buildResponse).toHaveBeenCalledTimes(8);

    const inputDay = {
      id: 1,
      dateLocal: '2026-02-01',
      manualTemplate: null,
      manualTemplateId: null,
    };
    const inputDayRepo = {
      findOne: jest.fn().mockResolvedValue(inputDay),
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => value),
    };
    const templateRepo = { findOne: jest.fn() };
    const manager = {
      getRepository: jest.fn((entity: { name?: string }) => {
        if (entity?.name === 'InputDay') return inputDayRepo;
        if (entity?.name === 'Template') return templateRepo;
        throw new Error(`Unexpected repository ${entity?.name}`);
      }),
    };
    service = createService({
      unitOfWork: {
        execute: jest.fn(async (work: (context: unknown) => unknown) =>
          work(new TypeOrmTransactionContext(manager as never)),
        ),
      },
      inputDayRepo,
      templateRepo,
    });
    jest
      .spyOn(service as any, 'getDayContext')
      .mockResolvedValue({ daySet: null });
    jest
      .spyOn(service as any, 'buildInputDayResponse')
      .mockResolvedValue({ ok: true });

    await expect(
      service.setTemplate('2026-02-01', { templateId: null } as any),
    ).resolves.toEqual({ ok: true });
    expect(inputDay.manualTemplateId).toBeNull();
    const selectedTemplate = { id: 4, items: [] };
    templateRepo.findOne.mockResolvedValue(selectedTemplate);
    await expect(
      service.setTemplate('2026-02-01', { templateId: 4 } as any),
    ).resolves.toEqual({ ok: true });
    expect(inputDay.manualTemplateId).toBe(4);
    expect(inputDay.manualTemplate).toBe(selectedTemplate);
  });

  it('should cover template conversion and batched item creation', async () => {
    const template = { id: 3, items: [] };
    const product = buildProduct({
      id: 10,
      name: 'Chicken',
      quantityUnit: QuantityUnit.G,
    });
    const templateItem = {
      id: 7,
      template,
      itemType: 'product',
      product,
      qty: 2,
      qtyUnit: ProductQuantityInputUnit.G,
      slot: null,
      slotKey: null,
      preferredTime: '06:00:00',
    };
    const itemQuery = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(null),
    };
    const manager = {
      getRepository: jest.fn((entity: { name?: string }) => {
        if (entity?.name === 'InputDayItem') {
          return { createQueryBuilder: jest.fn().mockReturnValue(itemQuery) };
        }
        if (entity?.name === 'TemplateItem')
          return { findOne: jest.fn().mockResolvedValue(templateItem) };
        throw new Error(`Unexpected repository ${entity?.name}`);
      }),
    };
    const createForContext = jest.fn().mockResolvedValue({ id: 90 });
    service = createService({
      unitOfWork: {
        execute: jest.fn(async (work: (context: unknown) => unknown) =>
          work(new TypeOrmTransactionContext(manager as never)),
        ),
      },
    });
    jest
      .spyOn(service as any, 'getDayContext')
      .mockResolvedValue({ template, daySet: null });
    jest
      .spyOn(service as any, 'findTemplateItemById')
      .mockResolvedValue(templateItem);
    jest
      .spyOn(service as any, 'createItemForContext')
      .mockImplementation(createForContext);
    jest
      .spyOn(service as any, 'buildInputDayResponse')
      .mockResolvedValue({ converted: true });

    await expect(
      service.convertTemplateItem('2026-02-01', 7, { inventoryId: 2 } as any),
    ).resolves.toEqual({ converted: true });
    expect(createForContext).toHaveBeenCalledWith(
      expect.anything(),
      '2026-02-01',
      expect.objectContaining({ template }),
      expect.objectContaining({ productId: 10, inventoryIds: [2] }),
      expect.objectContaining({ templateItem }),
    );

    const dishItem = {
      ...templateItem,
      itemType: 'dish',
      product: null,
      dish: { id: 20, name: 'Soup' },
    };
    (service as any).findTemplateItemById.mockResolvedValue(dishItem);
    const resolvedProduct = buildProduct({
      id: 11,
      quantityUnit: QuantityUnit.G,
    });
    (service as any).mealPrepService.resolveTemplateItemRequirements = jest
      .fn()
      .mockResolvedValue(
        new Map([[11, { product: resolvedProduct, qtyNormalized: 100 }]]),
      );
    await service.convertTemplateItem('2026-02-01', 7, {
      inventoryId: 2,
    });
    expect(createForContext).toHaveBeenCalledTimes(2);
    expect(createForContext).toHaveBeenLastCalledWith(
      expect.anything(),
      '2026-02-01',
      expect.anything(),
      expect.objectContaining({ productId: 11, qty: 0.5 }),
      expect.anything(),
    );

    const dayContext = { template: null, daySet: null };
    (service as any).getDayContext.mockResolvedValue(dayContext);
    await expect(
      service.convertTemplateItem('2026-02-01', 7, { inventoryId: 2 } as any),
    ).rejects.toThrow(NotFoundException);
    (service as any).getDayContext.mockResolvedValue({
      template,
      daySet: null,
    });
    (service as any).findTemplateItemById.mockResolvedValue({
      ...templateItem,
      template: { id: 99 },
    });
    await expect(
      service.convertTemplateItem('2026-02-01', 7, { inventoryId: 2 } as any),
    ).rejects.toThrow(NotFoundException);

    const context = { daySet: null };
    const batchService = createService();
    jest.spyOn(batchService as any, 'getDayContext').mockResolvedValue(context);
    jest.spyOn(batchService as any, 'getManager').mockReturnValue({});
    jest
      .spyOn(batchService as any, 'createItemForContext')
      .mockImplementation(async (_manager, _date, _context, dto) => dto as any);
    await expect(
      batchService.createItems('2026-02-01', {
        items: [
          { productId: 10, inventoryId: 2, qty: 1 },
          { productId: 11, inventoryId: 2, qty: 2 },
        ],
      } as any),
    ).resolves.toEqual([
      expect.objectContaining({ productId: 10 }),
      expect.objectContaining({ productId: 11 }),
    ]);
  });

  it('should cover external entry parsing, templates, availability, and validators', async () => {
    const product = buildProduct({
      id: 10,
      name: 'Chicken',
      quantityUnit: QuantityUnit.G,
    });
    const templateItem = {
      id: 8,
      itemType: 'product',
      product,
      qty: 2,
      qtyUnit: ProductQuantityInputUnit.G,
      qtyNormalized: 2,
      slot: null,
      slotKey: 'breakfast',
      preferredTime: '06:00:00',
    };
    const template = { id: 3, items: [templateItem] };
    const inputItem = { id: 99, templateItemId: 8, product, qtyNormalized: 20 };
    (service as any).mealPrepService.resolveTemplateItemRequirements = jest
      .fn()
      .mockResolvedValue(new Map([[10, { product, qtyNormalized: 20 }]]));
    (service as any).mealPrepService.buildResolvedProductPayload = jest
      .fn()
      .mockReturnValue([{ productId: 10 }]);
    (service as any).mealPrepService.buildAggregateAvailability = jest
      .fn()
      .mockResolvedValue({
        stockAvailability: {
          enoughStock: true,
          totalAvailableNormalized: 25,
          requestedQtyNormalized: 20,
        },
        stockByInventory: [],
      });
    await expect(
      (service as any).buildInputDayTemplateItems(template, [inputItem]),
    ).resolves.toEqual([
      expect.objectContaining({
        id: 8,
        status: 'converted',
        convertedItemId: 99,
      }),
    ]);
    await expect(
      (service as any).buildInputDayTemplateItems(null, []),
    ).resolves.toEqual([]);
    expect(
      (service as any)
        .buildAvailabilityByProductId(
          [10, 11],
          [
            { id: 1, name: 'Home' },
            { id: 2, name: 'Office' },
          ],
          [{ productId: 10, inventoryId: 1, qtyOnHandNormalized: 20 }],
        )
        .get(10),
    ).toEqual(expect.objectContaining({ totalAvailableNormalized: 20 }));

    const entryRepo = {
      create: jest.fn(() => ({})),
    };
    const slotRepo = {
      findOne: jest.fn().mockResolvedValue({ id: 4, key: 'breakfast' }),
    };
    const manager = {
      getRepository: jest.fn((entity: { name?: string }) => {
        if (entity?.name === 'InputDayExternalEntry') return entryRepo;
        if (entity?.name === 'Slot') return slotRepo;
        throw new Error(`Unexpected repository ${entity?.name}`);
      }),
    };
    const context = { daySet: null, slots: [] };
    const clockNow = new Date('2026-02-01T08:00:00.000Z');
    service = createService({ clock: { now: jest.fn(() => clockNow) } });
    const entry = await (service as any).buildExternalEntryForContext(
      manager,
      { id: 1, dateLocal: '2026-02-01' },
      context,
      {
        name: '  Restaurant ',
        restaurantName: '  Chez moi ',
        note: ' note ',
        paymentStatus: ExternalMealEntryPaymentStatus.PAID,
        priceAmount: 12,
        nutritionValue: {
          energyKcal: 500,
          proteins: 30,
          carbs: 50,
          lipids: 20,
        },
        slotId: 4,
      },
    );
    expect(entry).toEqual(
      expect.objectContaining({
        name: 'Restaurant',
        priceAmount: 12,
        slotId: 4,
      }),
    );
    const freeEntry = await (service as any).buildExternalEntryForContext(
      manager,
      { id: 1, dateLocal: '2026-02-01' },
      context,
      {
        name: 'Free meal',
        paymentStatus: ExternalMealEntryPaymentStatus.FREE,
        nutritionValue: { energyKcal: 0, proteins: 0, carbs: 0, lipids: 0 },
      },
    );
    expect(freeEntry.priceAmount).toBeNull();
    await expect(
      (service as any).buildExternalEntryForContext(
        manager,
        { id: 1 },
        context,
        {
          name: 'bad',
          paymentStatus: 'bad',
          nutritionValue: {},
        },
      ),
    ).rejects.toThrow(BadRequestException);

    expect(
      (service as any).parseExternalPaymentStatus(
        ExternalMealEntryPaymentStatus.REFUNDED,
        'status',
      ),
    ).toBe(ExternalMealEntryPaymentStatus.REFUNDED);
    expect(() =>
      (service as any).parseExternalPaymentStatus('bad', 'status'),
    ).toThrow(BadRequestException);
    expect((service as any).parseNonNegativeNumber('0', 'number')).toBe(0);
    expect(() => (service as any).parseNonNegativeNumber(-1, 'number')).toThrow(
      BadRequestException,
    );
    expect((service as any).parseNullablePositiveInt('', 'id')).toBeNull();
    expect((service as any).parseNullablePositiveInt(2, 'id')).toBe(2);
    expect((service as any).parseNullableString(null, 'key')).toBeNull();
    expect((service as any).parseNullableString('  key ', 'key')).toBe('key');
    expect((service as any).parseNullableDateTime('', 'date')).toBeNull();
    expect(
      (service as any).parseNullableDateTime('2026-02-01T08:00:00Z', 'date'),
    ).toEqual(new Date('2026-02-01T08:00:00.000Z'));
    expect(() => (service as any).parseNullableDateTime('bad', 'date')).toThrow(
      BadRequestException,
    );
    expect(() => (service as any).validateDateLocal('bad', 'date')).toThrow(
      BadRequestException,
    );
    expect(
      (service as any).resolveInventoryIds({ inventoryIds: [1, 1, 2] }),
    ).toEqual([1, 2]);
    expect((service as any).resolveInventoryIds({ inventoryId: 3 })).toEqual([
      3,
    ]);
    expect(() => (service as any).resolveInventoryIds({})).toThrow(
      BadRequestException,
    );
    expect(
      (service as any).parseSlotInput({ slotId: null, slotKey: ' breakfast ' }),
    ).toEqual({
      hasSlotId: true,
      slotId: null,
      hasSlotKey: true,
      slotKey: 'breakfast',
    });
  });

  it('should cover slot, stock reconciliation, nutrition, and repository helpers', async () => {
    const manager = {
      getRepository: jest.fn((entity: { name?: string }) => {
        if (entity?.name === 'Inventory') {
          return {
            find: jest.fn().mockResolvedValue([{ id: 1, name: 'Home' }]),
            findOne: jest.fn().mockResolvedValue({ id: 1, name: 'Home' }),
          };
        }
        if (entity?.name === 'Slot')
          return {
            findOne: jest.fn().mockResolvedValue({ id: 4, key: 'breakfast' }),
          };
        if (entity?.name === 'Template')
          return { findOne: jest.fn().mockResolvedValue({ id: 3, items: [] }) };
        if (entity?.name === 'TemplateItem')
          return { findOne: jest.fn().mockResolvedValue({ id: 8 }) };
        throw new Error(`Unexpected repository ${entity?.name}`);
      }),
    };
    const daySet = { slots: [{ id: 4, key: 'breakfast' }] };
    await expect(
      (service as any).resolveSlotSelection(
        manager,
        { daySet },
        {
          hasSlotId: true,
          slotId: 4,
          hasSlotKey: false,
          slotKey: null,
        },
      ),
    ).resolves.toEqual({
      slot: { id: 4, key: 'breakfast' },
      slotKey: 'breakfast',
    });
    await expect(
      (service as any).resolveSlotSelection(
        manager,
        { daySet: null },
        {
          hasSlotId: true,
          slotId: null,
          hasSlotKey: false,
          slotKey: null,
        },
        { slot: { id: 4 }, slotKey: 'old' },
      ),
    ).resolves.toEqual({ slot: null, slotKey: null });
    await expect(
      (service as any).resolveSlotSelection(
        manager,
        { daySet: null },
        {
          hasSlotId: false,
          slotId: null,
          hasSlotKey: true,
          slotKey: 'new',
        },
        { slot: null, slotKey: 'old' },
      ),
    ).resolves.toEqual({ slot: null, slotKey: 'new' });
    expect(() =>
      (service as any).assertSlotMatchesContext(9, { daySet }),
    ).toThrow(BadRequestException);
    expect(() =>
      (service as any).assertSlotMatchesContext(9, { daySet: null }),
    ).not.toThrow();
    await expect(
      (service as any).findInventoryById(manager, 1),
    ).resolves.toEqual({ id: 1, name: 'Home' });
    await expect(
      (service as any).findInventoriesByIds(manager, [1, 1]),
    ).resolves.toEqual(new Map([[1, { id: 1, name: 'Home' }]]));
    await expect((service as any).findSlotById(manager, 4)).resolves.toEqual({
      id: 4,
      key: 'breakfast',
    });
    await expect(
      (service as any).findTemplateById(3, manager),
    ).resolves.toEqual({ id: 3, items: [] });
    await expect(
      (service as any).findTemplateItemById(8, manager),
    ).resolves.toEqual({ id: 8 });

    const restore = jest.fn();
    const consume = jest.fn();
    service = createService({ inventoryStockPort: { restore, consume } });
    const transaction = {} as any;
    const currentProduct = buildProduct({ id: 10, quantityNormalized: 100 });
    await (service as any).reconcileItemStockUpdate(
      transaction,
      {
        id: 1,
        inventoryId: 1,
        inventory: { id: 1 },
        product: currentProduct,
        qtyNormalized: 100,
      },
      { inventoryId: 1, product: currentProduct, qtyNormalized: 150 },
    );
    expect(consume).toHaveBeenCalled();
    await (service as any).reconcileItemStockUpdate(
      transaction,
      {
        id: 1,
        inventoryId: 1,
        product: currentProduct,
        qtyNormalized: 150,
      },
      { inventoryId: 1, product: currentProduct, qtyNormalized: 100 },
    );
    expect(restore).toHaveBeenCalled();
    await (service as any).reconcileItemStockUpdate(
      transaction,
      {
        id: 1,
        inventoryId: 1,
        product: currentProduct,
        qtyNormalized: 100,
      },
      {
        inventoryId: 2,
        product: { ...currentProduct, id: 11 },
        qtyNormalized: 50,
      },
    );
    expect(consume).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({ inventoryId: 2 }),
    );
    await expect(
      (service as any).reconcileItemStockUpdate(
        transaction,
        {
          id: 1,
          inventoryId: null,
          product: currentProduct,
          qtyNormalized: 100,
        },
        { inventoryId: null, product: currentProduct, qtyNormalized: 200 },
      ),
    ).rejects.toThrow(BadRequestException);

    const nutrition = [
      {
        nutritionKey: NutritionKey.PROTEIN,
        amount: 10,
        unit: NutritionUnit.G,
        reference: NutritionReference.PER_100G,
      },
    ];
    const product = buildProduct({
      id: 10,
      name: 'Chicken',
      quantityUnit: QuantityUnit.G,
      nutritionValues: nutrition as any,
    });
    expect((service as any).computeItemNutritionValue(product, 2)).toEqual(
      expect.objectContaining({ proteins: 0.2 }),
    );
    expect((service as any).extractNutritionTotals(nutrition)).toEqual({
      proteins: 10,
    });
    expect(
      (service as any).aggregateNutrition([
        { nutritionValue: { proteins: 2 } },
      ]),
    ).toEqual(expect.objectContaining({ totals: { proteins: 2 } }));
    expect(
      (service as any).computeDeltaToTargets(
        { proteins: 12 },
        { proteins: 10 },
      ),
    ).toEqual({ proteins: 2 });
    expect((service as any).asNullableNutritionTotals({})).toBeNull();
    expect((service as any).roundNumber(1.236)).toBe(1.24);
    expect((service as any).computeDayIndex('2026-02-01', '2026-02-03')).toBe(
      2,
    );
    expect((service as any).filterItemsByContext([{ id: 1 }] as any)).toEqual([
      { id: 1 },
    ]);
    expect((service as any).resolveCycleTargets(null)).toBeNull();
    expect(
      (service as any).resolveDayTargets(
        { daySet: null, cycleTargets: { proteins: 1 } },
        null,
      ),
    ).toEqual({ proteins: 1 });
    expect(
      (service as any).resolveDayTargetSource({
        daySet: null,
        assignment: null,
      }),
    ).toBe('none');
    expect(
      (service as any).resolveDayTargetSource({ daySet: null, assignment: {} }),
    ).toBe('cycle');
    expect((service as any).toCatalogProductRecord(product)).toEqual(
      expect.objectContaining({ id: 10, name: 'Chicken' }),
    );
    expect(
      (service as any).resolveStoredQtyNormalized({
        product,
        qty: 2,
        qtyUnit: ProductQuantityInputUnit.G,
        qtyNormalized: null,
      }),
    ).toBe(2);
    expect(
      (service as any).resolveStoredTemplateQtyNormalized({
        product: null,
        qty: 2,
        qtyNormalized: null,
      }),
    ).toBe(2);
    expect(
      (service as any).resolveOccurredAt({
        occurredAt: '2026-02-01T00:00:00Z',
        insertedAt: new Date(),
      }),
    ).toEqual(new Date('2026-02-01T00:00:00Z'));
    expect(
      (service as any).resolveTemplateSlotKeyForContext(
        { slot: null, slotKey: 'old' },
        { daySet: null },
        null,
      ),
    ).toBe('old');
    expect(
      (service as any).buildTemplateOccurredAt(
        '2026-02-01',
        { preferredTime: 'bad', slot: null },
        null,
      ),
    ).toEqual(new Date('2026-02-01T06:00:00.000Z'));
    expect(() =>
      (service as any).assertTemplateMatchesContext(
        { items: [{ slot: { id: 9 } }] },
        { daySet: { slots: [{ id: 4 }] } },
      ),
    ).toThrow(BadRequestException);
    expect(() =>
      (service as any).assertItemDate(
        { id: 1, inputDay: { dateLocal: '2026-02-02' } },
        '2026-02-01',
      ),
    ).toThrow(NotFoundException);
  });

  it('should cover update inventory fallbacks and external entry transactions', async () => {
    const noInventoryItem = {
      id: 1,
      inputDay: { dateLocal: '2026-02-01' },
      product: buildProduct({ id: 10, quantityUnit: QuantityUnit.G }),
      inventoryId: null,
      inventory: null,
      qty: 1,
      qtyUnit: ProductQuantityInputUnit.G,
      qtyNormalized: 1,
      insertedAt: new Date('2026-02-01T08:00:00.000Z'),
      occurredAt: new Date('2026-02-01T08:00:00.000Z'),
    };
    const noInventoryService = createService({
      unitOfWork: {
        execute: jest.fn(async (work: (context: unknown) => unknown) =>
          work(new TypeOrmTransactionContext({} as never)),
        ),
      },
    });
    jest
      .spyOn(noInventoryService as any, 'getDayContext')
      .mockResolvedValue({ daySet: null });
    jest
      .spyOn(noInventoryService as any, 'findItemOrFail')
      .mockResolvedValue(noInventoryItem);
    await expect(
      noInventoryService.updateItem('2026-02-01', 1, {} as any),
    ).rejects.toThrow(BadRequestException);

    const itemRepo = {
      save: jest.fn(async (value) => value),
    };
    const manager = {
      getRepository: jest.fn().mockReturnValue(itemRepo),
    };
    const existingInventoryItem = {
      ...noInventoryItem,
      inventoryId: 4,
      inventory: { id: 4, name: 'Main' },
    };
    const consumeBest = jest.fn().mockResolvedValue(4);
    const updateService = createService({
      unitOfWork: {
        execute: jest.fn(async (work: (context: unknown) => unknown) =>
          work(new TypeOrmTransactionContext(manager as never)),
        ),
      },
      inventoryStockPort: { restore: jest.fn(), consumeBest },
    });
    jest
      .spyOn(updateService as any, 'getDayContext')
      .mockResolvedValue({ daySet: null });
    jest
      .spyOn(updateService as any, 'findItemOrFail')
      .mockResolvedValue(existingInventoryItem);
    jest
      .spyOn(updateService as any, 'findInventoriesByIds')
      .mockResolvedValue(new Map([[4, { id: 4, name: 'Main' }]]));
    jest.spyOn(updateService as any, 'resolveSlotSelection').mockResolvedValue({
      slot: null,
      slotKey: null,
    });
    await expect(
      updateService.updateItem('2026-02-01', 1, {} as any),
    ).resolves.toBe(existingInventoryItem);
    expect(consumeBest).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ inventoryIds: [4], preferredInventoryId: 4 }),
    );

    const externalRepo = {
      save: jest.fn(async (value) => ({ id: 7, ...value })),
    };
    const externalManager = {
      getRepository: jest.fn().mockReturnValue(externalRepo),
    };
    const externalService = createService({
      unitOfWork: {
        execute: jest.fn(async (work: (context: unknown) => unknown) =>
          work(new TypeOrmTransactionContext(externalManager as never)),
        ),
      },
    });
    const externalContext = { daySet: null };
    const inputDay = { id: 2, dateLocal: '2026-02-01' };
    const externalEntry = { id: 7, inputDay };
    jest
      .spyOn(externalService as any, 'getDayContext')
      .mockResolvedValue(externalContext);
    jest
      .spyOn(externalService as any, 'getOrCreateInputDay')
      .mockResolvedValue(inputDay);
    jest
      .spyOn(externalService as any, 'buildExternalEntryForContext')
      .mockResolvedValue(externalEntry);
    jest
      .spyOn(externalService as any, 'findExternalEntryOrFail')
      .mockResolvedValue(externalEntry);
    await expect(
      externalService.createExternalEntry('2026-02-01', {} as any),
    ).resolves.toBe(externalEntry);

    const nextInputDay = { id: 3, dateLocal: '2026-02-02' };
    (externalService as any).findExternalEntryOrFail.mockResolvedValue(
      externalEntry,
    );
    (externalService as any).getDayContext.mockResolvedValue(externalContext);
    (externalService as any).getOrCreateInputDay.mockResolvedValue(
      nextInputDay,
    );
    await expect(
      externalService.updateExternalEntry('2026-02-01', 7, {
        dateLocal: '2026-02-02',
      } as any),
    ).resolves.toBe(externalEntry);
    expect((externalService as any).getOrCreateInputDay).toHaveBeenCalledWith(
      '2026-02-02',
      externalManager,
    );
  });

  it('should cover item occurrence branches and resolved template nutrition', async () => {
    const itemRepo = {
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => ({ id: 8, ...value })),
    };
    const manager = {
      getRepository: jest.fn().mockReturnValue(itemRepo),
    };
    const catalogProduct = {
      id: 10,
      name: 'Chicken',
      quantityNormalized: 200,
      quantityUnit: QuantityUnit.G,
      portionCount: null,
      portionUnit: null,
      portionQuantityNormalized: null,
      nutritionValues: [],
    };
    const occurredAt = new Date('2026-02-01T09:00:00.000Z');
    const itemService = createService({
      unitOfWork: {
        execute: jest.fn(async (work: (context: unknown) => unknown) =>
          work(new TypeOrmTransactionContext(manager as never)),
        ),
      },
      inventoryStockPort: { consumeBest: jest.fn().mockResolvedValue(2) },
    });
    jest
      .spyOn(itemService as any, 'getOrCreateInputDay')
      .mockResolvedValue({ id: 1, dateLocal: '2026-02-01' });
    jest
      .spyOn(itemService as any, 'findProductById')
      .mockResolvedValue(catalogProduct);
    jest
      .spyOn(itemService as any, 'findInventoriesByIds')
      .mockResolvedValue(new Map([[2, { id: 2, name: 'Main' }]]));
    jest
      .spyOn(itemService as any, 'resolveSlotSelection')
      .mockResolvedValue({ slot: null, slotKey: null });
    jest
      .spyOn(itemService as any, 'findItemOrFail')
      .mockResolvedValue({ id: 8 });
    await expect(
      (itemService as any).createItemForContext(
        manager,
        '2026-02-01',
        { daySet: null },
        {
          productId: 10,
          inventoryId: 2,
          qty: 1,
          qtyUnit: ProductQuantityInputUnit.G,
        },
        { occurredAt },
      ),
    ).resolves.toEqual({ id: 8 });
    await expect(
      (itemService as any).createItemForContext(
        manager,
        '2026-02-01',
        { daySet: null },
        {
          productId: 10,
          inventoryId: 2,
          qty: 1,
          qtyUnit: ProductQuantityInputUnit.G,
          occurredAt: '2026-02-01T10:00:00.000Z',
        },
      ),
    ).resolves.toEqual({ id: 8 });

    const nutritionProduct = buildProduct({
      nutritionValues: [nutritionValue(NutritionKey.PROTEIN, 10)] as any,
    });
    expect(
      (itemService as any).computeResolvedTemplateNutritionValue(
        new Map([[10, { product: nutritionProduct, qtyNormalized: 100 }]]),
      ),
    ).toEqual({ proteins: 10 });
  });

  function createService(
    overrides: {
      clock?: { now: jest.Mock };
      unitOfWork?: { execute: jest.Mock };
      catalogProductPort?: Record<string, unknown>;
      inventoryStockPort?: Record<string, unknown>;
      inputDayRepo?: Record<string, unknown>;
      inputDayItemRepo?: Record<string, unknown>;
      externalEntryRepo?: Record<string, unknown>;
      assignmentRepo?: Record<string, unknown>;
      inventoryRepo?: Record<string, unknown>;
      inventoryProductRepo?: Record<string, unknown>;
      templateRepo?: Record<string, unknown>;
      templateItemRepo?: Record<string, unknown>;
    } = {},
  ): InputDayService {
    const inventoryStockPort = {
      listInventories: jest.fn().mockResolvedValue([]),
      getAvailability: jest.fn().mockResolvedValue([]),
      consume: jest.fn(),
      consumeBest: jest.fn(),
      restore: jest.fn(),
      ...overrides.inventoryStockPort,
    };
    const planningReadModel = new TypeOrmPlanningReadModel(
      {
        findOne: jest.fn().mockResolvedValue(null),
        ...overrides.inputDayRepo,
      } as never,
      {
        createQueryBuilder: jest
          .fn()
          .mockReturnValue(createInputDayQueryBuilder()),
        ...overrides.inputDayItemRepo,
      } as never,
      {
        createQueryBuilder: jest
          .fn()
          .mockReturnValue(createItemsQueryBuilder()),
        ...overrides.externalEntryRepo,
      } as never,
      {
        createQueryBuilder: jest
          .fn()
          .mockReturnValue(createAssignmentQueryBuilder(null)),
        ...overrides.assignmentRepo,
      } as never,
      {
        findOne: jest.fn().mockResolvedValue(null),
        ...overrides.templateRepo,
      } as never,
      inventoryStockPort,
      {
        resolveTemplateItemRequirements: jest.fn(),
        buildResolvedProductPayload: jest.fn(),
        buildAggregateAvailability: jest.fn(),
        findDishEntityOrFail: jest.fn(),
        findMealEntityOrFail: jest.fn(),
      } as never,
    );

    return new InputDayService(
      overrides.clock ?? { now: jest.fn(() => new Date()) },
      (overrides.unitOfWork ?? {
        execute: jest.fn(async (work: (context: unknown) => unknown) =>
          work({ manager: {} }),
        ),
      }) as never,
      (overrides.catalogProductPort ?? {
        findById: jest.fn(),
      }) as never,
      inventoryStockPort,
      planningReadModel,
      {
        findOne: jest.fn().mockResolvedValue(null),
        save: jest.fn(),
        create: jest.fn(),
        ...overrides.inputDayRepo,
      } as never,
      {
        createQueryBuilder: jest
          .fn()
          .mockReturnValue(createInputDayQueryBuilder()),
        ...overrides.inputDayItemRepo,
      } as never,
      {
        createQueryBuilder: jest
          .fn()
          .mockReturnValue(createItemsQueryBuilder()),
        ...overrides.externalEntryRepo,
      } as never,
      {
        createQueryBuilder: jest
          .fn()
          .mockReturnValue(createAssignmentQueryBuilder(null)),
        ...overrides.assignmentRepo,
      } as never,
      {
        find: jest.fn().mockResolvedValue([]),
        ...overrides.inventoryRepo,
      } as never,
      {
        find: jest.fn().mockResolvedValue([]),
        ...overrides.inventoryProductRepo,
      } as never,
      {
        findOne: jest.fn().mockResolvedValue(null),
        ...overrides.templateRepo,
      } as never,
      {
        findOne: jest.fn().mockResolvedValue(null),
        ...overrides.templateItemRepo,
      } as never,
      {
        resolveTemplateItemRequirements: jest.fn(),
        buildResolvedProductPayload: jest.fn(),
        buildAggregateAvailability: jest.fn(),
        findDishEntityOrFail: jest.fn(),
        findMealEntityOrFail: jest.fn(),
      } as never,
    );
  }
});
