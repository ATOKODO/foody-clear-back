import { Injectable, NotFoundException } from '@nestjs/common';
import { CreateCycleDto } from './dto/create-cycle.dto';
import { UpdateCycleDto } from './dto/update-cycle.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Cycle } from './entities/cycle.entity';

@Injectable()
export class CycleService {
  constructor(
    @InjectRepository(Cycle)
    private readonly cycleRepo: Repository<Cycle>,
  ) {}

  async create(createCycleDto: CreateCycleDto): Promise<Cycle> {
    const cycle = this.cycleRepo.create(createCycleDto);
    return this.cycleRepo.save(cycle);
  }

  findAll(): Promise<Cycle[]> {
    return this.cycleRepo.find();
  }

  async findOne(id: number): Promise<Cycle> {
    const cycle = await this.cycleRepo.findOne({ where: { id } });
    if (!cycle) {
      throw new NotFoundException(`Cycle with id ${id} not found`);
    }
    return cycle;
  }

  async update(id: number, updateCycleDto: UpdateCycleDto): Promise<Cycle> {
    const cycle = await this.findOne(id);
    Object.assign(cycle, updateCycleDto);
    return this.cycleRepo.save(cycle);
  }

  async remove(id: number): Promise<void> {
    const result = await this.cycleRepo.delete(id);
    if (result.affected === 0) {
      throw new NotFoundException(`Cycle with id ${id} not found`);
    }
  }
}
