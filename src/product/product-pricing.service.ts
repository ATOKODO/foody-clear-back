import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DateTime } from 'luxon';
import {
  EntityManager,
  In,
  IsNull,
  LessThanOrEqual,
  MoreThan,
  Repository,
} from 'typeorm';
import { Product } from './entities/product.entity';
import { ProductPriceVersion } from './entities/product-price-version.entity';
import { ProductPriceUnit } from './enums/product-price-unit.enum';

export type ResolvedProductPrice = {
  price: number | null;
  priceUnit: ProductPriceUnit | null;
  activeVersion: ProductPriceVersion | null;
};

@Injectable()
export class ProductPricingService {
  /** Creates a pricing service backed by product and price-history repositories. */
  constructor(
    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,

    @InjectRepository(ProductPriceVersion)
    private readonly priceVersionRepo: Repository<ProductPriceVersion>,
  ) {}

  /** Mutates one product with the price that is active at the requested instant. */
  async applyCurrentPrice(
    product: Product,
    at = new Date(),
    manager?: EntityManager,
  ): Promise<Product> {
    const resolved = await this.resolvePriceAt(product, at, manager);
    product.price = resolved.price;
    product.priceUnit = resolved.priceUnit;
    return product;
  }

  /** Resolves and applies prices to a product collection with bounded queries. */
  async applyCurrentPriceToMany(
    products: Product[],
    at = new Date(),
    manager?: EntityManager,
  ): Promise<Product[]> {
    const resolvedByProductId = await this.resolvePricesForProductsAt(
      products,
      at,
      manager,
    );
    products.forEach((product) => {
      const resolved = resolvedByProductId.get(product.id);
      if (resolved) {
        product.price = resolved.price;
        product.priceUnit = resolved.priceUnit;
      }
    });
    return products;
  }

  /** Resolves many product prices at one instant with a bounded query count. */
  async resolvePricesForProductsAt(
    products: Product[],
    at = new Date(),
    manager?: EntityManager,
  ): Promise<Map<number, ResolvedProductPrice>> {
    if (products.length === 0) {
      return new Map();
    }

    const repo = this.getPriceVersionRepo(manager);
    const normalizedAt = this.normalizeDate(at, 'at');
    const productById = new Map(
      products.map((product) => [product.id, product]),
    );
    const productIds = Array.from(productById.keys());
    const activeVersions = await repo.find({
      where: [
        {
          productId: In(productIds),
          effectiveFrom: LessThanOrEqual(normalizedAt),
          effectiveTo: IsNull(),
        },
        {
          productId: In(productIds),
          effectiveFrom: LessThanOrEqual(normalizedAt),
          effectiveTo: MoreThan(normalizedAt),
        },
      ],
      order: {
        effectiveFrom: 'DESC',
        id: 'DESC',
      },
    });
    const resolvedByProductId = this.indexLatestVersions(activeVersions);
    const unresolvedProductIds = productIds.filter(
      (productId) => !resolvedByProductId.has(productId),
    );

    if (unresolvedProductIds.length > 0) {
      const histories = await repo.find({
        where: { productId: In(unresolvedProductIds) },
        order: { effectiveFrom: 'ASC', id: 'ASC' },
      });
      const earliestByProductId = this.indexEarliestVersions(histories);
      const baselines = unresolvedProductIds.flatMap((productId) => {
        const product = productById.get(productId);
        if (
          earliestByProductId.has(productId) ||
          !product ||
          product.price == null ||
          !Number.isFinite(product.price) ||
          product.priceUnit == null
        ) {
          return [];
        }

        return [
          repo.create({
            productId,
            price: product.price,
            priceUnit: product.priceUnit,
            effectiveFrom: normalizedAt,
            effectiveTo: null,
          }),
        ];
      });
      const savedBaselines = baselines.length ? await repo.save(baselines) : [];
      savedBaselines.forEach((baseline) => {
        earliestByProductId.set(baseline.productId, baseline);
      });

      unresolvedProductIds.forEach((productId) => {
        const baseline = earliestByProductId.get(productId);
        if (baseline && baseline.effectiveFrom <= normalizedAt) {
          resolvedByProductId.set(productId, baseline);
        }
      });
    }

    const pricesByProductId = new Map<number, ResolvedProductPrice>();
    productById.forEach((product, productId) => {
      const activeVersion = resolvedByProductId.get(product.id);
      pricesByProductId.set(
        productId,
        activeVersion
          ? {
              price: activeVersion.price,
              priceUnit: activeVersion.priceUnit,
              activeVersion,
            }
          : {
              price: product.price ?? null,
              priceUnit: product.priceUnit ?? null,
              activeVersion: null,
            },
      );
    });
    return pricesByProductId;
  }

