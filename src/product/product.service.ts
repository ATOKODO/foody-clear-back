import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { Category } from 'src/category/entities/category.entity';
import { GenericProduct } from 'src/generic-product/entities/generic-product.entity';
import { NutritionValue } from 'src/nutrition-value/entities/nutrition-value.entity';
import { Tag } from 'src/tag/entities/tag.entity';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { Product } from './entities/product.entity';
import { QuantityUnit } from './enums/quantity-unit.enum';
import { PortionUnit } from './enums/portion-unit.enum';
import { ProductPriceVersion } from './entities/product-price-version.entity';
import {
  ProductPricingService,
  ResolvedProductPrice,
} from './product-pricing.service';
import { assertNutritionUnitMatchesKey } from 'src/nutrition-value/nutrition-unit.util';
import { convertToNormalizedQuantity } from 'src/shared/kernel/quantity-conversion';

/** Converts a product package quantity to its normalized storage quantity. */
function normalizeQuantity(
  quantityPerUnit: number,
  quantityUnit: QuantityUnit,
): number {
  const normalizedQuantity = convertToNormalizedQuantity(
    quantityPerUnit,
    quantityUnit,
  );
  if (normalizedQuantity != null) {
    return normalizedQuantity;
  }

  if (
    quantityUnit === QuantityUnit.UNIT ||
    quantityUnit === QuantityUnit.PACK
  ) {
    return quantityPerUnit;
  }

  throw new BadRequestException(`Unsupported quantity unit: ${quantityUnit}`);
}

type PortionDefinition = {
  portionCount: number | null;
  portionUnit: PortionUnit | null;
  portionQuantityNormalized: number | null;
};

@Injectable()
export class ProductService {
  /** Creates a product service backed by transactional and read repositories. */
  constructor(
    private readonly dataSource: DataSource,

    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,

    private readonly productPricingService: ProductPricingService,
  ) {}

  /** Creates a product and its related price and nutrition records atomically. */
  async create(createProductDto: CreateProductDto) {
    // Keep the product and all dependent rows consistent if any write fails.
    return this.dataSource.transaction(async (manager) => {
      const {
        name,
        barcode,
        categoryId,
        tagIds,
        genericProductId,
        unitType,
        quantityPerUnit,
        quantityUnit,
        portionCount,
        portionUnit,
        portionQuantityNormalized,
        price,
        priceUnit,
        priceEffectiveFrom,
        url,
        memo,
        nutritionValuesCreated,
      } = createProductDto;

      this.productPricingService.assertPricePayload(
        price ?? null,
        priceUnit ?? null,
      );

      const quantityNormalized = normalizeQuantity(
        quantityPerUnit,
        quantityUnit,
      );
      const resolvedPortion = this.resolvePortionDefinition(
        quantityNormalized,
        portionCount,
        portionUnit,
        portionQuantityNormalized,
      );

      const [category, tags, genericProduct] = await Promise.all([
        this.resolveCategory(manager, categoryId),
        this.resolveTags(manager, tagIds),
        this.resolveGenericProduct(manager, genericProductId),
      ]);
      const effectivePriceFrom =
        this.productPricingService.parseOptionalDateTime(
          priceEffectiveFrom ?? null,
          'priceEffectiveFrom',
        ) ?? new Date();

      const now = new Date();
      const hasActivePriceAtNow =
        price != null &&
        priceUnit != null &&
        effectivePriceFrom.getTime() <= now.getTime();

      const productRepo = manager.getRepository(Product);
      const priceVersionRepo = manager.getRepository(ProductPriceVersion);
      const nutritionValueRepo = manager.getRepository(NutritionValue);
      const product = productRepo.create({
        name,
        barcode,
        tags,
        unitType,
        quantityPerUnit,
        quantityUnit,
        quantityNormalized,
        ...resolvedPortion,
        price: hasActivePriceAtNow ? (price ?? null) : null,
        priceUnit: hasActivePriceAtNow ? (priceUnit ?? null) : null,
        url,
        memo,
        ...(category ? { category } : {}),
        ...(genericProduct ? { genericProduct } : {}),
      });

      const savedProduct = await productRepo.save(product);

      if (price != null && priceUnit != null) {
        await priceVersionRepo.save(
          priceVersionRepo.create({
            productId: savedProduct.id,
            price,
            priceUnit,
            effectiveFrom: effectivePriceFrom,
            effectiveTo: null,
          }),
        );
      }

      if (nutritionValuesCreated?.length) {
        const values = nutritionValuesCreated.map((nv) => {
          assertNutritionUnitMatchesKey(nv.nutritionKey, nv.unit);
          return nutritionValueRepo.create({
            ...nv,
            product: savedProduct,
          });
        });
        await nutritionValueRepo.save(values);
        savedProduct.nutritionValues = values;
      }

      return this.productPricingService.applyCurrentPrice(
        savedProduct,
        now,
        manager,
      );
    });
  }

