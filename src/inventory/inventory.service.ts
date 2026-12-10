import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CreateInventoryDto } from './dto/create-inventory.dto';
import { UpdateInventoryDto } from './dto/update-inventory.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { Inventory } from './entities/inventory.entity';
import { Product } from 'src/product/entities/product.entity';
import { UpdateInventoryProductsDto } from './dto/update-inventory-products.dto';
import { InventoryProduct } from './entities/inventory-product.entity';
import { ProductQuantityInputUnit } from 'src/product/enums/product-quantity-input-unit.enum';
import {
  clampNearZero,
  computeQtyNormalized,
  hasEnoughStock,
  isNearZero,
  toProductUnits,
} from 'src/product/product-quantity.util';
import { ReconcileInventoryProductsDto } from './dto/reconcile-inventory-products.dto';
import { InventoryPurchaseEvent } from './entities/inventory-purchase-event.entity';
import { InventoryPurchasePricingStatus } from './enums/inventory-purchase-pricing-status.enum';
import { PurchaseAccountingMode } from './enums/purchase-accounting-mode.enum';
import {
  ProductPricingService,
  ResolvedProductPrice,
} from 'src/product/product-pricing.service';
import { resolveExpenseAmount } from 'src/product/product-price.util';

type RequestedStockItem = {
  productId: number;
  qty: number;
  qtyUnit?: ProductQuantityInputUnit;
  purchaseAccountingMode?: PurchaseAccountingMode;
};

type ResolvedStockAdjustment = {
  product: Product;
  productId: number;
  qty: number;
  qtyUnit: ProductQuantityInputUnit;
  qtyNormalized: number;
  qtyOnHandInUnits: number;
  purchaseAccountingMode: PurchaseAccountingMode;
};

type ReconcileProductContext = {
  manager: EntityManager;
  inventory: Inventory;
  inventoryId: number;
  productId: number;
  current: InventoryProduct | null;
  desired: ResolvedStockAdjustment | null;
  toSave: InventoryProduct[];
  toDeleteIds: number[];
  occurredAt: Date;
  pricesByProductId: Map<number, ResolvedProductPrice>;
};

type ReconciledRowContext = {
  manager: EntityManager;
  inventoryId: number;
  productId: number;
  current: InventoryProduct | null;
  desired: ResolvedStockAdjustment | null;
  nextNormalized: number;
  nextUnits: number;
  toSave: InventoryProduct[];
  toDeleteIds: number[];
};

@Injectable()
export class InventoryService {
  /**
   * Creates the service with its repositories, transaction boundary, and pricing dependency.
   */
  constructor(
    private readonly dataSource: DataSource,

    @InjectRepository(Inventory)
    private readonly inventoryRepo: Repository<Inventory>,

    @InjectRepository(InventoryProduct)
    private readonly inventoryProductRepo: Repository<InventoryProduct>,

    private readonly productPricingService: ProductPricingService,
  ) {}

  /**
   * Creates an inventory, applies optional opening stock, and returns the hydrated result.
   */
  async create(createInventoryDto: CreateInventoryDto): Promise<Inventory> {
    return this.dataSource.transaction(
      /** Persists the inventory and opening stock as one atomic operation. */
      async (manager) => {
        const inventoryRepo = manager.getRepository(Inventory);
        const inventory = inventoryRepo.create({
          name: createInventoryDto.name,
        });
        const savedInventory = await inventoryRepo.save(inventory);

        const requested = this.buildRequestedStock(createInventoryDto);
        if (requested.length) {
          await this.addStock(manager, savedInventory, requested, new Date());
        }

        return this.findOneInternal(savedInventory.id, manager);
      },
    );
  }

  /**
   * Lists inventories with product counts without hydrating every stock row.
   */
  async findAll(): Promise<Inventory[]> {
    return this.inventoryRepo
      .createQueryBuilder('inventory')
      .select(['inventory.id', 'inventory.name'])
      .loadRelationCountAndMap(
        'inventory.productCount',
        'inventory.inventoryProducts',
      )
      .getMany();
  }

