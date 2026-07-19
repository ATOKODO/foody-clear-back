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
import { NutritionKey } from 'src/nutrition-value/enums/nutrition-key.enum';
import { NutritionUnit } from 'src/nutrition-value/enums/nutrition-unit.enum';
import { PortionUnit } from './enums/portion-unit.enum';
import { ProductPriceVersion } from './entities/product-price-version.entity';
import {
  ProductPricingService,
  ResolvedProductPrice,
} from './product-pricing.service';

const MASS_TO_G_FACTOR: Partial<Record<QuantityUnit, number>> = {
  [QuantityUnit.MG]: 0.001,
  [QuantityUnit.G]: 1,
  [QuantityUnit.KG]: 1000,
};

const VOLUME_TO_ML_FACTOR: Partial<Record<QuantityUnit, number>> = {
  [QuantityUnit.ML]: 1,
  [QuantityUnit.L]: 1000,
};

const ALLOWED_UNITS_BY_KEY: Record<NutritionKey, NutritionUnit[]> = {
  [NutritionKey.ENERGY_KCAL]: [NutritionUnit.KCAL],
  [NutritionKey.ENERGY_KJ]: [NutritionUnit.KJ],
  [NutritionKey.FAT]: [NutritionUnit.G, NutritionUnit.MG],
  [NutritionKey.SATURATED_FAT]: [NutritionUnit.G, NutritionUnit.MG],
  [NutritionKey.CARBOHYDRATE]: [NutritionUnit.G, NutritionUnit.MG],
  [NutritionKey.SUGARS]: [NutritionUnit.G, NutritionUnit.MG],
  [NutritionKey.PROTEIN]: [NutritionUnit.G, NutritionUnit.MG],
  [NutritionKey.FIBER]: [NutritionUnit.G, NutritionUnit.MG],
  [NutritionKey.SALT]: [NutritionUnit.G, NutritionUnit.MG],
};

