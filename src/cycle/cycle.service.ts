import { Injectable, NotFoundException } from '@nestjs/common';
import { CreateCycleDto } from './dto/create-cycle.dto';
import { UpdateCycleDto } from './dto/update-cycle.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Cycle } from './entities/cycle.entity';
import { DaySet } from 'src/day-set/entities/day-set.entity';

@Injectable()
export class CycleService {
  constructor(
    @InjectRepository(Cycle)
    private readonly cycleRepo: Repository<Cycle>,

    @InjectRepository(DaySet)
    private readonly daySetRepo: Repository<DaySet>,
  ) {}

  async create(createCycleDto: CreateCycleDto): Promise<Cycle> {
    const { daySetIds, ...payload } = createCycleDto;
    const orderedUniqueDaySetIds = daySetIds ? Array.from(new Set(daySetIds)) : [];
    const daySets = orderedUniqueDaySetIds.length
      ? await this.getDaySetsByIdsOrFail(orderedUniqueDaySetIds)
      : [];
    const cycle = this.cycleRepo.create({
      ...payload,
      daySets,
      daySetOrder: orderedUniqueDaySetIds,
    });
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
    const { daySetIds, ...payload } = updateCycleDto;
    Object.assign(cycle, payload);
    if (daySetIds) {
      const orderedUniqueDaySetIds = Array.from(new Set(daySetIds));
      cycle.daySets = await this.getDaySetsByIdsOrFail(orderedUniqueDaySetIds);
      cycle.daySetOrder = orderedUniqueDaySetIds;
    }
    return this.cycleRepo.save(cycle);
  }

  async remove(id: number): Promise<void> {
    const result = await this.cycleRepo.delete(id);
    if (result.affected === 0) {
      throw new NotFoundException(`Cycle with id ${id} not found`);
    }
  }

  private async getDaySetsByIdsOrFail(daySetIds: number[]): Promise<DaySet[]> {
    const uniqueIds = Array.from(new Set(daySetIds));
    const daySets = await this.daySetRepo.findBy({ id: In(uniqueIds) });
    if (daySets.length !== uniqueIds.length) {
      const foundIds = new Set(daySets.map((daySet) => daySet.id));
      const missingIds = uniqueIds.filter((id) => !foundIds.has(id));
      throw new NotFoundException(`DaySet(s) with id(s) ${missingIds.join(', ')} not found`);
    }

    return daySets;
  }
}