  /** Returns all products with prices resolved for the current instant. */
  async findAll() {
    const products = await this.productRepo.find();
    return this.productPricingService.applyCurrentPriceToMany(products);
  }

  /** Returns one product with its current price or fails when it does not exist. */
  async findOne(id: number) {
    const product = await this.productRepo.findOne({
      where: { id },
    });

    if (!product) {
      throw new NotFoundException(`Product with id ${id} not found`);
    }

    return this.productPricingService.applyCurrentPrice(product);
  }

  /** Applies a partial product update and related writes in one transaction. */
  async update(id: number, updateProductDto: UpdateProductDto) {
    // Serialize the related updates as one atomic product change.
    return this.dataSource.transaction(async (manager) => {
      const productRepo = manager.getRepository(Product);
      const product = await productRepo.findOne({
        where: { id },
        relations: ['tags', 'category', 'nutritionValues'],
      });
      if (!product) {
        throw new NotFoundException(`Product with id ${id} not found`);
      }

      const now = new Date();
      const currentPrice = await this.productPricingService.resolvePriceAt(
        product,
        now,
        manager,
      );

      this.applySimpleProductUpdates(product, updateProductDto);
      this.updateProductQuantityAndPortion(product, updateProductDto);
      await this.updateProductCategory(manager, product, updateProductDto);
      if (updateProductDto.genericProductId !== undefined) {
        product.genericProduct = await this.resolveGenericProduct(
          manager,
          updateProductDto.genericProductId,
        );
      }
      await this.updateProductTags(manager, product, updateProductDto);
      await this.updateProductNutritionValues(
        manager,
        product,
        [
          ...(updateProductDto.nutritionValuesCreated ?? []),
          ...(updateProductDto.nutritionValuesUpdated ?? []),
        ],
        updateProductDto.nutritionValueIdsToRemove,
      );
      await this.updateProductPrice(
        manager,
        product,
        updateProductDto,
        currentPrice,
        now,
      );

      await this.productPricingService.applyCurrentPrice(product, now, manager);
      await productRepo.save(product);
      return product;
    });
  }

  /** Copies scalar DTO fields while excluding relation and price commands. */
  private applySimpleProductUpdates(
    product: Product,
    updateProductDto: UpdateProductDto,
  ): void {
    const {
      tagIdsToAdd: _tagIdsToAdd,
      tagIdsToRemove: _tagIdsToRemove,
      clearCategory: _clearCategory,
      categoryId: _categoryId,
      genericProductId: _genericProductId,
      nutritionValuesCreated: _nutritionValuesCreated,
      nutritionValuesUpdated: _nutritionValuesUpdated,
      nutritionValueIdsToRemove: _nutritionValueIdsToRemove,
      price: _price,
      priceUnit: _priceUnit,
      priceEffectiveFrom: _priceEffectiveFrom,
      ...simpleUpdates
    } = updateProductDto;

    Object.assign(product, simpleUpdates);
  }

  /** Recomputes normalized package and portion quantities when inputs change. */
  private updateProductQuantityAndPortion(
    product: Product,
    updateProductDto: UpdateProductDto,
  ): void {
    const quantityWasUpdated =
      updateProductDto.quantityPerUnit != null ||
      updateProductDto.quantityUnit != null;

    if (
      product.quantityUnit != null &&
      (product.quantityNormalized == null || quantityWasUpdated)
    ) {
      product.quantityNormalized = normalizeQuantity(
        product.quantityPerUnit,
        product.quantityUnit,
      );
    }

    const portionWasUpdated =
      updateProductDto.portionCount != null ||
      updateProductDto.portionUnit != null ||
      updateProductDto.portionQuantityNormalized != null;
    const shouldRecomputeFromCount =
      quantityWasUpdated && updateProductDto.portionQuantityNormalized == null;

    const resolvedPortion = this.resolvePortionDefinition(
      product.quantityNormalized,
      product.portionCount,
      product.portionUnit,
      shouldRecomputeFromCount ? null : product.portionQuantityNormalized,
      {
        bypassIfUntouched: !portionWasUpdated && !quantityWasUpdated,
      },
    );
    Object.assign(product, resolvedPortion);
  }

