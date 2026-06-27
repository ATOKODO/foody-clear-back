import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DateTime } from 'luxon';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { CycleAssignment } from 'src/cycle-assignment/entities/cycle-assignment.entity';
import { DaySet } from 'src/day-set/entities/day-set.entity';
import { Slot } from 'src/slot/entities/slot.entity';
import { Template } from 'src/template/entities/template.entity';
import { CreateCycleDto } from './dto/create-cycle.dto';
import {
  CycleAssignmentGapMode,
  CycleAssignmentRescheduleScope,
  UpdateCycleDto,
} from './dto/update-cycle.dto';
import { Cycle } from './entities/cycle.entity';
import {
  addDaysToDateLocal,
  computeCycleEndDateLocal,
  deriveCycleDurationPresentation,
  normalizeCycleDurationFields,
  resolveCycleDurationDays,
} from './cycle-duration.util';
import {
  extractAssignedDaySetIds,
  getOrderedCycleDaySets,
  hasAssignedDaySetsBeyondDuration,
  normalizeDaySetTimeline,
  resolveCycleDaySetTimeline,
} from './cycle-day-set-order.util';
import { CycleAggregate } from 'src/contexts/planning/domain/aggregates/cycle.aggregate';

type CycleAssignmentRescheduleOptions = {
  scope: CycleAssignmentRescheduleScope;
  gapMode: CycleAssignmentGapMode;
  effectiveDateLocal: string;
};

const CYCLE_LIST_CACHE_TTL_MS = 60_000;

@Injectable()
export class CycleService {
  private cycleListCache: { expiresAt: number; value: Cycle[] } | null = null;

  constructor(
    private readonly dataSource: DataSource,

    @InjectRepository(Cycle)
    private readonly cycleRepo: Repository<Cycle>,

    @InjectRepository(DaySet)
    private readonly daySetRepo: Repository<DaySet>,

    @InjectRepository(Slot)
    private readonly slotRepo: Repository<Slot>,

    @InjectRepository(Template)
    private readonly templateRepo: Repository<Template>,
  ) {}

  async create(createCycleDto: CreateCycleDto): Promise<Cycle> {
    const normalizedPayload = await this.normalizeCyclePayload(createCycleDto);
    const cycle = this.cycleRepo.create(normalizedPayload);
    const savedCycle = await this.cycleRepo.save(cycle);
    this.invalidateCycleListCache();
    return this.normalizeCycle(savedCycle);
  }

  async findAll(): Promise<Cycle[]> {
    if (this.cycleListCache && this.cycleListCache.expiresAt > Date.now()) {
      return this.cycleListCache.value;
    }

    const cycles = await this.cycleRepo
      .createQueryBuilder('cycle')
      .leftJoinAndSelect('cycle.nutritionValues', 'cycleNutritionValues')
      .leftJoinAndSelect('cycle.daySets', 'daySet')
      .leftJoinAndSelect('daySet.nutritionValues', 'daySetNutritionValues')
      .leftJoinAndSelect('daySet.slots', 'daySetSlot')
      .leftJoinAndSelect(
        'daySetSlot.nutritionValues',
        'daySetSlotNutritionValues',
      )
      .leftJoinAndSelect('cycle.slots', 'cycleSlot')
      .leftJoinAndSelect(
        'cycleSlot.nutritionValues',
        'cycleSlotNutritionValues',
      )
      .leftJoinAndSelect('cycle.defaultTemplate', 'cycleDefaultTemplate')
      .orderBy('cycle.id', 'ASC')
      .addOrderBy('daySet.id', 'ASC')
      .addOrderBy('daySetSlot.sortOrder', 'ASC')
      .addOrderBy('daySetSlot.id', 'ASC')
      .addOrderBy('cycleSlot.sortOrder', 'ASC')
      .addOrderBy('cycleSlot.id', 'ASC')
      .getMany();

    const normalizedCycles = cycles.map((cycle) => this.normalizeCycle(cycle));
    this.cycleListCache = {
      expiresAt: Date.now() + CYCLE_LIST_CACHE_TTL_MS,
      value: normalizedCycles,
    };

    return normalizedCycles;
  }

