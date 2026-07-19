import { Injectable, NotFoundException } from '@nestjs/common';
import { CreateGenericProductDto } from './dto/create-generic-product.dto';
import { UpdateGenericProductDto } from './dto/update-generic-product.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { GenericProduct } from './entities/generic-product.entity';

@Injectable()
export class GenericProductService {
  constructor(
    @InjectRepository(GenericProduct)
    private readonly genericProductRepo: Repository<GenericProduct>,
  ) {}

  async create(dto: CreateGenericProductDto): Promise<GenericProduct> {
    const gp = this.genericProductRepo.create(dto);
    return this.genericProductRepo.save(gp);
  }

  findAll(): Promise<GenericProduct[]> {
    return this.genericProductRepo.find();
  }

  async findOne(id: number): Promise<GenericProduct> {
    const gp = await this.genericProductRepo.findOne({ where: { id } });
    if (!gp)
      throw new NotFoundException(`GenericProduct with id ${id} not found`);
    return gp;
  }

  async update(
    id: number,
    dto: UpdateGenericProductDto,
  ): Promise<GenericProduct> {
    const gp = await this.findOne(id);
    Object.assign(gp, dto);
    return this.genericProductRepo.save(gp);
  }

  async remove(id: number): Promise<void> {
    const result = await this.genericProductRepo.delete(id);
    if (result.affected === 0) {
      throw new NotFoundException(`GenericProduct with id ${id} not found`);
    }
  }
}
