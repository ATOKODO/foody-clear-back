import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CreateCycleDto } from './dto/create-cycle.dto';
import { UpdateCycleDto } from './dto/update-cycle.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Cycle, CycleDurationType } from './entities/cycle.entity';
import { DaySet } from 'src/day-set/entities/day-set.entity';
import { resolveCycleDurationDays } from './cycle-duration.util';

@Injectable()
export class CycleService {
  constructor(
    @InjectRepository(Cycle)
    private readonly cycleRepo: Repository<Cycle>,

    @InjectRepository(DaySet)
    private readonly daySetRepo: Repository<DaySet>,
  ) {}

  async create(createCycleDto: CreateCycleDto): Promise<Cycle> {
    const normalizedPayload = await this.normalizeCyclePayload(createCycleDto);
    const cycle = this.cycleRepo.create(normalizedPayload);
    const savedCycle = await this.cycleRepo.save(cycle);
    return this.normalizeCycle(savedCycle);
  }

  async findAll(): Promise<Cycle[]> {
    const cycles = await this.cycleRepo.find();
    return cycles.map((cycle) => this.normalizeCycle(cycle));
  }

  async findOne(id: number): Promise<Cycle> {
    const cycle = await this.findOneEntity(id);
    return this.normalizeCycle(cycle);
  }

  async update(id: number, updateCycleDto: UpdateCycleDto): Promise<Cycle> {
    const cycle = await this.findOneEntity(id);
    const normalizedPayload = await this.normalizeCyclePayload(updateCycleDto, cycle);
    Object.assign(cycle, normalizedPayload);
    const savedCycle = await this.cycleRepo.save(cycle);
    return this.normalizeCycle(savedCycle);
  }

  async remove(id: number): Promise<void> {
    const result = await this.cycleRepo.delete(id);
    if (result.affected === 0) {
      throw new NotFoundException(`Cycle with id ${id} not found`);
    }
  }

  private async findOneEntity(id: number): Promise<Cycle> {
    const cycle = await this.cycleRepo.findOne({ where: { id } });
    if (!cycle) {
      throw new NotFoundException(`Cycle with id ${id} not found`);
    }
    return cycle;
  }

  private async normalizeCyclePayload(
    dto: CreateCycleDto | UpdateCycleDto,
    existingCycle?: Cycle,
  ): Promise<Partial<Cycle>> {
    const durationDays = this.resolveDurationDaysFromPayload(dto, existingCycle);
    const normalizedPayload = {
      ...dto,
      durationDays,
      durationCount: this.resolveDurationCount(dto, durationDays, existingCycle),
      durationType: this.resolveDurationType(dto, existingCycle),
    } as unknown as Partial<Cycle>;

    delete (normalizedPayload as Partial<CreateCycleDto>).daySetIds;
    delete (normalizedPayload as Partial<CreateCycleDto>).daySetOrder;

    const daySetSelection = await this.resolveDaySetSelection(
      dto,
      durationDays,
      existingCycle,
    );

    if (daySetSelection) {
      normalizedPayload.daySets = daySetSelection.daySets;
      normalizedPayload.daySetOrder = daySetSelection.daySetOrder;
    }

    return normalizedPayload;
  }

  private async getDaySetsByIdsOrFail(daySetIds: number[]): Promise<DaySet[]> {
    if (!daySetIds.length) {
      return [];
    }

    const daySets = await this.daySetRepo.findBy({ id: In(daySetIds) });
    if (daySets.length !== daySetIds.length) {
      throw new BadRequestException('daySetOrder contains unknown day set ids');
    }

    const daySetById = new Map(daySets.map((daySet) => [daySet.id, daySet]));
    return daySetIds.map((id) => daySetById.get(id)).filter((daySet): daySet is DaySet => !!daySet);
  }

  private resolveDurationDaysFromPayload(
    dto: CreateCycleDto | UpdateCycleDto,
    existingCycle?: Cycle,
  ): number {
    if (this.hasOwn(dto, 'durationDays')) {
      return this.parseDurationDays(dto.durationDays);
    }

    if (existingCycle) {
      return resolveCycleDurationDays(existingCycle);
    }

    throw new BadRequestException('durationDays must be an integer >= 1');
  }

  private resolveDurationCount(
    dto: CreateCycleDto | UpdateCycleDto,
    durationDays: number,
    existingCycle?: Cycle,
  ): number {
    if (this.hasOwn(dto, 'durationCount')) {
      return this.parseNonNegativeInt(dto.durationCount, 'durationCount');
    }

    if (existingCycle) {
      return existingCycle.durationCount;
    }

    return durationDays;
  }

  private resolveDurationType(
    dto: CreateCycleDto | UpdateCycleDto,
    existingCycle?: Cycle,
  ): CycleDurationType {
    if (this.hasOwn(dto, 'durationType')) {
      return this.parseDurationType(dto.durationType);
    }

    if (existingCycle) {
      return existingCycle.durationType;
    }

    return CycleDurationType.JOUR;
  }

