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
  InventoryDescriptor,
  InventoryStockMovement,
  InventoryStockPort,
  ProductStockAvailability,
} from '../../application/ports/inventory-stock.port';
import { TransactionContext } from 'src/shared/kernel/unit-of-work';
import { asTypeOrmEntityManager } from 'src/shared/infrastructure/typeorm/typeorm-transaction-context';
import { QuantityNormalizer } from '../../domain/services/quantity-normalizer';

@Injectable()
export class TypeOrmInventoryStockAdapter implements InventoryStockPort {
  constructor(
    @InjectRepository(Inventory)
    private readonly inventoryRepo: Repository<Inventory>,

    @InjectRepository(InventoryProduct)
    private readonly inventoryProductRepo: Repository<InventoryProduct>,
  ) {}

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

  async getAvailability(productIds: number[]): Promise<ProductStockAvailability[]> {
    const uniqueProductIds = Array.from(new Set(productIds));
    if (!uniqueProductIds.length) {
      return [];
    }

    const inventories = await this.listInventories();
    const inventoryProducts = await this.inventoryProductRepo.find({
      where: {
        productId: In(uniqueProductIds),
      },
      relations: {
        inventory: true,
      },
    });

    const inventoryProductsByProductId = new Map<number, Map<number, number>>();
    inventoryProducts.forEach((inventoryProduct) => {
      const byInventory =
        inventoryProductsByProductId.get(inventoryProduct.productId) ?? new Map<number, number>();
      byInventory.set(
        inventoryProduct.inventoryId,
        this.roundNumber(inventoryProduct.qtyOnHandNormalized ?? 0),
      );
      inventoryProductsByProductId.set(inventoryProduct.productId, byInventory);
    });

    return uniqueProductIds.map((productId) => {
      const qtyByInventory = inventoryProductsByProductId.get(productId) ?? new Map();
      const stockByInventory = inventories.map((inventory) => ({
        inventoryId: inventory.inventoryId,
        inventoryName: inventory.inventoryName,
        qtyAvailableNormalized: this.roundNumber(
          qtyByInventory.get(inventory.inventoryId) ?? 0,
        ),
      }));

      return {
        productId,
        totalAvailableNormalized: this.roundNumber(
          stockByInventory.reduce((sum, entry) => sum + entry.qtyAvailableNormalized, 0),
        ),
        stockByInventory,
      };
    });
  }

  async consume(
    context: TransactionContext,
    movement: InventoryStockMovement,
  ): Promise<void> {
    if (movement.qtyNormalized <= 0) {
      return;
    }

    const row = await this.getLockedInventoryProduct(context, movement);
    if (
      !QuantityNormalizer.hasEnoughStock(row.qtyOnHandNormalized, movement.qtyNormalized)
    ) {
      throw new BadRequestException(
        `Not enough stock in inventory #${movement.inventoryId} for product #${movement.productId}`,
      );
    }

    row.qtyOnHandNormalized = QuantityNormalizer.clampNearZero(
      row.qtyOnHandNormalized - movement.qtyNormalized,
    );
    row.qtyOnHandInUnits = QuantityNormalizer.clampNearZero(
      row.qtyOnHandInUnits -
        this.toProductUnits({
          id: movement.productId,
          quantityNormalized: movement.productQuantityNormalized,
        }, movement.qtyNormalized),
    );
    await asTypeOrmEntityManager(context).getRepository(InventoryProduct).save(row);
  }

  async restore(
    context: TransactionContext,
    movement: InventoryStockMovement,
  ): Promise<void> {
    if (movement.qtyNormalized <= 0) {
      return;
    }

    const row = await this.getLockedInventoryProduct(context, movement);
    row.qtyOnHandNormalized = QuantityNormalizer.clampNearZero(
      row.qtyOnHandNormalized + movement.qtyNormalized,
    );
    row.qtyOnHandInUnits = QuantityNormalizer.clampNearZero(
      row.qtyOnHandInUnits +
        this.toProductUnits({
          id: movement.productId,
          quantityNormalized: movement.productQuantityNormalized,
        }, movement.qtyNormalized),
    );
    await asTypeOrmEntityManager(context).getRepository(InventoryProduct).save(row);
  }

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

  private toProductUnits(
    product: { id: number; quantityNormalized: number | null },
    qtyNormalized: number,
  ): number {
    try {
      return QuantityNormalizer.toProductUnits(product, qtyNormalized);
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error ? error.message : 'Unable to convert stock quantity',
      );
    }
  }

  private roundNumber(value: number): number {
    return Math.round(value * 100) / 100;
  }
}
