import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ProductQuantityInputUnit } from 'src/product/enums/product-quantity-input-unit.enum';
import { ShoppingList } from './entities/shopping-list.entity';
import { ShoppingListItem } from './entities/shopping-list-item.entity';
import { ShoppingListTemplate } from './entities/shopping-list-template.entity';
import { ShoppingListService } from './shopping-list.service';

describe('ShoppingListService', () => {
  let service: ShoppingListService;
  let dataSource: { transaction: jest.Mock };
  let inventoryService: { addProducts: jest.Mock };
  let shoppingListRepo: Record<string, jest.Mock>;
  let shoppingListItemRepo: Record<string, jest.Mock>;
  let shoppingListTemplateRepo: Record<string, jest.Mock>;
  let shoppingListTemplateItemRepo: Record<string, jest.Mock>;
  let productRepo: Record<string, jest.Mock>;
  let manager: Record<string, jest.Mock>;
  let managerRepos: Record<string, Record<string, jest.Mock>>;

  const product = (id: number, name = `Product ${id}`) => ({ id, name });
  const list = (overrides: Partial<ShoppingList> = {}) =>
    ({
      id: 1,
      name: 'Weekly list',
      items: [],
      ...overrides,
    }) as ShoppingList;

  beforeEach(() => {
    jest.clearAllMocks();
    shoppingListRepo = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn(),
      save: jest.fn(async (value) => value),
      delete: jest.fn(),
      create: jest.fn((value) => value),
    };
    shoppingListItemRepo = {
      findOne: jest.fn(),
      save: jest.fn(async (value) => value),
      remove: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      create: jest.fn((value) => value),
      find: jest.fn(),
      count: jest.fn(),
    };
    shoppingListTemplateRepo = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn(),
      save: jest.fn(async (value) => value),
      delete: jest.fn(),
      create: jest.fn((value) => value),
    };
    shoppingListTemplateItemRepo = {
      create: jest.fn((value) => value),
    };
    productRepo = {
      findOne: jest.fn(),
      findBy: jest.fn(),
    };
    managerRepos = {
      shoppingList: {
        findOne: jest.fn(),
        save: jest.fn(async (value) => ({ id: 1, ...value })),
        delete: jest.fn(),
        create: jest.fn((value) => value),
      },
      item: {
        find: jest.fn(),
        save: jest.fn(async (value) => value),
        delete: jest.fn(),
        count: jest.fn(),
        create: jest.fn((value) => value),
      },
      template: {
        findOne: jest.fn(),
        create: jest.fn((value) => value),
        save: jest.fn(async (value) => ({ id: 2, ...value })),
      },
    };
    manager = {
      getRepository: jest.fn((entity) => {
        if (entity === ShoppingList) return managerRepos.shoppingList;
        if (entity === ShoppingListItem) return managerRepos.item;
        if (entity === ShoppingListTemplate) return managerRepos.template;
        throw new Error(`Unknown repository ${String(entity)}`);
      }),
    };
    dataSource = {
      transaction: jest.fn(async (callback: (value: unknown) => unknown) =>
        callback(manager),
      ),
    };
    inventoryService = { addProducts: jest.fn() };
    service = new ShoppingListService(
      dataSource as never,
      inventoryService as never,
      shoppingListRepo as never,
      shoppingListItemRepo as never,
      shoppingListTemplateRepo as never,
      shoppingListTemplateItemRepo as never,
      productRepo as never,
    );
  });

  it('creates lists with and without items in a transaction', async () => {
    const saved = list({ id: 8, name: 'Market' });
    managerRepos.shoppingList.save.mockResolvedValue(saved);
    managerRepos.shoppingList.findOne.mockResolvedValue(saved);
    productRepo.findBy.mockResolvedValue([product(10), product(11)]);

    await expect(
      service.create({
        name: ' Market ',
        items: [
          { productId: 10, qty: 2, qtyUnit: ProductQuantityInputUnit.KG },
          { productId: 11, qty: 1 },
        ],
      } as any),
    ).resolves.toBe(saved);
    expect(managerRepos.item.save).toHaveBeenCalledWith([
      expect.objectContaining({
        shoppingListId: 8,
        productId: 10,
        checked: false,
      }),
      expect.objectContaining({ productId: 11, qtyUnit: null }),
    ]);

    managerRepos.shoppingList.save.mockResolvedValue({ id: 9, name: 'Empty' });
    managerRepos.shoppingList.findOne.mockResolvedValue({
      id: 9,
      name: 'Empty',
    });
    await expect(service.create({ name: 'Empty' } as any)).resolves.toEqual({
      id: 9,
      name: 'Empty',
    });
  });

  it('handles list CRUD and item mutations', async () => {
    const current = list({ id: 1, items: [] });
    shoppingListRepo.findOne.mockResolvedValue(current);
    await expect(service.findAll()).resolves.toEqual([]);
    await expect(service.findOne(1)).resolves.toBe(current);

    await expect(
      service.update(1, { name: '  Updated  ' } as any),
    ).resolves.toBe(current);
    expect(current.name).toBe('Updated');
    await expect(service.update(1, {} as any)).resolves.toBe(current);

    shoppingListRepo.delete.mockResolvedValue({ affected: 1 });
    await expect(service.remove(1)).resolves.toBeUndefined();
    shoppingListRepo.delete.mockResolvedValue({ affected: 0 });
    await expect(service.remove(1)).rejects.toThrow(NotFoundException);

    const firstProduct = product(10);
    productRepo.findOne.mockResolvedValue(firstProduct);
    shoppingListRepo.findOne.mockResolvedValue(current);
    await expect(
      service.createItem(1, {
        productId: 10,
        qty: 3,
        qtyUnit: ProductQuantityInputUnit.UNIT,
      } as any),
    ).resolves.toBe(current);
    expect(shoppingListItemRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ product: firstProduct, checked: false }),
    );

    const item = {
      id: 5,
      shoppingListId: 1,
      productId: 10,
      product: firstProduct,
      qty: 1,
      qtyUnit: ProductQuantityInputUnit.UNIT,
      checked: false,
    } as any;
    shoppingListItemRepo.findOne.mockResolvedValue(item);
    productRepo.findOne.mockResolvedValue(product(11));
    await expect(
      service.updateItem(1, 5, {
        productId: 11,
        qty: 4,
        qtyUnit: null,
        checked: true,
      } as any),
    ).resolves.toBe(current);
    expect(item).toEqual(
      expect.objectContaining({
        productId: 11,
        qty: 4,
        qtyUnit: null,
        checked: true,
      }),
    );

    await expect(service.removeItem(1, 5)).resolves.toBe(current);
    expect(shoppingListItemRepo.remove).toHaveBeenCalledWith(item);
    await expect(service.checkAll(1, { checked: false } as any)).resolves.toBe(
      current,
    );
    expect(shoppingListItemRepo.update).toHaveBeenCalledWith(
      { shoppingListId: 1 },
      { checked: false },
    );

    shoppingListRepo.findOne.mockResolvedValue(null);
    await expect(service.findOne(999)).rejects.toThrow(NotFoundException);
    shoppingListRepo.findOne.mockResolvedValue(current);
    shoppingListItemRepo.findOne.mockResolvedValue(null);
    await expect(service.updateItem(1, 999, {} as any)).rejects.toThrow(
      NotFoundException,
    );
    productRepo.findOne.mockResolvedValue(null);
    await expect(
      service.createItem(1, { productId: 99, qty: 1 } as any),
    ).rejects.toThrow(NotFoundException);
    productRepo.findBy.mockResolvedValue([product(1)]);
    await expect(
      (service as any).getProductsByIdsOrFail([1, 2]),
    ).rejects.toThrow(NotFoundException);
  });

  it('converts checked items and removes the list when nothing remains', async () => {
    const current = list({ id: 4 });
    managerRepos.shoppingList.findOne.mockResolvedValue(current);
    const checkedItem = {
      id: 1,
      shoppingListId: 4,
      productId: 10,
      qty: 2,
      qtyUnit: ProductQuantityInputUnit.KG,
      checked: true,
    };
    managerRepos.item.find.mockResolvedValue([checkedItem]);
    managerRepos.item.count.mockResolvedValue(0);
    await expect(
      service.convertChecked(4, { inventoryId: 2 } as any),
    ).resolves.toBeNull();
    expect(inventoryService.addProducts).toHaveBeenCalledWith(
      2,
      {
        products: [
          expect.objectContaining({
            productId: 10,
            qty: 2,
            purchaseAccountingMode: 'paid',
          }),
        ],
      },
      manager,
    );
    expect(managerRepos.shoppingList.delete).toHaveBeenCalledWith(4);

    managerRepos.item.count.mockResolvedValue(2);
    managerRepos.shoppingList.findOne.mockResolvedValue(current);
    await expect(
      service.convertChecked(4, { inventoryId: 2 } as any),
    ).resolves.toBe(current);

    managerRepos.shoppingList.findOne.mockResolvedValue(null);
    await expect(
      service.convertChecked(4, { inventoryId: 2 } as any),
    ).rejects.toThrow(NotFoundException);
    managerRepos.shoppingList.findOne.mockResolvedValue(current);
    managerRepos.item.find.mockResolvedValue([]);
    await expect(
      service.convertChecked(4, { inventoryId: 2 } as any),
    ).rejects.toThrow(BadRequestException);
  });

  it('manages shopping-list templates and creates lists from them', async () => {
    const template = {
      id: 3,
      name: 'Staples',
      items: [
        {
          id: 7,
          productId: 10,
          product: product(10),
          qty: 2,
          qtyUnit: ProductQuantityInputUnit.UNIT,
        },
      ],
    } as any;
    shoppingListTemplateRepo.findOne.mockResolvedValue(template);
    await expect(service.findAllTemplates()).resolves.toEqual([]);
    await expect(service.findOneTemplate(3)).resolves.toBe(template);
    await expect(
      service.createTemplate({ name: '  New template ' } as any),
    ).resolves.toEqual(
      expect.objectContaining({ name: 'New template', items: [] }),
    );
    await expect(
      service.updateTemplate(3, { name: '  Renamed ' } as any),
    ).resolves.toBe(template);
    expect(template.name).toBe('Renamed');

    shoppingListTemplateRepo.delete.mockResolvedValue({ affected: 1 });
    await expect(service.removeTemplate(3)).resolves.toBeUndefined();
    shoppingListTemplateRepo.delete.mockResolvedValue({ affected: 0 });
    await expect(service.removeTemplate(3)).rejects.toThrow(NotFoundException);

    const current = list({ id: 1, items: template.items });
    shoppingListRepo.findOne.mockResolvedValue(current);
    await expect(
      service.saveTemplate(1, { name: 'Saved' } as any),
    ).resolves.toEqual(expect.objectContaining({ name: 'Saved' }));
    expect(shoppingListTemplateItemRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({ productId: 10, qty: 2 }),
    );

    shoppingListRepo.findOne.mockResolvedValue(list({ id: 2, items: [] }));
    await expect(
      service.saveTemplate(2, { name: 'Nope' } as any),
    ).rejects.toThrow(BadRequestException);
    shoppingListTemplateRepo.findOne.mockResolvedValue(null);
    await expect(service.findOneTemplate(99)).rejects.toThrow(
      NotFoundException,
    );

    managerRepos.template.findOne.mockResolvedValue(null);
    await expect(service.createFromTemplate(99, {} as any)).rejects.toThrow(
      NotFoundException,
    );
    managerRepos.template.findOne.mockResolvedValue(template);
    managerRepos.shoppingList.save.mockResolvedValue({
      id: 12,
      name: 'Custom',
    });
    managerRepos.shoppingList.findOne.mockResolvedValue({
      id: 12,
      name: 'Custom',
    });
    await expect(
      service.createFromTemplate(3, { name: ' Custom ' } as any),
    ).resolves.toEqual({ id: 12, name: 'Custom' });
    expect(managerRepos.item.save).toHaveBeenCalled();

    managerRepos.template.findOne.mockResolvedValue({
      id: 4,
      name: 'Empty',
      items: [],
    });
    managerRepos.shoppingList.save.mockResolvedValue({ id: 13, name: 'Empty' });
    managerRepos.shoppingList.findOne.mockResolvedValue({
      id: 13,
      name: 'Empty',
    });
    await expect(service.createFromTemplate(4, {} as any)).resolves.toEqual({
      id: 13,
      name: 'Empty',
    });
  });
});