  /**
   * Returns one inventory with its product rows or fails when it is missing.
   */
  async findOne(id: number): Promise<Inventory> {
    return this.findOneInternal(id);
  }

  /**
   * Returns the ordered product stock for an existing inventory.
   */
  async findProducts(id: number): Promise<InventoryProduct[]> {
    const [, products] = await Promise.all([
      this.findOneOrFail(id),
      this.inventoryProductRepo.find({
        where: { inventoryId: id },
        relations: ['product'],
        order: {
          id: 'ASC',
        },
      }),
    ]);
    return products;
  }

  /**
   * Updates inventory metadata atomically and returns the refreshed entity.
   */
  async update(
    id: number,
    updateInventoryDto: UpdateInventoryDto,
  ): Promise<Inventory> {
    return this.dataSource.transaction(
      /** Applies the metadata patch and reloads it inside the same transaction. */
      async (manager) => {
        const inventory = await this.findOneOrFail(id, manager);
        Object.assign(inventory, updateInventoryDto);
        await manager.getRepository(Inventory).save(inventory);
        return this.findOneInternal(id, manager);
      },
    );
  }

  /**
   * Adds one or more product quantities and records their purchase accounting.
   */
  async addProducts(
    id: number,
    updateInventoryProductsDto: UpdateInventoryProductsDto,
    transactionManager?: EntityManager,
  ): Promise<Inventory> {
    const add = async (manager: EntityManager) => {
      const inventory = await this.findOneOrFail(id, manager);
      const requested = this.buildRequestedStock(
        updateInventoryProductsDto,
        true,
      );
      await this.addStock(manager, inventory, requested, new Date());
      return this.findOneInternal(id, manager);
    };
    return transactionManager
      ? add(transactionManager)
      : this.dataSource.transaction(add);
  }

  /**
   * Removes whole product rows or requested quantities from an inventory.
   */
  async removeProducts(
    id: number,
    updateInventoryProductsDto: UpdateInventoryProductsDto,
  ): Promise<Inventory> {
    return this.dataSource.transaction(
      /** Validates and applies every requested removal atomically. */
      async (manager) => {
        await this.findOneOrFail(id, manager);
        this.assertNoConflictingRemovalPayload(updateInventoryProductsDto);

        const idsToDelete = this.extractExplicitProductIds(
          updateInventoryProductsDto,
        );
        const requestedAdjustments = this.buildRequestedStock(
          updateInventoryProductsDto,
          false,
          false,
        );
        if (!idsToDelete.length && !requestedAdjustments.length) {
          throw new BadRequestException(
            'Provide productIds or products to remove',
          );
        }

        const deletedProductIds = await this.removeStock(
          manager,
          id,
          requestedAdjustments,
        );
        const idsToRemove = Array.from(
          new Set([...idsToDelete, ...deletedProductIds]),
        );
        if (idsToRemove.length) {
          await manager.getRepository(InventoryProduct).delete({
            inventoryId: id,
            productId: In(idsToRemove),
          });
        }

        return this.findOneInternal(id, manager);
      },
    );
  }

