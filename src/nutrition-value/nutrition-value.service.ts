import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Product } from '../product/entities/product.entity';
import { CreateNutritionValueDto } from './dto/create-nutrition-value.dto';
import { UpdateNutritionValueDto } from './dto/update-nutrition-value.dto';
import { NutritionValue } from './entities/nutrition-value.entity';
import { assertNutritionUnitMatchesKey } from './nutrition-unit.util';

@Injectable()
export class NutritionValueService {
  /** Creates a nutrition-value service with its relation repositories. */
  constructor(
    @InjectRepository(NutritionValue)
    private readonly nutritionRepo: Repository<NutritionValue>,
    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,
  ) {}

  /** Validates and creates a nutrition value for an existing product. */
  async create(
    createNutritionValueDto: CreateNutritionValueDto,
  ): Promise<NutritionValue> {
    const product = await this.productRepo.findOne({
      where: { id: createNutritionValueDto.productId },
    });
    if (!product) {
      throw new NotFoundException(
        `Product with id ${createNutritionValueDto.productId} not found`,
      );
    }

    assertNutritionUnitMatchesKey(
      createNutritionValueDto.nutritionKey,
      createNutritionValueDto.unit,
    );

    const nv = this.nutritionRepo.create({
      nutritionKey: createNutritionValueDto.nutritionKey,
      amount: createNutritionValueDto.amount,
      unit: createNutritionValueDto.unit,
      reference: createNutritionValueDto.reference,
      product,
    });

    return this.nutritionRepo.save(nv);
  }

  /** Returns every nutrition value with its product relation. */
  findAll(): Promise<NutritionValue[]> {
    return this.nutritionRepo.find({ relations: ['product'] });
  }

  /** Returns one nutrition value with its product or throws when absent. */
  async findOne(id: number): Promise<NutritionValue> {
    const nv = await this.nutritionRepo.findOne({
      where: { id },
      relations: ['product'],
    });
    if (!nv) {
      throw new NotFoundException(`NutritionValue with id ${id} not found`);
    }
    return nv;
  }

  /** Validates and persists a partial nutrition-value update. */
  async update(
    id: number,
    updateDto: UpdateNutritionValueDto,
  ): Promise<NutritionValue> {
    const nv = await this.findOne(id);
    const { productId, ...rest } = updateDto;

    if (productId != null && productId !== nv.product?.id) {
      const newProduct = await this.productRepo.findOne({
        where: { id: productId },
      });
      if (!newProduct) {
        throw new NotFoundException(`Product with id ${productId} not found`);
      }
      nv.product = newProduct;
    }

    const targetKey = updateDto.nutritionKey ?? nv.nutritionKey;
    const targetUnit = updateDto.unit ?? nv.unit;
    assertNutritionUnitMatchesKey(targetKey, targetUnit);

    Object.assign(nv, rest);

    return this.nutritionRepo.save(nv);
  }

  /** Deletes a nutrition value or throws when the identifier is unknown. */
  async remove(id: number): Promise<void> {
    const res = await this.nutritionRepo.delete(id);
    if (res.affected === 0) {
      throw new NotFoundException(`NutritionValue with id ${id} not found`);
    }
  }
}
