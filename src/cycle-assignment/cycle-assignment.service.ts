import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CreateCycleAssignmentDto } from './dto/create-cycle-assignment.dto';
import { UpdateCycleAssignmentDto } from './dto/update-cycle-assignment.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CycleAssignment } from './entities/cycle-assignment.entity';
import { Cycle } from 'src/cycle/entities/cycle.entity';
import { DateTime } from 'luxon';
import {
  computeCycleEndDateLocal,
  resolveCycleDurationDays,
} from 'src/cycle/cycle-duration.util';

@Injectable()
export class CycleAssignmentService {
  constructor(
    @InjectRepository(CycleAssignment)
    private readonly assignmentRepo: Repository<CycleAssignment>,

    @InjectRepository(Cycle)
    private readonly cycleRepo: Repository<Cycle>,
  ) {}

  async create(dto: CreateCycleAssignmentDto): Promise<CycleAssignment> {
    const startDateLocal = this.validateDateLocal(dto.startDateLocal, 'startDateLocal');

    const cycle = await this.cycleRepo.findOne({ where: { id: dto.cycleId } });
    if (!cycle) {
      throw new NotFoundException(`Cycle with id ${dto.cycleId} not found`);
    }

    const endDateLocal = this.computeAssignmentEndDateLocal(startDateLocal, cycle);
    await this.ensureNoOverlap(startDateLocal, endDateLocal);

    const assignment = this.assignmentRepo.create({
      cycle,
      startDateLocal,
      endDateLocal,
    });
    return this.assignmentRepo.save(assignment);
  }

  findAll(): Promise<CycleAssignment[]> {
    return this.assignmentRepo.find({
      relations: { cycle: true },
      order: { startDateLocal: 'ASC', id: 'ASC' },
    });
  }

  async getAssignmentsInRange(
    fromDateLocal: string,
    toDateLocal: string,
  ): Promise<CycleAssignment[]> {
    const normalizedFromDateLocal = this.validateDateLocal(fromDateLocal, 'fromDateLocal');
    const normalizedToDateLocal = this.validateDateLocal(toDateLocal, 'toDateLocal');
    this.ensureDateRange(normalizedFromDateLocal, normalizedToDateLocal);

    return this.assignmentRepo
      .createQueryBuilder('assignment')
      .leftJoinAndSelect('assignment.cycle', 'cycle')
      .where('assignment.startDateLocal <= :toDateLocal', {
        toDateLocal: normalizedToDateLocal,
      })
      .andWhere('assignment.endDateLocal >= :fromDateLocal', {
        fromDateLocal: normalizedFromDateLocal,
      })
      .orderBy('assignment.startDateLocal', 'ASC')
      .addOrderBy('assignment.id', 'ASC')
      .getMany();
  }

  async findOne(id: number): Promise<CycleAssignment> {
    const assignment = await this.assignmentRepo.findOne({
      where: { id },
      relations: { cycle: true },
    });
    if (!assignment) {
      throw new NotFoundException(`CycleAssignment with id ${id} not found`);
    }
    return assignment;
  }

  async update(id: number, dto: UpdateCycleAssignmentDto): Promise<CycleAssignment> {
    const assignment = await this.findOne(id);

    const startDateLocal = dto.startDateLocal
      ? this.validateDateLocal(dto.startDateLocal, 'startDateLocal')
      : assignment.startDateLocal;
    let cycle = assignment.cycle;

    if (dto.cycleId != null) {
      const nextCycle = await this.cycleRepo.findOne({ where: { id: dto.cycleId } });
      if (!nextCycle) {
        throw new NotFoundException(`Cycle with id ${dto.cycleId} not found`);
      }
      cycle = nextCycle;
      assignment.cycle = cycle;
    }

    const endDateLocal = this.computeAssignmentEndDateLocal(startDateLocal, cycle);
    await this.ensureNoOverlap(startDateLocal, endDateLocal, assignment.id);

    assignment.startDateLocal = startDateLocal;
    assignment.endDateLocal = endDateLocal;
    return this.assignmentRepo.save(assignment);
  }

  async remove(id: number): Promise<void> {
    const result = await this.assignmentRepo.delete(id);
    if (result.affected === 0) {
      throw new NotFoundException(`CycleAssignment with id ${id} not found`);
    }
  }

  private computeAssignmentEndDateLocal(startDateLocal: string, cycle: Cycle): string {
    const durationDays = resolveCycleDurationDays(cycle);
    return computeCycleEndDateLocal(startDateLocal, durationDays);
  }

  private async ensureNoOverlap(
    startDateLocal: string,
    endDateLocal: string,
    excludeId?: number,
  ): Promise<void> {
    const qb = this.assignmentRepo
      .createQueryBuilder('assignment')
      .where('assignment.startDateLocal <= :endDateLocal', { endDateLocal })
      .andWhere('assignment.endDateLocal >= :startDateLocal', { startDateLocal });

    if (excludeId != null) {
      qb.andWhere('assignment.id != :excludeId', { excludeId });
    }

    const overlapping = await qb.getOne();
    if (overlapping) {
      throw new ConflictException(
        `Cycle assignment overlaps with existing assignment #${overlapping.id}`,
      );
    }
  }

  private validateDateLocal(value: string, field: string): string {
    const dt = DateTime.fromISO(value);
    if (!dt.isValid || value.length !== 10) {
      throw new BadRequestException(`${field} must be a local date in YYYY-MM-DD format`);
    }
    return dt.toFormat('yyyy-LL-dd');
  }

  private ensureDateRange(startDateLocal: string, endDateLocal: string): void {
    if (endDateLocal < startDateLocal) {
      throw new BadRequestException('endDateLocal must be greater than or equal to startDateLocal');
    }
  }
}
