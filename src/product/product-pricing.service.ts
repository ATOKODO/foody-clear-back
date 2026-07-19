import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DateTime } from 'luxon';
import {
  EntityManager,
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
  constructor(
    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,

    @InjectRepository(ProductPriceVersion)
    private readonly priceVersionRepo: Repository<ProductPriceVersion>,
  ) {}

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

  async applyCurrentPriceToMany(
    products: Product[],
    at = new Date(),
    manager?: EntityManager,
  ): Promise<Product[]> {
    return Promise.all(
      products.map((product) => this.applyCurrentPrice(product, at, manager)),
    );
  }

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

  private getPriceVersionRepo(
    manager?: EntityManager,
  ): Repository<ProductPriceVersion> {
    return manager
      ? manager.getRepository(ProductPriceVersion)
      : this.priceVersionRepo;
  }

  private normalizeDate(value: Date, field: string): Date {
    if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
      throw new BadRequestException(`${field} must be a valid date`);
    }
    return value;
  }
}
