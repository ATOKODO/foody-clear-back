import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Product } from './entities/product.entity';
import { ProductPriceVersion } from './entities/product-price-version.entity';
import { ProductPriceUnit } from './enums/product-price-unit.enum';
import { ProductPricingService } from './product-pricing.service';

describe('ProductPricingService', () => {
  let service: ProductPricingService;
  let productRepo: Record<string, jest.Mock>;
  let priceVersionRepo: Record<string, jest.Mock>;

  const product = (overrides: Partial<Product> = {}) =>
    ({
      id: 1,
      name: 'Flour',
      price: 4,
      priceUnit: ProductPriceUnit.KG,
      ...overrides,
    }) as Product;

  const version = (overrides: Partial<ProductPriceVersion> = {}) =>
    ({
      id: 10,
      productId: 1,
      price: 4,
      priceUnit: ProductPriceUnit.KG,
      effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
      effectiveTo: null,
      ...overrides,
    }) as ProductPriceVersion;

  beforeEach(() => {
    jest.clearAllMocks();
    productRepo = {
      findOne: jest.fn(),
      createQueryBuilder: jest.fn(),
    };
    priceVersionRepo = {
      findOne: jest.fn(),
      find: jest.fn().mockResolvedValue([]),
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => value),
    };
    service = new ProductPricingService(
      productRepo as never,
      priceVersionRepo as never,
    );
  });

  it('applies the resolved current price to one or many products', async () => {
    const first = product({ id: 1, price: 1, priceUnit: ProductPriceUnit.G });
    const second = product({ id: 2, price: 2, priceUnit: ProductPriceUnit.G });
    jest
      .spyOn(service, 'resolvePriceAt')
      .mockResolvedValueOnce({
        price: 3,
        priceUnit: ProductPriceUnit.KG,
        activeVersion: version(),
      })
      .mockResolvedValueOnce({
        price: 5,
        priceUnit: ProductPriceUnit.UNIT,
        activeVersion: null,
      })
      .mockResolvedValue({
        price: 5,
        priceUnit: ProductPriceUnit.UNIT,
        activeVersion: null,
      });
    priceVersionRepo.find.mockResolvedValueOnce([
      version({ productId: 1, price: 5, priceUnit: ProductPriceUnit.UNIT }),
      version({
        id: 11,
        productId: 2,
        price: 5,
        priceUnit: ProductPriceUnit.UNIT,
      }),
    ]);

    await expect(service.applyCurrentPrice(first)).resolves.toBe(first);
    await expect(
      service.applyCurrentPriceToMany(
        [first, second],
        new Date('2026-02-01T00:00:00.000Z'),
      ),
    ).resolves.toEqual([first, second]);
    expect(first.price).toBe(5);
    expect(first.priceUnit).toBe(ProductPriceUnit.UNIT);
    expect(second.price).toBe(5);
    expect(priceVersionRepo.find).toHaveBeenCalledTimes(1);
  });

  it('creates missing baselines in one batch when resolving many products', async () => {
    const products = [
      product({ id: 1, price: 2 }),
      product({ id: 2, price: 3 }),
    ];
    priceVersionRepo.find.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    priceVersionRepo.save.mockImplementation(async (values) => values);

    await expect(
      service.applyCurrentPriceToMany(
        products,
        new Date('2026-02-01T00:00:00.000Z'),
      ),
    ).resolves.toBe(products);

    expect(priceVersionRepo.find).toHaveBeenCalledTimes(2);
    expect(priceVersionRepo.save).toHaveBeenCalledTimes(1);
    expect(priceVersionRepo.save).toHaveBeenCalledWith([
      expect.objectContaining({ productId: 1, price: 2 }),
      expect.objectContaining({ productId: 2, price: 3 }),
    ]);
  });

  it('resolves an active version, falls back to a baseline, or to the product fields', async () => {
    const active = version({ price: 7 });
    priceVersionRepo.findOne.mockResolvedValueOnce(active);
    await expect(
      service.resolvePriceAt(product(), new Date('2026-02-01T00:00:00.000Z')),
    ).resolves.toEqual({
      price: 7,
      priceUnit: ProductPriceUnit.KG,
      activeVersion: active,
    });

    priceVersionRepo.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);
    priceVersionRepo.create.mockImplementation((value) => value);
    priceVersionRepo.save.mockImplementation(async (value) => value);
    await expect(
      service.resolvePriceAt(product(), new Date('2026-02-01T00:00:00.000Z')),
    ).resolves.toEqual({
      price: 4,
      priceUnit: ProductPriceUnit.KG,
      activeVersion: expect.objectContaining({
        productId: 1,
        effectiveFrom: new Date('2026-02-01T00:00:00.000Z'),
      }),
    });

    priceVersionRepo.findOne.mockResolvedValue(null);
    await expect(
      service.resolvePriceAt(
        product({ price: null, priceUnit: null }),
        new Date('2026-02-01T00:00:00.000Z'),
      ),
    ).resolves.toEqual({ price: null, priceUnit: null, activeVersion: null });
  });

  it('creates a baseline only when the product price is complete', async () => {
    await expect(
      service.ensureBaselineVersion(
        product({ price: null }),
        undefined,
        new Date('2026-01-01T00:00:00.000Z'),
      ),
    ).resolves.toBeNull();
    await expect(
      service.ensureBaselineVersion(
        product({ price: Number.NaN }),
        undefined,
        new Date('2026-01-01T00:00:00.000Z'),
      ),
    ).resolves.toBeNull();

    const existing = version();
    priceVersionRepo.findOne.mockResolvedValueOnce(existing);
    await expect(service.ensureBaselineVersion(product())).resolves.toBe(
      existing,
    );

    priceVersionRepo.findOne.mockResolvedValueOnce(null);
    const created = version({
      effectiveFrom: new Date('2026-03-01T00:00:00.000Z'),
    });
    priceVersionRepo.create.mockReturnValue(created);
    priceVersionRepo.save.mockResolvedValue(created);
    await expect(
      service.ensureBaselineVersion(
        product(),
        undefined,
        new Date('2026-03-01T00:00:00.000Z'),
      ),
    ).resolves.toBe(created);
    expect(priceVersionRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({ productId: 1, price: 4, effectiveTo: null }),
    );
  });

  it('resolves multiple instants from one loaded history', async () => {
    const first = version({
      id: 1,
      price: 4,
      effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
      effectiveTo: new Date('2026-02-01T00:00:00.000Z'),
    });
    const second = version({
      id: 2,
      price: 6,
      effectiveFrom: new Date('2026-02-01T00:00:00.000Z'),
    });
    priceVersionRepo.find.mockResolvedValue([first, second]);

    await expect(
      service.resolvePricesAt(product(), [
        new Date('2026-01-15T00:00:00.000Z'),
        new Date('2026-02-15T00:00:00.000Z'),
      ]),
    ).resolves.toEqual([
      expect.objectContaining({ price: 4, activeVersion: first }),
      expect.objectContaining({ price: 6, activeVersion: second }),
    ]);
    expect(priceVersionRepo.find).toHaveBeenCalledTimes(1);
  });

  it('bootstraps baseline versions for products that have no history', async () => {
    const query = {
      leftJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getMany: jest.fn(),
    };
    productRepo.createQueryBuilder.mockReturnValue(query);
    query.getMany.mockResolvedValueOnce([]);
    await expect(
      service.bootstrapBaselineVersions(new Date('2026-01-01T00:00:00.000Z')),
    ).resolves.toBe(0);

    const products = [product({ id: 1 }), product({ id: 2, price: 5 })];
    query.getMany.mockResolvedValueOnce(products);
    await expect(
      service.bootstrapBaselineVersions(new Date('2026-02-01T00:00:00.000Z')),
    ).resolves.toBe(2);
    expect(priceVersionRepo.save).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ productId: 1 }),
        expect.objectContaining({ productId: 2, price: 5 }),
      ]),
    );
  });

  it('creates, updates, and closes scheduled versions', async () => {
    const current = product({ price: 2, priceUnit: ProductPriceUnit.G });
    jest.spyOn(service, 'resolvePriceAt').mockResolvedValue({
      price: 2,
      priceUnit: ProductPriceUnit.G,
      activeVersion: null,
    });

    const future = new Date(Date.now() + 86_400_000);
    priceVersionRepo.find.mockResolvedValueOnce([]);
    priceVersionRepo.create.mockImplementation((value) => value);
    priceVersionRepo.save.mockImplementation(async (value) => value);
    await expect(
      service.createScheduledPriceVersion(
        current,
        3,
        ProductPriceUnit.G,
        future,
      ),
    ).resolves.toEqual(
      expect.objectContaining({
        productId: 1,
        price: 3,
        priceUnit: ProductPriceUnit.G,
        effectiveFrom: future,
        effectiveTo: null,
      }),
    );

    const same = version({
      effectiveFrom: new Date('2026-04-01T00:00:00.000Z'),
    });
    priceVersionRepo.find.mockResolvedValueOnce([same]);
    priceVersionRepo.save.mockResolvedValue(same);
    await expect(
      service.createScheduledPriceVersion(
        current,
        8,
        ProductPriceUnit.KG,
        new Date('2026-04-01T00:00:00.000Z'),
      ),
    ).resolves.toBe(same);
    expect(same.price).toBe(8);

    const previous = version({
      id: 20,
      effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
      effectiveTo: null,
    });
    const next = version({
      id: 21,
      effectiveFrom: new Date('2026-06-01T00:00:00.000Z'),
    });
    const between = new Date('2026-03-01T00:00:00.000Z');
    priceVersionRepo.find.mockResolvedValueOnce([previous, next]);
    const inserted = version({ effectiveFrom: between, price: 9 });
    priceVersionRepo.create.mockReturnValue(inserted);
    priceVersionRepo.save.mockResolvedValue(inserted);
    await expect(
      service.createScheduledPriceVersion(
        current,
        9,
        ProductPriceUnit.KG,
        between,
      ),
    ).resolves.toBe(inserted);
    expect(previous.effectiveTo).toEqual(between);
    expect(priceVersionRepo.create).toHaveBeenLastCalledWith(
      expect.objectContaining({ effectiveTo: next.effectiveFrom }),
    );
  });

  it('supports manager repositories and validates product and price payloads', async () => {
    const managerPriceRepo = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn(),
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => value),
    };
    const managerProductRepo = {
      findOne: jest.fn().mockResolvedValue(product()),
    };
    const manager = {
      getRepository: jest.fn((entity) =>
        entity === Product ? managerProductRepo : managerPriceRepo,
      ),
    };
    await expect(
      service.findPriceHistoryForProduct(1, manager as never),
    ).resolves.toEqual([]);
    await expect(
      service.findProductOrFail(1, manager as never),
    ).resolves.toEqual(product());
    managerProductRepo.findOne.mockResolvedValue(null);
    await expect(
      service.findProductOrFail(2, manager as never),
    ).rejects.toThrow(NotFoundException);

    service.assertPricePayload(null, null);
    service.assertPricePayload(0, ProductPriceUnit.UNIT);
    expect(() => service.assertPricePayload(1, null)).toThrow(
      BadRequestException,
    );
    expect(() => service.assertPricePayload(null, ProductPriceUnit.G)).toThrow(
      BadRequestException,
    );
    expect(() => service.assertPricePayload(-1, ProductPriceUnit.G)).toThrow(
      BadRequestException,
    );
    expect(() =>
      service.assertPricePayload(Number.NaN, ProductPriceUnit.G),
    ).toThrow(BadRequestException);
  });

  it('parses optional ISO timestamps and rejects invalid dates', () => {
    expect(service.parseOptionalDateTime(null, 'date')).toBeNull();
    expect(service.parseOptionalDateTime('', 'date')).toBeNull();
    expect(
      service.parseOptionalDateTime('2026-01-01T12:00:00+02:00', 'date'),
    ).toEqual(new Date('2026-01-01T10:00:00.000Z'));
    expect(() => service.parseOptionalDateTime('not-a-date', 'date')).toThrow(
      BadRequestException,
    );
    expect(() =>
      (service as any).normalizeDate(new Date('invalid'), 'date'),
    ).toThrow(BadRequestException);
  });
});
