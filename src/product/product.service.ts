import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { Category } from 'src/category/entities/category.entity';
import { GenericProduct } from 'src/generic-product/entities/generic-product.entity';
import { NutritionValue } from 'src/nutrition-value/entities/nutrition-value.entity';
import { Tag } from 'src/tag/entities/tag.entity';
import { In, Repository } from 'typeorm';
import { Product } from './entities/product.entity';
import { QuantityUnit } from './enums/quantity-unit.enum';
import { NutritionKey } from 'src/nutrition-value/enums/nutrition-key.enum';
import { NutritionUnit } from 'src/nutrition-value/enums/nutrition-unit.enum';
import { PortionUnit } from './enums/portion-unit.enum';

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

function normalizeQuantity(quantityPerUnit: number, quantityUnit: QuantityUnit): number {
  const massFactor = MASS_TO_G_FACTOR[quantityUnit];
  if (massFactor != null) {
    return quantityPerUnit * massFactor;
  }

  const volumeFactor = VOLUME_TO_ML_FACTOR[quantityUnit];
  if (volumeFactor != null) {
    return quantityPerUnit * volumeFactor;
  }

  if (quantityUnit === QuantityUnit.UNIT || quantityUnit === QuantityUnit.PACK) {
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
  ) {}

  async create(createProductDto: CreateProductDto) {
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
      url,
      memo,
      nutritionValuesCreated,
    } = createProductDto;

    const quantityNormalized = normalizeQuantity(quantityPerUnit, quantityUnit);
    const resolvedPortion = this.resolvePortionDefinition(
      quantityNormalized,
      portionCount,
      portionUnit,
      portionQuantityNormalized,
    );

    let category: Category | null = null;
    if (categoryId != null) {
      category = await this.categoryRepo.findOne({
        where: { id: categoryId },
      });
      if (!category) {
        throw new NotFoundException(`Category with id ${categoryId} not found`);
      }
    }

    const tags = tagIds && tagIds.length ? await this.tagRepo.findBy({ id: In(tagIds) }) : [];
    let genericProduct: GenericProduct | null = null;
    if (genericProductId) {
      genericProduct = await this.genericProductRepo.findOne({
        where: { id: genericProductId },
      });
      if (!genericProduct) {
        throw new NotFoundException('Generic product not found');
      }
    }

    const product = this.productRepo.create({
      name,
      barcode,
      tags,
      unitType,
      quantityPerUnit,
      quantityUnit,
      quantityNormalized,
      ...resolvedPortion,
      price,
      priceUnit,
      url,
      memo,
      ...(category ? { category } : {}),
      ...(genericProduct ? { genericProduct } : {}),
    });

    const savedProduct = await this.productRepo.save(product);

    if (nutritionValuesCreated?.length) {
      const values = nutritionValuesCreated.map((nv) => {
        this.assertNutritionUnitMatchesKey(nv.nutritionKey, nv.unit);
        return this.nutritionValueRepo.create({
          ...nv,
          product: savedProduct,
        });
      });
      await this.nutritionValueRepo.save(values);
      savedProduct.nutritionValues = values;
    }

    return savedProduct;
  }

  async findAll() {
    return this.productRepo.find();
  }

  async findOne(id: number) {
    const product = await this.productRepo.findOne({
      where: { id },
    });

    if (!product) {
      throw new NotFoundException(`Product with id ${id} not found`);
    }

    return product;
  }

  async update(id: number, updateProductDto: UpdateProductDto) {
    const product = await this.productRepo.findOne({
      where: { id },
      relations: ['tags', 'category', 'nutritionValues'],
    });
    if (!product) {
      throw new NotFoundException(`Product with id ${id} not found`);
    }

    const {
      tagIdsToAdd,
      tagIdsToRemove,
      clearCategory,
      categoryId,
      nutritionValuesUpdated,
      ...simpleUpdates
    } = updateProductDto;

    Object.assign(product, simpleUpdates);

    const quantityWasUpdated =
      updateProductDto.quantityPerUnit != null || updateProductDto.quantityUnit != null;

    if (product.quantityUnit != null && (product.quantityNormalized == null || quantityWasUpdated)) {
      product.quantityNormalized = normalizeQuantity(product.quantityPerUnit, product.quantityUnit);
    }

    const portionWasUpdated =
      updateProductDto.portionCount != null ||
      updateProductDto.portionUnit != null ||
      updateProductDto.portionQuantityNormalized != null;
    const shouldRecomputeFromCount = quantityWasUpdated && updateProductDto.portionQuantityNormalized == null;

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

    if (clearCategory) {
      product.category = null;
    } else if (categoryId != null) {
      const category = await this.categoryRepo.findOne({
        where: { id: categoryId },
      });
      if (!category) {
        throw new NotFoundException(`Category with id ${categoryId} not found`);
      }
      product.category = category;
    }

    if (tagIdsToAdd?.length) {
      const toAdd = await this.tagRepo.findByIds(tagIdsToAdd);
      const merged = new Map<number, Tag>();
      product.tags.forEach((tag) => merged.set(tag.id, tag));
      toAdd.forEach((tag) => merged.set(tag.id, tag));
      product.tags = Array.from(merged.values());
    }

    if (tagIdsToRemove?.length) {
      product.tags = product.tags.filter((tag) => !tagIdsToRemove.includes(tag.id));
    }

    if (nutritionValuesUpdated?.length) {
      const existing = product.nutritionValues ?? [];
      const byId = new Map(existing.map((nv) => [nv.id, nv]));
      const toPersist: NutritionValue[] = [];

      for (const incoming of nutritionValuesUpdated) {
        const { id: nutritionValueId, ...rest } = incoming;

        if (nutritionValueId != null) {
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
        } else {
          this.assertNutritionUnitMatchesKey(rest.nutritionKey, rest.unit);
          const created = this.nutritionValueRepo.create({ ...rest, product });
          existing.push(created);
          toPersist.push(created);
        }
      }

      if (toPersist.length) {
        await this.nutritionValueRepo.save(toPersist);
      }

      product.nutritionValues = existing;
    }

    return this.productRepo.save(product);
  }

  async remove(id: number) {
    const product = await this.productRepo.findOne({ where: { id } });
    if (!product) {
      throw new NotFoundException(`Product with id ${id} not found`);
    }

    return this.productRepo.remove(product);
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
      throw new BadRequestException('portionUnit is required when defining portions');
    }

    if (!hasPortionCount && !hasPortionQuantity) {
      throw new BadRequestException(
        'Define portionCount or portionQuantityNormalized when portionUnit is provided',
      );
    }

    if (hasPortionCount && (portionCount as number) <= 0) {
      throw new BadRequestException('portionCount must be greater than 0');
    }

    if (hasPortionQuantity && (portionQuantityNormalized as number) <= 0) {
      throw new BadRequestException('portionQuantityNormalized must be greater than 0');
    }

    const resolvedPortionQuantity =
      portionQuantityNormalized ?? quantityNormalized / (portionCount as number);

    if (!Number.isFinite(resolvedPortionQuantity) || resolvedPortionQuantity <= 0) {
      throw new BadRequestException('Unable to resolve a valid portionQuantityNormalized');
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
}

