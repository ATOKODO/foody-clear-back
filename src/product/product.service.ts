import { Injectable, NotFoundException } from '@nestjs/common';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { Category } from 'src/category/entities/category.entity';
import { GenericProduct } from 'src/generic-product/entities/generic-product.entity';
import { NutritionValue } from 'src/nutrition-value/entities/nutrition-value.entity';
import { Tag } from 'src/tag/entities/tag.entity';
import { Repository } from 'typeorm';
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
      nutritionValues,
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

    const tags = tagIds && tagIds.length ? await this.tagRepo.findByIds(tagIds) : [];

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
    if (nutritionValues?.length) {
      const values = nutritionValues.map((nv) =>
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

  findAll() {
    return `This action returns all product`;
  }

  findOne(id: number) {
    return `This action returns a #${id} product`;
  }

  update(id: number, updateProductDto: UpdateProductDto) {
    return `This action updates a #${id} product`;
  }

  remove(id: number) {
    return `This action removes a #${id} product`;
  }
}
