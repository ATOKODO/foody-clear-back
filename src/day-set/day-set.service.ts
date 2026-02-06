import { Injectable, NotFoundException } from '@nestjs/common';
import { CreateDaySetDto } from './dto/create-day-set.dto';
import { UpdateDaySetDto } from './dto/update-day-set.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DaySet } from './entities/day-set.entity';

@Injectable()
export class DaySetService {
  constructor(
    @InjectRepository(DaySet)
    private readonly daySetRepo: Repository<DaySet>,
  ) {}

  async create(createDaySetDto: CreateDaySetDto): Promise<DaySet> {
    const daySet = this.daySetRepo.create(createDaySetDto);
    return this.daySetRepo.save(daySet);
  }

  findAll(): Promise<DaySet[]> {
    return this.daySetRepo.find();
  }

  async findOne(id: number): Promise<DaySet> {
    const daySet = await this.daySetRepo.findOne({ where: { id } });
    if (!daySet) {
      throw new NotFoundException(`DaySet with id ${id} not found`);
    }
    return daySet;
  }

  async update(id: number, updateDaySetDto: UpdateDaySetDto): Promise<DaySet> {
    const daySet = await this.findOne(id);
    Object.assign(daySet, updateDaySetDto);
    return this.daySetRepo.save(daySet);
  }

  async remove(id: number): Promise<void> {
    const result = await this.daySetRepo.delete(id);
    if (result.affected === 0) {
      throw new NotFoundException(`DaySet with id ${id} not found`);
    }
  }
}