  /**
   * Replaces current stock with a desired product snapshot and records positive deltas.
   */
  async reconcileProducts(
    id: number,
    reconcileInventoryProductsDto: ReconcileInventoryProductsDto,
  ): Promise<Inventory> {
    return this.dataSource.transaction(
      /** Reconciles rows and purchase events within one transaction. */
      async (manager) => {
        const inventory = await this.findOneOrFail(id, manager);
        const requested = this.buildRequestedStock(
          reconcileInventoryProductsDto,
          false,
          false,
        );

        const occurredAt = new Date();
        const adjustments = await this.resolveStockAdjustments(
          manager,
          requested,
        );
        const desiredByProductId = new Map<number, ResolvedStockAdjustment>();
        for (const adjustment of adjustments) {
          desiredByProductId.set(adjustment.productId, adjustment);
        }
        const inventoryProductRepo = manager.getRepository(InventoryProduct);
        const currentRows = await inventoryProductRepo.find({
          where: { inventoryId: id },
          select: {
            id: true,
            inventoryId: true,
            productId: true,
            qtyOnHandNormalized: true,
            qtyOnHandInUnits: true,
          },
          loadEagerRelations: false,
          order: { productId: 'ASC' },
        });
        const currentByProductId = new Map<number, InventoryProduct>();
        for (const row of currentRows) {
          currentByProductId.set(row.productId, row);
        }
        const allProductIds = Array.from(
          new Set([...desiredByProductId.keys(), ...currentByProductId.keys()]),
        ).sort(
          /** Keeps reconciliation order deterministic for persistence and errors. */
          (left, right) => left - right,
        );

        const toSave: InventoryProduct[] = [];
        const toDeleteIds: number[] = [];
        const purchaseEvents: InventoryPurchaseEvent[] = [];
        const productsToPrice = allProductIds.flatMap((productId) => {
          const currentQty =
            currentByProductId.get(productId)?.qtyOnHandNormalized ?? 0;
          const desired = desiredByProductId.get(productId);
          return desired && desired.qtyNormalized > currentQty
            ? [desired.product]
            : [];
        });
        const pricesByProductId =
          await this.productPricingService.resolvePricesForProductsAt(
            productsToPrice,
            occurredAt,
            manager,
          );

        for (const productId of allProductIds) {
          const current = currentByProductId.get(productId) ?? null;
          const desired = desiredByProductId.get(productId) ?? null;
          const event = this.reconcileProduct({
            manager,
            inventory,
            inventoryId: id,
            productId,
            current,
            desired,
            toSave,
            toDeleteIds,
            occurredAt,
            pricesByProductId,
          });
          if (event) {
            purchaseEvents.push(event);
          }
        }

        if (toSave.length) {
          await inventoryProductRepo.save(toSave);
        }

        if (toDeleteIds.length) {
          await inventoryProductRepo.delete({
            inventoryId: id,
            productId: In(toDeleteIds),
          });
        }

        if (purchaseEvents.length) {
          await manager
            .getRepository(InventoryPurchaseEvent)
            .save(purchaseEvents);
        }

        return this.findOneInternal(id, manager);
      },
    );
  }

  /**
   * Queues one reconciled stock row and builds its optional positive-delta event.
   */
  private reconcileProduct({
    manager,
    inventory,
    inventoryId,
    productId,
    current,
    desired,
    toSave,
    toDeleteIds,
    occurredAt,
    pricesByProductId,
  }: ReconcileProductContext): InventoryPurchaseEvent | null {
    const currentNormalized = current?.qtyOnHandNormalized ?? 0;
    const currentUnits = current?.qtyOnHandInUnits ?? 0;
    const nextNormalized = desired?.qtyNormalized ?? 0;
    const nextUnits = desired?.qtyOnHandInUnits ?? 0;
    const deltaNormalized = clampNearZero(nextNormalized - currentNormalized);
    const deltaUnits = clampNearZero(nextUnits - currentUnits);

    this.queueReconciledRow({
      manager,
      inventoryId,
      productId,
      current,
      desired,
      nextNormalized,
      nextUnits,
      toSave,
      toDeleteIds,
    });
    return this.buildPositiveReconciliationPurchaseEvent(
      manager,
      inventory,
      desired,
      deltaNormalized,
      deltaUnits,
      occurredAt,
      pricesByProductId.get(productId),
    );
  }

