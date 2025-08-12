import { Injectable, NotFoundException } from '@nestjs/common';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { Category } from 'src/category/entities/category.entity';
import { GenericProduct } from 'src/generic-product/entities/generic-product.entity';
import { NutritionValue } from 'src/nutrition-value/entities/nutrition-value.entity';
import { Tag } from 'src/tag/entities/tag.entity';
import { In, Repository } from 'typeorm';
import { Product } from './entities/product.entity';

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
      price,
      url,
      memo,
      ...(category ? { category } : {}),
      ...(genericProduct ? { genericProduct } : {}),
    });

    const savedProduct = await this.productRepo.save(product);

    // nutrition values must be saved after the product exists
    if (nutritionValuesCreated?.length) {
      const values = nutritionValuesCreated.map((nv) =>
        this.nutritionValueRepo.create({
          ...nv,
          product: savedProduct,
        }),
      );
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
  const byId = new Map(existing.map(nv => [nv.id, nv])); // id -> NV
  const keep = new Set<number>();
  const toSave: NutritionValue[] = [];

  for (const incoming of nutritionValuesUpdated) {
    const { id, ...rest } = incoming;

    if (id) {
      const current = byId.get(id);
      if (!current) {
        // optionnel: sécuriser si un id inconnu arrive
        // throw new BadRequestException(`NutritionValue #${id} n'appartient pas au produit`);
        continue;
      }
      Object.assign(current, rest);
      toSave.push(current);
      keep.add(id);
    } else {
      toSave.push(this.nutritionValueRepo.create({ ...rest, product }));
    }
  }

  const toRemove = existing.filter(nv => !keep.has(nv.id));
  if (toRemove.length) await this.nutritionValueRepo.remove(toRemove);

  product.nutritionValues = await this.nutritionValueRepo.save(toSave);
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
}