  async findOne(id: number): Promise<Cycle> {
    const cycle = await this.findOneEntity(id);
    return this.normalizeCycle(cycle);
  }

  async update(id: number, updateCycleDto: UpdateCycleDto): Promise<Cycle> {
    return this.dataSource.transaction(async (manager) => {
      const cycleRepo = manager.getRepository(Cycle);
      const cycle = await this.findOneEntity(id, manager, true);
      const previousDurationDays = resolveCycleDurationDays(cycle);
      const normalizedPayload = await this.normalizeCyclePayload(
        updateCycleDto,
        cycle,
      );

      Object.assign(cycle, normalizedPayload);
      const savedCycle = await cycleRepo.save(cycle);
      const nextDurationDays = resolveCycleDurationDays(savedCycle);

      if (nextDurationDays !== previousDurationDays) {
        const rescheduleOptions = this.resolveRescheduleOptions(updateCycleDto);
        await this.rescheduleAssignmentsForDurationChange(
          manager,
          savedCycle.id,
          rescheduleOptions,
        );
      }

      this.invalidateCycleListCache();
      return this.normalizeCycle(savedCycle);
    });
  }

  async remove(id: number): Promise<void> {
    const result = await this.cycleRepo.delete(id);
    if (result.affected === 0) {
      throw new NotFoundException(`Cycle with id ${id} not found`);
    }

    this.invalidateCycleListCache();
  }

  private invalidateCycleListCache(): void {
    this.cycleListCache = null;
  }

  private async findOneEntity(
    id: number,
    manager?: EntityManager,
    lock = false,
  ): Promise<Cycle> {
    const repo = manager?.getRepository(Cycle) ?? this.cycleRepo;
    if (!lock) {
      const cycle = await repo.findOne({
        where: { id },
        relations: {
          daySets: true,
          nutritionValues: true,
          slots: true,
          defaultTemplate: true,
        },
      });

      if (!cycle) {
        throw new NotFoundException(`Cycle with id ${id} not found`);
      }

      return cycle;
    }

    const lockedCycle = await repo.findOne({
      where: { id },
      lock: { mode: 'pessimistic_write' },
      loadEagerRelations: false,
    });

    if (!lockedCycle) {
      throw new NotFoundException(`Cycle with id ${id} not found`);
    }

    const cycleWithRelations = await repo.findOne({
      where: { id },
      relations: {
        daySets: true,
        nutritionValues: true,
        slots: true,
        defaultTemplate: true,
      },
    });

    if (!cycleWithRelations) {
      throw new NotFoundException(`Cycle with id ${id} not found`);
    }

    return cycleWithRelations;
  }

  private async normalizeCyclePayload(
    dto: CreateCycleDto | UpdateCycleDto,
    existingCycle?: Cycle,
  ): Promise<Partial<Cycle>> {
    const durationDays = this.resolveDurationDaysFromPayload(
      dto,
      existingCycle,
    );
    const normalizedPayload = {
      ...dto,
      ...deriveCycleDurationPresentation(durationDays),
    } as unknown as Partial<Cycle>;

    delete (normalizedPayload as Partial<CreateCycleDto>).daySetIds;
    delete (normalizedPayload as Partial<CreateCycleDto>).daySetOrder;
    delete (normalizedPayload as Partial<CreateCycleDto>).slotIds;
    delete (normalizedPayload as Partial<CreateCycleDto>).defaultTemplateId;
    delete (normalizedPayload as Partial<UpdateCycleDto>)
      .assignmentRescheduleScope;
    delete (normalizedPayload as Partial<UpdateCycleDto>).assignmentGapMode;
    delete (normalizedPayload as Partial<UpdateCycleDto>)
      .assignmentEffectiveDateLocal;

    const daySetSelection = await this.resolveDaySetSelection(
      dto,
      durationDays,
      existingCycle,
    );

    if (daySetSelection) {
      normalizedPayload.daySets = daySetSelection.daySets;
      normalizedPayload.daySetOrder = daySetSelection.daySetOrder;
    }

    if (this.hasOwn(dto, 'slotIds')) {
      normalizedPayload.slots = await this.getSlotsByIdsOrFail(
        dto.slotIds ?? [],
      );
    } else if (!existingCycle) {
      normalizedPayload.slots = [];
    }

    if (this.hasOwn(dto, 'defaultTemplateId')) {
      normalizedPayload.defaultTemplate =
        typeof dto.defaultTemplateId === 'number'
          ? await this.getTemplateByIdOrFail(dto.defaultTemplateId)
          : null;
      normalizedPayload.defaultTemplateId =
        normalizedPayload.defaultTemplate?.id ?? null;
    } else if (!existingCycle) {
      normalizedPayload.defaultTemplate = null;
      normalizedPayload.defaultTemplateId = null;
    }

    return normalizedPayload;
  }

