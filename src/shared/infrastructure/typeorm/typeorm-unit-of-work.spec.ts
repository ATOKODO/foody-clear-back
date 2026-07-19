import { TypeOrmUnitOfWork } from './typeorm-unit-of-work';
import { TypeOrmTransactionContext } from './typeorm-transaction-context';

describe('TypeOrmUnitOfWork', () => {
  it('should wrap the transaction manager in a TypeOrmTransactionContext', async () => {
    const manager = { id: 'manager' };
    const transaction = jest.fn(async (work: (value: unknown) => unknown) =>
      work(manager),
    );
    const unitOfWork = new TypeOrmUnitOfWork({ transaction } as never);

    const result = await unitOfWork.execute(async (context) => {
      expect(context).toBeInstanceOf(TypeOrmTransactionContext);
      expect(context.manager).toBe(manager);
      return 'ok';
    });

    expect(result).toBe('ok');
    expect(transaction).toHaveBeenCalledTimes(1);
  });
});
