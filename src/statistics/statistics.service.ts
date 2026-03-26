import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DateTime } from 'luxon';
import { Between, Repository } from 'typeorm';
import { InputDayService } from 'src/input-day/input-day.service';
import { InventoryPurchaseEvent } from 'src/inventory/entities/inventory-purchase-event.entity';
import { InventoryPurchasePricingStatus } from 'src/inventory/enums/inventory-purchase-pricing-status.enum';
import { Product } from 'src/product/entities/product.entity';
import { ProductPriceVersion } from 'src/product/entities/product-price-version.entity';
import { ProductPricingService } from 'src/product/product-pricing.service';
import { ProductPriceUnit } from 'src/product/enums/product-price-unit.enum';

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
    @InjectRepository(InventoryPurchaseEvent)
    private readonly purchaseEventRepo: Repository<InventoryPurchaseEvent>,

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

    const fromDateTime = DateTime.fromISO(normalizedFrom, { zone }).startOf('day');
    const toDateTime = DateTime.fromISO(normalizedTo, { zone }).endOf('day');
    const purchaseEvents = await this.purchaseEventRepo.find({
      where: {
        occurredAt: Between(fromDateTime.toUTC().toJSDate(), toDateTime.toUTC().toJSDate()),
      },
      order: {
        occurredAt: 'ASC',
        id: 'ASC',
      },
    });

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
      const dateLocal =
        DateTime.fromJSDate(event.occurredAt, { zone: 'utc' })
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
        occurredAt: event.occurredAt.toISOString(),
      });
      expenseByDate.set(dateLocal, current);
    });

    const days: Array<Record<string, unknown>> = [];
    let totalAmount = 0;
    let purchaseCount = 0;
    let incompletePurchaseCount = 0;
    let cursor = DateTime.fromISO(normalizedFrom);
    const end = DateTime.fromISO(normalizedTo);

    while (cursor <= end) {
      const dateLocal = cursor.toFormat('yyyy-LL-dd');
      const expense = expenseByDate.get(dateLocal) ?? {
        totalAmount: 0,
        purchaseCount: 0,
        incompletePurchaseCount: 0,
        events: [],
      };
      const inputDay = (await this.inputDayService.getInputDay(
        dateLocal,
        zone,
      )) as InputDaySnapshot;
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
          incompleteNutritionKeys: inputDay.totalsMacros?.incompleteNutritionKeys ?? [],
          itemCount: inputDay.items.length,
        },
      });

      cursor = cursor.plus({ days: 1 });
    }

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

    const product = await this.productPricingService.findProductOrFail(productId);
    await this.productPricingService.ensureBaselineVersion(product);
    const history = await this.priceVersionRepo.find({
      where: { productId },
      order: { effectiveFrom: 'ASC', id: 'ASC' },
    });
    const currentPrice = await this.productPricingService.resolvePriceAt(product, new Date());

    const fromDateTime = DateTime.fromISO(normalizedFrom, { zone }).startOf('day').toUTC();
    const toDateTime = DateTime.fromISO(normalizedTo, { zone }).endOf('day').toUTC();
    const baselineBeforeRange =
      [...history]
        .reverse()
        .find((version) => version.effectiveFrom < fromDateTime.toJSDate()) ?? null;
    const changesInRange = history.filter(
      (version) =>
        version.effectiveFrom >= fromDateTime.toJSDate() &&
        version.effectiveFrom <= toDateTime.toJSDate(),
    );

    const baselinePoint = baselineBeforeRange
      ? this.toPricePoint(baselineBeforeRange)
      : null;
    const changePoints = changesInRange.map((version) => this.toPricePoint(version));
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

  private buildPriceChanges(
    baseline: ProductPricePoint | null,
    changes: ProductPricePoint[],
  ) {
    let previous = baseline;

    return changes.map((change) => {
      const absoluteDelta =
        previous && previous.priceUnit === change.priceUnit
          ? Math.round((change.price - previous.price) * 100) / 100
          : null;
      const relativeDeltaPct =
        previous &&
        previous.priceUnit === change.priceUnit &&
        previous.price !== 0
          ? Math.round(((change.price - previous.price) / previous.price) * 10000) / 100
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
    const lastPoint = changes[changes.length - 1] ?? baseline;
    const unit = isConsistent ? firstPoint?.priceUnit ?? currentPriceUnit ?? null : null;
    const numericValues = isConsistent ? points.map((point) => point.price) : [];

    return {
      firstPrice: firstPoint?.price ?? currentPrice ?? null,
      lastPrice: lastPoint?.price ?? currentPrice ?? null,
      absoluteDelta:
        isConsistent &&
        firstPoint &&
        lastPoint
          ? Math.round((lastPoint.price - firstPoint.price) * 100) / 100
          : null,
      relativeDeltaPct:
        isConsistent &&
        firstPoint &&
        lastPoint &&
        firstPoint.price !== 0
          ? Math.round(((lastPoint.price - firstPoint.price) / firstPoint.price) * 10000) / 100
          : null,
      changeCount: changes.length,
      minPrice: numericValues.length ? Math.min(...numericValues) : currentPrice,
      maxPrice: numericValues.length ? Math.max(...numericValues) : currentPrice,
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
      effectiveTo: version.effectiveTo ? version.effectiveTo.toISOString() : null,
    };
  }

  private validateDateLocal(value: string, field: string): string {
    const parsed = DateTime.fromISO(value);
    if (!parsed.isValid || value.length !== 10) {
      throw new BadRequestException(`${field} must be a local date in YYYY-MM-DD format`);
    }
    return parsed.toFormat('yyyy-LL-dd');
  }

  private normalizeTimezone(value: string): string {
    const candidate = value.trim() || 'UTC';
    return DateTime.now().setZone(candidate).isValid ? candidate : 'UTC';
  }
}
