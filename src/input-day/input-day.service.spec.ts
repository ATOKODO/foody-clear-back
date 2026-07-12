import { Product } from 'src/product/entities/product.entity';
import { NutritionKey } from 'src/nutrition-value/enums/nutrition-key.enum';
import { NutritionReference } from 'src/nutrition-value/enums/nutrition-reference.enum';
import { NutritionUnit } from 'src/nutrition-value/enums/nutrition-unit.enum';
import { PortionUnit } from 'src/product/enums/portion-unit.enum';
import { ProductQuantityInputUnit } from 'src/product/enums/product-quantity-input-unit.enum';
import { QuantityUnit } from 'src/product/enums/quantity-unit.enum';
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
      inventoryStockPort as never,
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
