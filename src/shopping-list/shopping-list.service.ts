import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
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
  /**
   * Creates the service with its transaction boundary and persistence dependencies.
   */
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

  /**
   * Creates a shopping list and its optional initial items atomically.
   */
  async create(dto: CreateShoppingListDto): Promise<ShoppingList> {
    return this.dataSource.transaction(
      /** Persists the list and every initial item in the same transaction. */
      async (manager) => {
        const listRepo = manager.getRepository(ShoppingList);
        const itemRepo = manager.getRepository(ShoppingListItem);
        const shoppingList = listRepo.create({
          name: dto.name.trim(),
        });
        const saved = await listRepo.save(shoppingList);

        if (dto.items?.length) {
          const products = await this.getProductsByIdsOrFail(
            dto.items.map(
              /** Extracts product identifiers for the batch validation query. */
              (item) => item.productId,
            ),
          );
          const productById = new Map(
            products.map(
              /** Indexes products for constant-time item creation. */
              (product) => [product.id, product],
            ),
          );
          const items = dto.items.map(
            /** Builds one unchecked persisted item from its validated DTO line. */
            (item) =>
              itemRepo.create({
                shoppingListId: saved.id,
                productId: item.productId,
                product: productById.get(item.productId),
                qty: item.qty,
                qtyUnit: item.qtyUnit ?? null,
                checked: false,
              }),
          );
          await itemRepo.save(items);
        }

        return this.findOneInternal(saved.id, manager);
      },
    );
  }

  /**
   * Returns all shopping lists from most recently updated to oldest.
   */
  findAll(): Promise<ShoppingList[]> {
    return this.shoppingListRepo.find({
      order: { updatedAt: 'DESC', id: 'DESC' },
    });
  }

  /**
   * Returns one fully hydrated shopping list or fails when it does not exist.
   */
  async findOne(id: number): Promise<ShoppingList> {
    return this.findOneInternal(id);
  }

  /**
   * Updates a shopping list name and returns its refreshed representation.
   */
  async update(id: number, dto: UpdateShoppingListDto): Promise<ShoppingList> {
    const shoppingList = await this.findOne(id);
    if (typeof dto.name === 'string') {
      shoppingList.name = dto.name.trim();
    }
    await this.shoppingListRepo.save(shoppingList);
    return this.findOne(id);
  }

  /**
   * Deletes a shopping list and reports a missing identifier consistently.
   */
  async remove(id: number): Promise<void> {
    const result = await this.shoppingListRepo.delete(id);
    if (!result.affected) {
      throw new NotFoundException('ShoppingList with id ' + id + ' not found');
    }
  }

  /**
   * Appends a product line to an existing shopping list.
   */
  async createItem(
    id: number,
    dto: CreateShoppingListItemDto,
  ): Promise<ShoppingList> {
    await this.assertShoppingListExists(id);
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

  /**
   * Applies a partial update to one item while preserving the list response shape.
   */
  async updateItem(
    id: number,
    itemId: number,
    dto: UpdateShoppingListItemDto,
  ): Promise<ShoppingList> {
    const item = await this.findItemOrFail(id, itemId);
    if (typeof dto.productId === 'number' && dto.productId !== item.productId) {
      const product = await this.findProductOrFail(dto.productId);
      item.productId = product.id;
      item.product = product;
    }
    if (typeof dto.qty === 'number') {
      item.qty = dto.qty;
    }
    if (dto.qtyUnit !== undefined) {
      item.qtyUnit = dto.qtyUnit;
    }
    if (typeof dto.checked === 'boolean') {
      item.checked = dto.checked;
    }
    await this.shoppingListItemRepo.save(item);
    return this.findOne(id);
  }

  /**
   * Removes one item and returns the list when it still exists.
   */
  async removeItem(id: number, itemId: number): Promise<ShoppingList | null> {
    const item = await this.findItemOrFail(id, itemId);
    await this.shoppingListItemRepo.remove(item);
    return this.findOneOrNull(id);
  }

  /**
   * Sets the checked state of every item in a shopping list in one query.
   */
  async checkAll(
    id: number,
    dto: CheckAllShoppingListItemsDto,
  ): Promise<ShoppingList> {
    await this.assertShoppingListExists(id);
    await this.shoppingListItemRepo.update(
      { shoppingListId: id },
      { checked: dto.checked },
    );
    return this.findOne(id);
  }

  /**
   * Transfers checked items into an inventory and removes the converted lines.
   */
  async convertChecked(
    id: number,
    dto: ConvertShoppingListItemsDto,
  ): Promise<ShoppingList | null> {
    return this.dataSource.transaction(
      /** Removes only the lines successfully transferred to inventory. */
      async (manager) => {
        const listRepo = manager.getRepository(ShoppingList);
        const itemRepo = manager.getRepository(ShoppingListItem);
        const shoppingList = await listRepo.findOne({
          where: { id },
          select: { id: true },
          loadEagerRelations: false,
          lock: { mode: 'pessimistic_write' },
        });
        if (!shoppingList) {
          throw new NotFoundException(
            'ShoppingList with id ' + id + ' not found',
          );
        }

        const items = await itemRepo.find({
          where: { shoppingListId: id, checked: true },
          select: {
            id: true,
            productId: true,
            qty: true,
            qtyUnit: true,
          },
          loadEagerRelations: false,
          order: { id: 'ASC' },
        });
        if (!items.length) {
          throw new BadRequestException(
            'No checked shopping-list items to convert',
          );
        }

        await this.inventoryService.addProducts(
          dto.inventoryId,
          {
            products: items.map(
              /** Converts one checked line to an inventory addition payload. */
              (item) => ({
                productId: item.productId,
                qty: item.qty,
                qtyUnit: item.qtyUnit ?? undefined,
                purchaseAccountingMode: PurchaseAccountingMode.PAID,
              }),
            ),
          },
          manager,
        );

        await itemRepo.delete({
          shoppingListId: id,
          id: In(
            items.map(
              /** Selects only successfully converted item identifiers. */
              (item) => item.id,
            ),
          ),
        });

        const remaining = await itemRepo.count({
          where: { shoppingListId: id },
        });
        if (remaining === 0) {
          await listRepo.delete(id);
          return null;
        }

        return this.findOneInternal(id, manager);
      },
    );
  }

  /**
   * Returns all reusable templates from most recently updated to oldest.
   */
  async findAllTemplates(): Promise<ShoppingListTemplate[]> {
    return this.shoppingListTemplateRepo.find({
      order: { updatedAt: 'DESC', id: 'DESC' },
    });
  }

  /**
   * Returns one template or fails when the identifier is unknown.
   */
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

  /**
   * Creates an empty reusable shopping-list template.
   */
  async createTemplate(
    dto: CreateShoppingListTemplateDto,
  ): Promise<ShoppingListTemplate> {
    const template = this.shoppingListTemplateRepo.create({
      name: dto.name.trim(),
      items: [],
    });
    return this.shoppingListTemplateRepo.save(template);
  }

  /**
   * Updates a template name and returns its refreshed representation.
   */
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

  /**
   * Deletes a template or reports that it does not exist.
   */
  async removeTemplate(id: number): Promise<void> {
    const result = await this.shoppingListTemplateRepo.delete(id);
    if (!result.affected) {
      throw new NotFoundException(
        'ShoppingListTemplate with id ' + id + ' not found',
      );
    }
  }

  /**
   * Copies every item from an existing list into a reusable template.
   */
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
      items: shoppingList.items.map(
        /** Copies one shopping-list line into a detached template item. */
        (item) =>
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

  /**
   * Creates a shopping list and item copies from a saved template atomically.
   */
  async createFromTemplate(
    id: number,
    dto: CreateShoppingListFromTemplateDto,
  ): Promise<ShoppingList> {
    return this.dataSource.transaction(
      /** Copies the template and all lines within one transaction. */
      async (manager) => {
        const templateRepo = manager.getRepository(ShoppingListTemplate);
        const listRepo = manager.getRepository(ShoppingList);
        const itemRepo = manager.getRepository(ShoppingListItem);
        const template = await templateRepo.findOne({ where: { id } });
        if (!template) {
          throw new NotFoundException(
            'ShoppingListTemplate with id ' + id + ' not found',
          );
        }

        const shoppingList = listRepo.create({
          name: dto.name?.trim() || template.name,
        });
        const saved = await listRepo.save(shoppingList);
        if (template.items.length) {
          const items = template.items.map(
            /** Copies one template line into a new unchecked list item. */
            (item) =>
              itemRepo.create({
                shoppingListId: saved.id,
                productId: item.productId,
                product: item.product,
                qty: item.qty,
                qtyUnit: item.qtyUnit,
                checked: false,
              }),
          );
          await itemRepo.save(items);
        }
        return this.findOneInternal(saved.id, manager);
      },
    );
  }

  /**
   * Fetches a complete list through either the default or transactional repository.
   */
  private async findOneInternal(
    id: number,
    manager?: EntityManager,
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

  /**
   * Fetches a list without throwing when it disappeared after an item mutation.
   */
  private async findOneOrNull(id: number): Promise<ShoppingList | null> {
    return this.shoppingListRepo.findOne({ where: { id } });
  }

  /**
   * Resolves an item scoped to its parent list and preserves not-found semantics.
   */
  private async findItemOrFail(
    id: number,
    itemId: number,
  ): Promise<ShoppingListItem> {
    const item = await this.shoppingListItemRepo.findOne({
      where: { id: itemId, shoppingListId: id },
      select: {
        id: true,
        shoppingListId: true,
        productId: true,
        qty: true,
        qtyUnit: true,
        checked: true,
      },
      loadEagerRelations: false,
    });
    if (!item) {
      await this.assertShoppingListExists(id);
      throw new NotFoundException(
        'ShoppingListItem with id ' +
          itemId +
          ' not found for shopping list ' +
          id,
      );
    }
    return item;
  }

  /**
   * Verifies list existence without eagerly loading all of its product lines.
   */
  private async assertShoppingListExists(id: number): Promise<void> {
    const shoppingList = await this.shoppingListRepo.findOne({
      where: { id },
      select: { id: true },
      loadEagerRelations: false,
    });
    if (!shoppingList) {
      throw new NotFoundException('ShoppingList with id ' + id + ' not found');
    }
  }

  /**
   * Resolves a product or reports an API-compatible not-found error.
   */
  private async findProductOrFail(productId: number): Promise<Product> {
    const product = await this.productRepo.findOne({
      where: { id: productId },
      select: { id: true },
      loadEagerRelations: false,
    });
    if (!product) {
      throw new NotFoundException(
        'Product with id ' + productId + ' not found',
      );
    }
    return product;
  }

  /**
   * Loads unique products in one query and reports every missing identifier.
   */
  private async getProductsByIdsOrFail(
    productIds: number[],
  ): Promise<Product[]> {
    const ids = Array.from(new Set(productIds));
    if (!ids.length) {
      return [];
    }
    const products = await this.productRepo.findBy({ id: In(ids) });
    if (products.length !== ids.length) {
      const found = new Set(
        products.map(
          /** Indexes each loaded product identifier for validation. */
          (item) => item.id,
        ),
      );
      const missing = ids.filter(
        /** Retains requested product identifiers absent from the query result. */
        (item) => !found.has(item),
      );
      throw new NotFoundException(
        'Product(s) with id(s) ' + missing.join(', ') + ' not found',
      );
    }
    return products;
  }
}
