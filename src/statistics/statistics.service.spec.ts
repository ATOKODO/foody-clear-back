import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Product } from 'src/product/entities/product.entity';
import { ProductPriceUnit } from 'src/product/enums/product-price-unit.enum';
import { ProductPriceVersion } from 'src/product/entities/product-price-version.entity';
import { InventoryPurchaseEvent } from 'src/inventory/entities/inventory-purchase-event.entity';
import { InventoryPurchasePricingStatus } from 'src/inventory/enums/inventory-purchase-pricing-status.enum';
import { PurchaseExclusionReason } from 'src/inventory/enums/purchase-exclusion-reason.enum';
import { ExternalMealEntryPaymentStatus } from 'src/input-day/enums/external-meal-entry-payment-status.enum';
import { InputDayExternalEntry } from 'src/input-day/entities/input-day-external-entry.entity';
import { StatisticsService } from './statistics.service';

describe('StatisticsService', () => {
  let service: StatisticsService;
  let dataSource: { transaction: jest.Mock };
  let purchaseEventRepo: Record<string, jest.Mock>;
  let externalEntryRepo: Record<string, jest.Mock>;
  let inputDayService: Record<string, jest.Mock>;
  let productPricingService: Record<string, jest.Mock>;
  let manager: Record<string, jest.Mock>;
  let managerPurchaseRepo: Record<string, jest.Mock>;
  let managerProductRepo: Record<string, jest.Mock>;

  const purchase = (overrides: Partial<InventoryPurchaseEvent> = {}) =>
    ({
      id: 1,
      inventoryId: 2,
      inventoryNameSnapshot: 'Home',
      productId: 10,
      productNameSnapshot: 'Rice',
      qty: 2,
      qtyUnit: 'unit',
      qtyNormalized: 200,
      qtyInProductUnits: 2,
      priceSnapshot: 4,
      priceUnitSnapshot: ProductPriceUnit.KG,
      expenseAmount: 0.8,
      pricingStatus: InventoryPurchasePricingStatus.COMPLETE,
      excludedFromStats: false,
      exclusionReason: null,
      occurredAt: new Date('2026-01-01T10:00:00.000Z'),
      ...overrides,
    }) as InventoryPurchaseEvent;

  const external = (overrides: Partial<InputDayExternalEntry> = {}) =>
    ({
      id: 5,
      name: 'Restaurant',
      paymentStatus: ExternalMealEntryPaymentStatus.PAID,
      priceAmount: 12,
      occurredAt: new Date('2026-01-01T12:00:00.000Z'),
      ...overrides,
    }) as InputDayExternalEntry;

  beforeEach(() => {
    jest.clearAllMocks();
    purchaseEventRepo = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn(),
      save: jest.fn(async (value) => value),
    };
    externalEntryRepo = {
      find: jest.fn().mockResolvedValue([]),
    };
    inputDayService = {
      getInputDay: jest.fn(async () => ({
        assignment: null,
        daySet: null,
        items: [],
        externalEntries: [],
        totalsMacros: null,
      })),
    };
    productPricingService = {
      findProductOrFail: jest.fn(),
      ensureBaselineVersion: jest.fn(),
      findPriceHistoryForProduct: jest.fn().mockResolvedValue([]),
      resolvePriceAt: jest.fn(),
      resolvePricesAt: jest.fn().mockResolvedValue([]),
      assertPricePayload: jest.fn(),
      createScheduledPriceVersion: jest.fn(),
    };
    managerPurchaseRepo = {
      createQueryBuilder: jest.fn(),
      save: jest.fn(async (value) => value),
    };
    managerProductRepo = {
      save: jest.fn(async (value) => value),
    };
    manager = {
      getRepository: jest.fn((entity) => {
        if (entity === InventoryPurchaseEvent) return managerPurchaseRepo;
        if (entity === Product) return managerProductRepo;
        throw new Error(`Unexpected repository: ${String(entity)}`);
      }),
    };
    dataSource = {
      transaction: jest.fn(async (callback: (value: unknown) => unknown) =>
        callback(manager),
      ),
    };
    service = new StatisticsService(
      dataSource as never,
      purchaseEventRepo as never,
      externalEntryRepo as never,
      inputDayService as never,
      productPricingService as never,
    );
  });

  it('builds a timeline with complete, incomplete, excluded, and external expenses', async () => {
    purchaseEventRepo.find.mockResolvedValue([
      purchase(),
      purchase({
        id: 2,
        pricingStatus: InventoryPurchasePricingStatus.INCOMPLETE,
        expenseAmount: null,
        occurredAt: new Date('2026-01-02T10:00:00.000Z'),
      }),
      purchase({
        id: 3,
        pricingStatus: InventoryPurchasePricingStatus.EXCLUDED,
        excludedFromStats: false,
        occurredAt: new Date('2026-01-02T11:00:00.000Z'),
      }),
      purchase({
        id: 4,
        excludedFromStats: true,
        occurredAt: new Date('2026-01-02T12:00:00.000Z'),
      }),
    ]);
    externalEntryRepo.find.mockResolvedValue([
      external(),
      external({
        id: 6,
        paymentStatus: ExternalMealEntryPaymentStatus.FREE,
        priceAmount: null,
        occurredAt: new Date('2026-01-02T13:00:00.000Z'),
      }),
      external({
        id: 7,
        paymentStatus: ExternalMealEntryPaymentStatus.REFUNDED,
        occurredAt: new Date('2026-01-02T14:00:00.000Z'),
      }),
    ]);
    inputDayService.getInputDay
      .mockResolvedValueOnce({
        assignment: { id: 1 },
        daySet: { id: 2 },
        items: [{ id: 1 }],
        externalEntries: [{ id: 9 }],
        totalsMacros: {
          targetSource: 'daySet',
          dayTotal: { proteins: 10 },
          targets: { proteins: 20 },
          deltaToTargets: { proteins: -10 },
          incompleteNutritionKeys: ['fiber'],
        },
      })
      .mockResolvedValue({
        assignment: null,
        daySet: null,
        items: [],
        totalsMacros: null,
      });

    const result = await service.getTimeline(
      '2026-01-01',
      '2026-01-02',
      'Invalid/Zone',
    );
    expect(result).toEqual(
      expect.objectContaining({
        timezone: 'UTC',
        summary: expect.objectContaining({
          totalAmount: 12.8,
          purchaseCount: 7,
          incompletePurchaseCount: 1,
          dayCount: 2,
        }),
      }),
    );
    expect(result.days[0]).toEqual(
      expect.objectContaining({
        dateLocal: '2026-01-01',
        inputs: expect.objectContaining({
          targetSource: 'daySet',
          itemCount: 2,
          externalEntryCount: 1,
        }),
      }),
    );
    expect((result as any).days[1].expenses.events).toHaveLength(5);
    expect((result as any).days[1].inputs.targetSource).toBe('none');
    expect(inputDayService.getInputDay).toHaveBeenCalledWith(
      '2026-01-01',
      'UTC',
    );
    expect(inputDayService.getInputDay).toHaveBeenCalledWith(
      '2026-01-02',
      'UTC',
    );
  });

  it('validates timeline boundaries and normalizes empty or invalid timezones', async () => {
    await expect(
      service.getTimeline('2026-01-03', '2026-01-02'),
    ).rejects.toThrow(BadRequestException);
    await expect(service.getTimeline('bad', '2026-01-02')).rejects.toThrow(
      BadRequestException,
    );
    await expect(
      service.getTimeline('2026-01-01', '2026-01-01', ''),
    ).resolves.toEqual(
      expect.objectContaining({
        timezone: 'UTC',
        summary: expect.objectContaining({ dayCount: 1 }),
      }),
    );
  });

  it('returns price history statistics for consistent and mixed units', async () => {
    const product = {
      id: 10,
      name: 'Rice',
      price: 5,
      priceUnit: ProductPriceUnit.KG,
    } as Product;
    productPricingService.findProductOrFail.mockResolvedValue(product);
    productPricingService.ensureBaselineVersion.mockResolvedValue(null);
    productPricingService.resolvePriceAt.mockResolvedValue({
      price: 7,
      priceUnit: ProductPriceUnit.KG,
      activeVersion: null,
    });
    const versions = [
      {
        id: 1,
        productId: 10,
        price: 3,
        priceUnit: ProductPriceUnit.KG,
        effectiveFrom: new Date('2025-12-01T00:00:00.000Z'),
        effectiveTo: new Date('2026-01-05T00:00:00.000Z'),
      },
      {
        id: 2,
        productId: 10,
        price: 4,
        priceUnit: ProductPriceUnit.KG,
        effectiveFrom: new Date('2026-01-02T00:00:00.000Z'),
        effectiveTo: null,
      },
      {
        id: 3,
        productId: 10,
        price: 6,
        priceUnit: ProductPriceUnit.KG,
        effectiveFrom: new Date('2026-01-03T00:00:00.000Z'),
        effectiveTo: null,
      },
    ] as ProductPriceVersion[];
    productPricingService.findPriceHistoryForProduct.mockResolvedValue(
      versions,
    );
    const result = await service.getProductPriceHistory(
      10,
      '2026-01-01',
      '2026-01-04',
      'Europe/Paris',
    );
    expect(result).toEqual(
      expect.objectContaining({
        timezone: 'Europe/Paris',
        product: { id: 10, name: 'Rice' },
        baselineBeforeRange: expect.objectContaining({ price: 3 }),
        changes: expect.arrayContaining([
          expect.objectContaining({ price: 4, absoluteDelta: 1 }),
          expect.objectContaining({ price: 6, absoluteDelta: 2 }),
        ]),
        stats: expect.objectContaining({
          firstPrice: 3,
          lastPrice: 6,
          minPrice: 3,
          maxPrice: 6,
          hasMixedUnits: false,
        }),
      }),
    );

    productPricingService.findPriceHistoryForProduct.mockResolvedValue([
      {
        ...versions[0],
        priceUnit: ProductPriceUnit.KG,
      },
      {
        ...versions[1],
        priceUnit: ProductPriceUnit.UNIT,
      },
    ]);
    await expect(
      service.getProductPriceHistory(10, '2026-01-01', '2026-01-04'),
    ).resolves.toEqual(
      expect.objectContaining({
        stats: expect.objectContaining({
          hasMixedUnits: true,
          priceUnit: null,
        }),
      }),
    );
    await expect(
      service.getProductPriceHistory(10, '2026-01-03', '2026-01-02'),
    ).rejects.toThrow(BadRequestException);
  });

  it('updates purchase exclusion and delegates to the timeline', async () => {
    const event = purchase({ expenseAmount: null });
    purchaseEventRepo.findOne.mockResolvedValue(event);
    const timeline = { summary: { totalAmount: 0 } };
    jest.spyOn(service, 'getTimeline').mockResolvedValue(timeline as never);
    await expect(
      service.updatePurchaseEventExclusion(
        1,
        {
          excludedFromStats: true,
          exclusionReason: PurchaseExclusionReason.MANUAL,
        } as any,
        '2026-01-01',
        '2026-01-01',
      ),
    ).resolves.toBe(timeline);
    expect(event).toEqual(
      expect.objectContaining({
        excludedFromStats: true,
        exclusionReason: PurchaseExclusionReason.MANUAL,
        pricingStatus: InventoryPurchasePricingStatus.EXCLUDED,
      }),
    );

    event.expenseAmount = 0;
    await service.updatePurchaseEventExclusion(
      1,
      { excludedFromStats: false },
      '2026-01-01',
      '2026-01-01',
    );
    expect(event).toEqual(
      expect.objectContaining({
        excludedFromStats: false,
        exclusionReason: null,
        pricingStatus: InventoryPurchasePricingStatus.FREE,
      }),
    );
    event.expenseAmount = 2;
    await service.updatePurchaseEventExclusion(
      1,
      { excludedFromStats: false },
      '2026-01-01',
      '2026-01-01',
    );
    expect(event.pricingStatus).toBe(InventoryPurchasePricingStatus.COMPLETE);
    purchaseEventRepo.findOne.mockResolvedValue(null);
    await expect(
      service.updatePurchaseEventExclusion(
        99,
        { excludedFromStats: false } as any,
        '2026-01-01',
        '2026-01-01',
      ),
    ).rejects.toThrow(NotFoundException);
    expect(
      (service as any).resolvePurchaseEventPricingStatus(false, null),
    ).toBe(InventoryPurchasePricingStatus.INCOMPLETE);
  });

  it('corrects a price in a transaction and recalculates purchase events', async () => {
    const product = {
      id: 10,
      name: 'Rice',
      price: 4,
      priceUnit: ProductPriceUnit.KG,
    } as Product;
    productPricingService.findProductOrFail.mockResolvedValue(product);
    productPricingService.resolvePriceAt
      .mockResolvedValueOnce({
        price: 4,
        priceUnit: ProductPriceUnit.KG,
        activeVersion: null,
      })
      .mockResolvedValueOnce({
        price: 6,
        priceUnit: ProductPriceUnit.KG,
        activeVersion: { id: 8 },
      })
      .mockResolvedValue({
        price: 6,
        priceUnit: ProductPriceUnit.KG,
        activeVersion: { id: 8 },
      });
    productPricingService.resolvePricesAt.mockResolvedValue([
      {
        price: 6,
        priceUnit: ProductPriceUnit.KG,
        activeVersion: { id: 8 },
      },
    ]);
    const freeEvent = purchase({
      id: 20,
      productId: 10,
      pricingStatus: InventoryPurchasePricingStatus.FREE,
      occurredAt: new Date('2026-01-02T10:00:00.000Z'),
    });
    const paidEvent = purchase({
      id: 21,
      productId: 10,
      pricingStatus: InventoryPurchasePricingStatus.COMPLETE,
      occurredAt: new Date('2026-01-03T10:00:00.000Z'),
    });
    const query = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([freeEvent, paidEvent]),
    };
    managerPurchaseRepo.createQueryBuilder.mockReturnValue(query);
    jest
      .spyOn(service, 'getProductPriceHistory')
      .mockResolvedValue({ history: true } as never);

    const result = await service.correctProductPrice(
      {
        productId: 10,
        price: 6,
        priceUnit: ProductPriceUnit.KG,
        effectiveFrom: '2026-01-01',
        effectiveTo: '2026-01-04',
        recalculatePurchases: true,
      },
      'UTC',
    );
    expect(result).toEqual({
      productId: 10,
      priceHistory: { history: true },
      recalculatedPurchaseCount: 2,
    });
    expect(freeEvent).toEqual(
      expect.objectContaining({
        priceSnapshot: null,
        expenseAmount: 0,
        priceVersionId: null,
      }),
    );
    expect(paidEvent).toEqual(
      expect.objectContaining({
        priceSnapshot: 6,
        priceUnitSnapshot: ProductPriceUnit.KG,
        priceVersionId: 8,
      }),
    );
    expect(
      productPricingService.createScheduledPriceVersion,
    ).toHaveBeenCalledTimes(2);
    expect(productPricingService.resolvePricesAt).toHaveBeenCalledWith(
      product,
      [paidEvent.occurredAt],
      manager,
    );
    expect(managerProductRepo.save).toHaveBeenCalledWith(product);
  });

  it('covers price helper edge cases and correction validation', () => {
    const helpers = service as any;
    const point = (id: number, price: number, priceUnit: ProductPriceUnit) => ({
      id,
      price,
      priceUnit,
      effectiveFrom: new Date('2026-01-01').toISOString(),
      effectiveTo: null,
    });
    expect(
      helpers.buildPriceChanges(null, [point(1, 2, ProductPriceUnit.KG)]),
    ).toEqual([
      expect.objectContaining({ previousPrice: null, absoluteDelta: null }),
    ]);
    expect(
      helpers.buildPriceChanges(point(0, 0, ProductPriceUnit.KG), [
        point(1, 2, ProductPriceUnit.UNIT),
      ])[0],
    ).toEqual(
      expect.objectContaining({ absoluteDelta: null, relativeDeltaPct: null }),
    );
    expect(helpers.buildPriceStats(null, [], null, null)).toEqual(
      expect.objectContaining({
        firstPrice: null,
        lastPrice: null,
        changeCount: 0,
      }),
    );
    expect(
      helpers.parseDateBoundary('2026-01-01', 'UTC', 'date', 'exclusiveEnd'),
    ).toEqual(new Date('2026-01-02T00:00:00.000Z'));
  });
});