  private async resolveDaySetSelection(
    dto: CreateCycleDto | UpdateCycleDto,
    durationDays: number,
    existingCycle?: Cycle,
  ): Promise<{ daySets: DaySet[]; daySetOrder: number[] } | null> {
    const hasDaySetOrder = this.hasOwn(dto, 'daySetOrder');
    const hasDaySetIds = this.hasOwn(dto, 'daySetIds');

    if (!hasDaySetOrder && !hasDaySetIds) {
      if (!existingCycle) {
        return { daySets: [], daySetOrder: [] };
      }

      if (this.resolveDaySetOrder(existingCycle).length > durationDays) {
        throw new BadRequestException('daySetOrder length cannot exceed durationDays');
      }

      return null;
    }

    const parsedDaySetOrder = hasDaySetOrder
      ? this.parseDaySetIdList(dto.daySetOrder, 'daySetOrder')
      : null;
    const parsedDaySetIds = hasDaySetIds
      ? this.parseDaySetIdList(dto.daySetIds, 'daySetIds')
      : null;

    if (
      parsedDaySetOrder &&
      parsedDaySetIds &&
      !this.areNumberArraysEqual(parsedDaySetOrder, parsedDaySetIds)
    ) {
      throw new BadRequestException(
        'daySetIds must match daySetOrder when both are provided',
      );
    }

    const effectiveDaySetOrder = parsedDaySetOrder ?? parsedDaySetIds ?? [];

    if (effectiveDaySetOrder.length > durationDays) {
      throw new BadRequestException('daySetOrder length cannot exceed durationDays');
    }

    const daySets = await this.getDaySetsByIdsOrFail(effectiveDaySetOrder);

    return {
      daySets,
      daySetOrder: effectiveDaySetOrder,
    };
  }

  private parseDurationDays(value: unknown): number {
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 1) {
      throw new BadRequestException('durationDays must be an integer >= 1');
    }

    return parsed;
  }

  private parseNonNegativeInt(value: unknown, field: string): number {
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 0) {
      throw new BadRequestException(`${field} must be an integer >= 0`);
    }

    return parsed;
  }

  private parseDurationType(value: unknown): CycleDurationType {
    if (!Object.values(CycleDurationType).includes(value as CycleDurationType)) {
      throw new BadRequestException(
        `durationType must be one of ${Object.values(CycleDurationType).join(', ')}`,
      );
    }

    return value as CycleDurationType;
  }

  private parseDaySetIdList(value: unknown, field: 'daySetIds' | 'daySetOrder'): number[] {
    if (!Array.isArray(value)) {
      throw new BadRequestException(`${field} must be an array of integers`);
    }

    const parsedIds = value.map((item) => {
      const parsed = Number(item);
      if (!Number.isInteger(parsed) || parsed < 1) {
        throw new BadRequestException(`${field} must be an array of integers`);
      }

      return parsed;
    });

    if (new Set(parsedIds).size !== parsedIds.length) {
      throw new BadRequestException('daySetOrder contains duplicate day set ids');
    }

    return parsedIds;
  }

  private normalizeCycle(cycle: Cycle): Cycle {
    const orderedDaySets = this.getOrderedCycleDaySets(
      cycle.daySets ?? [],
      this.resolveDaySetOrder(cycle),
    );

    return {
      ...cycle,
      durationDays: resolveCycleDurationDays(cycle),
      daySetOrder: orderedDaySets.map((daySet) => daySet.id),
      daySets: orderedDaySets,
    };
  }

  private resolveDaySetOrder(cycle: Cycle): number[] {
    if (Array.isArray(cycle.daySetOrder) && cycle.daySetOrder.length > 0) {
      return cycle.daySetOrder;
    }

    return (cycle.daySets ?? []).map((daySet) => daySet.id);
  }

  private getOrderedCycleDaySets(daySets: DaySet[], daySetOrder: number[]): DaySet[] {
    const byId = new Map(daySets.map((daySet) => [daySet.id, daySet]));
    const ordered: DaySet[] = [];
    const seen = new Set<number>();

    daySetOrder.forEach((id) => {
      const daySet = byId.get(id);
      if (daySet && !seen.has(id)) {
        ordered.push(daySet);
        seen.add(id);
      }
    });

    daySets
      .filter((daySet) => !seen.has(daySet.id))
      .forEach((daySet) => ordered.push(daySet));

    return ordered;
  }

  private areNumberArraysEqual(left: number[], right: number[]): boolean {
    return left.length === right.length && left.every((value, index) => value === right[index]);
  }

  private hasOwn(value: object, field: string): boolean {
    return Object.prototype.hasOwnProperty.call(value, field);
  }
}
