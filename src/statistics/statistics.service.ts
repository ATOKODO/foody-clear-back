import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DateTime } from 'luxon';
import { Between, DataSource, Repository } from 'typeorm';
import { InputDayService } from 'src/input-day/input-day.service';
import { InputDayExternalEntry } from 'src/input-day/entities/input-day-external-entry.entity';
import { InventoryPurchaseEvent } from 'src/inventory/entities/inventory-purchase-event.entity';
import { InventoryPurchasePricingStatus } from 'src/inventory/enums/inventory-purchase-pricing-status.enum';
import { PurchaseExclusionReason } from 'src/inventory/enums/purchase-exclusion-reason.enum';
import { ExternalMealEntryPaymentStatus } from 'src/input-day/enums/external-meal-entry-payment-status.enum';
import { Product } from 'src/product/entities/product.entity';
import { ProductPriceVersion } from 'src/product/entities/product-price-version.entity';
import { ProductPricingService } from 'src/product/product-pricing.service';
import { ProductPriceUnit } from 'src/product/enums/product-price-unit.enum';
import { resolveExpenseAmount } from 'src/product/product-price.util';
import { ProductPriceCorrectionDto } from './dto/product-price-correction.dto';
import { UpdatePurchaseEventExclusionDto } from './dto/update-purchase-event-exclusion.dto';

type ProductPricePoint = {
  id: number;
  price: number;
  priceUnit: ProductPriceUnit;
  effectiveFrom: string;
  effectiveTo: string | null;
};

type InputDaySnapshot = {
  assignment: unknown;
  daySet: unknown;
  items: unknown[];
  externalEntries?: Array<{
    id: number;
    name: string;
    paymentStatus: string;
    priceAmount: number | null;
    occurredAt: string;
  }>;
  totalsMacros?: {
    targetSource?: string;
    dayTotal?: Record<string, unknown>;
    targets?: Record<string, unknown> | null;
    deltaToTargets?: Record<string, unknown> | null;
    incompleteNutritionKeys?: string[];
  } | null;
};

@Injectable()
export class StatisticsService {
  constructor(
    private readonly dataSource: DataSource,

    @InjectRepository(InventoryPurchaseEvent)
    private readonly purchaseEventRepo: Repository<InventoryPurchaseEvent>,

    @InjectRepository(InputDayExternalEntry)
    private readonly externalEntryRepo: Repository<InputDayExternalEntry>,

    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,

    @InjectRepository(ProductPriceVersion)
    private readonly priceVersionRepo: Repository<ProductPriceVersion>,

    private readonly inputDayService: InputDayService,
    private readonly productPricingService: ProductPricingService,
  ) {}