  /** Clears or resolves the category requested by an update. */
  private async updateProductCategory(
    manager: EntityManager,
    product: Product,
    updateProductDto: UpdateProductDto,
  ): Promise<void> {
    if (updateProductDto.clearCategory) {
      product.category = null;
      return;
    }

    if (updateProductDto.categoryId != null) {
      product.category = await this.resolveCategory(
        manager,
        updateProductDto.categoryId,
      );
    }
  }

  /** Merges tag additions and removals without creating duplicate relations. */
  private async updateProductTags(
    manager: EntityManager,
    product: Product,
    updateProductDto: UpdateProductDto,
  ): Promise<void> {
    if (updateProductDto.tagIdsToAdd?.length) {
      const toAdd = await manager
        .getRepository(Tag)
        .findBy({ id: In(updateProductDto.tagIdsToAdd) });
      const merged = new Map<number, Tag>();
      product.tags.forEach((tag) => merged.set(tag.id, tag));
      toAdd.forEach((tag) => merged.set(tag.id, tag));
      product.tags = Array.from(merged.values());
    }

    if (updateProductDto.tagIdsToRemove?.length) {
      const tagIdsToRemove = new Set(updateProductDto.tagIdsToRemove);
      product.tags = product.tags.filter((tag) => !tagIdsToRemove.has(tag.id));
    }
  }

  /** Validates and persists new or changed nutrition values in one batch. */
  private async updateProductNutritionValues(
    manager: EntityManager,
    product: Product,
    nutritionValuesUpdated: UpdateProductDto['nutritionValuesUpdated'],
    nutritionValueIdsToRemove: UpdateProductDto['nutritionValueIdsToRemove'],
  ): Promise<void> {
    if (!nutritionValuesUpdated?.length && !nutritionValueIdsToRemove?.length) {
      return;
    }

    let existing = product.nutritionValues ?? [];
    const byId = new Map(existing.map((nv) => [nv.id, nv]));
    const toPersist: NutritionValue[] = [];
    const toRemove = new Set(nutritionValueIdsToRemove ?? []);

    for (const id of toRemove) {
      if (!Number.isInteger(id) || id < 1 || !byId.has(id)) {
        throw new BadRequestException(
          `NutritionValue #${id} n'appartient pas au produit`,
        );
      }
      if (nutritionValuesUpdated?.some((value) => value.id === id)) {
        throw new BadRequestException(
          `NutritionValue #${id} cannot be updated and removed together`,
        );
      }
    }

    for (const incoming of nutritionValuesUpdated ?? []) {
      const { id: nutritionValueId, ...rest } = incoming;

      if (nutritionValueId == null) {
        assertNutritionUnitMatchesKey(rest.nutritionKey, rest.unit);
        const created = manager
          .getRepository(NutritionValue)
          .create({ ...rest, product });
        existing.push(created);
        toPersist.push(created);
        continue;
      }

      const current = byId.get(nutritionValueId);
      if (!current) {
        throw new BadRequestException(
          `NutritionValue #${nutritionValueId} n'appartient pas au produit`,
        );
      }
      assertNutritionUnitMatchesKey(
        rest.nutritionKey ?? current.nutritionKey,
        rest.unit ?? current.unit,
      );
      Object.assign(current, rest);
      toPersist.push(current);
    }

    if (toPersist.length) {
      await manager.getRepository(NutritionValue).save(toPersist);
    }

    if (toRemove.size) {
      await manager.getRepository(NutritionValue).delete({
        id: In([...toRemove]),
        product: { id: product.id },
      });
      existing = existing.filter((value) => !toRemove.has(value.id));
    }

    product.nutritionValues = existing;
  }

