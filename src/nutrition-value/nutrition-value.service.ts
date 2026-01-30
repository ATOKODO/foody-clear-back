// src/nutrition-value/nutrition-value.service.ts
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NutritionValue } from './entities/nutrition-value.entity';
import { CreateNutritionValueDto } from './dto/create-nutrition-value.dto';
import { UpdateNutritionValueDto } from './dto/update-nutrition-value.dto';
import { Product } from '../product/entities/product.entity';

@Injectable()
export class NutritionValueService {
  constructor(
    @InjectRepository(NutritionValue)
    private readonly nutritionRepo: Repository<NutritionValue>,
    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,
  ) {}

  // POST /nutrition-values
  async create(createNutritionValueDto: CreateNutritionValueDto): Promise<NutritionValue> {
    const product = await this.productRepo.findOne({ where: { id: createNutritionValueDto.productId } });
    if (!product) {
      throw new NotFoundException(`Product with id ${createNutritionValueDto.productId} not found`);
    }

    const nv = this.nutritionRepo.create({
      label: createNutritionValueDto.label,
      amount: createNutritionValueDto.amount,
      unit: createNutritionValueDto.unit,
      per: createNutritionValueDto.per,
      product,
    });

    return this.nutritionRepo.save(nv);
  }

  // GET /nutrition-values
  findAll(): Promise<NutritionValue[]> {
    return this.nutritionRepo.find({ relations: ['product'] });
  }

  // GET /nutrition-values/:id
  async findOne(id: number): Promise<NutritionValue> {
    const nv = await this.nutritionRepo.findOne({ where: { id }, relations: ['product'] });
    if (!nv) throw new NotFoundException(`NutritionValue with id ${id} not found`);
    return nv;
  }

  // PATCH /nutrition-values/:id
  async update(id: number, updateDto: UpdateNutritionValueDto): Promise<NutritionValue> {
    const nv = await this.findOne(id);

    // Si on change le produit associé
    if (updateDto.productId != null && updateDto.productId !== nv.product?.id) {
      const newProduct = await this.productRepo.findOne({ where: { id: updateDto.productId } });
      if (!newProduct) {
        throw new NotFoundException(`Product with id ${updateDto.productId} not found`);
      }
      nv.product = newProduct;
    }

    const { productId: _ignore, ...rest } = updateDto as any;
    Object.assign(nv, rest);

    return this.nutritionRepo.save(nv);
  }

  // DELETE /nutrition-values/:id
  async remove(id: number): Promise<void> {
    const res = await this.nutritionRepo.delete(id);
    if (res.affected === 0) {
      throw new NotFoundException(`NutritionValue with id ${id} not found`);
    }
  }
}
