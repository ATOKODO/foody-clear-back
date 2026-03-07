import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CreateInventoryDto } from './dto/create-inventory.dto';
import { UpdateInventoryDto } from './dto/update-inventory.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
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

type RequestedStockItem = {
  productId: number;
  qty: number;
  qtyUnit?: ProductQuantityInputUnit;
};

type ResolvedStockAdjustment = {
  productId: number;
  qtyNormalized: number;
  qtyOnHandInUnits: number;
};

@Injectable()
export class InventoryService {
  constructor(
    @InjectRepository(Inventory)
    private readonly inventoryRepo: Repository<Inventory>,

    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,

    @InjectRepository(InventoryProduct)
    private readonly inventoryProductRepo: Repository<InventoryProduct>,
  ) {}

  async create(createInventoryDto: CreateInventoryDto): Promise<Inventory> {
    const inventory = this.inventoryRepo.create({
      name: createInventoryDto.name,
    });
    const savedInventory = await this.inventoryRepo.save(inventory);

    const requested = this.buildRequestedStock(createInventoryDto);
    if (requested.length) {
      await this.addStock(savedInventory.id, requested);
    }

    return this.findOne(savedInventory.id);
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
    const inventory = await this.inventoryRepo.findOne({
      where: { id },
      relations: ['inventoryProducts', 'inventoryProducts.product'],
    });
    if (!inventory) {
      throw new NotFoundException(`Inventory with id ${id} not found`);
    }
    inventory.productCount = inventory.inventoryProducts.length;
    return inventory;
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
    const inventory = await this.findOneOrFail(id);
    Object.assign(inventory, updateInventoryDto);
    await this.inventoryRepo.save(inventory);
    return this.findOne(id);
  }

  async addProducts(
    id: number,
    updateInventoryProductsDto: UpdateInventoryProductsDto,
  ): Promise<Inventory> {
    await this.findOneOrFail(id);
    const requested = this.buildRequestedStock(
      updateInventoryProductsDto,
      true,
    );
    await this.addStock(id, requested);
    return this.findOne(id);
  }

  async removeProducts(
    id: number,
    updateInventoryProductsDto: UpdateInventoryProductsDto,
  ): Promise<Inventory> {
    await this.findOneOrFail(id);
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
      throw new BadRequestException('Provide productIds or products to remove');
    }

    const deletedProductIds = await this.removeStock(id, requestedAdjustments);
    const idsToRemove = Array.from(
      new Set([...idsToDelete, ...deletedProductIds]),
    );
    if (idsToRemove.length) {
      await this.inventoryProductRepo.delete({
        inventoryId: id,
        productId: In(idsToRemove),
      });
    }

    return this.findOne(id);
  }

  async remove(id: number): Promise<void> {
    const result = await this.inventoryRepo.delete(id);
    if (result.affected === 0) {
      throw new NotFoundException(`Inventory with id ${id} not found`);
    }
  }

  private async findOneOrFail(id: number): Promise<Inventory> {
    const inventory = await this.inventoryRepo.findOne({
      where: { id },
    });

    if (!inventory) {
      throw new NotFoundException(`Inventory with id ${id} not found`);
    }

    return inventory;
  }

  private buildRequestedStock(
    dto: CreateInventoryDto | UpdateInventoryProductsDto,
    requirePayload = false,
    includeProductIds = true,
  ): RequestedStockItem[] {
    const requested: RequestedStockItem[] = [];

    if (includeProductIds) {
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
    inventoryId: number,
    requested: RequestedStockItem[],
  ): Promise<void> {
    if (!requested.length) {
      return;
    }

    const adjustments = await this.resolveStockAdjustments(requested);
    const existingRows = await this.inventoryProductRepo.findBy({
      inventoryId,
      productId: In(adjustments.map((item) => item.productId)),
    });
    const existingByProductId = new Map(
      existingRows.map((row) => [row.productId, row]),
    );

    const toSave: InventoryProduct[] = [];

    adjustments.forEach((adjustment) => {
      const existing = existingByProductId.get(adjustment.productId);
      if (existing) {
        existing.qtyOnHandInUnits = clampNearZero(
          existing.qtyOnHandInUnits + adjustment.qtyOnHandInUnits,
        );
        existing.qtyOnHandNormalized = clampNearZero(
          existing.qtyOnHandNormalized + adjustment.qtyNormalized,
        );
        toSave.push(existing);
        return;
      }

      const created = this.inventoryProductRepo.create({
        inventoryId,
        productId: adjustment.productId,
        qtyOnHandInUnits: adjustment.qtyOnHandInUnits,
        qtyOnHandNormalized: adjustment.qtyNormalized,
      });
      toSave.push(created);
    });

    await this.inventoryProductRepo.save(toSave);
  }

  private async removeStock(
    inventoryId: number,
    requested: RequestedStockItem[],
  ): Promise<number[]> {
    if (!requested.length) {
      return [];
    }

    const adjustments = await this.resolveStockAdjustments(requested);
    const existingRows = await this.inventoryProductRepo.findBy({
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
      await this.inventoryProductRepo.save(toSave);
    }

    return idsToDelete;
  }

  private async resolveStockAdjustments(
    requested: RequestedStockItem[],
  ): Promise<ResolvedStockAdjustment[]> {
    const products = await this.getProductsByIdsOrFail(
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

      const qtyNormalized = computeQtyNormalized(
        product,
        item.qty,
        item.qtyUnit ?? ProductQuantityInputUnit.UNIT,
      );
      const qtyOnHandInUnits = toProductUnits(product, qtyNormalized);
      const current = aggregated.get(item.productId);

      if (current) {
        current.qtyNormalized = clampNearZero(
          current.qtyNormalized + qtyNormalized,
        );
        current.qtyOnHandInUnits = clampNearZero(
          current.qtyOnHandInUnits + qtyOnHandInUnits,
        );
        return;
      }

      aggregated.set(item.productId, {
        productId: item.productId,
        qtyNormalized,
        qtyOnHandInUnits,
      });
    });

    return Array.from(aggregated.values());
  }

  private async getProductsByIdsOrFail(
    productIds: number[],
  ): Promise<Product[]> {
    const uniqueIds = Array.from(new Set(productIds));
    const products = await this.productRepo.findBy({ id: In(uniqueIds) });

    if (products.length !== uniqueIds.length) {
      const foundIds = new Set(products.map((product) => product.id));
      const missingIds = uniqueIds.filter((id) => !foundIds.has(id));
      throw new NotFoundException(
        `Product(s) with id(s) ${missingIds.join(', ')} not found`,
      );
    }

    return products;
  }
}
