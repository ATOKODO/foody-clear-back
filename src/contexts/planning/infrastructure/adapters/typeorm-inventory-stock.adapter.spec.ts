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

  it('should decrement stock inside a transaction context', async () => {
    const row = {
      qtyOnHandNormalized: 400,
      qtyOnHandInUnits: 2,
    };
    const query = {
      setLock: jest.fn().mockReturnThis(),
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

  it('should fail when the stock row does not exist', async () => {
    const query = {
      setLock: jest.fn().mockReturnThis(),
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
});
