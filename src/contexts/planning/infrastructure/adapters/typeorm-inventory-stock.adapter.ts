import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Inventory } from 'src/inventory/entities/inventory.entity';
import { InventoryProduct } from 'src/inventory/entities/inventory-product.entity';
import {
  BestInventoryStockMovement,
  InventoryDescriptor,
  InventoryStockMovement,
  InventoryStockAllocation,
  InventoryStockPort,
  ProductStockAvailability,
} from '../../application/ports/inventory-stock.port';
import { TransactionContext } from 'src/shared/kernel/unit-of-work';
import { asTypeOrmEntityManager } from 'src/shared/infrastructure/typeorm/typeorm-transaction-context';
import { QuantityNormalizer } from '../../domain/services/quantity-normalizer';
import {
  clampNormalizedQuantity,
  hasEnoughNormalizedQuantity,
} from 'src/shared/kernel/quantity-conversion';

@Injectable()
export class TypeOrmInventoryStockAdapter implements InventoryStockPort {
  /** Creates an inventory adapter with inventory and stock-row repositories. */
  constructor(
    @InjectRepository(Inventory)
    private readonly inventoryRepo: Repository<Inventory>,

    @InjectRepository(InventoryProduct)
    private readonly inventoryProductRepo: Repository<InventoryProduct>,
  ) {}

  /** Lists inventory identifiers and names in deterministic display order. */
  async listInventories(): Promise<InventoryDescriptor[]> {
    const inventories = await this.inventoryRepo.find({
      order: {
        name: 'ASC',
        id: 'ASC',
      },
    });

    return inventories.map((inventory) => ({
      inventoryId: inventory.id,
      inventoryName: inventory.name,
    }));
  }

  /** Returns per-inventory and total availability for unique product identifiers. */
  async getAvailability(
    productIds: number[],
  ): Promise<ProductStockAvailability[]> {
    const uniqueProductIds = Array.from(new Set(productIds));
    if (!uniqueProductIds.length) {
      return [];
    }

    const [inventories, inventoryProducts] = await Promise.all([
      this.listInventories(),
      this.inventoryProductRepo.find({
        where: {
          productId: In(uniqueProductIds),
        },
        relations: {
          inventory: true,
        },
      }),
    ]);

    const inventoryProductsByProductId = new Map<number, Map<number, number>>();
    inventoryProducts.forEach((inventoryProduct) => {
      const byInventory =
        inventoryProductsByProductId.get(inventoryProduct.productId) ??
        new Map<number, number>();
      byInventory.set(
        inventoryProduct.inventoryId,
        inventoryProduct.qtyOnHandNormalized ?? 0,
      );
      inventoryProductsByProductId.set(inventoryProduct.productId, byInventory);
    });

    return uniqueProductIds.map((productId) => {
      const qtyByInventory =
        inventoryProductsByProductId.get(productId) ??
        new Map<number, number>();
      const stockByInventory = inventories.map((inventory) => ({
        inventoryId: inventory.inventoryId,
        inventoryName: inventory.inventoryName,
        qtyAvailableNormalized: qtyByInventory.get(inventory.inventoryId) ?? 0,
      }));

      return {
        productId,
        totalAvailableNormalized: stockByInventory.reduce(
          (sum, entry) => sum + entry.qtyAvailableNormalized,
          0,
        ),
        stockByInventory,
      };
    });
  }

  /** Consumes stock from one explicitly selected inventory under a row lock. */
  async consume(
    context: TransactionContext,
    movement: InventoryStockMovement,
  ): Promise<void> {
    if (movement.qtyNormalized <= 0) {
      return;
    }

    const row = await this.getLockedInventoryProduct(context, movement);
    await this.consumeLockedInventoryProduct(context, row, movement);
  }

  /** Consumes selected stocks under row locks and records every allocation. */
  async consumeBest(
    context: TransactionContext,
    movement: BestInventoryStockMovement,
  ): Promise<InventoryStockAllocation[]> {
    const inventoryIds = Array.from(
      new Set(
        movement.inventoryIds.filter(
          (inventoryId) => Number.isInteger(inventoryId) && inventoryId > 0,
        ),
      ),
    );
    if (!inventoryIds.length) {
      throw new BadRequestException(
        'inventoryIds must contain at least one inventory',
      );
    }

    const rows = await asTypeOrmEntityManager(context)
      .getRepository(InventoryProduct)
      .createQueryBuilder('inventoryProduct')
      .setLock('pessimistic_write')
      .where('inventoryProduct.productId = :productId', {
        productId: movement.productId,
      })
      .andWhere('inventoryProduct.inventoryId IN (:...inventoryIds)', {
        inventoryIds,
      })
      .orderBy('inventoryProduct.inventoryId', 'ASC')
      .getMany();

    const totalAvailable = rows.reduce(
      (sum, row) => sum + row.qtyOnHandNormalized,
      0,
    );
    if (!hasEnoughNormalizedQuantity(totalAvailable, movement.qtyNormalized)) {
      throw new BadRequestException(
        `Not enough stock in selected inventories for product #${movement.productId}`,
      );
    }

    const orderedRows = [...rows].sort((left, right) => {
      if (left.inventoryId === movement.preferredInventoryId) return -1;
      if (right.inventoryId === movement.preferredInventoryId) return 1;
      return (
        right.qtyOnHandNormalized - left.qtyOnHandNormalized ||
        left.inventoryId - right.inventoryId
      );
    });
    const allocations: InventoryStockAllocation[] = [];
    let remaining = movement.qtyNormalized;
    for (const row of orderedRows) {
      if (remaining <= 1e-6) break;
      const qtyNormalized = Math.min(row.qtyOnHandNormalized, remaining);
      if (qtyNormalized <= 0) continue;
      await this.consumeLockedInventoryProduct(context, row, {
        ...movement,
        inventoryId: row.inventoryId,
        qtyNormalized,
      });
      allocations.push({ inventoryId: row.inventoryId, qtyNormalized });
      remaining = clampNormalizedQuantity(remaining - qtyNormalized);
    }
    return allocations;
  }