  /**
   * Queues a stock row for insertion, update, or deletion after reconciliation.
   */
  private queueReconciledRow({
    manager,
    inventoryId,
    productId,
    current,
    desired,
    nextNormalized,
    nextUnits,
    toSave,
    toDeleteIds,
  }: ReconciledRowContext): void {
    if (desired == null) {
      if (current) {
        toDeleteIds.push(productId);
      }
      return;
    }

    const row =
      current ??
      manager.getRepository(InventoryProduct).create({
        inventoryId,
        productId,
      });
    row.qtyOnHandNormalized = nextNormalized;
    row.qtyOnHandInUnits = nextUnits;
    row.product = desired.product;

    if (isNearZero(nextNormalized)) {
      if (current) {
        toDeleteIds.push(productId);
      }
      return;
    }

    toSave.push(row);
  }

  /**
   * Builds a purchase event only when reconciliation increases on-hand stock.
   */
  private buildPositiveReconciliationPurchaseEvent(
    manager: EntityManager,
    inventory: Inventory,
    desired: ResolvedStockAdjustment | null,
    deltaNormalized: number,
    deltaUnits: number,
    occurredAt: Date,
    resolvedPrice: ResolvedProductPrice | undefined,
  ): InventoryPurchaseEvent | null {
    if (desired == null || deltaNormalized <= 0) {
      return null;
    }

    return this.buildPurchaseEvent(
      manager,
      inventory,
      desired.product,
      {
        qty: deltaUnits,
        qtyUnit: ProductQuantityInputUnit.UNIT,
        qtyNormalized: deltaNormalized,
        qtyOnHandInUnits: deltaUnits,
        purchaseAccountingMode: PurchaseAccountingMode.PAID,
      },
      occurredAt,
      resolvedPrice,
    );
  }

  /**
   * Deletes an inventory or reports that it does not exist.
   */
  async remove(id: number): Promise<void> {
    const result = await this.inventoryRepo.delete(id);
    if (result.affected === 0) {
      throw new NotFoundException(`Inventory with id ${id} not found`);
    }
  }

  /**
   * Loads a lightweight inventory entity from the requested repository.
   */
  private async findOneOrFail(
    id: number,
    manager?: EntityManager,
  ): Promise<Inventory> {
    const inventory = await (
      manager ? manager.getRepository(Inventory) : this.inventoryRepo
    ).findOne({
      where: { id },
    });

    if (!inventory) {
      throw new NotFoundException(`Inventory with id ${id} not found`);
    }

    return inventory;
  }

  /**
   * Loads an inventory with product rows and derives its product count.
   */
  private async findOneInternal(
    id: number,
    manager?: EntityManager,
  ): Promise<Inventory> {
    const inventory = await (
      manager ? manager.getRepository(Inventory) : this.inventoryRepo
    ).findOne({
      where: { id },
      relations: ['inventoryProducts', 'inventoryProducts.product'],
    });
    if (!inventory) {
      throw new NotFoundException(`Inventory with id ${id} not found`);
    }
    inventory.productCount = inventory.inventoryProducts.length;
    return inventory;
  }

  /**
   * Normalizes legacy product identifiers and quantity-rich product inputs.
   */
  private buildRequestedStock(
    dto:
      | CreateInventoryDto
      | UpdateInventoryProductsDto
      | ReconcileInventoryProductsDto,
    requirePayload = false,
    includeProductIds = true,
  ): RequestedStockItem[] {
    const requested: RequestedStockItem[] = [];

    if (includeProductIds && 'productIds' in dto) {
      for (const productId of dto.productIds ?? []) {
        requested.push({
          productId,
          qty: 1,
        });
      }
    }

    for (const item of dto.products ?? []) {
      requested.push({
        productId: item.productId,
        qty: item.qty,
        qtyUnit: item.qtyUnit,
        purchaseAccountingMode: item.purchaseAccountingMode,
      });
    }

    if (requirePayload && requested.length === 0) {
      throw new BadRequestException('Provide productIds or products');
    }

    return requested;
  }

