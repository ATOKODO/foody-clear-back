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
import {
  normalizeCycleDurationFields,
  resolveCycleDurationDays,
} from 'src/cycle/cycle-duration.util';
import { CycleAssignmentAggregate } from 'src/contexts/planning/domain/aggregates/cycle-assignment.aggregate';
import { validateDateLocal } from 'src/shared/validation/request-value.util';

@Injectable()
export class CycleAssignmentService {
  /** Creates an assignment service with cycle and assignment repositories. */
  constructor(
    @InjectRepository(CycleAssignment)
    private readonly assignmentRepo: Repository<CycleAssignment>,

    @InjectRepository(Cycle)
    private readonly cycleRepo: Repository<Cycle>,
  ) {}

  /** Creates a non-overlapping cycle assignment with a derived end date. */
  async create(dto: CreateCycleAssignmentDto): Promise<CycleAssignment> {
    const startDateLocal = validateDateLocal(
      dto.startDateLocal,
      'startDateLocal',
    );

    const cycle = await this.cycleRepo.findOne({ where: { id: dto.cycleId } });
    if (!cycle) {
      throw new NotFoundException(`Cycle with id ${dto.cycleId} not found`);
    }

    const endDateLocal = this.computeAssignmentEndDateLocal(
      startDateLocal,
      cycle,
    );
    await this.ensureNoOverlap(startDateLocal, endDateLocal);

    const assignment = this.assignmentRepo.create({
      cycle,
      startDateLocal,
      endDateLocal,
    });
    const savedAssignment = await this.assignmentRepo.save(assignment);
    return this.normalizeAssignment(savedAssignment);
  }

  /** Returns all assignments in deterministic chronological order. */
  async findAll(): Promise<CycleAssignment[]> {
    const assignments = await this.assignmentRepo.find({
      relations: { cycle: true },
      order: { startDateLocal: 'ASC', id: 'ASC' },
    });
    return this.normalizeAssignments(assignments);
  }

  /** Returns assignments whose inclusive dates intersect the requested range. */
  async getAssignmentsInRange(
    fromDateLocal: string,
    toDateLocal: string,
  ): Promise<CycleAssignment[]> {
    const normalizedFromDateLocal = validateDateLocal(
      fromDateLocal,
      'fromDateLocal',
    );
    const normalizedToDateLocal = validateDateLocal(toDateLocal, 'toDateLocal');
    this.ensureDateRange(normalizedFromDateLocal, normalizedToDateLocal);

    const assignments = await this.assignmentRepo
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
    return this.normalizeAssignments(assignments);
  }

  /** Returns one assignment with normalized cycle duration fields. */
  async findOne(id: number): Promise<CycleAssignment> {
    const assignment = await this.assignmentRepo.findOne({
      where: { id },
      relations: { cycle: true },
    });
    if (!assignment) {
      throw new NotFoundException(`CycleAssignment with id ${id} not found`);
    }
    return this.normalizeAssignment(assignment);
  }

  /** Updates an assignment after recomputing and validating its date range. */
  async update(
    id: number,
    dto: UpdateCycleAssignmentDto,
  ): Promise<CycleAssignment> {
    const assignment = await this.findOne(id);

    const startDateLocal = dto.startDateLocal
      ? validateDateLocal(dto.startDateLocal, 'startDateLocal')
      : assignment.startDateLocal;
    let cycle = assignment.cycle;

    if (dto.cycleId != null && dto.cycleId !== assignment.cycle.id) {
      const nextCycle = await this.cycleRepo.findOne({
        where: { id: dto.cycleId },
      });
      if (!nextCycle) {
        throw new NotFoundException(`Cycle with id ${dto.cycleId} not found`);
      }
      cycle = nextCycle;
      assignment.cycle = cycle;
    }

    const endDateLocal = this.computeAssignmentEndDateLocal(
      startDateLocal,
      cycle,
    );
    await this.ensureNoOverlap(startDateLocal, endDateLocal, assignment.id);

    assignment.startDateLocal = startDateLocal;
    assignment.endDateLocal = endDateLocal;
    const savedAssignment = await this.assignmentRepo.save(assignment);
    return this.normalizeAssignment(savedAssignment);
  }

  /** Deletes an assignment or throws when it does not exist. */
  async remove(id: number): Promise<void> {
    const result = await this.assignmentRepo.delete(id);
    if (result.affected === 0) {
      throw new NotFoundException(`CycleAssignment with id ${id} not found`);
    }
  }

  /** Computes an inclusive assignment end date from the selected cycle. */
  private computeAssignmentEndDateLocal(
    startDateLocal: string,
    cycle: Cycle,
  ): string {
    const durationDays = resolveCycleDurationDays(cycle);
    return CycleAssignmentAggregate.computeEndDateLocal(
      startDateLocal,
      durationDays,
    );
  }

  /** Normalizes one assignment's backward-compatible cycle duration fields. */
  private normalizeAssignment(assignment: CycleAssignment): CycleAssignment {
    return {
      ...assignment,
      cycle: normalizeCycleDurationFields(assignment.cycle),
    };
  }

  /** Normalizes a collection of assignments consistently. */
  private normalizeAssignments(
    assignments: CycleAssignment[],
  ): CycleAssignment[] {
    return assignments.map((assignment) =>
      this.normalizeAssignment(assignment),
    );
  }

  /** Rejects an inclusive date range that overlaps another assignment. */
  private async ensureNoOverlap(
    startDateLocal: string,
    endDateLocal: string,
    excludeId?: number,
  ): Promise<void> {
    const qb = this.assignmentRepo
      .createQueryBuilder('assignment')
      .select('assignment.id')
      .where('assignment.startDateLocal <= :endDateLocal', { endDateLocal })
      .andWhere('assignment.endDateLocal >= :startDateLocal', {
        startDateLocal,
      });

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

  /** Rejects a date range whose end precedes its start. */
  private ensureDateRange(startDateLocal: string, endDateLocal: string): void {
    if (endDateLocal < startDateLocal) {
      throw new BadRequestException(
        'endDateLocal must be greater than or equal to startDateLocal',
      );
    }
  }
}