  async getTimeline(
    fromDateLocal: string,
    toDateLocal: string,
    timezone = 'UTC',
  ) {
    const zone = this.normalizeTimezone(timezone);
    const normalizedFrom = this.validateDateLocal(fromDateLocal, 'from');
    const normalizedTo = this.validateDateLocal(toDateLocal, 'to');
    if (normalizedTo < normalizedFrom) {
      throw new BadRequestException('to must be greater than or equal to from');
    }

    const fromDateTime = DateTime.fromISO(normalizedFrom, { zone }).startOf(
      'day',
    );
    const toDateTime = DateTime.fromISO(normalizedTo, { zone }).endOf('day');
    const [purchaseEvents, externalEntries] = await Promise.all([
      this.purchaseEventRepo.find({
        where: {
          occurredAt: Between(
            fromDateTime.toUTC().toJSDate(),
            toDateTime.toUTC().toJSDate(),
          ),
        },
        order: {
          occurredAt: 'ASC',
          id: 'ASC',
        },
      }),
      this.externalEntryRepo.find({
        where: {
          occurredAt: Between(
            fromDateTime.toUTC().toJSDate(),
            toDateTime.toUTC().toJSDate(),
          ),
        },
        order: {
          occurredAt: 'ASC',
          id: 'ASC',
        },
      }),
    ]);

    const expenseByDate = new Map<
      string,
      {
        totalAmount: number;
        purchaseCount: number;
        incompletePurchaseCount: number;
        events: Array<Record<string, unknown>>;
      }
    >();

    purchaseEvents.forEach((event) => {
      const dateLocal = DateTime.fromJSDate(event.occurredAt, { zone: 'utc' })
        .setZone(zone)
        .toFormat('yyyy-LL-dd');
      const current = expenseByDate.get(dateLocal) ?? {
        totalAmount: 0,
        purchaseCount: 0,
        incompletePurchaseCount: 0,
        events: [],
      };
      current.purchaseCount += 1;
      if (
        event.excludedFromStats ||
        event.pricingStatus === InventoryPurchasePricingStatus.EXCLUDED
      ) {
        // Excluded events stay visible in the timeline but do not affect totals.
      } else if (
        event.pricingStatus === InventoryPurchasePricingStatus.INCOMPLETE ||
        event.expenseAmount == null
      ) {
        current.incompletePurchaseCount += 1;
      } else {
        current.totalAmount =
          Math.round((current.totalAmount + event.expenseAmount) * 100) / 100;
      }
      current.events.push({
        id: event.id,
        inventoryId: event.inventoryId,
        inventoryName: event.inventoryNameSnapshot,
        productId: event.productId,
        productName: event.productNameSnapshot,
        qty: event.qty,
        qtyUnit: event.qtyUnit,
        qtyNormalized: event.qtyNormalized,
        qtyInProductUnits: event.qtyInProductUnits,
        priceSnapshot: event.priceSnapshot,
        priceUnitSnapshot: event.priceUnitSnapshot,
        expenseAmount: event.expenseAmount,
        pricingStatus: event.pricingStatus,
        excludedFromStats: event.excludedFromStats,
        exclusionReason: event.exclusionReason,
        occurredAt: event.occurredAt.toISOString(),
      });
      expenseByDate.set(dateLocal, current);
    });

    externalEntries.forEach((entry) => {
      const dateLocal = DateTime.fromJSDate(entry.occurredAt, { zone: 'utc' })
        .setZone(zone)
        .toFormat('yyyy-LL-dd');
      const current = expenseByDate.get(dateLocal) ?? {
        totalAmount: 0,
        purchaseCount: 0,
        incompletePurchaseCount: 0,
        events: [],
      };
      const isPaid =
        entry.paymentStatus === ExternalMealEntryPaymentStatus.PAID;
      const expenseAmount = isPaid ? entry.priceAmount : 0;
      current.purchaseCount += 1;
      if (expenseAmount != null && isPaid) {
        current.totalAmount =
          Math.round((current.totalAmount + expenseAmount) * 100) / 100;
      }
      current.events.push({
        id: 100000000 + entry.id,
        inventoryId: null,
        inventoryName: null,
        productId: null,
        productName: entry.name,
        qty: 1,
        qtyUnit: 'repas',
        qtyNormalized: 1,
        qtyInProductUnits: 1,
        priceSnapshot: isPaid ? entry.priceAmount : null,
        priceUnitSnapshot: null,
        expenseAmount,
        pricingStatus: this.resolveExternalMealPricingStatus(
          entry.paymentStatus,
        ),
        excludedFromStats:
          entry.paymentStatus === ExternalMealEntryPaymentStatus.REFUNDED,
        exclusionReason:
          entry.paymentStatus === ExternalMealEntryPaymentStatus.REFUNDED
            ? PurchaseExclusionReason.REFUNDED
            : null,
        occurredAt: entry.occurredAt.toISOString(),
      });
      expenseByDate.set(dateLocal, current);
    });

    const dateLocals: string[] = [];
    let cursor = DateTime.fromISO(normalizedFrom);
    const end = DateTime.fromISO(normalizedTo);

    while (cursor <= end) {
      dateLocals.push(cursor.toFormat('yyyy-LL-dd'));
      cursor = cursor.plus({ days: 1 });
    }

    const inputDays = await Promise.all(
      dateLocals.map(
        (dateLocal) =>
          this.inputDayService.getInputDay(
            dateLocal,
            zone,
          ) as Promise<InputDaySnapshot>,
      ),
    );

    const days: Array<Record<string, unknown>> = [];
    let totalAmount = 0;
    let purchaseCount = 0;
    let incompletePurchaseCount = 0;

    dateLocals.forEach((dateLocal, index) => {
      const expense = expenseByDate.get(dateLocal) ?? {
        totalAmount: 0,
        purchaseCount: 0,
        incompletePurchaseCount: 0,
        events: [],
      };
      const inputDay = inputDays[index];
      totalAmount = Math.round((totalAmount + expense.totalAmount) * 100) / 100;
      purchaseCount += expense.purchaseCount;
      incompletePurchaseCount += expense.incompletePurchaseCount;

      days.push({
        dateLocal,
        expenses: expense,
        inputs: {
          assignment: inputDay.assignment,
          daySet: inputDay.daySet,
          targetSource: inputDay.totalsMacros?.targetSource ?? 'none',
          dayTotal: inputDay.totalsMacros?.dayTotal ?? {},
          targets: inputDay.totalsMacros?.targets ?? null,
          deltaToTargets: inputDay.totalsMacros?.deltaToTargets ?? null,
          incompleteNutritionKeys:
            inputDay.totalsMacros?.incompleteNutritionKeys ?? [],
          itemCount:
            inputDay.items.length + (inputDay.externalEntries?.length ?? 0),
          externalEntryCount: inputDay.externalEntries?.length ?? 0,
        },
      });
    });

    return {
      fromDateLocal: normalizedFrom,
      toDateLocal: normalizedTo,
      timezone: zone,
      summary: {
        totalAmount,
        purchaseCount,
        incompletePurchaseCount,
        dayCount: days.length,
      },
      days,
    };
  }