function normalizeQuantity(
  quantityPerUnit: number,
  quantityUnit: QuantityUnit,
): number {
  const massFactor = MASS_TO_G_FACTOR[quantityUnit];
  if (massFactor != null) {
    return quantityPerUnit * massFactor;
  }

  const volumeFactor = VOLUME_TO_ML_FACTOR[quantityUnit];
  if (volumeFactor != null) {
    return quantityPerUnit * volumeFactor;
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
  constructor(
    private readonly dataSource: DataSource,

    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,

    @InjectRepository(Category)
    private readonly categoryRepo: Repository<Category>,

    @InjectRepository(Tag)
    private readonly tagRepo: Repository<Tag>,

    @InjectRepository(GenericProduct)
    private readonly genericProductRepo: Repository<GenericProduct>,

    @InjectRepository(NutritionValue)
    private readonly nutritionValueRepo: Repository<NutritionValue>,

    private readonly productPricingService: ProductPricingService,
  ) {}

  async create(createProductDto: CreateProductDto) {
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

      const category = await this.resolveCategory(manager, categoryId);
      const tags = await this.resolveTags(manager, tagIds);
      const genericProduct = await this.resolveGenericProduct(
        manager,
        genericProductId,
      );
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

      const product = manager.getRepository(Product).create({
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

      const savedProduct = await manager.getRepository(Product).save(product);

      if (price != null && priceUnit != null) {
        await manager.getRepository(ProductPriceVersion).save(
          manager.getRepository(ProductPriceVersion).create({
            productId: savedProduct.id,
            price,
            priceUnit,
            effectiveFrom: effectivePriceFrom,
            effectiveTo: null,
          }),
        );
        await this.productPricingService.applyCurrentPrice(
          savedProduct,
          now,
          manager,
        );
      }

      if (nutritionValuesCreated?.length) {
        const values = nutritionValuesCreated.map((nv) => {
          this.assertNutritionUnitMatchesKey(nv.nutritionKey, nv.unit);
          return manager.getRepository(NutritionValue).create({
            ...nv,
            product: savedProduct,
          });
        });
        await manager.getRepository(NutritionValue).save(values);
        savedProduct.nutritionValues = values;
      }

      await manager.getRepository(Product).save(savedProduct);
      return this.productPricingService.applyCurrentPrice(
        savedProduct,
        now,
        manager,
      );
    });
  }

  async findAll() {
    const products = await this.productRepo.find();
    return this.productPricingService.applyCurrentPriceToMany(products);
  }

  async findOne(id: number) {
    const product = await this.productRepo.findOne({
      where: { id },
    });

    if (!product) {
      throw new NotFoundException(`Product with id ${id} not found`);
    }

    return this.productPricingService.applyCurrentPrice(product);
  }

  async update(id: number, updateProductDto: UpdateProductDto) {
    return this.dataSource.transaction(async (manager) => {
      const product = await manager.getRepository(Product).findOne({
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
      await this.updateProductTags(manager, product, updateProductDto);
      await this.updateProductNutritionValues(
        manager,
        product,
        updateProductDto.nutritionValuesUpdated,
      );
      await this.updateProductPrice(
        manager,
        product,
        updateProductDto,
        currentPrice,
        now,
      );

      await this.productPricingService.applyCurrentPrice(product, now, manager);
      await manager.getRepository(Product).save(product);
      return this.productPricingService.applyCurrentPrice(
        product,
        now,
        manager,
      );
    });
  }

  private applySimpleProductUpdates(
    product: Product,
    updateProductDto: UpdateProductDto,
  ): void {
    const {
      tagIdsToAdd: _tagIdsToAdd,
      tagIdsToRemove: _tagIdsToRemove,
      clearCategory: _clearCategory,
      categoryId: _categoryId,
      nutritionValuesUpdated: _nutritionValuesUpdated,
      price: _price,
      priceUnit: _priceUnit,
      priceEffectiveFrom: _priceEffectiveFrom,
      ...simpleUpdates
    } = updateProductDto;

    Object.assign(product, simpleUpdates);
  }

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
      product.tags = product.tags.filter(
        (tag) => !updateProductDto.tagIdsToRemove?.includes(tag.id),
      );
    }
  }

  private async updateProductNutritionValues(
    manager: EntityManager,
    product: Product,
    nutritionValuesUpdated: UpdateProductDto['nutritionValuesUpdated'],
  ): Promise<void> {
    if (!nutritionValuesUpdated?.length) {
      return;
    }

    const existing = product.nutritionValues ?? [];
    const byId = new Map(existing.map((nv) => [nv.id, nv]));
    const toPersist: NutritionValue[] = [];

    for (const incoming of nutritionValuesUpdated) {
      const { id: nutritionValueId, ...rest } = incoming;

      if (nutritionValueId == null) {
        this.assertNutritionUnitMatchesKey(rest.nutritionKey, rest.unit);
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
      this.assertNutritionUnitMatchesKey(
        rest.nutritionKey ?? current.nutritionKey,
        rest.unit ?? current.unit,
      );
      Object.assign(current, rest);
      toPersist.push(current);
    }

    if (toPersist.length) {
      await manager.getRepository(NutritionValue).save(toPersist);
    }

    product.nutritionValues = existing;
  }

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

  async remove(id: number) {
    const product = await this.productRepo.findOne({ where: { id } });
    if (!product) {
      throw new NotFoundException(`Product with id ${id} not found`);
    }

    return this.productRepo.remove(product);
  }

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

  private async resolveTags(
    manager: EntityManager,
    tagIds?: number[],
  ): Promise<Tag[]> {
    return tagIds?.length
      ? manager.getRepository(Tag).findBy({ id: In(tagIds) })
      : [];
  }

  private async resolveGenericProduct(
    manager: EntityManager,
    genericProductId?: number,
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

  private assertNutritionUnitMatchesKey(
    key: NutritionKey | null | undefined,
    unit: NutritionUnit | null | undefined,
  ): void {
    if (key == null || unit == null) {
      return;
    }

    const allowedUnits = ALLOWED_UNITS_BY_KEY[key] ?? [];
    if (!allowedUnits.includes(unit)) {
      throw new BadRequestException(
        `Invalid unit ${unit} for nutrition key ${key}. Allowed units: ${allowedUnits.join(', ')}`,
      );
    }
  }

  private hasOwn(value: object, field: string): boolean {
    return Object.hasOwn(value, field);
  }
}