  /** Resolves one product price at an instant, creating a legacy baseline if needed. */
  async resolvePriceAt(
    product: Product,
    at = new Date(),
    manager?: EntityManager,
  ): Promise<ResolvedProductPrice> {
    const repo = this.getPriceVersionRepo(manager);
    const normalizedAt = this.normalizeDate(at, 'at');

    let activeVersion = await repo.findOne({
      where: [
        {
          productId: product.id,
          effectiveFrom: LessThanOrEqual(normalizedAt),
          effectiveTo: IsNull(),
        },
        {
          productId: product.id,
          effectiveFrom: LessThanOrEqual(normalizedAt),
          effectiveTo: MoreThan(normalizedAt),
        },
      ],
      order: {
        effectiveFrom: 'DESC',
        id: 'DESC',
      },
    });

    if (!activeVersion) {
      const baseline = await this.ensureBaselineVersion(
        product,
        manager,
        normalizedAt,
      );
      if (baseline && baseline.effectiveFrom <= normalizedAt) {
        activeVersion = baseline;
      }
    }

    if (activeVersion) {
      return {
        price: activeVersion.price,
        priceUnit: activeVersion.priceUnit,
        activeVersion,
      };
    }

    return {
      price: product.price ?? null,
      priceUnit: product.priceUnit ?? null,
      activeVersion: null,
    };
  }

  /** Resolves multiple instants from one loaded price history. */
  async resolvePricesAt(
    product: Product,
    instants: Date[],
    manager?: EntityManager,
  ): Promise<ResolvedProductPrice[]> {
    if (instants.length === 0) {
      return [];
    }

    const normalizedInstants = instants.map((instant) =>
      this.normalizeDate(instant, 'at'),
    );
    let versions = await this.findPriceHistoryForProduct(product.id, manager);
    if (versions.length === 0) {
      const firstInstant = normalizedInstants.reduce((earliest, instant) =>
        instant < earliest ? instant : earliest,
      );
      const baseline = await this.ensureBaselineVersion(
        product,
        manager,
        firstInstant,
      );
      versions = baseline ? [baseline] : [];
    }

    return normalizedInstants.map((instant) =>
      this.resolvePriceFromVersions(product, versions, instant),
    );
  }

  /** Creates a first price-history row from legacy product fields when possible. */
  async ensureBaselineVersion(
    product: Product,
    manager?: EntityManager,
    effectiveFrom = new Date(),
  ): Promise<ProductPriceVersion | null> {
    if (
      product.price == null ||
      !Number.isFinite(product.price) ||
      product.priceUnit == null
    ) {
      return null;
    }

    const repo = this.getPriceVersionRepo(manager);
    const existing = await repo.findOne({
      where: { productId: product.id },
      order: { effectiveFrom: 'ASC', id: 'ASC' },
    });
    if (existing) {
      return existing;
    }

    const created = repo.create({
      productId: product.id,
      price: product.price,
      priceUnit: product.priceUnit,
      effectiveFrom: this.normalizeDate(effectiveFrom, 'effectiveFrom'),
      effectiveTo: null,
    });
    return repo.save(created);
  }

