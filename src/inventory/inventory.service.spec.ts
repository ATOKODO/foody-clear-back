import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Product } from 'src/product/entities/product.entity';
import { PortionUnit } from 'src/product/enums/portion-unit.enum';
import { ProductQuantityInputUnit } from 'src/product/enums/product-quantity-input-unit.enum';
import { InventoryService } from './inventory.service';
import { Inventory } from './entities/inventory.entity';
import { InventoryProduct } from './entities/inventory-product.entity';

describe('InventoryService', () => {
  let service: InventoryService;

  const inventoryRepo = {
    create: jest.fn(),
    save: jest.fn(),
    findOne: jest.fn(),
    delete: jest.fn(),
    createQueryBuilder: jest.fn(),
  };
  const productRepo = {
    findBy: jest.fn(),
  };
  const inventoryProductRepo = {
    create: jest.fn(),
    findBy: jest.fn(),
    find: jest.fn(),
    save: jest.fn(),
    delete: jest.fn(),
  };

  const buildInventory = (): Inventory =>
    ({
      id: 1,
      name: 'Main',
      inventoryProducts: [],
      productCount: 0,
    }) as Inventory;

  const buildProduct = (overrides: Partial<Product> = {}): Product =>
    ({
      id: 10,
      name: 'Chocolate',
      quantityNormalized: 200,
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

  beforeEach(async () => {
    jest.clearAllMocks();
    inventoryRepo.findOne.mockResolvedValue(buildInventory());
    inventoryProductRepo.create.mockImplementation((entity) => entity);
    inventoryProductRepo.save.mockResolvedValue(undefined);
    inventoryProductRepo.delete.mockResolvedValue(undefined);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InventoryService,
        {
          provide: getRepositoryToken(Inventory),
          useValue: inventoryRepo,
        },
        {
          provide: getRepositoryToken(Product),
          useValue: productRepo,
        },
        {
          provide: getRepositoryToken(InventoryProduct),
          useValue: inventoryProductRepo,
        },
      ],
    }).compile();

    service = module.get<InventoryService>(InventoryService);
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
    expect(select).toHaveBeenCalledWith(['inventory.id', 'inventory.name']);
    expect(loadRelationCountAndMap).toHaveBeenCalledWith(
      'inventory.productCount',
      'inventory.inventoryProducts',
    );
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

  it('should add stock by portion and update both normalized and unit quantities', async () => {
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
  });

  it('should add stock by product units when qtyUnit is omitted', async () => {
    productRepo.findBy.mockResolvedValue([buildProduct()]);
    inventoryProductRepo.findBy.mockResolvedValue([]);

    await service.addProducts(1, {
      products: [
        {
          productId: 10,
          qty: 1.5,
        },
      ],
    });

    expect(inventoryProductRepo.create).toHaveBeenCalledWith({
      inventoryId: 1,
      productId: 10,
      qtyOnHandInUnits: 1.5,
      qtyOnHandNormalized: 300,
    });
    expect(inventoryProductRepo.save).toHaveBeenCalledWith([
      expect.objectContaining({
        inventoryId: 1,
        productId: 10,
        qtyOnHandInUnits: 1.5,
        qtyOnHandNormalized: 300,
      }),
    ]);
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
    expect(inventoryProductRepo.delete.mock.calls[0][0]).toEqual(
      expect.objectContaining({ inventoryId: 1 }),
    );
  });

  it('should remove stock by product units when qtyUnit is omitted', async () => {
    productRepo.findBy.mockResolvedValue([buildProduct()]);
    inventoryProductRepo.findBy.mockResolvedValue([
      buildInventoryProduct({
        qtyOnHandInUnits: 3,
        qtyOnHandNormalized: 600,
      }),
    ]);

    await service.removeProducts(1, {
      products: [
        {
          productId: 10,
          qty: 1.5,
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

    expect(inventoryProductRepo.save).not.toHaveBeenCalled();
    expect(inventoryProductRepo.delete).not.toHaveBeenCalled();
  });

  it('should throw when the portion configuration cannot be resolved', async () => {
    productRepo.findBy.mockResolvedValue([
      buildProduct({
        portionQuantityNormalized: null,
        portionCount: null,
      }),
    ]);

    await expect(
      service.removeProducts(1, {
        products: [
          {
            productId: 10,
            qty: 1,
            qtyUnit: ProductQuantityInputUnit.SLICE,
          },
        ],
      }),
    ).rejects.toThrow(BadRequestException);

    expect(inventoryProductRepo.findBy).not.toHaveBeenCalled();
  });

  it('should keep full-line delete behavior for productIds in remove', async () => {
    await service.removeProducts(1, {
      productIds: [10, 11],
    });

    expect(productRepo.findBy).not.toHaveBeenCalled();
    expect(inventoryProductRepo.findBy).not.toHaveBeenCalled();
    expect(inventoryProductRepo.save).not.toHaveBeenCalled();
    expect(inventoryProductRepo.delete).toHaveBeenCalledTimes(1);
    expect(inventoryProductRepo.delete.mock.calls[0][0]).toEqual(
      expect.objectContaining({ inventoryId: 1 }),
    );
  });

  it('should reject mixed remove payloads with the same productId', async () => {
    await expect(
      service.removeProducts(1, {
        productIds: [10],
        products: [
          {
            productId: 10,
            qty: 1,
          },
        ],
      }),
    ).rejects.toThrow(BadRequestException);

    expect(productRepo.findBy).not.toHaveBeenCalled();
    expect(inventoryProductRepo.delete).not.toHaveBeenCalled();
  });
});
