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

  /** Consumes stock from the preferred or best-stocked eligible inventory. */
  async consumeBest(
    context: TransactionContext,
    movement: BestInventoryStockMovement,
  ): Promise<number> {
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
      .getMany();

    const rowByInventoryId = new Map(
      rows.map((row) => [row.inventoryId, row] as const),
    );
    const preferredInventoryId =
      typeof movement.preferredInventoryId === 'number' &&
      inventoryIds.includes(movement.preferredInventoryId)
        ? movement.preferredInventoryId
        : null;

    if (preferredInventoryId !== null) {
      const preferredRow = rowByInventoryId.get(preferredInventoryId) ?? null;
      if (
        preferredRow &&
        hasEnoughNormalizedQuantity(
          preferredRow.qtyOnHandNormalized,
          movement.qtyNormalized,
        )
      ) {
        await this.consumeLockedInventoryProduct(context, preferredRow, {
          inventoryId: preferredInventoryId,
          productId: movement.productId,
          productQuantityNormalized: movement.productQuantityNormalized,
          qtyNormalized: movement.qtyNormalized,
        });
        return preferredInventoryId;
      }
    }

    const eligibleRow = rows.reduce<InventoryProduct | null>((best, row) => {
      if (
        !hasEnoughNormalizedQuantity(
          row.qtyOnHandNormalized,
          movement.qtyNormalized,
        )
      ) {
        return best;
      }

      if (
        !best ||
        row.qtyOnHandNormalized > best.qtyOnHandNormalized ||
        (row.qtyOnHandNormalized === best.qtyOnHandNormalized &&
          row.inventoryId < best.inventoryId)
      ) {
        return row;
      }

      return best;
    }, null);

    if (!eligibleRow) {
      throw new BadRequestException(
        `Not enough stock in selected inventories for product #${movement.productId}`,
      );
    }

    await this.consumeLockedInventoryProduct(context, eligibleRow, {
      inventoryId: eligibleRow.inventoryId,
      productId: movement.productId,
      productQuantityNormalized: movement.productQuantityNormalized,
      qtyNormalized: movement.qtyNormalized,
    });
    return eligibleRow.inventoryId;
  }

  /** Restores stock to one inventory under a row lock. */
  async restore(
    context: TransactionContext,
    movement: InventoryStockMovement,
  ): Promise<void> {
    if (movement.qtyNormalized <= 0) {
      return;
    }

    const row = await this.getLockedInventoryProduct(context, movement);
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