  /** Backfills baseline price rows for every legacy product without history. */
  async bootstrapBaselineVersions(effectiveFrom = new Date()): Promise<number> {
    const normalizedEffectiveFrom = this.normalizeDate(
      effectiveFrom,
      'effectiveFrom',
    );
    const products = await this.productRepo
      .createQueryBuilder('product')
      .leftJoin(
        ProductPriceVersion,
        'priceVersion',
        'priceVersion.productId = product.id',
      )
      .where('product.price IS NOT NULL')
      .andWhere('product.priceUnit IS NOT NULL')
      .andWhere('priceVersion.id IS NULL')
      .getMany();

    if (products.length === 0) {
      return 0;
    }

    const created = products.map((product) =>
      this.priceVersionRepo.create({
        productId: product.id,
        price: product.price as number,
        priceUnit: product.priceUnit as ProductPriceUnit,
        effectiveFrom: normalizedEffectiveFrom,
        effectiveTo: null,
      }),
    );
    await this.priceVersionRepo.save(created);
    return created.length;
  }

  /** Inserts or updates a scheduled price while keeping adjacent ranges contiguous. */
  async createScheduledPriceVersion(
    product: Product,
    nextPrice: number,
    nextPriceUnit: ProductPriceUnit,
    effectiveFrom: Date,
    manager?: EntityManager,
  ): Promise<ProductPriceVersion> {
    const repo = this.getPriceVersionRepo(manager);
    const normalizedEffectiveFrom = this.normalizeDate(
      effectiveFrom,
      'priceEffectiveFrom',
    );
    const now = new Date();
    const current = await this.resolvePriceAt(product, now, manager);

    const versions = await repo.find({
      where: { productId: product.id },
      order: { effectiveFrom: 'ASC', id: 'ASC' },
    });

    if (
      versions.length === 0 &&
      current.price != null &&
      current.priceUnit != null
    ) {
      const baselineTime =
        normalizedEffectiveFrom.getTime() <= now.getTime()
          ? new Date(normalizedEffectiveFrom.getTime() - 1)
          : now;
      const baseline = repo.create({
        productId: product.id,
        price: current.price,
        priceUnit: current.priceUnit,
        effectiveFrom: baselineTime,
        effectiveTo:
          normalizedEffectiveFrom.getTime() <= baselineTime.getTime()
            ? null
            : normalizedEffectiveFrom,
      });
      versions.push(await repo.save(baseline));
    }

    const versionAtSameInstant = versions.find(
      (version) =>
        version.effectiveFrom.getTime() === normalizedEffectiveFrom.getTime(),
    );
    if (versionAtSameInstant) {
      versionAtSameInstant.price = nextPrice;
      versionAtSameInstant.priceUnit = nextPriceUnit;
      return repo.save(versionAtSameInstant);
    }

    const previous =
      [...versions]
        .reverse()
        .find(
          (version) =>
            version.effectiveFrom.getTime() < normalizedEffectiveFrom.getTime(),
        ) ?? null;
    const next =
      versions.find(
        (version) =>
          version.effectiveFrom.getTime() > normalizedEffectiveFrom.getTime(),
      ) ?? null;

    if (
      previous &&
      (previous.effectiveTo == null ||
        previous.effectiveTo > normalizedEffectiveFrom)
    ) {
      previous.effectiveTo = normalizedEffectiveFrom;
      await repo.save(previous);
    }

    const created = repo.create({
      productId: product.id,
      price: nextPrice,
      priceUnit: nextPriceUnit,
      effectiveFrom: normalizedEffectiveFrom,
      effectiveTo: next?.effectiveFrom ?? null,
    });

    return repo.save(created);
  }

  /** Returns a product's complete price history in chronological order. */
  async findPriceHistoryForProduct(
    productId: number,
    manager?: EntityManager,
  ): Promise<ProductPriceVersion[]> {
    return this.getPriceVersionRepo(manager).find({
      where: { productId },
      order: {
        effectiveFrom: 'ASC',
        id: 'ASC',
      },
    });
  }

  /** Returns a product from the selected transaction context or throws. */
  async findProductOrFail(
    productId: number,
    manager?: EntityManager,
  ): Promise<Product> {
    const repo = manager ? manager.getRepository(Product) : this.productRepo;
    const product = await repo.findOne({ where: { id: productId } });
    if (!product) {
      throw new NotFoundException(`Product with id ${productId} not found`);
    }
    return product;
  }

