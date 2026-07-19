import { NotFoundException } from '@nestjs/common';
import { Product } from 'src/product/entities/product.entity';
import { TypeOrmTransactionContext } from 'src/shared/infrastructure/typeorm/typeorm-transaction-context';
import { TypeOrmCatalogProductAdapter } from './typeorm-catalog-product.adapter';

describe('TypeOrmCatalogProductAdapter', () => {
  it('maps a product with nutrition values from the default or transaction repository', async () => {
    const product = {
      id: 1,
      name: 'Rice',
      quantityNormalized: 100,
      quantityUnit: 'g',
      portionCount: 4,
      portionUnit: 'tranche',
      portionQuantityNormalized: 25,
      nutritionValues: [
        {
          id: 2,
          nutritionKey: 'PROTEIN',
          amount: 8,
          unit: 'G',
          reference: 'PER_100G',
        },
      ],
    };
    const defaultRepo = { findOne: jest.fn().mockResolvedValue(product) };
    const adapter = new TypeOrmCatalogProductAdapter(defaultRepo as never);
    await expect(adapter.findById(1)).resolves.toEqual(
      expect.objectContaining({
        id: 1,
        name: 'Rice',
        nutritionValues: [expect.objectContaining({ id: 2 })],
      }),
    );

    const transactionRepo = { findOne: jest.fn().mockResolvedValue(product) };
    const manager = {
      getRepository: jest.fn().mockReturnValue(transactionRepo),
    };
    await expect(
      adapter.findById(1, new TypeOrmTransactionContext(manager as never)),
    ).resolves.toEqual(
      expect.objectContaining({ id: 1, quantityNormalized: 100 }),
    );
    expect(manager.getRepository).toHaveBeenCalledWith(Product);
    defaultRepo.findOne.mockResolvedValue(null);
    await expect(adapter.findById(99)).rejects.toThrow(NotFoundException);
  });
});
