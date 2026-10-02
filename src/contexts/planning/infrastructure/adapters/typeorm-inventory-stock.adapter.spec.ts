import { NotFoundException } from '@nestjs/common';
import { TypeOrmInventoryStockAdapter } from './typeorm-inventory-stock.adapter';
import { TypeOrmTransactionContext } from 'src/shared/infrastructure/typeorm/typeorm-transaction-context';

describe('TypeOrmInventoryStockAdapter', () => {
  it('should aggregate availability by product and inventory', async () => {
    const inventoryRepo = {
      find: jest.fn().mockResolvedValue([
        { id: 1, name: 'Main' },
        { id: 2, name: 'Backup' },
      ]),
    };
    const inventoryProductRepo = {
      find: jest.fn().mockResolvedValue([
        {
          productId: 9,
          inventoryId: 1,
          qtyOnHandNormalized: 200,
          inventory: { id: 1, name: 'Main' },
        },
        {
          productId: 9,
          inventoryId: 2,
          qtyOnHandNormalized: 50,
          inventory: { id: 2, name: 'Backup' },
        },
      ]),
    };

    const adapter = new TypeOrmInventoryStockAdapter(
      inventoryRepo as never,
      inventoryProductRepo as never,
    );

    await expect(adapter.getAvailability([9])).resolves.toEqual([
      {
        productId: 9,
        totalAvailableNormalized: 250,
        stockByInventory: [
          {
            inventoryId: 1,
            inventoryName: 'Main',
            qtyAvailableNormalized: 200,
          },
          {
            inventoryId: 2,
            inventoryName: 'Backup',
            qtyAvailableNormalized: 50,
          },
        ],
      },
    ]);
  });

  it('should preserve raw stock precision for downstream availability checks', async () => {
    const inventoryRepo = {
      find: jest.fn().mockResolvedValue([{ id: 1, name: 'Main' }]),
    };
    const inventoryProductRepo = {
      find: jest.fn().mockResolvedValue([
        {
          productId: 9,
          inventoryId: 1,
          qtyOnHandNormalized: 0.004,
          inventory: { id: 1, name: 'Main' },
        },
      ]),
    };
    const adapter = new TypeOrmInventoryStockAdapter(
      inventoryRepo as never,
      inventoryProductRepo as never,
    );

    await expect(adapter.getAvailability([9])).resolves.toEqual([
      {
        productId: 9,
        totalAvailableNormalized: 0.004,
        stockByInventory: [
          {
            inventoryId: 1,
            inventoryName: 'Main',
            qtyAvailableNormalized: 0.004,
          },
        ],
      },
    ]);
  });

  it('should decrement stock inside a transaction context', async () => {
    const row = {
      qtyOnHandNormalized: 400,
      qtyOnHandInUnits: 2,
    };
    const query = {
      setLock: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(row),
    };
    const save = jest.fn().mockResolvedValue(undefined);
    const manager = {
      getRepository: jest.fn().mockReturnValue({
        createQueryBuilder: jest.fn().mockReturnValue(query),
        save,
      }),
    };
    const adapter = new TypeOrmInventoryStockAdapter({} as never, {} as never);

    await adapter.consume(new TypeOrmTransactionContext(manager as never), {
      inventoryId: 1,
      productId: 9,
      productQuantityNormalized: 200,
      qtyNormalized: 100,
    });

    expect(row.qtyOnHandNormalized).toBe(300);
    expect(row.qtyOnHandInUnits).toBe(1.5);
    expect(save).toHaveBeenCalledWith(row);
  });

  it('should choose the inventory with the best stock when consuming across candidates', async () => {
    const rows = [
      {
        inventoryId: 1,
        qtyOnHandNormalized: 80,
        qtyOnHandInUnits: 0.8,
      },
      {
        inventoryId: 2,
        qtyOnHandNormalized: 140,
        qtyOnHandInUnits: 1.4,
      },
    ];
    const query = {
      setLock: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue(rows),
    };
    const save = jest.fn().mockResolvedValue(undefined);
    const manager = {
      getRepository: jest.fn().mockReturnValue({
        createQueryBuilder: jest.fn().mockReturnValue(query),
        save,
      }),
    };
    const adapter = new TypeOrmInventoryStockAdapter({} as never, {} as never);

    const chosenInventoryId = await adapter.consumeBest(
      new TypeOrmTransactionContext(manager as never),
      {
        inventoryIds: [1, 2],
        productId: 9,
        productQuantityNormalized: 100,
        qtyNormalized: 100,
      },
    );

    expect(chosenInventoryId).toEqual([{ inventoryId: 2, qtyNormalized: 100 }]);
    expect(rows[1].qtyOnHandNormalized).toBe(40);
    expect(save).toHaveBeenCalledWith(rows[1]);
  });

  it('should keep the preferred inventory when it has enough stock', async () => {
    const rows = [
      {
        inventoryId: 1,
        qtyOnHandNormalized: 120,
        qtyOnHandInUnits: 1.2,
      },
      {
        inventoryId: 2,
        qtyOnHandNormalized: 180,
        qtyOnHandInUnits: 1.8,
      },
    ];
    const query = {
      setLock: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue(rows),
    };
    const save = jest.fn().mockResolvedValue(undefined);
    const manager = {
      getRepository: jest.fn().mockReturnValue({
        createQueryBuilder: jest.fn().mockReturnValue(query),
        save,
      }),
    };
    const adapter = new TypeOrmInventoryStockAdapter({} as never, {} as never);

    const chosenInventoryId = await adapter.consumeBest(
      new TypeOrmTransactionContext(manager as never),
      {
        inventoryIds: [1, 2],
        preferredInventoryId: 1,
        productId: 9,
        productQuantityNormalized: 100,
        qtyNormalized: 100,
      },
    );

    expect(chosenInventoryId).toEqual([{ inventoryId: 1, qtyNormalized: 100 }]);
    expect(rows[0].qtyOnHandNormalized).toBe(20);
    expect(save).toHaveBeenCalledWith(rows[0]);
  });

  it('should fail when the stock row does not exist', async () => {
    const query = {
      setLock: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(null),
    };
    const manager = {
      getRepository: jest.fn().mockReturnValue({
        createQueryBuilder: jest.fn().mockReturnValue(query),
      }),
    };
    const adapter = new TypeOrmInventoryStockAdapter({} as never, {} as never);

    await expect(
      adapter.consume(new TypeOrmTransactionContext(manager as never), {
        inventoryId: 1,
        productId: 9,
        productQuantityNormalized: 200,
        qtyNormalized: 100,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('should cover inventory listing, zero movements, and stock failures', async () => {
    const inventoryRepo = {
      find: jest.fn().mockResolvedValue([{ id: 1, name: 'Main' }]),
    };
    const inventoryProductRepo = { find: jest.fn().mockResolvedValue([]) };
    const adapter = new TypeOrmInventoryStockAdapter(
      inventoryRepo as never,
      inventoryProductRepo as never,
    );
    await expect(adapter.listInventories()).resolves.toEqual([
      { inventoryId: 1, inventoryName: 'Main' },
    ]);
    await expect(adapter.getAvailability([])).resolves.toEqual([]);

    const row = { qtyOnHandNormalized: 10, qtyOnHandInUnits: 1 };
    const query = {
      setLock: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(row),
      getMany: jest.fn().mockResolvedValue([]),
    };
    const save = jest.fn().mockResolvedValue(undefined);
    const manager = {
      getRepository: jest.fn().mockReturnValue({
        createQueryBuilder: jest.fn().mockReturnValue(query),
        save,
      }),
    };
    const context = new TypeOrmTransactionContext(manager as never);
    await expect(
      adapter.consume(context, {
        inventoryId: 1,
        productId: 1,
        productQuantityNormalized: 100,
        qtyNormalized: 0,
      }),
    ).resolves.toBeUndefined();
    await expect(
      adapter.restore(context, {
        inventoryId: 1,
        productId: 1,
        productQuantityNormalized: 100,
        qtyNormalized: 0,
      }),
    ).resolves.toBeUndefined();
    await expect(
      adapter.consumeBest(context, {
        inventoryIds: [0, -1],
        productId: 1,
        productQuantityNormalized: 100,
        qtyNormalized: 1,
      }),
    ).rejects.toThrow();
    await expect(
      adapter.consumeBest(context, {
        inventoryIds: [1],
        productId: 1,
        productQuantityNormalized: 100,
        qtyNormalized: 1,
      }),
    ).rejects.toThrow();
    query.getOne.mockResolvedValue(row);
    await expect(
      adapter.restore(context, {
        inventoryId: 1,
        productId: 1,
        productQuantityNormalized: 100,
        qtyNormalized: 50,
      }),
    ).resolves.toBeUndefined();
    expect(row.qtyOnHandNormalized).toBe(60);
    query.getOne.mockResolvedValue({
      qtyOnHandNormalized: 1,
      qtyOnHandInUnits: 1,
    });
    await expect(
      adapter.consume(context, {
        inventoryId: 1,
        productId: 1,
        productQuantityNormalized: 100,
        qtyNormalized: 2,
      }),
    ).rejects.toThrow();
  });
});