  /** Validates that price and unit are supplied together and contain a valid price. */
  assertPricePayload(
    price: number | null | undefined,
    priceUnit: ProductPriceUnit | null | undefined,
  ): void {
    const hasPrice = price != null;
    const hasPriceUnit = priceUnit != null;
    if (hasPrice !== hasPriceUnit) {
      throw new BadRequestException(
        'price and priceUnit must be provided together',
      );
    }

    if (price != null && (!Number.isFinite(price) || price < 0)) {
      throw new BadRequestException('price must be a number >= 0');
    }
  }

  /** Parses an optional ISO timestamp and normalizes it to UTC. */
  parseOptionalDateTime(
    value: string | null | undefined,
    field: string,
  ): Date | null {
    if (value == null || value === '') {
      return null;
    }

    const parsed = DateTime.fromISO(String(value), { setZone: true });
    if (!parsed.isValid) {
      throw new BadRequestException(`${field} must be a valid ISO date-time`);
    }

    return parsed.toUTC().toJSDate();
  }

  /** Selects the transaction-scoped repository when a manager is available. */
  private getPriceVersionRepo(
    manager?: EntityManager,
  ): Repository<ProductPriceVersion> {
    return manager
      ? manager.getRepository(ProductPriceVersion)
      : this.priceVersionRepo;
  }

  /** Validates a Date object before it is used in persistence comparisons. */
  private normalizeDate(value: Date, field: string): Date {
    if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
      throw new BadRequestException(`${field} must be a valid date`);
    }
    return value;
  }

  /** Keeps the most recent version for each product from an arbitrary collection. */
  private indexLatestVersions(
    versions: ProductPriceVersion[],
  ): Map<number, ProductPriceVersion> {
    const byProductId = new Map<number, ProductPriceVersion>();
    versions.forEach((version) => {
      const current = byProductId.get(version.productId);
      if (!current || this.isVersionAfter(version, current)) {
        byProductId.set(version.productId, version);
      }
    });
    return byProductId;
  }

  /** Keeps the earliest version for each product from an arbitrary collection. */
  private indexEarliestVersions(
    versions: ProductPriceVersion[],
  ): Map<number, ProductPriceVersion> {
    const byProductId = new Map<number, ProductPriceVersion>();
    versions.forEach((version) => {
      const current = byProductId.get(version.productId);
      if (!current || this.isVersionAfter(current, version)) {
        byProductId.set(version.productId, version);
      }
    });
    return byProductId;
  }

  /** Resolves an instant from an already-loaded history without another query. */
  private resolvePriceFromVersions(
    product: Product,
    versions: ProductPriceVersion[],
    at: Date,
  ): ResolvedProductPrice {
    const activeVersion = versions.reduce<ProductPriceVersion | null>(
      (latest, version) => {
        const isActive =
          version.effectiveFrom <= at &&
          (version.effectiveTo == null || version.effectiveTo > at);
        return isActive && (!latest || this.isVersionAfter(version, latest))
          ? version
          : latest;
      },
      null,
    );
    const fallbackBaseline = this.indexEarliestVersions(versions).get(
      product.id,
    );
    const resolvedVersion =
      activeVersion ??
      (fallbackBaseline && fallbackBaseline.effectiveFrom <= at
        ? fallbackBaseline
        : null);

    return resolvedVersion
      ? {
          price: resolvedVersion.price,
          priceUnit: resolvedVersion.priceUnit,
          activeVersion: resolvedVersion,
        }
      : {
          price: product.price ?? null,
          priceUnit: product.priceUnit ?? null,
          activeVersion: null,
        };
  }

  /** Compares price versions by effective instant and deterministic identifier. */
  private isVersionAfter(
    candidate: ProductPriceVersion,
    reference: ProductPriceVersion,
  ): boolean {
    const timeDelta =
      candidate.effectiveFrom.getTime() - reference.effectiveFrom.getTime();
    return timeDelta > 0 || (timeDelta === 0 && candidate.id > reference.id);
  }
}
