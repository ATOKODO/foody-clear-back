import { Injectable, NotFoundException } from '@nestjs/common';
import { CreateInventoryDto } from './dto/create-inventory.dto';
import { UpdateInventoryDto } from './dto/update-inventory.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Inventory } from './entities/inventory.entity';
import { Product } from 'src/product/entities/product.entity';
import { UpdateInventoryProductsDto } from './dto/update-inventory-products.dto';

@Injectable()
export class InventoryService {
  constructor(
    @InjectRepository(Inventory)
    private readonly inventoryRepo: Repository<Inventory>,

    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,
  ) {}

  async create(createInventoryDto: CreateInventoryDto): Promise<Inventory> {
    const { name, productIds } = createInventoryDto;
    const products = productIds?.length
      ? await this.getProductsByIdsOrFail(productIds)
      : [];

    const inventory = this.inventoryRepo.create({
      name,
      products,
    });

    return this.inventoryRepo.save(inventory);
  }

  findAll(): Promise<Inventory[]> {
    return this.inventoryRepo.find({
      select: {
        id: true,
        name: true,
      },
    });
  }

  async findOne(id: number): Promise<Inventory> {
    const inventory = await this.inventoryRepo.findOne({ where: { id } });
    if (!inventory) {
      throw new NotFoundException(`Inventory with id ${id} not found`);
    }
    return inventory;
  }

  async findProducts(id: number): Promise<Product[]> {
    const inventory = await this.inventoryRepo.findOne({
      where: { id },
      relations: ['products'],
    });

    if (!inventory) {
      throw new NotFoundException(`Inventory with id ${id} not found`);
    }

    return inventory.products ?? [];
  }

  async update(id: number, updateInventoryDto: UpdateInventoryDto): Promise<Inventory> {
    const inventory = await this.findOne(id);
    Object.assign(inventory, updateInventoryDto);
    return this.inventoryRepo.save(inventory);
  }

  async addProducts(
    id: number,
    updateInventoryProductsDto: UpdateInventoryProductsDto,
  ): Promise<Inventory> {
    const inventory = await this.findOneWithProductsOrFail(id);
    const productsToAdd = await this.getProductsByIdsOrFail(
      updateInventoryProductsDto.productIds,
    );

    const merged = new Map<number, Product>();
    (inventory.products ?? []).forEach((product) => merged.set(product.id, product));
    productsToAdd.forEach((product) => merged.set(product.id, product));
    inventory.products = Array.from(merged.values());

    return this.inventoryRepo.save(inventory);
  }

  async removeProducts(
    id: number,
    updateInventoryProductsDto: UpdateInventoryProductsDto,
  ): Promise<Inventory> {
    const inventory = await this.findOneWithProductsOrFail(id);
    const idsToRemove = new Set(updateInventoryProductsDto.productIds);
    inventory.products = (inventory.products ?? []).filter(
      (product) => !idsToRemove.has(product.id),
    );
    return this.inventoryRepo.save(inventory);
  }

  async remove(id: number): Promise<void> {
    const result = await this.inventoryRepo.delete(id);
    if (result.affected === 0) {
      throw new NotFoundException(`Inventory with id ${id} not found`);
    }
  }

  private async findOneWithProductsOrFail(id: number): Promise<Inventory> {
    const inventory = await this.inventoryRepo.findOne({
      where: { id },
      relations: ['products'],
    });

    if (!inventory) {
      throw new NotFoundException(`Inventory with id ${id} not found`);
    }

    return inventory;
  }

  private async getProductsByIdsOrFail(productIds: number[]): Promise<Product[]> {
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
