import { EntityManager } from 'typeorm';
import { TransactionContext } from 'src/shared/kernel/unit-of-work';

export class TypeOrmTransactionContext implements TransactionContext {
  readonly kind = 'typeorm';

  constructor(readonly manager: EntityManager) {}
}

export function asTypeOrmEntityManager(
  context: TransactionContext,
): EntityManager {
  if (context instanceof TypeOrmTransactionContext) {
    return context.manager;
  }

  throw new Error(`Unsupported transaction context: ${context.kind}`);
}
