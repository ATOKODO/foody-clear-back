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
      price,
      url,
      memo,
      nutritionValuesCreated,
    } = createProductDto;

    const quantityNormalized = normalizeQuantity(quantityPerUnit, quantityUnit);

    let category: Category | null = null;
    // Si l'utilisateur a fourni un categoryId, on tente de récupérer la Category
    if (categoryId != null) {
      category = await this.categoryRepo.findOne({
        where: { id: categoryId },
      });
      if (!category) {
        // On nève l’exception QUE si categoryId était défini ET introuvable
        throw new NotFoundException(`Category with id ${categoryId} not found`);
      }
    }

    const tags =
      tagIds && tagIds.length
        ? await this.tagRepo.findBy({ id: In(tagIds) })
        : [];
    let genericProduct: GenericProduct | null = null;
    if (genericProductId) {
      genericProduct = await this.genericProductRepo.findOne({
        where: { id: genericProductId },
      });
      if (!genericProduct)
        throw new NotFoundException('Generic product not found');
    }

    const product = this.productRepo.create({
      name,
      barcode,
      tags,
      unitType,
      quantityPerUnit,
      quantityUnit,
      quantityNormalized,
      price,
      url,
      memo,
      ...(category ? { category } : {}),
      ...(genericProduct ? { genericProduct } : {}),
    });

    const savedProduct = await this.productRepo.save(product);

    // nutrition values must be saved after the product exists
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
    // 1) Récupération de l'entité cible avec ses relations
    const product = await this.productRepo.findOne({
      where: { id },
      relations: ['tags', 'category', 'nutritionValues'],
    });
    if (!product) {
      throw new NotFoundException(`Product with id ${id} not found`);
    }

    // 2) Extraction des champs “spéciaux” de l'updateDto
    const {
      tagIdsToAdd,
      tagIdsToRemove,
      clearCategory,
      categoryId,
      nutritionValuesUpdated,
      ...simpleUpdates
    } = updateProductDto;

    // 3) Mise à jour des champs simples (name, price, barcode…)
    Object.assign(product, simpleUpdates);

    if (
      product.quantityUnit != null &&
      (
        product.quantityNormalized == null ||
        updateProductDto.quantityPerUnit != null ||
        updateProductDto.quantityUnit != null
      )
    ) {
      product.quantityNormalized = normalizeQuantity(
        product.quantityPerUnit,
        product.quantityUnit,
      );
    }

    // 4) Gestion fine de la catégorie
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

    // 5) Gestion fine des tags
    // 5.a) Ajout de tags
    if (tagIdsToAdd?.length) {
      const toAdd = await this.tagRepo.findByIds(tagIdsToAdd);
      // On merge sans doublons
      // 1) Créez une Map typée
      const merged = new Map<number, Tag>();

      // 2) Ajoutez-y d’abord les tags existants
      product.tags.forEach((tag) => merged.set(tag.id, tag));

      // 3) Puis les nouveaux
      toAdd.forEach((tag) => merged.set(tag.id, tag));

      // 4) Array.from(…) renverra bien Tag[]
      product.tags = Array.from(merged.values());
    }

    // 5.b) Suppression de tags
    if (tagIdsToRemove?.length) {
      product.tags = product.tags.filter(
        (tag) => !tagIdsToRemove.includes(tag.id),
      );
    }

    if (nutritionValuesUpdated?.length) {
      const existing = product.nutritionValues ?? [];
      const byId = new Map(existing.map((nv) => [nv.id, nv])); // id -> NV
      const toPersist: NutritionValue[] = [];

      for (const incoming of nutritionValuesUpdated) {
        const { id, ...rest } = incoming;

        if (id != null) {
          const current = byId.get(id);
          if (!current) {
            throw new BadRequestException(`NutritionValue #${id} n'appartient pas au produit`);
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

    // 6) Sauvegarde et retour du produit mis à jour
    return this.productRepo.save(product);
  }

  async remove(id: number) {
    // 1) On tente de récupérer l'entité
    const product = await this.productRepo.findOne({ where: { id } });
    if (!product) {
      throw new NotFoundException(`Product with id ${id} not found`);
    }

    // 2) On supprime l'entité
    return this.productRepo.remove(product);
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
