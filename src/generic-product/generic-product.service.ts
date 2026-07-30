import { Injectable, NotFoundException } from '@nestjs/common';
import { CreateGenericProductDto } from './dto/create-generic-product.dto';
import { UpdateGenericProductDto } from './dto/update-generic-product.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { GenericProduct } from './entities/generic-product.entity';

@Injectable()
export class GenericProductService {
  /** Creates a generic-product service backed by its repository. */
  constructor(
    @InjectRepository(GenericProduct)
    private readonly genericProductRepo: Repository<GenericProduct>,
  ) {}

  /** Persists and returns a new generic product. */
  async create(dto: CreateGenericProductDto): Promise<GenericProduct> {
    const genericProduct = this.genericProductRepo.create(dto);
    return this.genericProductRepo.save(genericProduct);
  }

  /** Returns every generic product in repository order. */
  findAll(): Promise<GenericProduct[]> {
    return this.genericProductRepo.find();
  }

  /** Returns one generic product or raises a not-found error. */
  async findOne(id: number): Promise<GenericProduct> {
    const genericProduct = await this.genericProductRepo.findOne({
      where: { id },
    });
    if (!genericProduct) {
      throw new NotFoundException(`GenericProduct with id ${id} not found`);
    }
    return genericProduct;
  }

  /** Applies a partial update to an existing generic product. */
  async update(
    id: number,
    dto: UpdateGenericProductDto,
  ): Promise<GenericProduct> {
    const genericProduct = await this.findOne(id);
    Object.assign(genericProduct, dto);
    return this.genericProductRepo.save(genericProduct);
  }

  /** Deletes a generic product or raises a not-found error. */
  async remove(id: number): Promise<void> {
    const result = await this.genericProductRepo.delete(id);
    if (result.affected === 0) {
      throw new NotFoundException(`GenericProduct with id ${id} not found`);
    }
  }
}
