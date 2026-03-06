import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { InventoryService } from './inventory.service';
import { Inventory } from './entities/inventory.entity';
import { Product } from 'src/product/entities/product.entity';
import { InventoryProduct } from './entities/inventory-product.entity';

describe('InventoryService', () => {
  let service: InventoryService;
  const inventoryRepo = {
    create: jest.fn(),
    save: jest.fn(),
    find: jest.fn(),
    findOne: jest.fn(),
    delete: jest.fn(),
    createQueryBuilder: jest.fn(),
  };
  const productRepo = {
    findBy: jest.fn(),
  };
  const inventoryProductRepo = {
    findBy: jest.fn(),
    find: jest.fn(),
    save: jest.fn(),
    delete: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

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
});