  /** Restores stock to one inventory under a row lock. */
  async restore(
    context: TransactionContext,
    movement: InventoryStockMovement,
  ): Promise<void> {
    if (movement.qtyNormalized <= 0) {
      return;
    }

    let row: InventoryProduct;
    try {
      row = await this.getLockedInventoryProduct(context, movement);
    } catch (error) {
      if (!(error instanceof NotFoundException)) throw error;
      const manager = asTypeOrmEntityManager(context);
      const inventory = await manager.getRepository(Inventory).findOne({
        where: { id: movement.inventoryId },
        lock: { mode: 'pessimistic_write' },
      });
      // Deleted inventories cannot receive stock; other sources are still restored.
      if (!inventory) return;
      await manager
        .getRepository(InventoryProduct)
        .createQueryBuilder()
        .insert()
        .values({
          inventoryId: movement.inventoryId,
          productId: movement.productId,
          qtyOnHandNormalized: 0,
          qtyOnHandInUnits: 0,
        })
        .orIgnore()
        .execute();
      row = await this.getLockedInventoryProduct(context, movement);
    }
    row.qtyOnHandNormalized = clampNormalizedQuantity(
      row.qtyOnHandNormalized + movement.qtyNormalized,
    );
    row.qtyOnHandInUnits = clampNormalizedQuantity(
      row.qtyOnHandInUnits +
        this.toProductUnits(
          {
            id: movement.productId,
            quantityNormalized: movement.productQuantityNormalized,
          },
          movement.qtyNormalized,
        ),
    );
    await asTypeOrmEntityManager(context)
      .getRepository(InventoryProduct)
      .save(row);
  }

  /** Loads one inventory-product row with a pessimistic write lock. */
  private async getLockedInventoryProduct(
    context: TransactionContext,
    movement: Pick<InventoryStockMovement, 'inventoryId' | 'productId'>,
  ): Promise<InventoryProduct> {
    const stockRow = await asTypeOrmEntityManager(context)
      .getRepository(InventoryProduct)
      .createQueryBuilder('inventoryProduct')
      .setLock('pessimistic_write')
      .where('inventoryProduct.inventoryId = :inventoryId', {
        inventoryId: movement.inventoryId,
      })
      .andWhere('inventoryProduct.productId = :productId', {
        productId: movement.productId,
      })
      .getOne();

    if (!stockRow) {
      throw new NotFoundException(
        `Product #${movement.productId} is not stocked in inventory #${movement.inventoryId}`,
      );
    }

    return stockRow;
  }

  /** Validates and subtracts a movement from an already locked stock row. */
  private async consumeLockedInventoryProduct(
    context: TransactionContext,
    row: InventoryProduct,
    movement: InventoryStockMovement,
  ): Promise<void> {
    if (
      !hasEnoughNormalizedQuantity(
        row.qtyOnHandNormalized,
        movement.qtyNormalized,
      )
    ) {
      throw new BadRequestException(
        `Not enough stock in inventory #${movement.inventoryId} for product #${movement.productId}`,
      );
    }

    row.qtyOnHandNormalized = clampNormalizedQuantity(
      row.qtyOnHandNormalized - movement.qtyNormalized,
    );
    row.qtyOnHandInUnits = clampNormalizedQuantity(
      row.qtyOnHandInUnits -
        this.toProductUnits(
          {
            id: movement.productId,
            quantityNormalized: movement.productQuantityNormalized,
          },
          movement.qtyNormalized,
        ),
    );
    await asTypeOrmEntityManager(context)
      .getRepository(InventoryProduct)
      .save(row);
  }

  /** Converts normalized stock to packages and exposes domain errors as HTTP errors. */
  private toProductUnits(
    product: { id: number; quantityNormalized: number | null },
    qtyNormalized: number,
  ): number {
    try {
      return QuantityNormalizer.toProductUnits(product, qtyNormalized);
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error
          ? error.message
          : 'Unable to convert stock quantity',
      );
    }
  }
}