  /** Schedules a price version only when the effective product price changes. */
  private async updateProductPrice(
    manager: EntityManager,
    product: Product,
    updateProductDto: UpdateProductDto,
    currentPrice: ResolvedProductPrice,
    now: Date,
  ): Promise<void> {
    const hasPriceField = this.hasOwn(updateProductDto, 'price');
    const hasPriceUnitField = this.hasOwn(updateProductDto, 'priceUnit');
    if (!hasPriceField && !hasPriceUnitField) {
      return;
    }

    const { price, priceUnit, priceEffectiveFrom } = updateProductDto;
    this.productPricingService.assertPricePayload(
      price ?? null,
      priceUnit ?? null,
    );

    if (price == null || priceUnit == null) {
      if (currentPrice.price != null || currentPrice.priceUnit != null) {
        throw new BadRequestException(
          'Clearing an existing price is not supported',
        );
      }
      return;
    }

    const priceChanged =
      currentPrice.price !== price || currentPrice.priceUnit !== priceUnit;
    if (!priceChanged) {
      return;
    }

    const effectiveFrom =
      this.productPricingService.parseOptionalDateTime(
        priceEffectiveFrom ?? null,
        'priceEffectiveFrom',
      ) ?? now;
    await this.productPricingService.createScheduledPriceVersion(
      product,
      price,
      priceUnit,
      effectiveFrom,
      manager,
    );
  }

  /** Removes an existing product and returns the removed entity. */
  async remove(id: number) {
    const product = await this.productRepo.findOne({ where: { id } });
    if (!product) {
      throw new NotFoundException(`Product with id ${id} not found`);
    }

    return this.productRepo.remove(product);
  }

  /** Resolves an optional category identifier within the active transaction. */
  private async resolveCategory(
    manager: EntityManager,
    categoryId: number | null | undefined,
  ): Promise<Category | null> {
    if (categoryId == null) {
      return null;
    }

    const category = await manager.getRepository(Category).findOne({
      where: { id: categoryId },
    });
    if (!category) {
      throw new NotFoundException(`Category with id ${categoryId} not found`);
    }
    return category;
  }

  /** Resolves all requested tag identifiers within the active transaction. */
  private async resolveTags(
    manager: EntityManager,
    tagIds?: number[],
  ): Promise<Tag[]> {
    return tagIds?.length
      ? manager.getRepository(Tag).findBy({ id: In(tagIds) })
      : [];
  }

  /** Resolves an optional generic product within the active transaction. */
  private async resolveGenericProduct(
    manager: EntityManager,
    genericProductId?: number | null,
  ): Promise<GenericProduct | null> {
    if (!genericProductId) {
      return null;
    }

    const genericProduct = await manager.getRepository(GenericProduct).findOne({
      where: { id: genericProductId },
    });
    if (!genericProduct) {
      throw new NotFoundException('Generic product not found');
    }
    return genericProduct;
  }

  /** Validates and normalizes a product's optional portion definition. */
  private resolvePortionDefinition(
    quantityNormalized: number,
    portionCount: number | null | undefined,
    portionUnit: PortionUnit | null | undefined,
    portionQuantityNormalized: number | null | undefined,
    options?: { bypassIfUntouched?: boolean },
  ): PortionDefinition {
    if (options?.bypassIfUntouched) {
      return {
        portionCount: portionCount ?? null,
        portionUnit: portionUnit ?? null,
        portionQuantityNormalized: portionQuantityNormalized ?? null,
      };
    }

    const hasPortionCount = portionCount != null;
    const hasPortionUnit = portionUnit != null;
    const hasPortionQuantity = portionQuantityNormalized != null;

    if (!hasPortionCount && !hasPortionUnit && !hasPortionQuantity) {
      return {
        portionCount: null,
        portionUnit: null,
        portionQuantityNormalized: null,
      };
    }

    if (!hasPortionUnit) {
      throw new BadRequestException(
        'portionUnit is required when defining portions',
      );
    }

    if (!hasPortionCount && !hasPortionQuantity) {
      throw new BadRequestException(
        'Define portionCount or portionQuantityNormalized when portionUnit is provided',
      );
    }

    if (hasPortionCount && portionCount <= 0) {
      throw new BadRequestException('portionCount must be greater than 0');
    }

    if (hasPortionQuantity && portionQuantityNormalized <= 0) {
      throw new BadRequestException(
        'portionQuantityNormalized must be greater than 0',
      );
    }

    const resolvedPortionQuantity =
      portionQuantityNormalized ?? quantityNormalized / (portionCount ?? 0);

    if (
      !Number.isFinite(resolvedPortionQuantity) ||
      resolvedPortionQuantity <= 0
    ) {
      throw new BadRequestException(
        'Unable to resolve a valid portionQuantityNormalized',
      );
    }

    return {
      portionCount: portionCount ?? null,
      portionUnit: portionUnit ?? null,
      portionQuantityNormalized: resolvedPortionQuantity,
    };
  }

  /** Checks whether a DTO explicitly contains a field, including null values. */
  private hasOwn(value: object, field: string): boolean {
    return Object.hasOwn(value, field);
  }
}
