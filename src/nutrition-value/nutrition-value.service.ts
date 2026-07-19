import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Product } from '../product/entities/product.entity';
import { CreateNutritionValueDto } from './dto/create-nutrition-value.dto';
import { UpdateNutritionValueDto } from './dto/update-nutrition-value.dto';
import { NutritionValue } from './entities/nutrition-value.entity';
import { NutritionKey } from './enums/nutrition-key.enum';
import { NutritionUnit } from './enums/nutrition-unit.enum';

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

@Injectable()
export class NutritionValueService {
  constructor(
    @InjectRepository(NutritionValue)
    private readonly nutritionRepo: Repository<NutritionValue>,
    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,
  ) {}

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

    this.assertUnitMatchesKey(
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

  findAll(): Promise<NutritionValue[]> {
    return this.nutritionRepo.find({ relations: ['product'] });
  }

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
    this.assertUnitMatchesKey(targetKey, targetUnit);

    Object.assign(nv, rest);

    return this.nutritionRepo.save(nv);
  }

  async remove(id: number): Promise<void> {
    const res = await this.nutritionRepo.delete(id);
    if (res.affected === 0) {
      throw new NotFoundException(`NutritionValue with id ${id} not found`);
    }
  }

  private assertUnitMatchesKey(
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
