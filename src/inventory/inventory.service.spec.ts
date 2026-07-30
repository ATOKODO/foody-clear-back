import { BadRequestException } from '@nestjs/common';
import { Product } from 'src/product/entities/product.entity';
import { PortionUnit } from 'src/product/enums/portion-unit.enum';
import { ProductQuantityInputUnit } from 'src/product/enums/product-quantity-input-unit.enum';
import { InventoryService } from './inventory.service';
import { Inventory } from './entities/inventory.entity';
import { InventoryProduct } from './entities/inventory-product.entity';
import { InventoryPurchaseEvent } from './entities/inventory-purchase-event.entity';

describe('InventoryService', () => {
  let service: InventoryService;

  const inventoryRepo = {
    create: jest.fn((value) => value),
    save: jest.fn(),
    findOne: jest.fn(),
    delete: jest.fn(),
    createQueryBuilder: jest.fn(),
  };
  const productRepo = {
    findBy: jest.fn(),
    findOne: jest.fn(),
  };
  const inventoryProductRepo = {
    create: jest.fn((value) => value),
    findBy: jest.fn(),
    find: jest.fn(),
    save: jest.fn(),
    delete: jest.fn(),
  };
  const purchaseEventRepo = {
    create: jest.fn((value) => value),
    save: jest.fn(),
  };
  const productPricingService = {
    resolvePricesForProductsAt: jest.fn(
      async (products: Product[]) =>
        new Map(
          products.map((product) => [
            product.id,
            {
              price: 4,
              priceUnit: 'kg',
              activeVersion: { id: 5 },
            },
          ]),
        ),
    ),
  };

  const buildInventory = (): Inventory => ({
    id: 1,
    name: 'Main',
    inventoryProducts: [],
    productCount: 0,
  });

  const buildProduct = (overrides: Partial<Product> = {}): Product =>
    ({
      id: 10,
      name: 'Chocolate',
      quantityNormalized: 200,
      price: 4,
      priceUnit: 'kg',
      portionUnit: PortionUnit.SLICE,
      portionQuantityNormalized: 50,
      portionCount: 4,
      ...overrides,
    }) as Product;

  const buildInventoryProduct = (
    overrides: Partial<InventoryProduct> = {},
  ): InventoryProduct =>
    ({
      id: 1,
      inventoryId: 1,
      productId: 10,
      qtyOnHandInUnits: 1,
      qtyOnHandNormalized: 200,
      ...overrides,
    }) as InventoryProduct;

  beforeEach(() => {
    jest.clearAllMocks();
    inventoryRepo.findOne.mockResolvedValue(buildInventory());
    inventoryProductRepo.save.mockResolvedValue(undefined);
    inventoryProductRepo.delete.mockResolvedValue(undefined);

    const manager = {
      getRepository: jest.fn((entity) => {
        if (entity === Inventory) {
          return inventoryRepo;
        }
        if (entity === Product) {
          return productRepo;
        }
        if (entity === InventoryProduct) {
          return inventoryProductRepo;
        }
        if (entity === InventoryPurchaseEvent) {
          return purchaseEventRepo;
        }
        throw new Error(`Unknown repository: ${String(entity)}`);
      }),
    };
    const dataSource = {
      transaction: jest.fn(
        async (callback: (value: typeof manager) => unknown) =>
          callback(manager),
      ),
    };

    service = new InventoryService(
      dataSource as never,
      inventoryRepo as never,
      inventoryProductRepo as never,
      productPricingService as never,
    );
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should include productCount in inventory list', async () => {
    const inventories = [{ id: 1, name: 'Main', productCount: 3 }];
    const getMany = jest.fn().mockResolvedValue(inventories);
    const loadRelationCountAndMap = jest.fn().mockReturnValue({ getMany });
    const select = jest.fn().mockReturnValue({ loadRelationCountAndMap });
    inventoryRepo.createQueryBuilder.mockReturnValue({ select });

    await expect(service.findAll()).resolves.toEqual(inventories);
    expect(inventoryRepo.createQueryBuilder).toHaveBeenCalledWith('inventory');
  });

  it('should set productCount when fetching one inventory', async () => {
    inventoryRepo.findOne.mockResolvedValue({
      id: 1,
      name: 'Main',
      inventoryProducts: [{} as InventoryProduct, {} as InventoryProduct],
    });

    const result = await service.findOne(1);

    expect(result.productCount).toBe(2);
  });

  it('should add stock by portion and create a purchase event', async () => {
    productRepo.findBy.mockResolvedValue([buildProduct()]);
    inventoryProductRepo.findBy.mockResolvedValue([
      buildInventoryProduct({
        qtyOnHandInUnits: 1,
        qtyOnHandNormalized: 200,
      }),
    ]);

    await service.addProducts(1, {
      products: [
        {
          productId: 10,
          qty: 2,
          qtyUnit: ProductQuantityInputUnit.SLICE,
        },
      ],
    });

    expect(inventoryProductRepo.save).toHaveBeenCalledWith([
      expect.objectContaining({
        productId: 10,
        qtyOnHandInUnits: 1.5,
        qtyOnHandNormalized: 300,
      }),
    ]);
    expect(purchaseEventRepo.save).toHaveBeenCalledTimes(1);
  });

  it('should reconcile stock and record only positive deltas as purchases', async () => {
    productRepo.findBy.mockResolvedValue([buildProduct()]);
    inventoryProductRepo.find.mockResolvedValue([
      buildInventoryProduct({
        qtyOnHandInUnits: 1,
        qtyOnHandNormalized: 200,
        product: buildProduct(),
      }),
    ]);

    await service.reconcileProducts(1, {
      products: [
        {
          productId: 10,
          qty: 2,
        },
      ],
    });

    expect(inventoryProductRepo.save).toHaveBeenCalledWith([
      expect.objectContaining({
        productId: 10,
        qtyOnHandInUnits: 2,
        qtyOnHandNormalized: 400,
      }),
    ]);
    expect(purchaseEventRepo.save).toHaveBeenCalledTimes(1);
    expect(purchaseEventRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        qty: 1,
        qtyUnit: ProductQuantityInputUnit.UNIT,
        qtyNormalized: 200,
      }),
    );
  });

  it('should remove stock by portion and delete the row when it reaches zero', async () => {
    productRepo.findBy.mockResolvedValue([buildProduct()]);
    inventoryProductRepo.findBy.mockResolvedValue([
      buildInventoryProduct({
        qtyOnHandInUnits: 1,
        qtyOnHandNormalized: 200,
      }),
    ]);

    await service.removeProducts(1, {
      products: [
        {
          productId: 10,
          qty: 4,
          qtyUnit: ProductQuantityInputUnit.SLICE,
        },
      ],
    });

    expect(inventoryProductRepo.save).not.toHaveBeenCalled();
    expect(inventoryProductRepo.delete).toHaveBeenCalledTimes(1);
  });

  it('should throw when removing more stock than available', async () => {
    productRepo.findBy.mockResolvedValue([buildProduct()]);
    inventoryProductRepo.findBy.mockResolvedValue([
      buildInventoryProduct({
        qtyOnHandInUnits: 0.5,
        qtyOnHandNormalized: 100,
      }),
    ]);

    await expect(
      service.removeProducts(1, {
        products: [
          {
            productId: 10,
            qty: 3,
            qtyUnit: ProductQuantityInputUnit.SLICE,
          },
        ],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('should queue reconciled rows for deletion, creation, and zero stock', async () => {
    const manager = {
      getRepository: jest.fn().mockReturnValue(inventoryProductRepo),
    };
    const product = buildProduct();
    const current = buildInventoryProduct();
    const toSave: InventoryProduct[] = [];
    const toDeleteIds: number[] = [];

    (service as any).queueReconciledRow({
      manager,
      inventoryId: 1,
      productId: 10,
      current,
      desired: null,
      nextNormalized: 0,
      nextUnits: 0,
      toSave,
      toDeleteIds,
    });
    expect(toDeleteIds).toEqual([10]);

    toDeleteIds.length = 0;
    (service as any).queueReconciledRow({
      manager,
      inventoryId: 1,
      productId: 10,
      current: null,
      desired: {
        product,
        productId: 10,
        qty: 1,
        qtyUnit: ProductQuantityInputUnit.UNIT,
        qtyNormalized: 100,
        qtyOnHandInUnits: 0.5,
        purchaseAccountingMode: 'paid',
      },
      nextNormalized: 100,
      nextUnits: 0.5,
      toSave,
      toDeleteIds,
    });
    expect(toSave).toHaveLength(1);
    expect(toSave[0]).toEqual(
      expect.objectContaining({
        inventoryId: 1,
        productId: 10,
        qtyOnHandNormalized: 100,
      }),
    );

    (service as any).queueReconciledRow({
      manager,
      inventoryId: 1,
      productId: 10,
      current,
      desired: {
        product,
        productId: 10,
        qty: 0,
        qtyUnit: ProductQuantityInputUnit.UNIT,
        qtyNormalized: 0,
        qtyOnHandInUnits: 0,
        purchaseAccountingMode: 'paid',
      },
      nextNormalized: 0,
      nextUnits: 0,
      toSave,
      toDeleteIds,
    });
    expect(toDeleteIds).toContain(10);
  });

  it('should delete current rows that are absent from reconciliation input', async () => {
    productRepo.findBy.mockResolvedValue([buildProduct()]);
    inventoryProductRepo.find.mockResolvedValue([
      buildInventoryProduct({ productId: 10, product: buildProduct() }),
      buildInventoryProduct({ id: 2, productId: 11 }),
    ]);

    await service.reconcileProducts(1, {
      products: [{ productId: 10, qty: 1 }],
    });

    expect(inventoryProductRepo.delete).toHaveBeenCalledWith(
      expect.objectContaining({ inventoryId: 1, productId: expect.anything() }),
    );
  });
});