  async getProductPriceHistory(
    productId: number,
    fromDateLocal: string,
    toDateLocal: string,
    timezone = 'UTC',
  ) {
    const zone = this.normalizeTimezone(timezone);
    const normalizedFrom = this.validateDateLocal(fromDateLocal, 'from');
    const normalizedTo = this.validateDateLocal(toDateLocal, 'to');
    if (normalizedTo < normalizedFrom) {
      throw new BadRequestException('to must be greater than or equal to from');
    }

    const product =
      await this.productPricingService.findProductOrFail(productId);
    await this.productPricingService.ensureBaselineVersion(product);
    const history = await this.priceVersionRepo.find({
      where: { productId },
      order: { effectiveFrom: 'ASC', id: 'ASC' },
    });
    const currentPrice = await this.productPricingService.resolvePriceAt(
      product,
      new Date(),
    );

    const fromDateTime = DateTime.fromISO(normalizedFrom, { zone })
      .startOf('day')
      .toUTC();
    const toDateTime = DateTime.fromISO(normalizedTo, { zone })
      .endOf('day')
      .toUTC();
    const baselineBeforeRange =
      [...history]
        .reverse()
        .find((version) => version.effectiveFrom < fromDateTime.toJSDate()) ??
      null;
    const changesInRange = history.filter(
      (version) =>
        version.effectiveFrom >= fromDateTime.toJSDate() &&
        version.effectiveFrom <= toDateTime.toJSDate(),
    );

    const baselinePoint = baselineBeforeRange
      ? this.toPricePoint(baselineBeforeRange)
      : null;
    const changePoints = changesInRange.map((version) =>
      this.toPricePoint(version),
    );
    const stats = this.buildPriceStats(
      baselinePoint,
      changePoints,
      currentPrice.price,
      currentPrice.priceUnit,
    );

    return {
      fromDateLocal: normalizedFrom,
      toDateLocal: normalizedTo,
      timezone: zone,
      product: {
        id: product.id,
        name: product.name,
      },
      currentPrice: {
        price: currentPrice.price,
        priceUnit: currentPrice.priceUnit,
      },
      baselineBeforeRange: baselinePoint,
      changes: this.buildPriceChanges(baselinePoint, changePoints),
      stats,
    };
  }

  async updatePurchaseEventExclusion(
    eventId: number,
    dto: UpdatePurchaseEventExclusionDto,
    fromDateLocal: string,
    toDateLocal: string,
    timezone = 'UTC',
  ) {
    const event = await this.purchaseEventRepo.findOne({
      where: { id: eventId },
    });
    if (!event) {
      throw new NotFoundException(
        `Purchase event with id ${eventId} not found`,
      );
    }

    event.excludedFromStats = dto.excludedFromStats;
    event.exclusionReason = dto.excludedFromStats
      ? (dto.exclusionReason ?? null)
      : null;
    event.pricingStatus = this.resolvePurchaseEventPricingStatus(
      dto.excludedFromStats,
      event.expenseAmount,
    );

    await this.purchaseEventRepo.save(event);
    return this.getTimeline(fromDateLocal, toDateLocal, timezone);
  }

