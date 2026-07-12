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
import { ProductPricingService } from 'src/product/product-pricing.service';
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
  constructor(
    private readonly dataSource: DataSource,

    @InjectRepository(Inventory)
    private readonly inventoryRepo: Repository<Inventory>,

    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,

    @InjectRepository(InventoryProduct)
    private readonly inventoryProductRepo: Repository<InventoryProduct>,

    private readonly productPricingService: ProductPricingService,
  ) {}

  async create(createInventoryDto: CreateInventoryDto): Promise<Inventory> {
    return this.dataSource.transaction(async (manager) => {
      const inventory = manager.getRepository(Inventory).create({
        name: createInventoryDto.name,
      });
      const savedInventory = await manager
        .getRepository(Inventory)
        .save(inventory);

      const requested = this.buildRequestedStock(createInventoryDto);
      if (requested.length) {
        await this.addStock(manager, savedInventory, requested, new Date());
      }

      return this.findOneInternal(savedInventory.id, manager);
    });
  }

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

  async findOne(id: number): Promise<Inventory> {
    return this.findOneInternal(id);
  }

  async findProducts(id: number): Promise<InventoryProduct[]> {
    await this.findOneOrFail(id);
    return this.inventoryProductRepo.find({
      where: { inventoryId: id },
      relations: ['product'],
      order: {
        id: 'ASC',
      },
    });
  }

  async update(
    id: number,
    updateInventoryDto: UpdateInventoryDto,
  ): Promise<Inventory> {
    return this.dataSource.transaction(async (manager) => {
      const inventory = await this.findOneOrFail(id, manager);
      Object.assign(inventory, updateInventoryDto);
      await manager.getRepository(Inventory).save(inventory);
      return this.findOneInternal(id, manager);
    });
  }

  async addProducts(
    id: number,
    updateInventoryProductsDto: UpdateInventoryProductsDto,
  ): Promise<Inventory> {
    return this.dataSource.transaction(async (manager) => {
      const inventory = await this.findOneOrFail(id, manager);
      const requested = this.buildRequestedStock(
        updateInventoryProductsDto,
        true,
      );
      await this.addStock(manager, inventory, requested, new Date());
      return this.findOneInternal(id, manager);
    });
  }

  async removeProducts(
    id: number,
    updateInventoryProductsDto: UpdateInventoryProductsDto,
  ): Promise<Inventory> {
    return this.dataSource.transaction(async (manager) => {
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
    });
  }

  async reconcileProducts(
    id: number,
    reconcileInventoryProductsDto: ReconcileInventoryProductsDto,
  ): Promise<Inventory> {
    return this.dataSource.transaction(async (manager) => {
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
      const desiredByProductId = new Map(
        adjustments.map((item) => [item.productId, item]),
      );
      const currentRows = await manager.getRepository(InventoryProduct).find({
        where: { inventoryId: id },
        relations: ['product'],
        order: { productId: 'ASC' },
      });
      const currentByProductId = new Map(
        currentRows.map((row) => [row.productId, row]),
      );
      const allProductIds = Array.from(
        new Set([...desiredByProductId.keys(), ...currentByProductId.keys()]),
      ).sort((left, right) => left - right);

      const toSave: InventoryProduct[] = [];
      const toDeleteIds: number[] = [];

      for (const productId of allProductIds) {
        const current = currentByProductId.get(productId) ?? null;
        const desired = desiredByProductId.get(productId) ?? null;
        await this.reconcileProduct({
          manager,
          inventory,
          inventoryId: id,
          productId,
          current,
          desired,
          toSave,
          toDeleteIds,
          occurredAt,
        });
      }

      if (toSave.length) {
        await manager.getRepository(InventoryProduct).save(toSave);
      }

      if (toDeleteIds.length) {
        await manager.getRepository(InventoryProduct).delete({
          inventoryId: id,
          productId: In(toDeleteIds),
        });
      }

      return this.findOneInternal(id, manager);
    });
  }

  private async reconcileProduct({
    manager,
    inventory,
    inventoryId,
    productId,
    current,
    desired,
    toSave,
    toDeleteIds,
    occurredAt,
  }: ReconcileProductContext): Promise<void> {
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
    await this.recordPositiveReconciliationPurchase(
      manager,
      inventory,
      desired,
      deltaNormalized,
      deltaUnits,
      occurredAt,
    );
  }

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

  private async recordPositiveReconciliationPurchase(
    manager: EntityManager,
    inventory: Inventory,
    desired: ResolvedStockAdjustment | null,
    deltaNormalized: number,
    deltaUnits: number,
    occurredAt: Date,
  ): Promise<void> {
    if (desired == null || deltaNormalized <= 0) {
      return;
    }

    await this.recordPurchaseEvent(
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
    );
  }

  async remove(id: number): Promise<void> {
    const result = await this.inventoryRepo.delete(id);
    if (result.affected === 0) {
      throw new NotFoundException(`Inventory with id ${id} not found`);
    }
  }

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
      (dto.productIds ?? []).forEach((productId) => {
        requested.push({
          productId,
          qty: 1,
        });
      });
    }

    (dto.products ?? []).forEach((item) => {
      requested.push({
        productId: item.productId,
        qty: item.qty,
        qtyUnit: item.qtyUnit,
        purchaseAccountingMode: item.purchaseAccountingMode,
      });
    });

    if (requirePayload && requested.length === 0) {
      throw new BadRequestException('Provide productIds or products');
    }

    return requested;
  }

  private extractExplicitProductIds(dto: UpdateInventoryProductsDto): number[] {
    return Array.from(new Set(dto.productIds ?? []));
  }

  private assertNoConflictingRemovalPayload(
    dto: UpdateInventoryProductsDto,
  ): void {
    const explicitIds = new Set(dto.productIds ?? []);
    const conflictingIds = Array.from(
      new Set(
        (dto.products ?? [])
          .map((item) => item.productId)
          .filter((productId) => explicitIds.has(productId)),
      ),
    );

    if (conflictingIds.length) {
      throw new BadRequestException(
        `Product(s) with id(s) ${conflictingIds.join(', ')} cannot be removed both by productIds and products`,
      );
    }
  }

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
    const existingRows = await manager.getRepository(InventoryProduct).findBy({
      inventoryId: inventory.id,
      productId: In(adjustments.map((item) => item.productId)),
    });
    const existingByProductId = new Map(
      existingRows.map((row) => [row.productId, row]),
    );

    const toSave: InventoryProduct[] = [];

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
          manager.getRepository(InventoryProduct).create({
            inventoryId: inventory.id,
            productId: adjustment.productId,
            qtyOnHandInUnits: adjustment.qtyOnHandInUnits,
            qtyOnHandNormalized: adjustment.qtyNormalized,
          }),
        );
      }

      await this.recordPurchaseEvent(
        manager,
        inventory,
        adjustment.product,
        adjustment,
        occurredAt,
      );
    }

    await manager.getRepository(InventoryProduct).save(toSave);
  }

  private async removeStock(
    manager: EntityManager,
    inventoryId: number,
    requested: RequestedStockItem[],
  ): Promise<number[]> {
    if (!requested.length) {
      return [];
    }

    const adjustments = await this.resolveStockAdjustments(manager, requested);
    const existingRows = await manager.getRepository(InventoryProduct).findBy({
      inventoryId,
      productId: In(adjustments.map((item) => item.productId)),
    });
    const existingByProductId = new Map(
      existingRows.map((row) => [row.productId, row]),
    );

    const toSave: InventoryProduct[] = [];
    const idsToDelete: number[] = [];

    adjustments.forEach((adjustment) => {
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
        return;
      }

      toSave.push(existing);
    });

    if (toSave.length) {
      await manager.getRepository(InventoryProduct).save(toSave);
    }

    return idsToDelete;
  }

  private async resolveStockAdjustments(
    manager: EntityManager,
    requested: RequestedStockItem[],
  ): Promise<ResolvedStockAdjustment[]> {
    if (!requested.length) {
      return [];
    }

    const products = await this.getProductsByIdsOrFail(
      manager,
      requested.map((item) => item.productId),
    );
    const productById = new Map(
      products.map((product) => [product.id, product]),
    );
    const aggregated = new Map<number, ResolvedStockAdjustment>();

    requested.forEach((item) => {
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
        return;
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
    });

    return Array.from(aggregated.values());
  }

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
      const foundIds = new Set(products.map((product) => product.id));
      const missingIds = uniqueIds.filter((value) => !foundIds.has(value));
      throw new NotFoundException(
        `Product(s) with id(s) ${missingIds.join(', ')} not found`,
      );
    }

    return products;
  }

  private async recordPurchaseEvent(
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
  ): Promise<void> {
    if (adjustment.purchaseAccountingMode === PurchaseAccountingMode.EXCLUDED) {
      return;
    }

    const resolvedPrice = await this.productPricingService.resolvePriceAt(
      product,
      occurredAt,
      manager,
    );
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

    const purchaseEvent = manager.getRepository(InventoryPurchaseEvent).create({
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

    await manager.getRepository(InventoryPurchaseEvent).save(purchaseEvent);
  }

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