  private async getTemplateByIdOrFail(templateId: number): Promise<Template> {
    const template = await this.templateRepo.findOne({
      where: { id: templateId },
    });
    if (!template) {
      throw new BadRequestException(
        'defaultTemplateId contains unknown template id',
      );
    }

    return template;
  }

  private async getSlotsByIdsOrFail(slotIds: number[]): Promise<Slot[]> {
    if (!slotIds.length) {
      return [];
    }

    const slots = await this.slotRepo.findBy({ id: In(slotIds) });
    if (slots.length !== slotIds.length) {
      throw new BadRequestException('slotIds contains unknown slot ids');
    }

    const slotById = new Map(slots.map((slot) => [slot.id, slot]));
    return slotIds
      .map((id) => slotById.get(id))
      .filter((slot): slot is Slot => Boolean(slot));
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
    return daySetIds
      .map((id) => daySetById.get(id))
      .filter((daySet): daySet is DaySet => !!daySet);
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

  private async resolveDaySetSelection(
    dto: CreateCycleDto | UpdateCycleDto,
    durationDays: number,
    existingCycle?: Cycle,
  ): Promise<{ daySets: DaySet[]; daySetOrder: number[] }> {
    const hasDaySetOrder = this.hasOwn(dto, 'daySetOrder');
    const hasDaySetIds = this.hasOwn(dto, 'daySetIds');

    if (!hasDaySetOrder && !hasDaySetIds) {
      if (!existingCycle) {
        return {
          daySets: [],
          daySetOrder: normalizeDaySetTimeline([], durationDays),
        };
      }

      const existingDaySetOrder =
        Array.isArray(existingCycle.daySetOrder) &&
        existingCycle.daySetOrder.length > 0
          ? existingCycle.daySetOrder
          : (existingCycle.daySets ?? []).map((daySet) => daySet.id);

      if (hasAssignedDaySetsBeyondDuration(existingDaySetOrder, durationDays)) {
        throw new BadRequestException(
          'daySetOrder cannot place day sets beyond durationDays',
        );
      }

      const daySetOrder = normalizeDaySetTimeline(
        existingDaySetOrder,
        durationDays,
      );

      return {
        daySets: getOrderedCycleDaySets(
          existingCycle.daySets ?? [],
          daySetOrder,
        ),
        daySetOrder,
      };
    }

    const parsedDaySetOrder = hasDaySetOrder
      ? this.parseDaySetOrder(dto.daySetOrder, durationDays)
      : null;
    const parsedDaySetIds = hasDaySetIds
      ? this.parseDaySetIdList(dto.daySetIds, 'daySetIds')
      : null;

    const effectiveDaySetOrder =
      parsedDaySetOrder ??
      normalizeDaySetTimeline(parsedDaySetIds ?? [], durationDays);
    const assignedDaySetIds = extractAssignedDaySetIds(effectiveDaySetOrder);

    if (
      parsedDaySetIds &&
      !this.areNumberArraysEqual(parsedDaySetIds, assignedDaySetIds)
    ) {
      throw new BadRequestException(
        'daySetIds must match daySetOrder when both are provided',
      );
    }

    const daySets = await this.getDaySetsByIdsOrFail(assignedDaySetIds);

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

  private parseDaySetIdList(
    value: unknown,
    field: 'daySetIds' | 'daySetOrder',
  ): number[] {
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
      throw new BadRequestException(
        'daySetOrder contains duplicate day set ids',
      );
    }

    return parsedIds;
  }

  private parseDaySetOrder(value: unknown, durationDays: number): number[] {
    if (!Array.isArray(value)) {
      throw new BadRequestException('daySetOrder must be an array of integers');
    }

    const parsedOrder = value.map((item) => {
      const parsed = Number(item);
      if (!Number.isInteger(parsed) || parsed < 0) {
        throw new BadRequestException(
          'daySetOrder must be an array of integers',
        );
      }

      return parsed;
    });

    if (parsedOrder.length > durationDays) {
      throw new BadRequestException(
        'daySetOrder length cannot exceed durationDays',
      );
    }

    const assignedIds = parsedOrder.filter((id) => id > 0);
    if (new Set(assignedIds).size !== assignedIds.length) {
      throw new BadRequestException(
        'daySetOrder contains duplicate day set ids',
      );
    }

    return normalizeDaySetTimeline(parsedOrder, durationDays);
  }

  private resolveRescheduleOptions(
    dto: UpdateCycleDto,
  ): CycleAssignmentRescheduleOptions {
    const scope =
      dto.assignmentRescheduleScope ?? CycleAssignmentRescheduleScope.FUTURE;
    const gapMode = dto.assignmentGapMode ?? CycleAssignmentGapMode.PRESERVE;
    const effectiveDateLocal =
      scope === CycleAssignmentRescheduleScope.ALL
        ? this.resolveTodayDateLocal()
        : this.validateDateLocal(
            dto.assignmentEffectiveDateLocal ?? this.resolveTodayDateLocal(),
            'assignmentEffectiveDateLocal',
          );

    return {
      scope,
      gapMode,
      effectiveDateLocal,
    };
  }

  private async rescheduleAssignmentsForDurationChange(
    manager: EntityManager,
    cycleId: number,
    options: CycleAssignmentRescheduleOptions,
  ): Promise<void> {
    const anchorAssignment = await this.findAnchorAssignment(
      manager,
      cycleId,
      options,
    );
    if (!anchorAssignment) {
      return;
    }

    const assignments = await manager
      .getRepository(CycleAssignment)
      .createQueryBuilder('assignment')
      .innerJoinAndSelect('assignment.cycle', 'cycle')
      .where('assignment.startDateLocal >= :startDateLocal', {
        startDateLocal: anchorAssignment.startDateLocal,
      })
      .orderBy('assignment.startDateLocal', 'ASC')
      .addOrderBy('assignment.id', 'ASC')
      .setLock('pessimistic_write', undefined, ['assignment'])
      .getMany();

    const modifiedAssignments = this.recomputeAssignmentTimeline(
      assignments,
      anchorAssignment.id,
      options.gapMode,
    );

    if (modifiedAssignments.length > 0) {
      await manager.getRepository(CycleAssignment).save(modifiedAssignments);
    }
  }

  private async findAnchorAssignment(
    manager: EntityManager,
    cycleId: number,
    options: CycleAssignmentRescheduleOptions,
  ): Promise<CycleAssignment | null> {
    const assignments = await manager
      .getRepository(CycleAssignment)
      .createQueryBuilder('assignment')
      .innerJoinAndSelect('assignment.cycle', 'cycle')
      .where('cycle.id = :cycleId', { cycleId })
      .orderBy('assignment.startDateLocal', 'ASC')
      .addOrderBy('assignment.id', 'ASC')
      .setLock('pessimistic_write', undefined, ['assignment'])
      .getMany();

    if (assignments.length === 0) {
      return null;
    }

    if (options.scope === CycleAssignmentRescheduleScope.ALL) {
      return assignments[0];
    }

    return (
      assignments.find(
        (assignment) => assignment.endDateLocal >= options.effectiveDateLocal,
      ) ?? null
    );
  }

  private recomputeAssignmentTimeline(
    assignments: CycleAssignment[],
    anchorAssignmentId: number,
    gapMode: CycleAssignmentGapMode,
  ): CycleAssignment[] {
    const anchorIndex = assignments.findIndex(
      (assignment) => assignment.id === anchorAssignmentId,
    );
    if (anchorIndex === -1) {
      return [];
    }

    const modifiedAssignments: CycleAssignment[] = [];
    let previousEndDateLocal: string | null = null;

    assignments.slice(anchorIndex).forEach((assignment) => {
      const durationDays = resolveCycleDurationDays(assignment.cycle);
      const nextStartDateLocal =
        previousEndDateLocal === null
          ? assignment.startDateLocal
          : this.resolveNextAssignmentStartDateLocal(
              assignment.startDateLocal,
              previousEndDateLocal,
              gapMode,
            );
      const nextEndDateLocal = computeCycleEndDateLocal(
        nextStartDateLocal,
        durationDays,
      );

      if (
        assignment.startDateLocal !== nextStartDateLocal ||
        assignment.endDateLocal !== nextEndDateLocal
      ) {
        assignment.startDateLocal = nextStartDateLocal;
        assignment.endDateLocal = nextEndDateLocal;
        modifiedAssignments.push(assignment);
      }

      previousEndDateLocal = nextEndDateLocal;
    });

    return modifiedAssignments;
  }

  private resolveNextAssignmentStartDateLocal(
    currentStartDateLocal: string,
    previousEndDateLocal: string,
    gapMode: CycleAssignmentGapMode,
  ): string {
    const minimumStartDateLocal = addDaysToDateLocal(previousEndDateLocal, 1);

    if (gapMode === CycleAssignmentGapMode.COMPACT) {
      return minimumStartDateLocal;
    }

    return currentStartDateLocal < minimumStartDateLocal
      ? minimumStartDateLocal
      : currentStartDateLocal;
  }

  private normalizeCycle(cycle: Cycle): Cycle {
    const normalizedDuration = CycleAggregate.normalize({
      durationDays: cycle.durationDays,
      durationCount: cycle.durationCount,
      durationType: String(cycle.durationType),
      daySetOrder: cycle.daySetOrder,
      daySets: cycle.daySets ?? [],
    });
    const normalizedCycle = normalizeCycleDurationFields({
      ...cycle,
      durationDays: normalizedDuration.durationDays,
      durationCount: normalizedDuration.durationCount,
      durationType: normalizedDuration.durationType as Cycle['durationType'],
    });
    const daySetOrder = resolveCycleDaySetTimeline({
      daySetOrder: normalizedDuration.daySetOrder,
      daySets: normalizedCycle.daySets ?? [],
      durationDays: normalizedCycle.durationDays,
      durationCount: normalizedCycle.durationCount,
      durationType: normalizedCycle.durationType,
    });
    const orderedDaySets = getOrderedCycleDaySets(
      normalizedCycle.daySets ?? [],
      daySetOrder,
    );

    return {
      ...normalizedCycle,
      daySetOrder,
      daySets: orderedDaySets,
    };
  }

  private validateDateLocal(value: string, field: string): string {
    const dt = DateTime.fromISO(value);
    if (!dt.isValid || value.length !== 10) {
      throw new BadRequestException(
        `${field} must be a local date in YYYY-MM-DD format`,
      );
    }

    return dt.toFormat('yyyy-LL-dd');
  }

  private resolveTodayDateLocal(): string {
    return DateTime.now().toFormat('yyyy-LL-dd');
  }

  private areNumberArraysEqual(left: number[], right: number[]): boolean {
    return (
      left.length === right.length &&
      left.every((value, index) => value === right[index])
    );
  }

  private hasOwn(value: object, field: string): boolean {
    return Object.prototype.hasOwnProperty.call(value, field);
  }
}
