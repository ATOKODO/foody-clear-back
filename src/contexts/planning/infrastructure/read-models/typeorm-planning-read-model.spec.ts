import { BadRequestException } from '@nestjs/common';
import { NutritionKey } from 'src/nutrition-value/enums/nutrition-key.enum';
import { NutritionReference } from 'src/nutrition-value/enums/nutrition-reference.enum';
import { NutritionUnit } from 'src/nutrition-value/enums/nutrition-unit.enum';
import { ProductQuantityInputUnit } from 'src/product/enums/product-quantity-input-unit.enum';
import { TypeOrmPlanningReadModel } from './typeorm-planning-read-model';

function queryBuilder<T>(many: T[] = [], one: T | null = null) {
  return {
    leftJoinAndSelect: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    addOrderBy: jest.fn().mockReturnThis(),
    getMany: jest.fn().mockResolvedValue(many),
    getOne: jest.fn().mockResolvedValue(one),
  };
}

describe('TypeOrmPlanningReadModel', () => {
  let model: TypeOrmPlanningReadModel;
  let inputDayRepo: Record<string, jest.Mock>;
  let inputDayItemRepo: Record<string, jest.Mock>;
  let externalEntryRepo: Record<string, jest.Mock>;
  let assignmentRepo: Record<string, jest.Mock>;
  let templateRepo: Record<string, jest.Mock>;
  let inventoryStockPort: Record<string, jest.Mock>;
  let mealPrepService: Record<string, jest.Mock>;
  let itemQuery: ReturnType<typeof queryBuilder>;
  let entryQuery: ReturnType<typeof queryBuilder>;
  let assignmentQuery: ReturnType<typeof queryBuilder>;

  const product = {
    id: 1,
    name: 'Rice',
    quantityNormalized: 100,
    quantityUnit: 'g',
    portionCount: null,
    portionUnit: null,
    portionQuantityNormalized: null,
    nutritionValues: [
      {
        nutritionKey: NutritionKey.PROTEIN,
        amount: 8,
        unit: NutritionUnit.G,
        reference: NutritionReference.PER_100G,
      },
    ],
  } as any;

  const slot = {
    id: 4,
    key: 'breakfast',
    title: 'Breakfast',
    sortOrder: 1,
    startTime: '07:00:00',
    endTime: '10:00:00',
    nutritionValues: [],
  };

  const baseContext = {
    inputDay: null,
    assignment: null,
    daySet: null,
    dayIndex: null,
    slots: [],
    cycleTargets: null,
    template: null,
    templateSource: 'none',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    itemQuery = queryBuilder();
    entryQuery = queryBuilder();
    assignmentQuery = queryBuilder();
    inputDayRepo = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockResolvedValue(null),
    };
    inputDayItemRepo = {
      createQueryBuilder: jest.fn().mockReturnValue(itemQuery),
    };
    externalEntryRepo = {
      createQueryBuilder: jest.fn().mockReturnValue(entryQuery),
    };
    assignmentRepo = {
      createQueryBuilder: jest.fn().mockReturnValue(assignmentQuery),
    };
    templateRepo = {
      findOne: jest.fn(),
    };
    inventoryStockPort = {
      listInventories: jest.fn().mockResolvedValue([]),
      getAvailability: jest.fn().mockResolvedValue([]),
    };
    mealPrepService = {
      resolveTemplateItemRequirements: jest.fn(),
      buildResolvedProductPayload: jest.fn(),
      buildAggregateAvailability: jest.fn(),
    };
    model = new TypeOrmPlanningReadModel(
      inputDayRepo as never,
      inputDayItemRepo as never,
      externalEntryRepo as never,
      assignmentRepo as never,
      templateRepo as never,
      inventoryStockPort as never,
      mealPrepService as never,
    );
  });

  it('reads a day, week, and month and validates local dates', async () => {
    jest
      .spyOn(model as any, 'buildInputDayResponse')
      .mockImplementation(async (dateLocal: string, timezone: string) => ({
        dateLocal,
        timezone,
      }));
    await expect(model.getInputDay('2026-02-01', 'UTC')).resolves.toEqual({
      dateLocal: '2026-02-01',
      timezone: 'UTC',
    });
    await expect(model.getInputWeek('2026-02-01', 'UTC')).resolves.toEqual(
      expect.objectContaining({
        startDateLocal: '2026-02-01',
        endDateLocal: '2026-02-07',
        days: expect.any(Array),
      }),
    );
    itemQuery.getMany.mockResolvedValue([]);
    entryQuery.getMany.mockResolvedValue([]);
    assignmentQuery.getMany.mockResolvedValue([]);
    await expect(model.getInputMonth('2026-02-01', 'UTC')).resolves.toEqual(
      expect.objectContaining({
        startDateLocal: '2026-02-01',
        endDateLocal: '2026-02-28',
        days: expect.any(Array),
      }),
    );
    await expect(model.getInputDay('invalid')).rejects.toThrow(
      BadRequestException,
    );
    expect((model as any).computeDayIndex('2026-02-01', '2026-02-03')).toBe(2);
    expect(() => (model as any).validateDateLocal('2026-2-1', 'date')).toThrow(
      BadRequestException,
    );
  });

  it('builds contexts with manual, cycle, and active day-set templates', async () => {
    const manual = { id: 9, title: 'Manual', items: [] };
    inputDayRepo.findOne.mockResolvedValue({
      dateLocal: '2026-02-01',
      manualTemplate: manual,
    });
    assignmentQuery.getOne.mockResolvedValue(null);
    await expect(model.getDayContext('2026-02-01')).resolves.toEqual(
      expect.objectContaining({ template: manual, templateSource: 'manual' }),
    );

    const assignment = {
      id: 3,
      startDateLocal: '2026-02-01',
      endDateLocal: '2026-02-07',
      cycle: {
        durationDays: 7,
        durationCount: 7,
        durationType: 'days',
        daySetOrder: [0, 0, 0, 0, 0, 0, 0],
        nutritionValues: [
          {
            nutritionKey: NutritionKey.PROTEIN,
            amount: 100,
            unit: NutritionUnit.G,
            reference: NutritionReference.PER_100G,
          },
        ],
        slots: [slot],
        daySets: [] as any[],
        defaultTemplate: { id: 10, title: 'Default', items: [] },
      },
    };
    inputDayRepo.findOne.mockResolvedValue({
      dateLocal: '2026-02-01',
      manualTemplate: null,
    });
    assignmentQuery.getOne.mockResolvedValue(assignment);
    const context = await model.getDayContext('2026-02-01');
    expect(context).toEqual(
      expect.objectContaining({
        dayIndex: 0,
        templateSource: 'cycle',
        slots: [expect.objectContaining({ slotKey: 'breakfast' })],
      }),
    );
    expect(context.cycleTargets).toEqual({ proteins: 100 });

    const daySet = {
      id: 20,
      title: 'Training',
      nutritionValues: [],
      slots: [slot],
      template: { id: 11, title: 'Day template', items: [] },
    };
    assignment.cycle.daySetOrder = [20, 20, 20, 20, 20, 20, 20];
    assignment.cycle.daySets = [daySet];
    assignmentQuery.getOne.mockResolvedValue(assignment);
    const daySetContext = await model.getDayContext('2026-02-01');
    expect(daySetContext).toEqual(
      expect.objectContaining({ daySet, templateSource: 'daySet' }),
    );
    expect((model as any).resolveTemplateSource(null, null, null)).toBe('none');
    expect(
      (model as any).resolveTemplateSource(null, daySet.template, null),
    ).toBe('daySet');
    expect((model as any).resolveTemplateSource({ id: 9 }, null, null)).toBe(
      'manual',
    );
  });

  it('composes entered items, external entries, slots, targets, and projections', async () => {
    const item = {
      id: 1,
      inputDay: { dateLocal: '2026-02-01' },
      product,
      inventoryId: 2,
      inventory: { id: 2, name: 'Home' },
      qty: 2,
      qtyUnit: ProductQuantityInputUnit.G,
      qtyNormalized: 2,
      slot,
      slotKey: null,
      templateItemId: null,
      insertedAt: new Date('2026-02-01T08:00:00.000Z'),
      occurredAt: new Date('2026-02-01T08:30:00.000Z'),
    };
    const entry = {
      id: 5,
      inputDay: { dateLocal: '2026-02-01' },
      name: 'Restaurant',
      paymentStatus: 'paid',
      priceAmount: 10,
      insertedAt: new Date('2026-02-01T08:00:00.000Z'),
      occurredAt: new Date('2026-02-01T09:00:00.000Z'),
      slot,
      slotId: null,
      slotKey: null,
      restaurantName: 'Chez moi',
      note: null,
      energyKcal: 500,
      proteins: 20,
      carbs: 50,
      lipids: 15,
    };
    const context = {
      ...baseContext,
      assignment: {
        id: 3,
        cycle: { id: 4, title: 'Cycle' },
        startDateLocal: '2026-02-01',
        endDateLocal: '2026-02-07',
      },
      dayIndex: 0,
      slots: [
        {
          slotId: slot.id,
          slotKey: slot.key,
          title: slot.title,
          sortOrder: 1,
          startTime: slot.startTime,
          endTime: slot.endTime,
          nutritionValue: { proteins: 20 },
        },
      ],
      cycleTargets: { proteins: 100 },
      template: { id: 9, title: 'Template', items: [] },
    };
    const response = await (model as any).composeInputDayResponse(
      '2026-02-01',
      'UTC',
      context,
      [item],
      [entry],
    );
    expect(response).toEqual(
      expect.objectContaining({
        items: [
          expect.objectContaining({
            productName: 'Rice',
            slotKey: 'breakfast',
          }),
        ],
        externalEntries: [
          expect.objectContaining({ name: 'Restaurant', slotKey: 'breakfast' }),
        ],
        totalsMacros: expect.objectContaining({ targetSource: 'cycle' }),
        projectedTotalsMacros: expect.objectContaining({
          targetSource: 'cycle',
        }),
      }),
    );
    expect((model as any).buildExternalEntrySummary(entry)).toEqual(
      expect.objectContaining({
        dateLocal: '2026-02-01',
        nutritionValue: {
          energyKcal: 500,
          proteins: 20,
          carbs: 50,
          lipids: 15,
        },
      }),
    );
    expect((model as any).groupItemsByDate([item, { inputDay: null }])).toEqual(
      new Map([['2026-02-01', [item]]]),
    );
    expect(
      (model as any).groupExternalEntriesByDate([entry, { inputDay: null }]),
    ).toEqual(new Map([['2026-02-01', [entry]]]));
    expect(
      (model as any).findAssignmentForDate(
        [{ startDateLocal: '2026-01-01', endDateLocal: '2026-01-02' }],
        '2026-02-01',
      ),
    ).toBeNull();
  });

  it('builds template summaries, stock summaries, and helper values', async () => {
    const templateItem = {
      id: 8,
      itemType: 'product',
      product,
      qty: 2,
      qtyUnit: ProductQuantityInputUnit.G,
      qtyNormalized: 2,
      slot,
      slotKey: 'breakfast',
      preferredTime: '07:30:00',
    };
    const template = { id: 7, title: 'Template', items: [templateItem] };
    mealPrepService.resolveTemplateItemRequirements.mockResolvedValue(
      new Map([[1, { product, qtyNormalized: 2 }]]),
    );
    mealPrepService.buildResolvedProductPayload.mockReturnValue([
      {
        productId: 1,
        productName: 'Rice',
        qty: 2,
        qtyUnit: 'g',
        qtyNormalized: 2,
        product,
      },
    ]);
    mealPrepService.buildAggregateAvailability.mockResolvedValue({
      stockAvailability: {
        enoughStock: true,
        totalAvailableNormalized: 5,
        requestedQtyNormalized: 2,
      },
      stockByInventory: [
        {
          inventoryId: 1,
          inventoryName: 'Home',
          qtyAvailableNormalized: 5,
          enoughStock: true,
        },
      ],
    });
    await expect(
      (model as any).buildInputDayTemplateItems(template, [
        { id: 90, templateItemId: 8 },
      ]),
    ).resolves.toEqual([
      expect.objectContaining({
        id: 8,
        status: 'converted',
        convertedItemId: 90,
        productName: 'Rice',
      }),
    ]);
    mealPrepService.buildAggregateAvailability.mockClear();
    await expect(
      (model as any).buildInputDayTemplateItems(template, [], {
        includeStock: false,
      }),
    ).resolves.toEqual([
      expect.objectContaining({
        stockAvailability: {
          enoughStock: false,
          totalAvailableNormalized: 0,
          requestedQtyNormalized: 2,
        },
        stockByInventory: [],
      }),
    ]);
    expect(mealPrepService.buildAggregateAvailability).not.toHaveBeenCalled();
    await expect(
      (model as any).buildInputDayTemplateItems(null, []),
    ).resolves.toEqual([]);
    templateRepo.findOne.mockResolvedValue({
      ...template,
      items: [templateItem],
    });
    await expect(
      (model as any).loadTemplateItems({ id: 7, items: [{ product: null }] }),
    ).resolves.toEqual(expect.objectContaining({ id: 7 }));
    await expect((model as any).loadTemplateItems(template)).resolves.toBe(
      template,
    );

    expect(
      (model as any).buildEmptyAvailability(1, [
        { inventoryId: 2, inventoryName: 'Office' },
      ]),
    ).toEqual({
      productId: 1,
      totalAvailableNormalized: 0,
      stockByInventory: [
        { inventoryId: 2, inventoryName: 'Office', qtyAvailableNormalized: 0 },
      ],
    });
    expect(
      (model as any).buildTemplateStockSummary(2, {
        productId: 1,
        totalAvailableNormalized: 3.456,
        stockByInventory: [
          { inventoryId: 1, inventoryName: 'Home', qtyAvailableNormalized: 3 },
        ],
      }),
    ).toEqual(
      expect.objectContaining({
        stockAvailability: expect.objectContaining({
          enoughStock: true,
          totalAvailableNormalized: 3.46,
        }),
      }),
    );
    expect(
      (model as any).computeResolvedRequirementsNutritionValue(
        new Map([[1, { product, qtyNormalized: 2 }]]),
      ).proteins,
    ).toBe(0.16);
    expect((model as any).buildSlotDescriptor(slot)).toEqual(
      expect.objectContaining({ slotKey: 'breakfast', nutritionValue: null }),
    );
    expect((model as any).resolveCycleTargets(null)).toBeNull();
    expect(
      (model as any).resolveDayTargets(
        { daySet: null, cycleTargets: { proteins: 1 } },
        null,
      ),
    ).toEqual({ proteins: 1 });
    expect(
      (model as any).resolveDayTargetSource({ daySet: null, assignment: {} }),
    ).toBe('cycle');
    expect(
      (model as any).resolveStoredQtyNormalized({
        product,
        qty: 2,
        qtyUnit: ProductQuantityInputUnit.G,
        qtyNormalized: null,
      }),
    ).toBe(2);
    expect(
      (model as any).resolveStoredTemplateQtyNormalized({
        product: null,
        qty: 2,
        qtyNormalized: null,
      }),
    ).toBe(2);
    expect(
      (model as any).resolveOccurredAt({
        occurredAt: null,
        insertedAt: new Date('2026-01-01'),
      }),
    ).toEqual(new Date('2026-01-01'));
    expect(
      (model as any).resolveStoredSlotKey({
        slot: null,
        slotKey: ' breakfast ',
      }),
    ).toBe('breakfast');
    expect(
      (model as any).resolveStoredTemplateSlotKey({ slot: null, slotKey: ' ' }),
    ).toBeNull();
    expect(
      (model as any).resolveStoredExternalSlotKey({
        slot: { key: 'lunch' },
        slotKey: 'old',
      }),
    ).toBe('lunch');
    expect((model as any).resolveDateToIsoString('2026-01-01' as any)).toBe(
      '2026-01-01',
    );
    expect((model as any).roundNumber(1.236)).toBe(1.24);
  });
});