  async correctProductPrice(dto: ProductPriceCorrectionDto, timezone = 'UTC') {
    const zone = this.normalizeTimezone(timezone);
    const effectiveFrom = this.parseDateBoundary(
      dto.effectiveFrom,
      zone,
      'effectiveFrom',
      'start',
    );
    const effectiveTo = dto.effectiveTo
      ? this.parseDateBoundary(
          dto.effectiveTo,
          zone,
          'effectiveTo',
          'exclusiveEnd',
        )
      : null;
    if (effectiveTo && effectiveTo <= effectiveFrom) {
      throw new BadRequestException('effectiveTo must be after effectiveFrom');
    }

    const result = await this.dataSource.transaction(async (manager) => {
      const product = await this.productPricingService.findProductOrFail(
        dto.productId,
        manager,
      );
      this.productPricingService.assertPricePayload(dto.price, dto.priceUnit);
      await this.productPricingService.ensureBaselineVersion(
        product,
        manager,
        effectiveFrom,
      );

      const restorePrice = effectiveTo
        ? await this.productPricingService.resolvePriceAt(
            product,
            effectiveTo,
            manager,
          )
        : null;
      await this.productPricingService.createScheduledPriceVersion(
        product,
        dto.price,
        dto.priceUnit,
        effectiveFrom,
        manager,
      );

      if (
        effectiveTo &&
        restorePrice?.price != null &&
        restorePrice.priceUnit != null
      ) {
        await this.productPricingService.createScheduledPriceVersion(
          product,
          restorePrice.price,
          restorePrice.priceUnit,
          effectiveTo,
          manager,
        );
      }

      const currentPrice = await this.productPricingService.resolvePriceAt(
        product,
        new Date(),
        manager,
      );
      product.price = currentPrice.price;
      product.priceUnit = currentPrice.priceUnit;
      await manager.getRepository(Product).save(product);

      const recalculatedPurchaseCount = dto.recalculatePurchases
        ? await this.recalculatePurchaseEventsForProduct(
            manager,
            product,
            effectiveFrom,
            effectiveTo,
          )
        : 0;

      return { recalculatedPurchaseCount };
    });

    return {
      productId: dto.productId,
      priceHistory: await this.getProductPriceHistory(
        dto.productId,
        dto.effectiveFrom,
        dto.effectiveTo || dto.effectiveFrom,
        zone,
      ),
      recalculatedPurchaseCount: result.recalculatedPurchaseCount,
    };
  }

  private resolveExternalMealPricingStatus(
    paymentStatus: ExternalMealEntryPaymentStatus,
  ): InventoryPurchasePricingStatus {
    if (paymentStatus === ExternalMealEntryPaymentStatus.PAID) {
      return InventoryPurchasePricingStatus.COMPLETE;
    }
    if (paymentStatus === ExternalMealEntryPaymentStatus.FREE) {
      return InventoryPurchasePricingStatus.FREE;
    }
    return InventoryPurchasePricingStatus.EXCLUDED;
  }

  private resolvePurchaseEventPricingStatus(
    excludedFromStats: boolean,
    expenseAmount: number | null,
  ): InventoryPurchasePricingStatus {
    if (excludedFromStats) {
      return InventoryPurchasePricingStatus.EXCLUDED;
    }
    if (expenseAmount == null) {
      return InventoryPurchasePricingStatus.INCOMPLETE;
    }
    if (expenseAmount === 0) {
      return InventoryPurchasePricingStatus.FREE;
    }
    return InventoryPurchasePricingStatus.COMPLETE;
  }

  private buildPriceChanges(
    baseline: ProductPricePoint | null,
    changes: ProductPricePoint[],
  ) {
    let previous = baseline;

    return changes.map((change) => {
      const previousPrice = previous?.price;
      const previousPriceUnit = previous?.priceUnit;
      const hasSamePriceUnit =
        previousPriceUnit !== undefined &&
        previousPriceUnit === change.priceUnit;
      const absoluteDelta =
        hasSamePriceUnit && previousPrice !== undefined
          ? Math.round((change.price - previousPrice) * 100) / 100
          : null;
      const relativeDeltaPct =
        hasSamePriceUnit && previousPrice !== undefined && previousPrice !== 0
          ? Math.round(
              ((change.price - previousPrice) / previousPrice) * 10000,
            ) / 100
          : null;
      const payload = {
        ...change,
        previousPrice: previous?.price ?? null,
        previousPriceUnit: previous?.priceUnit ?? null,
        absoluteDelta,
        relativeDeltaPct,
      };
      previous = change;
      return payload;
    });
  }