  /**
   * Deduplicates product identifiers explicitly requested for full removal.
   */
  private extractExplicitProductIds(dto: UpdateInventoryProductsDto): number[] {
    return Array.from(new Set(dto.productIds ?? []));
  }

  /**
   * Rejects ambiguous removals that target a product by both supported payload forms.
   */
  private assertNoConflictingRemovalPayload(
    dto: UpdateInventoryProductsDto,
  ): void {
    const explicitIds = new Set(dto.productIds ?? []);
    const conflictingIdSet = new Set<number>();
    for (const item of dto.products ?? []) {
      if (explicitIds.has(item.productId)) {
        conflictingIdSet.add(item.productId);
      }
    }
    const conflictingIds = Array.from(conflictingIdSet);

    if (conflictingIds.length) {
      throw new BadRequestException(
        `Product(s) with id(s) ${conflictingIds.join(', ')} cannot be removed both by productIds and products`,
      );
    }
  }

  /**
   * Aggregates additions, updates stock rows, and batches purchase-event writes.
   */
  private async addStock(
    manager: EntityManager,
    inventory: Inventory,
    requested: RequestedStockItem[],
    occurredAt: Date,
  ): Promise<void> {
    if (!requested.length) {
      return;
    }

    const adjustments = await this.resolveStockAdjustments(manager, requested);
    const inventoryProductRepo = manager.getRepository(InventoryProduct);
    const adjustmentProductIds: number[] = [];
    for (const adjustment of adjustments) {
      adjustmentProductIds.push(adjustment.productId);
    }
    const existingRows = await inventoryProductRepo.findBy({
      inventoryId: inventory.id,
      productId: In(adjustmentProductIds),
    });
    const existingByProductId = new Map<number, InventoryProduct>();
    for (const row of existingRows) {
      existingByProductId.set(row.productId, row);
    }

    const toSave: InventoryProduct[] = [];
    const purchaseEvents: InventoryPurchaseEvent[] = [];
    const pricedAdjustments = adjustments.filter(
      /** Excluded movements deliberately omit price snapshots and history lookups. */
      (adjustment) =>
        adjustment.purchaseAccountingMode !== PurchaseAccountingMode.EXCLUDED,
    );
    const pricesByProductId =
      await this.productPricingService.resolvePricesForProductsAt(
        pricedAdjustments.map(
          /** Selects each aggregated adjustment's product for batch pricing. */
          (adjustment) => adjustment.product,
        ),
        occurredAt,
        manager,
      );

    for (const adjustment of adjustments) {
      const existing = existingByProductId.get(adjustment.productId);
      if (existing) {
        existing.qtyOnHandInUnits = clampNearZero(
          existing.qtyOnHandInUnits + adjustment.qtyOnHandInUnits,
        );
        existing.qtyOnHandNormalized = clampNearZero(
          existing.qtyOnHandNormalized + adjustment.qtyNormalized,
        );
        toSave.push(existing);
      } else {
        toSave.push(
          inventoryProductRepo.create({
            inventoryId: inventory.id,
            productId: adjustment.productId,
            qtyOnHandInUnits: adjustment.qtyOnHandInUnits,
            qtyOnHandNormalized: adjustment.qtyNormalized,
          }),
        );
      }

      const purchaseEvent = this.buildPurchaseEvent(
        manager,
        inventory,
        adjustment.product,
        adjustment,
        occurredAt,
        pricesByProductId.get(adjustment.productId),
      );
      if (purchaseEvent) {
        purchaseEvents.push(purchaseEvent);
      }
    }

    await inventoryProductRepo.save(toSave);
    if (purchaseEvents.length) {
      await manager.getRepository(InventoryPurchaseEvent).save(purchaseEvents);
    }
  }

