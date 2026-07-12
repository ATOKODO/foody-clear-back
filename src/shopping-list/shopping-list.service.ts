import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { ShoppingList } from './entities/shopping-list.entity';
import { ShoppingListItem } from './entities/shopping-list-item.entity';
import { ShoppingListTemplate } from './entities/shopping-list-template.entity';
import { ShoppingListTemplateItem } from './entities/shopping-list-template-item.entity';
import { Product } from 'src/product/entities/product.entity';
import { CreateShoppingListDto } from './dto/create-shopping-list.dto';
import { UpdateShoppingListDto } from './dto/update-shopping-list.dto';
import { CreateShoppingListItemDto } from './dto/create-shopping-list-item.dto';
import { UpdateShoppingListItemDto } from './dto/update-shopping-list-item.dto';
import { CheckAllShoppingListItemsDto } from './dto/check-all-shopping-list-items.dto';
import { ConvertShoppingListItemsDto } from './dto/convert-shopping-list-items.dto';
import { CreateShoppingListTemplateDto } from './dto/create-shopping-list-template.dto';
import { UpdateShoppingListTemplateDto } from './dto/update-shopping-list-template.dto';
import { CreateShoppingListFromTemplateDto } from './dto/create-shopping-list-from-template.dto';
import { InventoryService } from 'src/inventory/inventory.service';
import { PurchaseAccountingMode } from 'src/inventory/enums/purchase-accounting-mode.enum';