  private buildPriceStats(
    baseline: ProductPricePoint | null,
    changes: ProductPricePoint[],
    currentPrice: number | null,
    currentPriceUnit: ProductPriceUnit | null,
  ) {
    const points = [...(baseline ? [baseline] : []), ...changes];
    const units = new Set(points.map((point) => point.priceUnit));
    const isConsistent = units.size <= 1;
    const firstPoint = points[0] ?? null;
    const lastPoint = changes.at(-1) ?? baseline;
    const unit = isConsistent
      ? (firstPoint?.priceUnit ?? currentPriceUnit ?? null)
      : null;
    const numericValues = isConsistent
      ? points.map((point) => point.price)
      : [];

    return {
      firstPrice: firstPoint?.price ?? currentPrice ?? null,
      lastPrice: lastPoint?.price ?? currentPrice ?? null,
      absoluteDelta:
        isConsistent && firstPoint && lastPoint
          ? Math.round((lastPoint.price - firstPoint.price) * 100) / 100
          : null,
      relativeDeltaPct:
        isConsistent && firstPoint && lastPoint && firstPoint.price !== 0
          ? Math.round(
              ((lastPoint.price - firstPoint.price) / firstPoint.price) * 10000,
            ) / 100
          : null,
      changeCount: changes.length,
      minPrice: numericValues.length
        ? Math.min(...numericValues)
        : currentPrice,
      maxPrice: numericValues.length
        ? Math.max(...numericValues)
        : currentPrice,
      priceUnit: unit,
      hasMixedUnits: !isConsistent,
    };
  }

  private toPricePoint(version: ProductPriceVersion): ProductPricePoint {
    return {
      id: version.id,
      price: version.price,
      priceUnit: version.priceUnit,
      effectiveFrom: version.effectiveFrom.toISOString(),
      effectiveTo: version.effectiveTo
        ? version.effectiveTo.toISOString()
        : null,
    };
  }

  private parseDateBoundary(
    value: string,
    zone: string,
    field: string,
    mode: 'start' | 'exclusiveEnd',
  ): Date {
    const normalized = this.validateDateLocal(value, field);
    const parsed = DateTime.fromISO(normalized, { zone }).startOf('day');
    return (mode === 'exclusiveEnd' ? parsed.plus({ days: 1 }) : parsed)
      .toUTC()
      .toJSDate();
  }

  private async recalculatePurchaseEventsForProduct(
    manager: import('typeorm').EntityManager,
    product: Product,
    effectiveFrom: Date,
    effectiveTo: Date | null,
  ): Promise<number> {
    const query = manager
      .getRepository(InventoryPurchaseEvent)
      .createQueryBuilder('event')
      .where('event.productId = :productId', { productId: product.id })
      .andWhere('event.occurredAt >= :effectiveFrom', { effectiveFrom })
      .andWhere('event.excludedFromStats = false')
      .andWhere('event.pricingStatus != :excludedStatus', {
        excludedStatus: InventoryPurchasePricingStatus.EXCLUDED,
      });

    if (effectiveTo) {
      query.andWhere('event.occurredAt < :effectiveTo', { effectiveTo });
    }

    const events = await query.getMany();
    for (const event of events) {
      if (event.pricingStatus === InventoryPurchasePricingStatus.FREE) {
        event.priceSnapshot = null;
        event.priceUnitSnapshot = null;
        event.priceVersionId = null;
        event.expenseAmount = 0;
        continue;
      }

      const resolvedPrice = await this.productPricingService.resolvePriceAt(
        product,
        event.occurredAt,
        manager,
      );
      const expenseAmount = resolveExpenseAmount({
        price: resolvedPrice.price,
        priceUnit: resolvedPrice.priceUnit,
        qtyNormalized: event.qtyNormalized,
        qtyInProductUnits: event.qtyInProductUnits,
      });
      event.priceSnapshot = resolvedPrice.price;
      event.priceUnitSnapshot = resolvedPrice.priceUnit;
      event.priceVersionId = resolvedPrice.activeVersion?.id ?? null;
      event.expenseAmount = expenseAmount;
      event.pricingStatus =
        expenseAmount == null
          ? InventoryPurchasePricingStatus.INCOMPLETE
          : InventoryPurchasePricingStatus.COMPLETE;
    }

    if (events.length) {
      await manager.getRepository(InventoryPurchaseEvent).save(events);
    }

    return events.length;
  }

  private validateDateLocal(value: string, field: string): string {
    const parsed = DateTime.fromISO(value);
    if (!parsed.isValid || value.length !== 10) {
      throw new BadRequestException(
        `${field} must be a local date in YYYY-MM-DD format`,
      );
    }
    return parsed.toFormat('yyyy-LL-dd');
  }

  private normalizeTimezone(value: string): string {
    const candidate = value.trim() || 'UTC';
    return DateTime.now().setZone(candidate).isValid ? candidate : 'UTC';
  }
}
