import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CreateInventoryDto } from './dto/create-inventory.dto';
import { UpdateInventoryDto } from './dto/update-inventory.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Inventory } from './entities/inventory.entity';
import { Product } from 'src/product/entities/product.entity';
import { UpdateInventoryProductsDto } from './dto/update-inventory-products.dto';
import { InventoryProduct } from './entities/inventory-product.entity';

type RequestedStockItem = {
  productId: number;
  qty: number;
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
      .loadRelationCountAndMap('inventory.productCount', 'inventory.inventoryProducts')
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

  async update(id: number, updateInventoryDto: UpdateInventoryDto): Promise<Inventory> {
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
    const requested = this.buildRequestedStock(updateInventoryProductsDto, true);
    await this.addStock(id, requested);
    return this.findOne(id);
  }

  async removeProducts(
    id: number,
    updateInventoryProductsDto: UpdateInventoryProductsDto,
  ): Promise<Inventory> {
    await this.findOneOrFail(id);
    const idsToRemove = this.extractRequestedProductIds(updateInventoryProductsDto);
    if (!idsToRemove.length) {
      throw new BadRequestException('Provide productIds or products to remove');
    }

    await this.inventoryProductRepo.delete({
      inventoryId: id,
      productId: In(idsToRemove),
    });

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
  ): RequestedStockItem[] {
    const merged = new Map<number, number>();

    (dto.productIds ?? []).forEach((productId) => {
      merged.set(productId, (merged.get(productId) ?? 0) + 1);
    });

    (dto.products ?? []).forEach((item) => {
      merged.set(item.productId, (merged.get(item.productId) ?? 0) + item.qty);
    });

    if (requirePayload && merged.size === 0) {
      throw new BadRequestException('Provide productIds or products');
    }

    return Array.from(merged.entries()).map(([productId, qty]) => ({ productId, qty }));
  }

  private extractRequestedProductIds(dto: UpdateInventoryProductsDto): number[] {
    const ids = new Set<number>();
    (dto.productIds ?? []).forEach((id) => ids.add(id));
    (dto.products ?? []).forEach((item) => ids.add(item.productId));
    return Array.from(ids);
  }

  private async addStock(inventoryId: number, requested: RequestedStockItem[]): Promise<void> {
    if (!requested.length) {
      return;
    }

    const products = await this.getProductsByIdsOrFail(requested.map((item) => item.productId));
    const productById = new Map(products.map((product) => [product.id, product]));

    const existingRows = await this.inventoryProductRepo.findBy({
      inventoryId,
      productId: In(requested.map((item) => item.productId)),
    });
    const existingByProductId = new Map(existingRows.map((row) => [row.productId, row]));

    const toSave: InventoryProduct[] = [];

    requested.forEach((item) => {
      const product = productById.get(item.productId);
      if (!product) {
        throw new NotFoundException(`Product with id ${item.productId} not found`);
      }

      if (product.quantityNormalized == null || product.quantityNormalized <= 0) {
        throw new BadRequestException(
          `Product #${product.id} has no valid quantityNormalized and cannot be stocked`,
        );
      }

      const normalizedDelta = item.qty * product.quantityNormalized;
      const existing = existingByProductId.get(item.productId);
      if (existing) {
        existing.qtyOnHandInUnits += item.qty;
        existing.qtyOnHandNormalized += normalizedDelta;
        toSave.push(existing);
        return;
      }

      const created = this.inventoryProductRepo.create({
        inventoryId,
        productId: item.productId,
        qtyOnHandInUnits: item.qty,
        qtyOnHandNormalized: normalizedDelta,
      });
      toSave.push(created);
    });

    await this.inventoryProductRepo.save(toSave);
  }

  private async getProductsByIdsOrFail(productIds: number[]): Promise<Product[]> {
    const uniqueIds = Array.from(new Set(productIds));
    const products = await this.productRepo.findBy({ id: In(uniqueIds) });

    if (products.length !== uniqueIds.length) {
      const foundIds = new Set(products.map((product) => product.id));
      const missingIds = uniqueIds.filter((id) => !foundIds.has(id));
      throw new NotFoundException(`Product(s) with id(s) ${missingIds.join(', ')} not found`);
    }

    return products;
  }
}