@Injectable()
export class ShoppingListService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly inventoryService: InventoryService,

    @InjectRepository(ShoppingList)
    private readonly shoppingListRepo: Repository<ShoppingList>,

    @InjectRepository(ShoppingListItem)
    private readonly shoppingListItemRepo: Repository<ShoppingListItem>,

    @InjectRepository(ShoppingListTemplate)
    private readonly shoppingListTemplateRepo: Repository<ShoppingListTemplate>,

    @InjectRepository(ShoppingListTemplateItem)
    private readonly shoppingListTemplateItemRepo: Repository<ShoppingListTemplateItem>,

    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,
  ) {}

  async create(dto: CreateShoppingListDto): Promise<ShoppingList> {
    return this.dataSource.transaction(async (manager) => {
      const shoppingList = manager.getRepository(ShoppingList).create({
        name: dto.name.trim(),
      });
      const saved = await manager
        .getRepository(ShoppingList)
        .save(shoppingList);

      if (dto.items?.length) {
        const products = await this.getProductsByIdsOrFail(
          dto.items.map((item) => item.productId),
        );
        const productById = new Map(
          products.map((product) => [product.id, product]),
        );
        const items = dto.items.map((item) =>
          manager.getRepository(ShoppingListItem).create({
            shoppingListId: saved.id,
            productId: item.productId,
            product: productById.get(item.productId),
            qty: item.qty,
            qtyUnit: item.qtyUnit ?? null,
            checked: false,
          }),
        );
        await manager.getRepository(ShoppingListItem).save(items);
      }

      return this.findOneInternal(saved.id, manager);
    });
  }

  findAll(): Promise<ShoppingList[]> {
    return this.shoppingListRepo.find({
      order: { updatedAt: 'DESC', id: 'DESC' },
    });
  }

  async findOne(id: number): Promise<ShoppingList> {
    return this.findOneInternal(id);
  }

  async update(id: number, dto: UpdateShoppingListDto): Promise<ShoppingList> {
    const shoppingList = await this.findOne(id);
    if (typeof dto.name === 'string') {
      shoppingList.name = dto.name.trim();
    }
    await this.shoppingListRepo.save(shoppingList);
    return this.findOne(id);
  }

  async remove(id: number): Promise<void> {
    const result = await this.shoppingListRepo.delete(id);
    if (!result.affected) {
      throw new NotFoundException('ShoppingList with id ' + id + ' not found');
    }
  }

  async createItem(
    id: number,
    dto: CreateShoppingListItemDto,
  ): Promise<ShoppingList> {
    await this.findOne(id);
    const product = await this.findProductOrFail(dto.productId);
    const item = this.shoppingListItemRepo.create({
      shoppingListId: id,
      productId: product.id,
      product,
      qty: dto.qty,
      qtyUnit: dto.qtyUnit ?? null,
      checked: false,
    });
    await this.shoppingListItemRepo.save(item);
    return this.findOne(id);
  }

  async updateItem(
    id: number,
    itemId: number,
    dto: UpdateShoppingListItemDto,
  ): Promise<ShoppingList> {
    await this.findOne(id);
    const item = await this.findItemOrFail(id, itemId);
    if (typeof dto.productId === 'number' && dto.productId !== item.productId) {
      const product = await this.findProductOrFail(dto.productId);
      item.productId = product.id;
      item.product = product;
    }
    if (typeof dto.qty === 'number') {
      item.qty = dto.qty;
    }
    if (Object.hasOwn(dto, 'qtyUnit')) {
      item.qtyUnit = dto.qtyUnit ?? null;
    }
    if (typeof dto.checked === 'boolean') {
      item.checked = dto.checked;
    }
    await this.shoppingListItemRepo.save(item);
    return this.findOne(id);
  }

  async removeItem(id: number, itemId: number): Promise<ShoppingList | null> {
    await this.findOne(id);
    const item = await this.findItemOrFail(id, itemId);
    await this.shoppingListItemRepo.remove(item);
    return this.findOneOrNull(id);
  }

  async checkAll(
    id: number,
    dto: CheckAllShoppingListItemsDto,
  ): Promise<ShoppingList> {
    await this.findOne(id);
    await this.shoppingListItemRepo.update(
      { shoppingListId: id },
      { checked: dto.checked },
    );
    return this.findOne(id);
  }

  async convertChecked(
    id: number,
    dto: ConvertShoppingListItemsDto,
  ): Promise<ShoppingList | null> {
    return this.dataSource.transaction(async (manager) => {
      const shoppingList = await manager
        .getRepository(ShoppingList)
        .findOne({ where: { id } });
      if (!shoppingList) {
        throw new NotFoundException(
          'ShoppingList with id ' + id + ' not found',
        );
      }

      const items = await manager.getRepository(ShoppingListItem).find({
        where: { shoppingListId: id, checked: true },
        relations: ['product'],
        order: { id: 'ASC' },
      });
      if (!items.length) {
        throw new BadRequestException(
          'No checked shopping-list items to convert',
        );
      }

      await this.inventoryService.addProducts(dto.inventoryId, {
        products: items.map((item) => ({
          productId: item.productId,
          qty: item.qty,
          qtyUnit: item.qtyUnit ?? undefined,
          purchaseAccountingMode: PurchaseAccountingMode.PAID,
        })),
      });

      await manager.getRepository(ShoppingListItem).delete({
        shoppingListId: id,
        id: items.map((item) => item.id) as any,
      });

      const remaining = await manager
        .getRepository(ShoppingListItem)
        .count({ where: { shoppingListId: id } });
      if (remaining === 0) {
        await manager.getRepository(ShoppingList).delete(id);
        return null;
      }

      return this.findOneInternal(id, manager);
    });
  }

  async findAllTemplates(): Promise<ShoppingListTemplate[]> {
    return this.shoppingListTemplateRepo.find({
      order: { updatedAt: 'DESC', id: 'DESC' },
    });
  }

  async findOneTemplate(id: number): Promise<ShoppingListTemplate> {
    const template = await this.shoppingListTemplateRepo.findOne({
      where: { id },
    });
    if (!template) {
      throw new NotFoundException(
        'ShoppingListTemplate with id ' + id + ' not found',
      );
    }
    return template;
  }

  async createTemplate(
    dto: CreateShoppingListTemplateDto,
  ): Promise<ShoppingListTemplate> {
    const template = this.shoppingListTemplateRepo.create({
      name: dto.name.trim(),
      items: [],
    });
    return this.shoppingListTemplateRepo.save(template);
  }

  async updateTemplate(
    id: number,
    dto: UpdateShoppingListTemplateDto,
  ): Promise<ShoppingListTemplate> {
    const template = await this.findOneTemplate(id);
    if (typeof dto.name === 'string') {
      template.name = dto.name.trim();
    }
    await this.shoppingListTemplateRepo.save(template);
    return this.findOneTemplate(id);
  }

  async removeTemplate(id: number): Promise<void> {
    const result = await this.shoppingListTemplateRepo.delete(id);
    if (!result.affected) {
      throw new NotFoundException(
        'ShoppingListTemplate with id ' + id + ' not found',
      );
    }
  }

  async saveTemplate(
    id: number,
    dto: CreateShoppingListTemplateDto,
  ): Promise<ShoppingListTemplate> {
    const shoppingList = await this.findOne(id);
    if (!shoppingList.items.length) {
      throw new BadRequestException(
        'Cannot save an empty shopping list as template',
      );
    }
    const template = this.shoppingListTemplateRepo.create({
      name: dto.name.trim(),
      items: shoppingList.items.map((item) =>
        this.shoppingListTemplateItemRepo.create({
          productId: item.productId,
          product: item.product,
          qty: item.qty,
          qtyUnit: item.qtyUnit,
        }),
      ),
    });
    return this.shoppingListTemplateRepo.save(template);
  }

  async createFromTemplate(
    id: number,
    dto: CreateShoppingListFromTemplateDto,
  ): Promise<ShoppingList> {
    return this.dataSource.transaction(async (manager) => {
      const template = await manager
        .getRepository(ShoppingListTemplate)
        .findOne({ where: { id } });
      if (!template) {
        throw new NotFoundException(
          'ShoppingListTemplate with id ' + id + ' not found',
        );
      }

      const shoppingList = manager.getRepository(ShoppingList).create({
        name: dto.name?.trim() || template.name,
      });
      const saved = await manager
        .getRepository(ShoppingList)
        .save(shoppingList);
      if (template.items.length) {
        const items = template.items.map((item) =>
          manager.getRepository(ShoppingListItem).create({
            shoppingListId: saved.id,
            productId: item.productId,
            product: item.product,
            qty: item.qty,
            qtyUnit: item.qtyUnit,
            checked: false,
          }),
        );
        await manager.getRepository(ShoppingListItem).save(items);
      }
      return this.findOneInternal(saved.id, manager);
    });
  }

  private async findOneInternal(
    id: number,
    manager?: DataSource['manager'],
  ): Promise<ShoppingList> {
    const repo = manager
      ? manager.getRepository(ShoppingList)
      : this.shoppingListRepo;
    const shoppingList = await repo.findOne({ where: { id } });
    if (!shoppingList) {
      throw new NotFoundException('ShoppingList with id ' + id + ' not found');
    }
    return shoppingList;
  }

  private async findOneOrNull(id: number): Promise<ShoppingList | null> {
    return this.shoppingListRepo.findOne({ where: { id } });
  }

  private async findItemOrFail(
    id: number,
    itemId: number,
  ): Promise<ShoppingListItem> {
    const item = await this.shoppingListItemRepo.findOne({
      where: { id: itemId, shoppingListId: id },
    });
    if (!item) {
      throw new NotFoundException(
        'ShoppingListItem with id ' +
          itemId +
          ' not found for shopping list ' +
          id,
      );
    }
    return item;
  }

  private async findProductOrFail(productId: number): Promise<Product> {
    const product = await this.productRepo.findOne({
      where: { id: productId },
    });
    if (!product) {
      throw new NotFoundException(
        'Product with id ' + productId + ' not found',
      );
    }
    return product;
  }

  private async getProductsByIdsOrFail(
    productIds: number[],
  ): Promise<Product[]> {
    const ids = Array.from(new Set(productIds));
    if (!ids.length) {
      return [];
    }
    const products = await this.productRepo.findBy({ id: In(ids) });
    if (products.length !== ids.length) {
      const found = new Set(products.map((item) => item.id));
      const missing = ids.filter((item) => !found.has(item));
      throw new NotFoundException(
        'Product(s) with id(s) ' + missing.join(', ') + ' not found',
      );
    }
    return products;
  }
}