  /**
   * Subtracts normalized stock and returns products whose rows reached zero.
   */
  private async removeStock(
    manager: EntityManager,
    inventoryId: number,
    requested: RequestedStockItem[],
  ): Promise<number[]> {
    if (!requested.length) {
      return [];
    }

    const adjustments = await this.resolveStockAdjustments(manager, requested);
    const adjustmentProductIds: number[] = [];
    for (const adjustment of adjustments) {
      adjustmentProductIds.push(adjustment.productId);
    }
    const existingRows = await manager.getRepository(InventoryProduct).findBy({
      inventoryId,
      productId: In(adjustmentProductIds),
    });
    const existingByProductId = new Map<number, InventoryProduct>();
    for (const row of existingRows) {
      existingByProductId.set(row.productId, row);
    }

    const toSave: InventoryProduct[] = [];
    const idsToDelete: number[] = [];

    for (const adjustment of adjustments) {
      const existing = existingByProductId.get(adjustment.productId);
      if (!existing) {
        throw new BadRequestException(
          `Product #${adjustment.productId} is not stocked in inventory #${inventoryId}`,
        );
      }

      if (
        !hasEnoughStock(existing.qtyOnHandNormalized, adjustment.qtyNormalized)
      ) {
        throw new BadRequestException(
          `Not enough stock in inventory #${inventoryId} for product #${adjustment.productId}`,
        );
      }

      existing.qtyOnHandNormalized = clampNearZero(
        existing.qtyOnHandNormalized - adjustment.qtyNormalized,
      );
      existing.qtyOnHandInUnits = clampNearZero(
        existing.qtyOnHandInUnits - adjustment.qtyOnHandInUnits,
      );

      if (isNearZero(existing.qtyOnHandNormalized)) {
        idsToDelete.push(adjustment.productId);
        continue;
      }

      toSave.push(existing);
    }

    if (toSave.length) {
      await manager.getRepository(InventoryProduct).save(toSave);
    }

    return idsToDelete;
  }

  /**
   * Resolves products, normalizes quantities, and aggregates duplicate product lines.
   */
  private async resolveStockAdjustments(
    manager: EntityManager,
    requested: RequestedStockItem[],
  ): Promise<ResolvedStockAdjustment[]> {
    if (!requested.length) {
      return [];
    }

    const productIds: number[] = [];
    for (const item of requested) {
      productIds.push(item.productId);
    }
    const products = await this.getProductsByIdsOrFail(manager, productIds);
    const productById = new Map<number, Product>();
    for (const product of products) {
      productById.set(product.id, product);
    }
    const aggregated = new Map<number, ResolvedStockAdjustment>();

    for (const item of requested) {
      const product = productById.get(item.productId);
      if (!product) {
        throw new NotFoundException(
          `Product with id ${item.productId} not found`,
        );
      }

      const qtyUnit = item.qtyUnit ?? ProductQuantityInputUnit.UNIT;
      const qtyNormalized = computeQtyNormalized(product, item.qty, qtyUnit);
      const qtyOnHandInUnits = toProductUnits(product, qtyNormalized);
      const current = aggregated.get(item.productId);

      if (current) {
        current.qty += item.qty;
        current.qtyNormalized = clampNearZero(
          current.qtyNormalized + qtyNormalized,
        );
        current.qtyOnHandInUnits = clampNearZero(
          current.qtyOnHandInUnits + qtyOnHandInUnits,
        );
        continue;
      }

      aggregated.set(item.productId, {
        product,
        productId: item.productId,
        qty: item.qty,
        qtyUnit,
        qtyNormalized,
        qtyOnHandInUnits,
        purchaseAccountingMode: this.resolveDefaultPurchaseAccountingMode(
          item.purchaseAccountingMode,
          product,
        ),
      });
    }

    return Array.from(aggregated.values());
  }

