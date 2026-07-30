import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Product } from 'src/product/entities/product.entity';
import {
  CatalogProductPort,
  CatalogProductRecord,
} from '../../application/ports/catalog-product.port';
import { TransactionContext } from 'src/shared/kernel/unit-of-work';
import { asTypeOrmEntityManager } from 'src/shared/infrastructure/typeorm/typeorm-transaction-context';

@Injectable()
export class TypeOrmCatalogProductAdapter implements CatalogProductPort {
  /** Creates a catalog adapter backed by the product repository. */
  constructor(
    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,
  ) {}

  /** Loads and maps one product for planning, optionally inside a transaction. */
  async findById(
    productId: number,
    context?: TransactionContext,
  ): Promise<CatalogProductRecord> {
    const repo = context
      ? asTypeOrmEntityManager(context).getRepository(Product)
      : this.productRepo;

    const product = await repo.findOne({
      where: { id: productId },
      relations: {
        nutritionValues: true,
      },
    });
    if (!product) {
      throw new NotFoundException(`Product with id ${productId} not found`);
    }

    return {
      id: product.id,
      name: product.name,
      quantityNormalized: product.quantityNormalized ?? null,
      quantityUnit: product.quantityUnit ?? null,
      portionCount: product.portionCount ?? null,
      portionUnit: product.portionUnit ?? null,
      portionQuantityNormalized: product.portionQuantityNormalized ?? null,
      nutritionValues: (product.nutritionValues ?? []).map((value) => ({
        id: value.id,
        nutritionKey: value.nutritionKey ?? null,
        amount: value.amount,
        unit: value.unit ?? null,
        reference: value.reference,
      })),
    };
  }
}