  /**
   * Loads all unique products in one query and reports missing identifiers together.
   */
  private async getProductsByIdsOrFail(
    manager: EntityManager,
    productIds: number[],
  ): Promise<Product[]> {
    const uniqueIds = Array.from(new Set(productIds));
    if (!uniqueIds.length) {
      return [];
    }

    const products = await manager
      .getRepository(Product)
      .findBy({ id: In(uniqueIds) });

    if (products.length !== uniqueIds.length) {
      const foundIds = new Set<number>();
      for (const product of products) {
        foundIds.add(product.id);
      }
      const missingIds: number[] = [];
      for (const productId of uniqueIds) {
        if (!foundIds.has(productId)) {
          missingIds.push(productId);
        }
      }
      throw new NotFoundException(
        `Product(s) with id(s) ${missingIds.join(', ')} not found`,
      );
    }

    return products;
  }

  /**
   * Builds a purchase event from a preloaded price for later batch persistence.
   */
  private buildPurchaseEvent(
    manager: EntityManager,
    inventory: Inventory,
    product: Product,
    adjustment: Pick<
      ResolvedStockAdjustment,
      | 'qty'
      | 'qtyUnit'
      | 'qtyNormalized'
      | 'qtyOnHandInUnits'
      | 'purchaseAccountingMode'
    >,
    occurredAt: Date,
    resolvedPrice: ResolvedProductPrice | undefined,
  ): InventoryPurchaseEvent | null {
    if (adjustment.purchaseAccountingMode === PurchaseAccountingMode.EXCLUDED) {
      return null;
    }

    if (!resolvedPrice) {
      throw new Error(`Price was not resolved for product #${product.id}`);
    }
    const expenseAmount =
      adjustment.purchaseAccountingMode === PurchaseAccountingMode.FREE
        ? 0
        : resolveExpenseAmount({
            price: resolvedPrice.price,
            priceUnit: resolvedPrice.priceUnit,
            qtyNormalized: adjustment.qtyNormalized,
            qtyInProductUnits: adjustment.qtyOnHandInUnits,
          });
    const pricingStatus = this.resolvePurchasePricingStatus(
      adjustment.purchaseAccountingMode,
      expenseAmount,
    );

    return manager.getRepository(InventoryPurchaseEvent).create({
      inventoryId: inventory.id,
      inventoryNameSnapshot: inventory.name,
      productId: product.id,
      productNameSnapshot: product.name,
      qty: adjustment.qty,
      qtyUnit: adjustment.qtyUnit,
      qtyNormalized: adjustment.qtyNormalized,
      qtyInProductUnits: adjustment.qtyOnHandInUnits,
      priceSnapshot: resolvedPrice.price,
      priceUnitSnapshot: resolvedPrice.priceUnit,
      priceVersionId: resolvedPrice.activeVersion?.id ?? null,
      expenseAmount,
      pricingStatus,
      excludedFromStats: false,
      exclusionReason: null,
      occurredAt,
    });
  }

  /**
   * Selects an explicit accounting mode or derives the legacy-compatible default.
   */
  private resolveDefaultPurchaseAccountingMode(
    value: PurchaseAccountingMode | undefined,
    product: Product,
  ): PurchaseAccountingMode {
    if (
      value === PurchaseAccountingMode.PAID ||
      value === PurchaseAccountingMode.FREE ||
      value === PurchaseAccountingMode.EXCLUDED
    ) {
      return value;
    }

    return product.price == null
      ? PurchaseAccountingMode.FREE
      : PurchaseAccountingMode.PAID;
  }

  /**
   * Maps accounting mode and resolved expense data to the persisted pricing status.
   */
  private resolvePurchasePricingStatus(
    mode: PurchaseAccountingMode,
    expenseAmount: number | null,
  ): InventoryPurchasePricingStatus {
    if (mode === PurchaseAccountingMode.FREE) {
      return InventoryPurchasePricingStatus.FREE;
    }

    return expenseAmount == null
      ? InventoryPurchasePricingStatus.INCOMPLETE
      : InventoryPurchasePricingStatus.COMPLETE;
  }
}
